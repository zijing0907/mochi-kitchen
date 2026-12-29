-- Order numbers counted per day in Malaysia (261229-0001, 261229-0002, ...) instead of drawn at random,
-- and a pick-up checkout that leaves the phone number a member saved alone.
-- Earlier orders keep their numbers, also where two share one. Collection numbers (P001) are not touched.

CREATE TABLE public.order_counters (
  business_date date PRIMARY KEY,
  last_no integer NOT NULL CHECK (last_no > 0)
);
ALTER TABLE public.order_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_counters FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.order_counters TO service_role;

-- Two orders can never hold the same new number. Earlier numbers (12291234) look different and are left out.
CREATE UNIQUE INDEX orders_order_no_key ON public.orders (order_no)
  WHERE order_no ~ '^[0-9]{6}-[0-9]{4,}$';

-- The day's next number. Its row stays locked until the order is saved, so no two orders share a number
-- and a refused order leaves no gap. Take it last, because other orders wait for it meanwhile.
CREATE FUNCTION public.next_order_no(p_at timestamptz DEFAULT now()) RETURNS text
LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE
  v_day date := (p_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  v_last integer;
  v_no text;
BEGIN
  LOOP
    INSERT INTO public.order_counters AS c (business_date, last_no) VALUES (v_day, 1)
      ON CONFLICT (business_date) DO UPDATE SET last_no = c.last_no + 1
      RETURNING c.last_no INTO v_last;
    v_no := to_char(v_day, 'YYMMDD') || '-' || lpad(v_last::text, GREATEST(4, length(v_last::text)), '0');
    -- If someone sets the count back by hand, numbers in use are passed over instead of stopping every order.
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.orders
                          WHERE order_no = v_no AND order_no ~ '^[0-9]{6}-[0-9]{4,}$');
  END LOOP;
  RETURN v_no;
END $$;
REVOKE EXECUTE ON FUNCTION public.next_order_no(timestamptz) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.next_order_no(timestamptz) TO service_role;

-- The three functions below are as they were, except for the order number and, for pick-up, the phone.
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
  v_coupon public.coupons;
  v_mult numeric := 1;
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

  -- The member's tier and points are brought up to date before anything depends on them.
  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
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
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_user_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT s.product_off INTO v_discount FROM public.coupon_saving(v_coupon, 'dinein', p_subtotal, p_lines, 0) AS s;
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
    points_earned, points_multiplier, points_status, coupon_id, dining_session_id, request_id
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    v_table.code,
    public.next_order_no(),
    'dinein', 'asap', p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END,
    v_mult,
    CASE WHEN p_user_id IS NOT NULL THEN 'pending' ELSE 'awarded' END,
    p_coupon_id, v_session.id, p_request_id
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

CREATE OR REPLACE FUNCTION public.place_pickup_order(p_user_id uuid, p_guest_token uuid, p_branch_id uuid, p_when text, p_collect_at timestamp with time zone, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid, p_name text, p_phone text, p_remarks text)
 RETURNS orders
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_branch public.branches;
  v_order public.orders;
  v_discount integer := 0;
  v_total integer;
  v_collect timestamptz;
  v_name text := trim(COALESCE(p_name, ''));
  v_remarks text := nullif(trim(COALESCE(p_remarks, '')), '');
  v_coupon public.coupons;
  v_mult numeric := 1;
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

  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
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
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT s.product_off INTO v_discount FROM public.coupon_saving(v_coupon, 'pickup', p_subtotal, p_lines, 0) AS s;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);

  UPDATE public.orders
    SET status = 'cancelled', payment_status = 'void', cancelled_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE mode = 'pickup' AND status = 'awaiting_payment'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  -- The number typed at checkout belongs to the order; the profile takes it only when it has none.
  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET phone = p_phone
      WHERE id = p_user_id AND COALESCE(btrim(phone), '') = '';
  END IF;

  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, total,
    points_earned, points_multiplier, points_status, coupon_id, request_id, status, payment_status,
    branch_id, collect_at, customer_name, customer_phone, remarks
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    public.next_order_no(),
    'pickup', p_when, p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END,
    v_mult,
    CASE WHEN p_user_id IS NULL OR v_total = 0 THEN 'awarded' ELSE 'pending' END,
    p_coupon_id, p_request_id, 'awaiting_payment', 'pending',
    v_branch.id, v_collect, v_name, p_phone, v_remarks
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_user_id uuid, p_guest_token uuid, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid, p_name text, p_phone text, p_address jsonb, p_lat double precision, p_lng double precision, p_pref text, p_remarks text)
 RETURNS orders
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_set public.delivery_settings;
  v_branch public.branches;
  v_branch_id uuid;
  v_km double precision;
  v_fee integer;
  v_fee_off integer := 0;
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
  v_coupon public.coupons;
  v_mult numeric := 1;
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

  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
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
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT s.product_off, s.fee_off INTO v_discount, v_fee_off
      FROM public.coupon_saving(v_coupon, 'delivery', p_subtotal, p_lines, v_fee) AS s;
    v_fee := v_fee - v_fee_off;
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

  -- Points count the food after the coupon, never the delivery fee, times the tier multiplier, rounded down.
  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, delivery_fee, fee_discount, total,
    points_earned, points_multiplier, points_status, coupon_id, request_id, status, payment_status,
    branch_id, customer_name, customer_phone, remarks,
    delivery_address, delivery_lat, delivery_lng, delivery_km, delivery_pref,
    prep_minutes, travel_minutes, eta_min_minutes, eta_max_minutes
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    public.next_order_no(),
    'delivery', 'asap', p_lines, p_subtotal, p_subtotal - v_net, v_fee, v_fee_off, v_net + v_fee,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_net * v_mult)::integer END,
    v_mult,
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
END $function$;
