-- The café's real tables. A table that is switched off keeps its past orders but takes no new ones.
CREATE TABLE public.cafe_tables (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT cafe_tables_code_check CHECK (code ~ '^[A-Z0-9-]{1,8}$')
);
GRANT ALL ON public.cafe_tables TO service_role;
ALTER TABLE public.cafe_tables ENABLE ROW LEVEL SECURITY;
INSERT INTO public.cafe_tables (code)
  SELECT 'A' || lpad(n::text, 2, '0') FROM generate_series(1, 10) AS n;

-- One row of settings. dining_access_minutes: how long after their last order a customer can keep
-- adding to the same dining session.
CREATE TABLE public.cafe_settings (
  id boolean PRIMARY KEY DEFAULT true,
  dining_access_minutes integer NOT NULL DEFAULT 180,
  CONSTRAINT cafe_settings_single_row CHECK (id),
  CONSTRAINT cafe_settings_access_check CHECK (dining_access_minutes BETWEEN 15 AND 1440)
);
GRANT ALL ON public.cafe_settings TO service_role;
ALTER TABLE public.cafe_settings ENABLE ROW LEVEL SECURITY;
INSERT INTO public.cafe_settings DEFAULT VALUES;

-- A customer's own dining session at a table: their personal bill, paid at the counter.
-- This is NOT the consolidated table bill. A later staff-managed table bill can group several of
-- these rows (same table_id) without changing them.
-- access_expires_at only limits which session new orders join; passing it never pays, closes or
-- cancels anything.
CREATE TABLE public.dining_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  table_id uuid NOT NULL REFERENCES public.cafe_tables(id),
  table_code text NOT NULL,
  user_id uuid,
  guest_token uuid,
  status text NOT NULL DEFAULT 'open',
  payment_status text NOT NULL DEFAULT 'unpaid',
  paid_at timestamptz,
  coupon_id uuid REFERENCES public.coupons(id),
  access_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT dining_sessions_owner_check CHECK ((user_id IS NOT NULL) <> (guest_token IS NOT NULL)),
  CONSTRAINT dining_sessions_status_check CHECK (status IN ('open', 'closed')),
  CONSTRAINT dining_sessions_payment_check CHECK (payment_status IN ('unpaid', 'paid'))
);
CREATE INDEX dining_sessions_user_id_idx ON public.dining_sessions (user_id, created_at DESC);
CREATE INDEX dining_sessions_guest_token_idx ON public.dining_sessions (guest_token, created_at DESC);
CREATE INDEX dining_sessions_table_id_idx ON public.dining_sessions (table_id, created_at DESC);
CREATE INDEX dining_sessions_coupon_id_idx ON public.dining_sessions (coupon_id);
GRANT SELECT ON public.dining_sessions TO authenticated;
GRANT ALL ON public.dining_sessions TO service_role;
ALTER TABLE public.dining_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own dining sessions" ON public.dining_sessions
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

ALTER TABLE public.orders
  ADD COLUMN dining_session_id uuid REFERENCES public.dining_sessions(id),
  ADD COLUMN points_status text NOT NULL DEFAULT 'awarded',
  ADD COLUMN request_id uuid,
  ADD CONSTRAINT orders_mode_check CHECK (mode IN ('pickup', 'delivery', 'express', 'dinein')),
  ADD CONSTRAINT orders_points_status_check CHECK (points_status IN ('awarded', 'pending')),
  ADD CONSTRAINT orders_dinein_session_check CHECK ((mode = 'dinein') = (dining_session_id IS NOT NULL)),
  ADD CONSTRAINT orders_dinein_table_check CHECK (mode <> 'dinein' OR table_no IS NOT NULL);
CREATE INDEX orders_dining_session_id_idx ON public.orders (dining_session_id);
CREATE UNIQUE INDEX orders_request_id_key ON public.orders (request_id) WHERE request_id IS NOT NULL;

-- Places an order in one step; only the app's server may call it, after pricing the cart itself.
-- New orders are pickup, delivery or dine-in (express stays valid for old orders only).
-- p_request_id makes a repeated call return the first order instead of placing a second one.
-- Dine-in: the table must exist and be active; the order joins the customer's own open session at
-- that table, or starts one. One coupon per session. Member points stay pending until payment.
DROP FUNCTION public.place_order(uuid, uuid, text, text, text, jsonb, integer, uuid);
CREATE FUNCTION public.place_order(
  p_user_id uuid, p_guest_token uuid, p_table_no text, p_mode text, p_pickup_when text,
  p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid
) RETURNS public.orders
LANGUAGE plpgsql SET search_path = public AS $$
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
  IF p_mode IS NULL OR p_mode NOT IN ('pickup', 'delivery', 'dinein') THEN RAISE EXCEPTION 'mode_not_available'; END IF;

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

  -- Pickup and delivery points are given now; dine-in points wait for confirm_dining_payment.
  IF p_user_id IS NOT NULL AND NOT v_dinein THEN
    UPDATE public.profiles SET points = points + v_total WHERE id = p_user_id;
    IF NOT FOUND THEN
      -- A member whose welcome step has not run yet: it will still add the welcome coupons later.
      INSERT INTO public.profiles (id, points, created_at) VALUES (p_user_id, v_total, 'epoch')
      ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
    END IF;
  END IF;
  RETURN v_order;
END $$;
REVOKE EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, jsonb, integer, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, jsonb, integer, uuid, uuid) TO service_role;

-- Payment taken at the counter for one personal bill: marks it paid and closed, and only now gives
-- the member the points its orders were holding. Safe to call twice (the second call does nothing).
-- For the app's server only; the staff screen that calls it comes later.
CREATE FUNCTION public.confirm_dining_payment(p_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_user uuid;
  v_guest uuid;
  v_points integer;
BEGIN
  UPDATE public.dining_sessions
    SET payment_status = 'paid', paid_at = now(), status = 'closed'
    WHERE id = p_session_id AND payment_status = 'unpaid'
    RETURNING user_id, guest_token INTO v_user, v_guest;
  IF NOT FOUND THEN RETURN false; END IF;
  WITH released AS (
    UPDATE public.orders SET points_status = 'awarded'
      WHERE dining_session_id = p_session_id AND points_status = 'pending'
      RETURNING points_earned
  )
  SELECT COALESCE(sum(points_earned), 0)::integer INTO v_points FROM released;
  IF v_user IS NOT NULL AND v_points > 0 THEN
    INSERT INTO public.profiles (id, points, created_at) VALUES (v_user, v_points, 'epoch')
    ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
  END IF;
  BEGIN
    IF v_user IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || v_user::text, true);
    ELSIF v_guest IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', public.guest_orders_topic(v_guest), true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'confirm_dining_payment signal failed: %', SQLERRM;
  END;
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.confirm_dining_payment(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_dining_payment(uuid) TO service_role;