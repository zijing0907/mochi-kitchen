ALTER TABLE public.orders
  ADD COLUMN cancel_reason text,
  ADD COLUMN payment_expires_at timestamptz,
  ADD COLUMN branch_snapshot jsonb;
ALTER TABLE public.orders ADD CONSTRAINT orders_cancel_reason_check
  CHECK (cancel_reason IS NULL OR cancel_reason IN
    ('changed_mind', 'wrong_items', 'long_wait', 'by_mistake', 'other', 'payment_expired'));

ALTER TABLE public.cafe_settings
  ADD COLUMN unpaid_online_expiry_minutes integer NOT NULL DEFAULT 30
  CHECK (unpaid_online_expiry_minutes BETWEEN 5 AND 1440);

ALTER TABLE public.dining_sessions
  ADD COLUMN rating_food smallint CHECK (rating_food BETWEEN 1 AND 5),
  ADD COLUMN rating_experience smallint CHECK (rating_experience BETWEEN 1 AND 5),
  ADD COLUMN review_comment text,
  ADD COLUMN reviewed_at timestamptz;

-- Existing orders: keep the branch as it is today, and give waiting payments a fresh full window.
UPDATE public.orders o SET branch_snapshot = jsonb_build_object(
    'name_en', b.name_en, 'name_zh', b.name_zh, 'address_en', b.address_en, 'address_zh', b.address_zh)
  FROM public.branches b WHERE b.id = o.branch_id;
UPDATE public.orders SET payment_expires_at = now() + make_interval(mins =>
    COALESCE((SELECT unpaid_online_expiry_minutes FROM public.cafe_settings LIMIT 1), 30))
  WHERE status = 'awaiting_payment' AND mode IN ('pickup', 'delivery');

CREATE INDEX orders_unpaid_expiry_idx ON public.orders (payment_expires_at)
  WHERE status = 'awaiting_payment';

-- Every new order keeps its branch as it was, and an online order waiting for payment gets its deadline.
CREATE FUNCTION public.orders_snapshot_before_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.branch_id IS NOT NULL AND NEW.branch_snapshot IS NULL THEN
    SELECT jsonb_build_object('name_en', b.name_en, 'name_zh', b.name_zh,
                              'address_en', b.address_en, 'address_zh', b.address_zh)
      INTO NEW.branch_snapshot FROM public.branches b WHERE b.id = NEW.branch_id;
  END IF;
  IF NEW.status = 'awaiting_payment' AND NEW.mode IN ('pickup', 'delivery') THEN
    NEW.payment_expires_at := COALESCE(NEW.created_at, now()) + make_interval(mins =>
      COALESCE((SELECT unpaid_online_expiry_minutes FROM public.cafe_settings LIMIT 1), 30));
  ELSE
    NEW.payment_expires_at := NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_snapshot BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.orders_snapshot_before_insert();

-- Cancels the caller's unpaid online orders whose time to pay has run out. Dine-in is never touched.
CREATE FUNCTION public.expire_unpaid_orders(p_user_id uuid, p_guest_token uuid) RETURNS integer
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE v_count integer;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
  UPDATE public.orders SET
      status = 'cancelled', cancelled_at = now(), payment_status = 'void',
      cancel_reason = 'payment_expired',
      points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE status = 'awaiting_payment' AND mode IN ('pickup', 'delivery')
      AND payment_status <> 'paid'
      AND payment_expires_at IS NOT NULL AND payment_expires_at <= now()
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION public.pay_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_branch public.branches;
  v_hash bigint;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'delivery'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.payment_status = 'paid' THEN RETURN 'already_paid'; END IF;
  -- The order is locked here, so it is either paid or expired, never both.
  IF v_order.status = 'cancelled' AND v_order.cancel_reason = 'payment_expired' THEN RETURN 'expired'; END IF;
  IF v_order.status = 'awaiting_payment' AND v_order.payment_expires_at IS NOT NULL
     AND v_order.payment_expires_at <= now() THEN
    UPDATE public.orders SET status = 'cancelled', cancelled_at = now(), payment_status = 'void',
        cancel_reason = 'payment_expired',
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
      WHERE id = v_order.id;
    RETURN 'expired';
  END IF;
  IF v_order.status <> 'awaiting_payment' OR p_method IS NULL
     OR p_method NOT IN ('tng', 'duitnow', 'fpx', 'card') THEN
    RETURN 'not_payable';
  END IF;

  IF NOT COALESCE(p_succeed, false) THEN
    INSERT INTO public.order_payments (order_id, method, outcome, amount)
      VALUES (v_order.id, p_method, 'failed', v_order.total);
    RETURN 'payment_failed';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_order.branch_id;
  IF NOT FOUND OR NOT public.branch_open_for_asap(v_branch) THEN RETURN 'branch_closed'; END IF;

  IF v_order.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_at = now()
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL
        AND voided_at IS NULL AND (expires_at IS NULL OR expires_at > now());
    IF NOT FOUND THEN RETURN 'coupon_not_usable'; END IF;
  END IF;

  v_hash := abs(hashtextextended(v_order.id::text, 0));
  UPDATE public.orders SET
      status = 'confirmed', payment_status = 'paid', payment_method = p_method, paid_at = now(),
      eta_from = now() + make_interval(mins => COALESCE(eta_min_minutes, 30)),
      eta_to = now() + make_interval(mins => COALESCE(eta_max_minutes, 40)),
      delivery_simulated = true,
      rider_name = (ARRAY['Amir', 'Mei Ling', 'Kumar', 'Farah', 'Jun Hao'])[1 + (v_hash % 5)::integer],
      rider_plate = (ARRAY['VDM', 'WXQ', 'BRT', 'VFK', 'WYC'])[1 + ((v_hash / 5) % 5)::integer]
                    || ' ' || lpad(((v_hash / 25) % 9000 + 1000)::text, 4, '0')
    WHERE id = v_order.id;
  INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
    VALUES (v_order.id, p_method, 'paid', v_order.total,
            'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)));
  RETURN 'paid';
END $function$;

CREATE OR REPLACE FUNCTION public.pay_pickup_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_branch public.branches;
  v_collect timestamptz;
  v_date date;
  v_no integer;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'pickup'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.payment_status = 'paid' THEN RETURN 'already_paid'; END IF;
  -- The order is locked here, so it is either paid or expired, never both.
  IF v_order.status = 'cancelled' AND v_order.cancel_reason = 'payment_expired' THEN RETURN 'expired'; END IF;
  IF v_order.status = 'awaiting_payment' AND v_order.payment_expires_at IS NOT NULL
     AND v_order.payment_expires_at <= now() THEN
    UPDATE public.orders SET status = 'cancelled', cancelled_at = now(), payment_status = 'void',
        cancel_reason = 'payment_expired',
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
      WHERE id = v_order.id;
    RETURN 'expired';
  END IF;
  IF v_order.status <> 'awaiting_payment' OR p_method IS NULL
     OR p_method NOT IN ('tng', 'duitnow', 'fpx', 'card') THEN
    RETURN 'not_payable';
  END IF;

  IF NOT COALESCE(p_succeed, false) THEN
    INSERT INTO public.order_payments (order_id, method, outcome, amount)
      VALUES (v_order.id, p_method, 'failed', v_order.total);
    RETURN 'payment_failed';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_order.branch_id AND active;
  IF NOT FOUND THEN RETURN 'branch_closed'; END IF;
  BEGIN
    v_collect := public.pickup_collect_time(v_branch, v_order.pickup_when, v_order.collect_at);
  EXCEPTION WHEN raise_exception THEN
    RETURN SQLERRM;
  END;

  IF v_order.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_at = now()
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL
        AND voided_at IS NULL AND (expires_at IS NULL OR expires_at > now());
    IF NOT FOUND THEN RETURN 'coupon_not_usable'; END IF;
  END IF;

  v_date := (v_collect AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  INSERT INTO public.pickup_counters (branch_id, pickup_date, last_no) VALUES (v_branch.id, v_date, 1)
    ON CONFLICT (branch_id, pickup_date) DO UPDATE SET last_no = public.pickup_counters.last_no + 1
    RETURNING last_no INTO v_no;

  UPDATE public.orders SET
      status = CASE WHEN pickup_when = 'scheduled' THEN 'scheduled' ELSE 'confirmed' END,
      payment_status = 'paid', payment_method = p_method, paid_at = now(),
      collect_at = v_collect, pickup_date = v_date,
      pickup_no = 'P' || lpad(v_no::text, GREATEST(3, length(v_no::text)), '0')
    WHERE id = v_order.id;
  INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
    VALUES (v_order.id, p_method, 'paid', v_order.total,
            'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)));
  RETURN 'paid';
END $function$;

-- Cancelling now also keeps the customer's optional reason. The refund, coupon and points rules are unchanged.
DROP FUNCTION public.cancel_pickup_order(uuid, uuid, uuid);
DROP FUNCTION public.cancel_delivery_order(uuid, uuid, uuid);

CREATE FUNCTION public.cancel_pickup_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_paid boolean;
  v_reason text := CASE WHEN p_reason IN ('changed_mind', 'wrong_items', 'long_wait', 'by_mistake', 'other')
                        THEN p_reason END;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'pickup'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.status = 'cancelled' THEN RETURN 'already_cancelled'; END IF;
  IF v_order.status NOT IN ('awaiting_payment', 'scheduled', 'confirmed') THEN RETURN 'too_late'; END IF;

  v_paid := v_order.payment_status = 'paid';
  IF v_paid THEN
    IF v_order.coupon_id IS NOT NULL THEN
      UPDATE public.coupons SET used_at = NULL WHERE id = v_order.coupon_id;
    END IF;
    INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
      VALUES (v_order.id, COALESCE(v_order.payment_method, 'card'), 'refunded', v_order.total,
              'DEMO-REFUND-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)));
  END IF;
  UPDATE public.orders SET
      status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason,
      payment_status = CASE WHEN v_paid THEN 'refunded' ELSE 'void' END,
      refunded_at = CASE WHEN v_paid THEN now() END,
      points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE id = v_order.id;
  RETURN 'cancelled';
END $function$;

CREATE FUNCTION public.cancel_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_paid boolean;
  v_reason text := CASE WHEN p_reason IN ('changed_mind', 'wrong_items', 'long_wait', 'by_mistake', 'other')
                        THEN p_reason END;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'delivery'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.status = 'cancelled' THEN RETURN 'already_cancelled'; END IF;
  IF v_order.status NOT IN ('awaiting_payment', 'confirmed') THEN RETURN 'too_late'; END IF;

  v_paid := v_order.payment_status = 'paid';
  IF v_paid THEN
    IF v_order.coupon_id IS NOT NULL THEN
      UPDATE public.coupons SET used_at = NULL WHERE id = v_order.coupon_id;
    END IF;
    INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
      VALUES (v_order.id, COALESCE(v_order.payment_method, 'card'), 'refunded', v_order.total,
              'DEMO-REFUND-' || upper(substr(md5(gen_random_uuid()::text), 1, 8)));
  END IF;
  UPDATE public.orders SET
      status = 'cancelled', cancelled_at = now(), cancel_reason = v_reason,
      payment_status = CASE WHEN v_paid THEN 'refunded' ELSE 'void' END,
      refunded_at = CASE WHEN v_paid THEN now() END,
      points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE id = v_order.id;
  RETURN 'cancelled';
END $function$;

-- One rating per completed pick-up or delivery order.
CREATE OR REPLACE FUNCTION public.review_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_rating_order integer, p_rating_delivery integer, p_comment text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_comment text := nullif(trim(COALESCE(p_comment, '')), '');
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.reviewed_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF v_order.mode NOT IN ('pickup', 'delivery') OR v_order.status <> 'done'
     OR p_rating_order IS NULL OR p_rating_order NOT BETWEEN 1 AND 5
     OR p_rating_delivery IS NULL OR p_rating_delivery NOT BETWEEN 1 AND 5
     OR length(COALESCE(v_comment, '')) > 500 THEN
    RETURN 'not_allowed';
  END IF;
  UPDATE public.orders SET rating_order = p_rating_order, rating_delivery = p_rating_delivery,
      review_comment = v_comment, reviewed_at = now()
    WHERE id = v_order.id;
  RETURN 'saved';
END $function$;

-- One rating per personal dining visit, once it has been paid at the counter.
CREATE FUNCTION public.review_dining_session(p_session_id uuid, p_user_id uuid, p_guest_token uuid, p_rating_food integer, p_rating_experience integer, p_comment text)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_session public.dining_sessions;
  v_comment text := nullif(trim(COALESCE(p_comment, '')), '');
BEGIN
  SELECT * INTO v_session FROM public.dining_sessions
    WHERE id = p_session_id
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_session.reviewed_at IS NOT NULL THEN RETURN 'already'; END IF;
  IF v_session.payment_status <> 'paid'
     OR EXISTS (SELECT 1 FROM public.orders o WHERE o.dining_session_id = v_session.id
                AND o.status NOT IN ('done', 'cancelled'))
     OR p_rating_food IS NULL OR p_rating_food NOT BETWEEN 1 AND 5
     OR p_rating_experience IS NULL OR p_rating_experience NOT BETWEEN 1 AND 5
     OR length(COALESCE(v_comment, '')) > 500 THEN
    RETURN 'not_allowed';
  END IF;
  UPDATE public.dining_sessions SET rating_food = p_rating_food, rating_experience = p_rating_experience,
      review_comment = v_comment, reviewed_at = now()
    WHERE id = v_session.id;
  RETURN 'saved';
END $function$;

-- One customer's history, a personal dining visit counted as one entry before paging.
CREATE FUNCTION public.order_history(p_user_id uuid, p_guest_token uuid, p_tab text, p_mode text,
    p_since timestamptz, p_query text, p_dish_ids text[], p_offset integer, p_limit integer)
 RETURNS TABLE(group_key text, sort_at timestamptz, session jsonb, orders jsonb)
 LANGUAGE sql STABLE
 SET search_path TO 'public'
AS $function$
  WITH mine AS (
    SELECT o.*,
      (COALESCE(p_query, '') = ''
        OR o.order_no ILIKE '%' || p_query || '%'
        OR o.pickup_no ILIKE '%' || p_query || '%'
        OR o.table_no ILIKE '%' || p_query || '%'
        OR o.branch_snapshot ->> 'name_en' ILIKE '%' || p_query || '%'
        OR o.branch_snapshot ->> 'name_zh' ILIKE '%' || p_query || '%'
        OR EXISTS (SELECT 1 FROM jsonb_array_elements(o.lines) l
                   WHERE l ->> 'dishId' = ANY (COALESCE(p_dish_ids, '{}'))
                      OR l -> 'name' ->> 'en' ILIKE '%' || p_query || '%'
                      OR l -> 'name' ->> 'zh' ILIKE '%' || p_query || '%')) AS hit
    FROM public.orders o
    WHERE (p_user_id IS NOT NULL AND o.user_id = p_user_id)
       OR (p_user_id IS NULL AND p_guest_token IS NOT NULL AND o.user_id IS NULL
           AND o.guest_token = p_guest_token)
  ), grouped AS (
    SELECT COALESCE(m.dining_session_id::text, m.id::text) AS gk,
      max(m.created_at) AS sort_at,
      bool_or(m.status NOT IN ('done', 'cancelled', 'delivery_failed')) AS any_open,
      bool_and(m.status IN ('cancelled', 'delivery_failed')) AS all_cancelled,
      min(m.mode) AS mode,
      min(m.dining_session_id::text)::uuid AS sid,
      bool_or(m.hit) AS hit,
      jsonb_agg(to_jsonb(m) - 'guest_token' - 'hit' ORDER BY m.created_at, m.id) AS orders
    FROM mine m GROUP BY 1
  ), tabbed AS (
    SELECT g.*, s.id AS session_id, s.table_code, s.payment_status, s.paid_at, s.created_at AS session_at,
      s.access_expires_at, s.rating_food, s.rating_experience, s.review_comment AS session_comment,
      s.reviewed_at AS session_reviewed_at,
      CASE WHEN g.all_cancelled THEN 'cancelled'
           WHEN g.any_open OR (s.id IS NOT NULL AND s.payment_status <> 'paid') THEN 'ongoing'
           ELSE 'completed' END AS tab
    FROM grouped g LEFT JOIN public.dining_sessions s ON s.id = g.sid
  )
  SELECT t.gk, t.sort_at,
    CASE WHEN t.session_id IS NULL THEN NULL ELSE jsonb_build_object(
      'id', t.session_id, 'table_code', t.table_code, 'payment_status', t.payment_status,
      'paid_at', t.paid_at, 'created_at', t.session_at, 'access_expires_at', t.access_expires_at,
      'rating_food', t.rating_food, 'rating_experience', t.rating_experience,
      'review_comment', t.session_comment, 'reviewed_at', t.session_reviewed_at) END,
    t.orders
  FROM tabbed t
  WHERE t.tab = p_tab AND t.hit
    AND (COALESCE(p_mode, 'all') = 'all' OR t.mode = p_mode)
    AND (p_since IS NULL OR t.sort_at >= p_since)
  ORDER BY t.sort_at DESC, t.gk
  OFFSET GREATEST(COALESCE(p_offset, 0), 0) LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 51)
$function$;

REVOKE EXECUTE ON FUNCTION public.orders_snapshot_before_insert() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.expire_unpaid_orders(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_pickup_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_delivery_order(uuid, uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.review_dining_session(uuid, uuid, uuid, integer, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.order_history(uuid, uuid, text, text, timestamptz, text, text[], integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.expire_unpaid_orders(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_pickup_order(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_delivery_order(uuid, uuid, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_dining_session(uuid, uuid, uuid, integer, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.order_history(uuid, uuid, text, text, timestamptz, text, text[], integer, integer) TO service_role;