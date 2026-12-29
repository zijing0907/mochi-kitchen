-- Money: every amount in this database is whole Malaysian Ringgit (RM). The numbers were never
-- converted or rescaled: 12 always meant, and still means, RM 12.00.
COMMENT ON COLUMN public.orders.subtotal IS 'Whole Malaysian Ringgit (RM)';
COMMENT ON COLUMN public.orders.discount IS 'Whole Malaysian Ringgit (RM)';
COMMENT ON COLUMN public.orders.total IS 'Whole Malaysian Ringgit (RM)';
COMMENT ON COLUMN public.coupons.amount_off IS 'Whole Malaysian Ringgit (RM)';
COMMENT ON COLUMN public.coupons.min_spend IS 'Whole Malaysian Ringgit (RM)';

-- Pickup branches. Opening hours are Malaysia local time (Asia/Kuala_Lumpur) and never cross midnight.
-- slot_capacity is reserved for a later limit on orders per pickup slot; NULL means no limit.
CREATE TABLE public.branches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name_en text NOT NULL,
  name_zh text NOT NULL,
  address_en text NOT NULL,
  address_zh text NOT NULL,
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  opens_at time NOT NULL,
  closes_at time NOT NULL,
  prep_minutes integer NOT NULL,
  slot_capacity integer,
  fictional boolean NOT NULL DEFAULT true,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT branches_code_check CHECK (code ~ '^[a-z0-9-]{2,24}$'),
  CONSTRAINT branches_hours_check CHECK (opens_at < closes_at),
  CONSTRAINT branches_prep_check CHECK (prep_minutes BETWEEN 5 AND 120),
  CONSTRAINT branches_capacity_check CHECK (slot_capacity IS NULL OR slot_capacity > 0)
);
GRANT SELECT ON public.branches TO anon, authenticated;
GRANT ALL ON public.branches TO service_role;
ALTER TABLE public.branches ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read branches" ON public.branches
  FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.branches
  (code, name_en, name_zh, address_en, address_zh, lat, lng, opens_at, closes_at, prep_minutes, sort_order)
VALUES
  ('bangsar', 'Mochi''s Bangsar', '麻薯 · 孟沙店',
   'Lot 8, Jalan Telawi 3, Bangsar Baru, 59100 Kuala Lumpur', '吉隆坡孟沙 Jalan Telawi 3，8 号（邮编 59100）',
   3.1310, 101.6713, '08:00', '21:00', 15, 1),
  ('mont-kiara', 'Mochi''s Mont Kiara', '麻薯 · 满家乐店',
   'G-12, Kiara Walk, Jalan Kiara, Mont Kiara, 50480 Kuala Lumpur', '吉隆坡满家乐 Jalan Kiara，Kiara Walk G-12（邮编 50480）',
   3.1711, 101.6520, '09:00', '22:00', 15, 2),
  ('bukit-bintang', 'Mochi''s Bukit Bintang', '麻薯 · 武吉免登店',
   'Lot 23, Jalan Bukit Bintang, 55100 Kuala Lumpur', '吉隆坡武吉免登路 23 号（邮编 55100）',
   3.1466, 101.7110, '10:00', '22:00', 20, 3),
  ('ttdi', 'Mochi''s TTDI', '麻薯 · TTDI 店',
   '17, Jalan Tun Mohd Fuad 2, Taman Tun Dr Ismail, 60000 Kuala Lumpur', '吉隆坡敦依斯迈花园 Jalan Tun Mohd Fuad 2，17 号（邮编 60000）',
   3.1390, 101.6297, '08:00', '20:00', 10, 4),
  ('klcc', 'Mochi''s KLCC', '麻薯 · KLCC 店',
   'Kiosk C-05, Concourse Level, Jalan Ampang, 50088 Kuala Lumpur', '吉隆坡安邦路 Concourse 层 C-05 柜位（邮编 50088）',
   3.1579, 101.7120, '10:00', '22:00', 20, 5);

-- Only the exceptions are stored: a row with available = false means the branch does not sell that dish.
CREATE TABLE public.branch_menu_overrides (
  branch_id uuid NOT NULL REFERENCES public.branches(id) ON DELETE CASCADE,
  dish_id text NOT NULL,
  available boolean NOT NULL DEFAULT false,
  PRIMARY KEY (branch_id, dish_id)
);
GRANT SELECT ON public.branch_menu_overrides TO anon, authenticated;
GRANT ALL ON public.branch_menu_overrides TO service_role;
ALTER TABLE public.branch_menu_overrides ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read branch menu overrides" ON public.branch_menu_overrides
  FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.branch_menu_overrides (branch_id, dish_id)
  SELECT b.id, x.dish_id FROM public.branches b
  JOIN (VALUES ('bangsar', 'onigiri'), ('ttdi', 'basque'), ('ttdi', 'macchiato'), ('klcc', 'curry'))
    AS x(code, dish_id) ON x.code = b.code;

-- The last pickup number given out per branch and collection date (Malaysia local date).
CREATE TABLE public.pickup_counters (
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  pickup_date date NOT NULL,
  last_no integer NOT NULL,
  PRIMARY KEY (branch_id, pickup_date)
);
GRANT ALL ON public.pickup_counters TO service_role;
ALTER TABLE public.pickup_counters ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.profiles ADD COLUMN phone text;

ALTER TABLE public.orders
  ADD COLUMN branch_id uuid REFERENCES public.branches(id),
  ADD COLUMN collect_at timestamptz,
  ADD COLUMN pickup_date date,
  ADD COLUMN pickup_no text,
  ADD COLUMN customer_name text,
  ADD COLUMN customer_phone text,
  ADD COLUMN remarks text,
  ADD COLUMN payment_status text NOT NULL DEFAULT 'offline',
  ADD COLUMN payment_method text,
  ADD COLUMN paid_at timestamptz,
  ADD COLUMN refunded_at timestamptz,
  ADD COLUMN cancelled_at timestamptz,
  ADD COLUMN ready_at timestamptz,
  ADD COLUMN completed_at timestamptz;
COMMENT ON COLUMN public.orders.payment_status IS
  'offline = not paid through the app (dine-in pay at counter, older orders); pending, paid, refunded, void = online payment';
COMMENT ON COLUMN public.orders.pickup_no IS
  'Collection number shown to the customer, unique per branch and pickup_date; not the order id';

ALTER TABLE public.orders DROP CONSTRAINT orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK (status IN
  ('awaiting_payment', 'scheduled', 'confirmed', 'preparing', 'ready', 'done', 'cancelled'));
ALTER TABLE public.orders DROP CONSTRAINT orders_points_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_points_status_check CHECK (points_status IN
  ('awarded', 'pending', 'cancelled'));
ALTER TABLE public.orders
  ADD CONSTRAINT orders_payment_status_check CHECK (payment_status IN
    ('offline', 'pending', 'paid', 'refunded', 'void')),
  ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IS NULL OR payment_method IN
    ('tng', 'duitnow', 'fpx', 'card')),
  ADD CONSTRAINT orders_pickup_no_check CHECK (pickup_no IS NULL OR
    (branch_id IS NOT NULL AND pickup_date IS NOT NULL));
CREATE INDEX orders_branch_id_idx ON public.orders (branch_id, pickup_date);
CREATE UNIQUE INDEX orders_pickup_no_key ON public.orders (branch_id, pickup_date, pickup_no)
  WHERE pickup_no IS NOT NULL;

-- Every payment attempt and refund for an order. demo marks simulated transactions; a real gateway
-- later writes the same rows with demo = false.
CREATE TABLE public.order_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  method text NOT NULL,
  outcome text NOT NULL,
  amount integer NOT NULL,
  reference text,
  demo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT order_payments_outcome_check CHECK (outcome IN ('paid', 'failed', 'refunded'))
);
CREATE INDEX order_payments_order_id_idx ON public.order_payments (order_id, created_at);
GRANT ALL ON public.order_payments TO service_role;
ALTER TABLE public.order_payments ENABLE ROW LEVEL SECURITY;

-- When a pickup order can be collected. ASAP: the branch must be open now and the order ready
-- before it closes. Scheduled: today or tomorrow (Malaysia time), on a quarter hour, inside opening
-- hours and not sooner than the preparation time (5 minutes of grace for the time spent checking out).
CREATE FUNCTION public.pickup_collect_time(p_branch public.branches, p_when text, p_collect_at timestamptz)
RETURNS timestamptz LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_now timestamp := now() AT TIME ZONE 'Asia/Kuala_Lumpur';
  v_prep interval := make_interval(mins => p_branch.prep_minutes);
  v_local timestamp;
BEGIN
  IF p_when = 'asap' THEN
    IF v_now::time < p_branch.opens_at OR (v_now + v_prep)::date <> v_now::date
       OR (v_now + v_prep)::time > p_branch.closes_at THEN
      RAISE EXCEPTION 'branch_closed';
    END IF;
    RETURN now() + v_prep;
  END IF;
  IF p_when IS DISTINCT FROM 'scheduled' OR p_collect_at IS NULL THEN
    RAISE EXCEPTION 'slot_not_available';
  END IF;
  v_local := p_collect_at AT TIME ZONE 'Asia/Kuala_Lumpur';
  IF v_local::date NOT IN (v_now::date, v_now::date + 1)
     OR date_trunc('minute', v_local) <> v_local
     OR extract(minute FROM v_local)::integer % 15 <> 0
     OR v_local < v_local::date + p_branch.opens_at + v_prep
     OR v_local::time > p_branch.closes_at
     OR p_collect_at < now() + v_prep - interval '5 minutes' THEN
    RAISE EXCEPTION 'slot_not_available';
  END IF;
  RETURN p_collect_at;
END $$;

-- Pickup orders no longer go through place_order: they need a branch, a time and online payment.
CREATE OR REPLACE FUNCTION public.place_order(p_user_id uuid, p_guest_token uuid, p_table_no text, p_mode text, p_pickup_when text, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid)
 RETURNS orders
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_discount integer := 0;
  v_total integer;
  v_order public.orders;
  v_table public.cafe_tables;
  v_session public.dining_sessions;
  v_minutes integer;
  v_dinein boolean := p_mode = 'dinein';
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF p_mode IS NULL OR p_mode NOT IN ('delivery', 'dinein') THEN RAISE EXCEPTION 'mode_not_available'; END IF;

  -- The same request arriving twice (double tap, retry) waits here, then gets the first order back.
  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF (p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
       OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

  IF v_dinein THEN
    SELECT * INTO v_table FROM public.cafe_tables
      WHERE code = upper(trim(COALESCE(p_table_no, ''))) AND active;
    IF NOT FOUND THEN RAISE EXCEPTION 'table_not_available'; END IF;
    SELECT dining_access_minutes INTO v_minutes FROM public.cafe_settings;
    v_minutes := COALESCE(v_minutes, 180);
    PERFORM pg_advisory_xact_lock(hashtextextended(
      'dine:' || COALESCE(p_user_id::text, p_guest_token::text) || ':' || v_table.id::text, 0));
    SELECT * INTO v_session FROM public.dining_sessions
      WHERE table_id = v_table.id AND status = 'open' AND access_expires_at > now()
        AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
          OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
      ORDER BY created_at DESC LIMIT 1
      FOR UPDATE;
    IF NOT FOUND THEN
      INSERT INTO public.dining_sessions (table_id, table_code, user_id, guest_token, access_expires_at)
      VALUES (
        v_table.id, v_table.code, p_user_id,
        CASE WHEN p_user_id IS NULL THEN p_guest_token END,
        now() + make_interval(mins => v_minutes)
      )
      RETURNING * INTO v_session;
    END IF;
    IF p_coupon_id IS NOT NULL AND v_session.coupon_id IS NOT NULL THEN
      RAISE EXCEPTION 'session_coupon_used';
    END IF;
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT amount_off INTO v_discount FROM public.coupons
      WHERE id = p_coupon_id AND user_id = p_user_id AND used_at IS NULL AND min_spend <= p_subtotal
      FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    UPDATE public.coupons SET used_at = now() WHERE id = p_coupon_id;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);

  IF v_dinein THEN
    UPDATE public.dining_sessions
      SET access_expires_at = now() + make_interval(mins => v_minutes),
          coupon_id = COALESCE(coupon_id, p_coupon_id)
      WHERE id = v_session.id;
  END IF;

  INSERT INTO public.orders (
    user_id, guest_token, table_no, order_no, mode, pickup_when, lines, subtotal, discount, total,
    points_earned, points_status, coupon_id, dining_session_id, request_id
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    CASE WHEN v_dinein THEN v_table.code END,
    to_char(now(), 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    p_mode, p_pickup_when, p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE v_total END,
    CASE WHEN v_dinein AND p_user_id IS NOT NULL THEN 'pending' ELSE 'awarded' END,
    p_coupon_id,
    CASE WHEN v_dinein THEN v_session.id END,
    p_request_id
  )
  RETURNING * INTO v_order;

  -- Delivery points are given now; dine-in points wait for confirm_dining_payment.
  IF p_user_id IS NOT NULL AND NOT v_dinein THEN
    UPDATE public.profiles SET points = points + v_total WHERE id = p_user_id;
    IF NOT FOUND THEN
      -- A member whose welcome step has not run yet: it will still add the welcome coupons later.
      INSERT INTO public.profiles (id, points, created_at) VALUES (p_user_id, v_total, 'epoch')
      ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
    END IF;
  END IF;
  RETURN v_order;
END $function$;

-- Creates a pickup order that waits for payment. Nothing is spent yet: the coupon is only checked
-- (it is used when payment succeeds) and points are only an estimate. Only the app's server may call it.
-- The same p_request_id returns the first order. A customer has one unpaid pickup order at a time:
-- an older unpaid one is cancelled.
CREATE FUNCTION public.place_pickup_order(
  p_user_id uuid, p_guest_token uuid, p_branch_id uuid, p_when text, p_collect_at timestamptz,
  p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid,
  p_name text, p_phone text, p_remarks text
) RETURNS public.orders
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_branch public.branches;
  v_order public.orders;
  v_discount integer := 0;
  v_total integer;
  v_collect timestamptz;
  v_name text := trim(COALESCE(p_name, ''));
  v_remarks text := nullif(trim(COALESCE(p_remarks, '')), '');
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 60 OR p_phone IS NULL OR p_phone !~ '^\+601[0-9]{8,9}$'
     OR length(COALESCE(v_remarks, '')) > 200 THEN
    RAISE EXCEPTION 'contact_required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_order.status <> 'cancelled' AND v_order.mode = 'pickup'
       AND ((p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
         OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token)) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'branch_not_available'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = v_branch.id AND NOT o.available
  ) THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;
  v_collect := public.pickup_collect_time(v_branch, p_when, p_collect_at);

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT amount_off INTO v_discount FROM public.coupons
      WHERE id = p_coupon_id AND user_id = p_user_id AND used_at IS NULL AND min_spend <= p_subtotal;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);

  UPDATE public.orders
    SET status = 'cancelled', payment_status = 'void', cancelled_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE mode = 'pickup' AND status = 'awaiting_payment'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET phone = p_phone WHERE id = p_user_id AND phone IS DISTINCT FROM p_phone;
  END IF;

  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, total,
    points_earned, points_status, coupon_id, request_id, status, payment_status,
    branch_id, collect_at, customer_name, customer_phone, remarks
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'pickup', p_when, p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE v_total END,
    CASE WHEN p_user_id IS NULL OR v_total = 0 THEN 'awarded' ELSE 'pending' END,
    p_coupon_id, p_request_id, 'awaiting_payment', 'pending',
    v_branch.id, v_collect, v_name, p_phone, v_remarks
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $$;

-- Pays (or fails to pay) a pickup order that is waiting for payment. p_succeed is the simulated
-- gateway answer. Paying twice changes nothing. On success, in one step: the coupon is used, the
-- pickup number for that branch and collection date is given, and the order is confirmed or scheduled.
-- Returns: paid, already_paid, payment_failed, coupon_not_usable, slot_not_available, branch_closed,
-- not_payable, not_found.
CREATE FUNCTION public.pay_pickup_order(
  p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean
) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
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
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL;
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
END $$;

-- The customer cancels their own pickup order, only before preparing starts. A paid order is
-- refunded (simulated), its coupon comes back and its pending points are dropped. Cancelling twice
-- changes nothing. Returns: cancelled, already_cancelled, too_late, not_found.
CREATE FUNCTION public.cancel_pickup_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid)
RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_order public.orders;
  v_paid boolean;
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
      status = 'cancelled', cancelled_at = now(),
      payment_status = CASE WHEN v_paid THEN 'refunded' ELSE 'void' END,
      refunded_at = CASE WHEN v_paid THEN now() END,
      points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE id = v_order.id;
  RETURN 'cancelled';
END $$;

REVOKE EXECUTE ON FUNCTION public.pickup_collect_time(public.branches, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.place_pickup_order(uuid, uuid, uuid, text, timestamptz, jsonb, integer, uuid, uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pay_pickup_order(uuid, uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_pickup_order(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pickup_collect_time(public.branches, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.place_pickup_order(uuid, uuid, uuid, text, timestamptz, jsonb, integer, uuid, uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pay_pickup_order(uuid, uuid, uuid, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_pickup_order(uuid, uuid, uuid) TO service_role;

-- Rules for every status change, whoever makes it: a completed or cancelled order stays as it is,
-- an unpaid order cannot move on, and a pickup order's pending points become spendable exactly
-- once, when it is completed (collected). Dine-in points are released by confirm_dining_payment only.
CREATE FUNCTION public.orders_status_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.status IN ('done', 'cancelled') THEN RAISE EXCEPTION 'order_closed'; END IF;
  IF NEW.status = 'awaiting_payment' THEN RAISE EXCEPTION 'order_not_paid'; END IF;
  IF OLD.status = 'awaiting_payment' AND NEW.status <> 'cancelled' AND NEW.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid';
  END IF;
  IF NEW.status = 'ready' THEN NEW.ready_at := now(); END IF;
  IF NEW.status = 'done' THEN
    NEW.completed_at := now();
    IF NEW.mode = 'pickup' AND NEW.points_status = 'pending' AND NEW.user_id IS NOT NULL THEN
      INSERT INTO public.profiles (id, points, created_at) VALUES (NEW.user_id, NEW.points_earned, 'epoch')
      ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
      NEW.points_status := 'awarded';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.orders_status_rules() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER orders_status_rules BEFORE UPDATE OF status ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.orders_status_rules();