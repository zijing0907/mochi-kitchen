-- Delivery rules. Every amount is whole Malaysian Ringgit (RM). One row; the app's server changes it.
CREATE TABLE public.delivery_settings (
  id boolean PRIMARY KEY DEFAULT true,
  min_order integer NOT NULL DEFAULT 15,
  free_from integer DEFAULT 40,
  max_km numeric(5,2) NOT NULL DEFAULT 8,
  road_factor numeric(4,2) NOT NULL DEFAULT 1.3,
  minutes_per_km numeric(4,2) NOT NULL DEFAULT 3.5,
  buffer_minutes integer NOT NULL DEFAULT 5,
  eta_spread_minutes integer NOT NULL DEFAULT 10,
  CONSTRAINT delivery_settings_single_row CHECK (id),
  CONSTRAINT delivery_settings_amounts_check CHECK (min_order >= 0 AND (free_from IS NULL OR free_from >= 0)),
  CONSTRAINT delivery_settings_distance_check CHECK (max_km > 0 AND max_km <= 50),
  CONSTRAINT delivery_settings_time_check CHECK (road_factor >= 1 AND minutes_per_km > 0
    AND buffer_minutes BETWEEN 0 AND 60 AND eta_spread_minutes BETWEEN 0 AND 60)
);
COMMENT ON COLUMN public.delivery_settings.min_order IS 'Minimum product subtotal before coupons, whole RM';
COMMENT ON COLUMN public.delivery_settings.free_from IS 'Product subtotal before coupons from which delivery is free, whole RM; NULL = never free';
COMMENT ON COLUMN public.delivery_settings.max_km IS 'Straight-line distance from the branch beyond which delivery is not offered';
COMMENT ON COLUMN public.delivery_settings.road_factor IS 'Multiplies straight-line distance for the travel time estimate only, never for coverage or fees';
GRANT SELECT ON public.delivery_settings TO anon, authenticated;
GRANT ALL ON public.delivery_settings TO service_role;
ALTER TABLE public.delivery_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read delivery settings" ON public.delivery_settings
  FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.delivery_settings DEFAULT VALUES;

-- Fee by straight-line distance: the first row whose up_to_km covers the distance applies.
CREATE TABLE public.delivery_fee_tiers (
  up_to_km numeric(5,2) PRIMARY KEY,
  fee integer NOT NULL,
  CONSTRAINT delivery_fee_tiers_check CHECK (up_to_km > 0 AND fee >= 0)
);
GRANT SELECT ON public.delivery_fee_tiers TO anon, authenticated;
GRANT ALL ON public.delivery_fee_tiers TO service_role;
ALTER TABLE public.delivery_fee_tiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read delivery fee tiers" ON public.delivery_fee_tiers
  FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.delivery_fee_tiers (up_to_km, fee) VALUES (3, 3), (5, 5), (8, 8);

-- A member's saved delivery addresses. Guests' addresses stay in their browser and on their orders.
CREATE TABLE public.delivery_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  label text NOT NULL DEFAULT 'home',
  recipient_name text NOT NULL,
  phone text NOT NULL,
  line text NOT NULL,
  building text NOT NULL DEFAULT '',
  unit text NOT NULL DEFAULT '',
  postcode text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '',
  lat double precision NOT NULL,
  lng double precision NOT NULL,
  is_default boolean NOT NULL DEFAULT false,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT delivery_addresses_label_check CHECK (label IN ('home', 'work', 'other'))
);
CREATE INDEX delivery_addresses_user_idx ON public.delivery_addresses (user_id, created_at DESC);
CREATE UNIQUE INDEX delivery_addresses_default_key ON public.delivery_addresses (user_id) WHERE is_default;
GRANT SELECT ON public.delivery_addresses TO authenticated;
GRANT ALL ON public.delivery_addresses TO service_role;
ALTER TABLE public.delivery_addresses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own delivery addresses" ON public.delivery_addresses
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

ALTER TABLE public.orders
  ADD COLUMN delivery_fee integer NOT NULL DEFAULT 0,
  ADD COLUMN delivery_address jsonb,
  ADD COLUMN delivery_lat double precision,
  ADD COLUMN delivery_lng double precision,
  ADD COLUMN delivery_km numeric(6,2),
  ADD COLUMN delivery_pref text,
  ADD COLUMN prep_minutes integer,
  ADD COLUMN travel_minutes integer,
  ADD COLUMN eta_min_minutes integer,
  ADD COLUMN eta_max_minutes integer,
  ADD COLUMN eta_from timestamptz,
  ADD COLUMN eta_to timestamptz,
  ADD COLUMN delivery_simulated boolean NOT NULL DEFAULT false,
  ADD COLUMN rider_name text,
  ADD COLUMN rider_plate text,
  ADD COLUMN status_changed_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN rating_order smallint,
  ADD COLUMN rating_delivery smallint,
  ADD COLUMN review_comment text,
  ADD COLUMN reviewed_at timestamptz;
COMMENT ON COLUMN public.orders.delivery_fee IS 'Whole Malaysian Ringgit (RM); total = subtotal - discount + delivery_fee';
COMMENT ON COLUMN public.orders.delivery_km IS 'Straight-line distance from the branch, used for coverage and the fee';
COMMENT ON COLUMN public.orders.delivery_simulated IS 'True when progress and the rider are simulated (no real rider); only such orders accept the demo controls';
COMMENT ON COLUMN public.orders.status_changed_at IS 'When the current status began; simulated delivery progress is timed from it on the database clock';

ALTER TABLE public.orders DROP CONSTRAINT orders_status_check;
ALTER TABLE public.orders ADD CONSTRAINT orders_status_check CHECK (status IN
  ('awaiting_payment', 'scheduled', 'confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up',
   'on_the_way', 'arrived', 'done', 'cancelled', 'delivery_failed'));
ALTER TABLE public.orders
  ADD CONSTRAINT orders_delivery_fee_check CHECK (delivery_fee >= 0),
  ADD CONSTRAINT orders_delivery_pref_check CHECK (delivery_pref IS NULL OR delivery_pref IN
    ('hand', 'door', 'reception', 'call')),
  ADD CONSTRAINT orders_rating_check CHECK (
    (rating_order IS NULL OR rating_order BETWEEN 1 AND 5)
    AND (rating_delivery IS NULL OR rating_delivery BETWEEN 1 AND 5));

-- Straight-line distance between two points, in kilometres.
CREATE FUNCTION public.distance_km(p_lat1 double precision, p_lng1 double precision, p_lat2 double precision, p_lng2 double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT 6371 * 2 * pg_catalog.asin(pg_catalog.sqrt(
    pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lat2 - p_lat1) / 2), 2)
    + pg_catalog.cos(pg_catalog.radians(p_lat1)) * pg_catalog.cos(pg_catalog.radians(p_lat2))
      * pg_catalog.power(pg_catalog.sin(pg_catalog.radians(p_lng2 - p_lng1) / 2), 2)))
$$;

-- Whether a branch can take an order to make right now: switched on, open, and done before it closes (Malaysia time).
CREATE FUNCTION public.branch_open_for_asap(p_branch public.branches)
RETURNS boolean LANGUAGE plpgsql STABLE SET search_path = public AS $$
DECLARE
  v_now timestamp := now() AT TIME ZONE 'Asia/Kuala_Lumpur';
  v_ready timestamp := v_now + make_interval(mins => p_branch.prep_minutes);
BEGIN
  RETURN p_branch.active AND v_now::time >= p_branch.opens_at
    AND v_ready::date = v_now::date AND v_ready::time <= p_branch.closes_at;
END $$;

-- Dine-in only from now on: pick-up and delivery each have their own path with payment.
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
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF p_mode IS DISTINCT FROM 'dinein' THEN RAISE EXCEPTION 'mode_not_available'; END IF;

  -- The same request arriving twice (double tap, retry) waits here, then gets the first order back.
  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_order.mode = 'dinein'
       AND ((p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
         OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token)) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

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

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT amount_off INTO v_discount FROM public.coupons
      WHERE id = p_coupon_id AND user_id = p_user_id AND used_at IS NULL AND min_spend <= p_subtotal
      FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    UPDATE public.coupons SET used_at = now() WHERE id = p_coupon_id;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);

  UPDATE public.dining_sessions
    SET access_expires_at = now() + make_interval(mins => v_minutes),
        coupon_id = COALESCE(coupon_id, p_coupon_id)
    WHERE id = v_session.id;

  -- Dine-in points wait for confirm_dining_payment.
  INSERT INTO public.orders (
    user_id, guest_token, table_no, order_no, mode, pickup_when, lines, subtotal, discount, total,
    points_earned, points_status, coupon_id, dining_session_id, request_id
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    v_table.code,
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'dinein', 'asap', p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE v_total END,
    CASE WHEN p_user_id IS NOT NULL THEN 'pending' ELSE 'awarded' END,
    p_coupon_id, v_session.id, p_request_id
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

-- Creates a delivery order that waits for payment. The branch, distance, fee, free delivery, minimum
-- spend and total are all decided here from the map position and the priced lines; nothing the
-- browser says about them is used. Nothing is spent yet: the coupon is only checked and points are
-- only an estimate. The same p_request_id returns the first order. One unpaid delivery order per customer.
CREATE FUNCTION public.place_delivery_order(
  p_user_id uuid, p_guest_token uuid, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid,
  p_name text, p_phone text, p_address jsonb, p_lat double precision, p_lng double precision,
  p_pref text, p_remarks text
) RETURNS public.orders
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_set public.delivery_settings;
  v_branch public.branches;
  v_branch_id uuid;
  v_km double precision;
  v_fee integer;
  v_order public.orders;
  v_discount integer := 0;
  v_net integer;
  v_travel integer;
  v_eta integer;
  v_name text := trim(COALESCE(p_name, ''));
  v_remarks text := nullif(trim(COALESCE(p_remarks, '')), '');
  v_line text := trim(COALESCE(p_address ->> 'line', ''));
  v_building text := trim(COALESCE(p_address ->> 'building', ''));
  v_unit text := trim(COALESCE(p_address ->> 'unit', ''));
  v_postcode text := trim(COALESCE(p_address ->> 'postcode', ''));
  v_city text := trim(COALESCE(p_address ->> 'city', ''));
  v_state text := trim(COALESCE(p_address ->> 'state', ''));
  v_label text := COALESCE(p_address ->> 'label', 'other');
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 60 OR p_phone IS NULL OR p_phone !~ '^\+601[0-9]{8,9}$'
     OR length(COALESCE(v_remarks, '')) > 200 THEN
    RAISE EXCEPTION 'contact_required';
  END IF;
  IF length(v_line) NOT BETWEEN 3 AND 120 OR length(v_building) > 80 OR length(v_unit) > 40
     OR (v_postcode <> '' AND v_postcode !~ '^[0-9]{5}$') OR length(v_city) > 60 OR length(v_state) > 60
     OR v_label NOT IN ('home', 'work', 'other')
     OR p_pref IS NULL OR p_pref NOT IN ('hand', 'door', 'reception', 'call')
     OR p_lat IS NULL OR p_lng IS NULL THEN
    RAISE EXCEPTION 'address_required';
  END IF;
  IF p_lat NOT BETWEEN 0.8 AND 7.5 OR p_lng NOT BETWEEN 99 AND 105 THEN RAISE EXCEPTION 'out_of_range'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_order.status <> 'cancelled' AND v_order.mode = 'delivery'
       AND ((p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
         OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token)) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

  SELECT * INTO v_set FROM public.delivery_settings;
  IF NOT FOUND THEN RAISE EXCEPTION 'out_of_range'; END IF;

  -- The nearest branch that is within range and can make the order now; a closed one is passed over.
  SELECT b.id, public.distance_km(p_lat, p_lng, b.lat, b.lng) INTO v_branch_id, v_km
    FROM public.branches b
    WHERE b.active AND public.distance_km(p_lat, p_lng, b.lat, b.lng) <= v_set.max_km
      AND public.branch_open_for_asap(b)
    ORDER BY 2, b.sort_order, b.id LIMIT 1;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.branches b
               WHERE b.active AND public.distance_km(p_lat, p_lng, b.lat, b.lng) <= v_set.max_km) THEN
      RAISE EXCEPTION 'branch_closed';
    END IF;
    RAISE EXCEPTION 'out_of_range';
  END IF;
  SELECT * INTO v_branch FROM public.branches WHERE id = v_branch_id;

  SELECT fee INTO v_fee FROM public.delivery_fee_tiers WHERE up_to_km >= v_km ORDER BY up_to_km LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'out_of_range'; END IF;
  -- Minimum spend and free delivery look at the product subtotal before any coupon.
  IF p_subtotal < v_set.min_order THEN RAISE EXCEPTION 'below_minimum'; END IF;
  IF v_set.free_from IS NOT NULL AND p_subtotal >= v_set.free_from THEN v_fee := 0; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = v_branch.id AND NOT o.available
  ) THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT amount_off INTO v_discount FROM public.coupons
      WHERE id = p_coupon_id AND user_id = p_user_id AND used_at IS NULL AND min_spend <= p_subtotal;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
  END IF;
  v_net := GREATEST(p_subtotal - v_discount, 0);
  -- The road multiplier only stretches the travel time; coverage and the fee use the straight line.
  v_travel := GREATEST(ceil(v_km * v_set.road_factor * v_set.minutes_per_km)::integer, 1);
  v_eta := v_branch.prep_minutes + v_travel + v_set.buffer_minutes;

  UPDATE public.orders
    SET status = 'cancelled', payment_status = 'void', cancelled_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE mode = 'delivery' AND status = 'awaiting_payment'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET phone = p_phone WHERE id = p_user_id AND phone IS NULL;
  END IF;

  -- Points count the food after the coupon, never the delivery fee.
  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, delivery_fee, total,
    points_earned, points_status, coupon_id, request_id, status, payment_status,
    branch_id, customer_name, customer_phone, remarks,
    delivery_address, delivery_lat, delivery_lng, delivery_km, delivery_pref,
    prep_minutes, travel_minutes, eta_min_minutes, eta_max_minutes
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'delivery', 'asap', p_lines, p_subtotal, p_subtotal - v_net, v_fee, v_net + v_fee,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE v_net END,
    CASE WHEN p_user_id IS NULL OR v_net = 0 THEN 'awarded' ELSE 'pending' END,
    p_coupon_id, p_request_id, 'awaiting_payment', 'pending',
    v_branch.id, v_name, p_phone, v_remarks,
    jsonb_build_object('label', v_label, 'line', v_line, 'building', v_building, 'unit', v_unit,
                       'postcode', v_postcode, 'city', v_city, 'state', v_state),
    p_lat, p_lng, round(v_km::numeric, 2), p_pref,
    v_branch.prep_minutes, v_travel, v_eta, v_eta + v_set.eta_spread_minutes
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $$;

-- Pays (or fails to pay) a delivery order that is waiting for payment. p_succeed is the simulated
-- gateway answer. Paying twice changes nothing. On success, in one step: the coupon is used, the order
-- is confirmed, the arrival window starts and a simulated rider is set aside.
-- Returns: paid, already_paid, payment_failed, coupon_not_usable, branch_closed, not_payable, not_found.
CREATE FUNCTION public.pay_delivery_order(
  p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean
) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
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
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL;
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
END $$;

-- The customer cancels their own delivery order, only before preparing starts. A paid order is
-- refunded in full, delivery fee included (simulated), its coupon comes back and its pending points
-- are dropped. Cancelling twice changes nothing. Returns: cancelled, already_cancelled, too_late, not_found.
CREATE FUNCTION public.cancel_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid)
RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_order public.orders;
  v_paid boolean;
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
      status = 'cancelled', cancelled_at = now(),
      payment_status = CASE WHEN v_paid THEN 'refunded' ELSE 'void' END,
      refunded_at = CASE WHEN v_paid THEN now() END,
      points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE id = v_order.id;
  RETURN 'cancelled';
END $$;

-- Moves the caller's simulated delivery orders along. Each step lasts a set time counted on the
-- database clock from when the step began, so the browser's clock and repeated calls change nothing,
-- and an order left alone catches up the next time it is looked at. p_force_order_id is the demo
-- control: that one order, if it is simulated and not due yet, moves exactly one step.
-- Returns how many steps were taken.
CREATE FUNCTION public.advance_delivery_orders(p_user_id uuid, p_guest_token uuid, p_force_order_id uuid)
RETURNS integer
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_steps text[] := ARRAY['confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'arrived', 'done'];
  v_order public.orders;
  v_pos integer;
  v_secs integer;
  v_due timestamptz;
  v_moved boolean;
  v_changed integer := 0;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
  FOR v_order IN
    SELECT * FROM public.orders
      WHERE mode = 'delivery' AND delivery_simulated AND payment_status = 'paid'
        AND status = ANY (v_steps[1:7])
        AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
          OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
      ORDER BY created_at, id
      FOR UPDATE
  LOOP
    v_moved := false;
    LOOP
      v_pos := array_position(v_steps, v_order.status);
      EXIT WHEN v_pos IS NULL OR v_pos >= 8;
      v_secs := CASE v_order.status
        WHEN 'confirmed' THEN 60
        WHEN 'preparing' THEN GREATEST(COALESCE(v_order.prep_minutes, 15), 1) * 60
        WHEN 'ready' THEN 60
        WHEN 'rider_assigned' THEN 120
        WHEN 'picked_up' THEN 30
        WHEN 'on_the_way' THEN GREATEST(COALESCE(v_order.travel_minutes, 10), 1) * 60
        ELSE 60 END;
      v_due := v_order.status_changed_at + make_interval(secs => v_secs);
      IF v_due <= now() THEN
        UPDATE public.orders SET status = v_steps[v_pos + 1], status_changed_at = v_due
          WHERE id = v_order.id RETURNING * INTO v_order;
      ELSIF v_order.id = p_force_order_id AND NOT v_moved THEN
        UPDATE public.orders SET status = v_steps[v_pos + 1], status_changed_at = now()
          WHERE id = v_order.id RETURNING * INTO v_order;
      ELSE
        EXIT;
      END IF;
      v_moved := true;
      v_changed := v_changed + 1;
      EXIT WHEN v_order.id = p_force_order_id AND v_order.status_changed_at = now();
    END LOOP;
  END LOOP;
  RETURN v_changed;
END $$;

-- One rating per delivered order, by the customer it belongs to.
-- Returns: saved, already, not_allowed, not_found.
CREATE FUNCTION public.review_order(
  p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_rating_order integer, p_rating_delivery integer, p_comment text
) RETURNS text
LANGUAGE plpgsql SET search_path = public AS $$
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
  IF v_order.mode <> 'delivery' OR v_order.status <> 'done'
     OR p_rating_order IS NULL OR p_rating_order NOT BETWEEN 1 AND 5
     OR p_rating_delivery IS NULL OR p_rating_delivery NOT BETWEEN 1 AND 5
     OR length(COALESCE(v_comment, '')) > 500 THEN
    RETURN 'not_allowed';
  END IF;
  UPDATE public.orders SET rating_order = p_rating_order, rating_delivery = p_rating_delivery,
      review_comment = v_comment, reviewed_at = now()
    WHERE id = v_order.id;
  RETURN 'saved';
END $$;

-- Adds or changes one of a member's saved addresses (at most 10). The first one, or one marked so,
-- becomes the default and any other default is cleared in the same step.
CREATE FUNCTION public.save_delivery_address(
  p_user_id uuid, p_id uuid, p_label text, p_name text, p_phone text, p_line text, p_building text,
  p_unit text, p_postcode text, p_city text, p_state text, p_note text,
  p_lat double precision, p_lng double precision, p_default boolean
) RETURNS uuid
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_default boolean := COALESCE(p_default, false);
BEGIN
  IF p_user_id IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF length(trim(COALESCE(p_name, ''))) NOT BETWEEN 1 AND 60 OR p_phone IS NULL OR p_phone !~ '^\+601[0-9]{8,9}$' THEN
    RAISE EXCEPTION 'contact_required';
  END IF;
  IF length(trim(COALESCE(p_line, ''))) NOT BETWEEN 3 AND 120 OR length(COALESCE(p_building, '')) > 80
     OR length(COALESCE(p_unit, '')) > 40
     OR (COALESCE(p_postcode, '') <> '' AND p_postcode !~ '^[0-9]{5}$')
     OR length(COALESCE(p_city, '')) > 60 OR length(COALESCE(p_state, '')) > 60
     OR length(COALESCE(p_note, '')) > 200 OR p_label NOT IN ('home', 'work', 'other')
     OR p_lat IS NULL OR p_lng IS NULL OR p_lat NOT BETWEEN 0.8 AND 7.5 OR p_lng NOT BETWEEN 99 AND 105 THEN
    RAISE EXCEPTION 'address_required';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('addresses:' || p_user_id::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.delivery_addresses WHERE user_id = p_user_id AND id IS DISTINCT FROM p_id) THEN
    v_default := true;
  END IF;
  IF v_default THEN
    UPDATE public.delivery_addresses SET is_default = false
      WHERE user_id = p_user_id AND is_default AND id IS DISTINCT FROM p_id;
  END IF;
  IF p_id IS NOT NULL THEN
    UPDATE public.delivery_addresses SET
        label = p_label, recipient_name = trim(p_name), phone = p_phone, line = trim(p_line),
        building = trim(COALESCE(p_building, '')), unit = trim(COALESCE(p_unit, '')),
        postcode = COALESCE(p_postcode, ''), city = trim(COALESCE(p_city, '')),
        state = trim(COALESCE(p_state, '')), note = trim(COALESCE(p_note, '')),
        lat = p_lat, lng = p_lng, is_default = v_default OR is_default
      WHERE id = p_id AND user_id = p_user_id
      RETURNING id INTO v_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'address_required'; END IF;
    RETURN v_id;
  END IF;
  IF (SELECT count(*) FROM public.delivery_addresses WHERE user_id = p_user_id) >= 10 THEN
    RAISE EXCEPTION 'too_many_addresses';
  END IF;
  INSERT INTO public.delivery_addresses
    (user_id, label, recipient_name, phone, line, building, unit, postcode, city, state, note, lat, lng, is_default)
  VALUES
    (p_user_id, p_label, trim(p_name), p_phone, trim(p_line), trim(COALESCE(p_building, '')),
     trim(COALESCE(p_unit, '')), COALESCE(p_postcode, ''), trim(COALESCE(p_city, '')),
     trim(COALESCE(p_state, '')), trim(COALESCE(p_note, '')), p_lat, p_lng, v_default)
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

REVOKE EXECUTE ON FUNCTION public.distance_km(double precision, double precision, double precision, double precision) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.branch_open_for_asap(public.branches) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.place_delivery_order(uuid, uuid, jsonb, integer, uuid, uuid, text, text, jsonb, double precision, double precision, text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.pay_delivery_order(uuid, uuid, uuid, text, boolean) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.cancel_delivery_order(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.advance_delivery_orders(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.review_order(uuid, uuid, uuid, integer, integer, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.save_delivery_address(uuid, uuid, text, text, text, text, text, text, text, text, text, text, double precision, double precision, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.distance_km(double precision, double precision, double precision, double precision) TO service_role;
GRANT EXECUTE ON FUNCTION public.branch_open_for_asap(public.branches) TO service_role;
GRANT EXECUTE ON FUNCTION public.place_delivery_order(uuid, uuid, jsonb, integer, uuid, uuid, text, text, jsonb, double precision, double precision, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pay_delivery_order(uuid, uuid, uuid, text, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.cancel_delivery_order(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.advance_delivery_orders(uuid, uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.review_order(uuid, uuid, uuid, integer, integer, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.save_delivery_address(uuid, uuid, text, text, text, text, text, text, text, text, text, text, double precision, double precision, boolean) TO service_role;

-- Rules for every status change, whoever makes it: a delivered, completed, cancelled or failed order
-- stays as it is, an unpaid order cannot move on, a status only moves forward (or to cancelled /
-- delivery_failed), rider steps exist only for delivery, and a pick-up or delivery order's pending
-- points become spendable exactly once, when it is completed (collected or delivered). Dine-in points
-- are released by confirm_dining_payment only.
CREATE OR REPLACE FUNCTION public.orders_status_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_steps text[] := ARRAY['awaiting_payment', 'scheduled', 'preparing', 'ready', 'rider_assigned',
                          'picked_up', 'on_the_way', 'arrived', 'done'];
  v_old integer := array_position(v_steps, CASE WHEN OLD.status = 'confirmed' THEN 'scheduled' ELSE OLD.status END);
  v_new integer := array_position(v_steps, CASE WHEN NEW.status = 'confirmed' THEN 'scheduled' ELSE NEW.status END);
BEGIN
  IF OLD.status IN ('done', 'cancelled', 'delivery_failed') THEN RAISE EXCEPTION 'order_closed'; END IF;
  IF NEW.status = 'awaiting_payment' THEN RAISE EXCEPTION 'order_not_paid'; END IF;
  IF OLD.status = 'awaiting_payment' AND NEW.status <> 'cancelled' AND NEW.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid';
  END IF;
  IF NEW.status IN ('rider_assigned', 'picked_up', 'on_the_way', 'arrived', 'delivery_failed')
     AND NEW.mode <> 'delivery' THEN
    RAISE EXCEPTION 'status_not_for_mode';
  END IF;
  IF NEW.status NOT IN ('cancelled', 'delivery_failed')
     AND (v_old IS NULL OR v_new IS NULL OR v_new <= v_old) THEN
    RAISE EXCEPTION 'status_backwards';
  END IF;
  IF NEW.status_changed_at IS NOT DISTINCT FROM OLD.status_changed_at THEN
    NEW.status_changed_at := now();
  END IF;
  IF NEW.status = 'ready' THEN NEW.ready_at := now(); END IF;
  IF NEW.status = 'delivery_failed' AND NEW.points_status = 'pending' THEN
    NEW.points_status := 'cancelled';
  END IF;
  IF NEW.status = 'done' THEN
    NEW.completed_at := now();
    IF NEW.mode IN ('pickup', 'delivery') AND NEW.points_status = 'pending' AND NEW.user_id IS NOT NULL THEN
      INSERT INTO public.profiles (id, points, created_at) VALUES (NEW.user_id, NEW.points_earned, 'epoch')
      ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
      NEW.points_status := 'awarded';
    END IF;
  END IF;
  RETURN NEW;
END $$;