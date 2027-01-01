-- Handing over what was ordered online: who collects a pickup, which rider takes a delivery, and what becomes of one
-- that did not reach its customer. What can be undone for five seconds is only noted at first (handover_steps), so
-- nobody is told and no points are given before that is over. No order, bill, customer, point or coupon is changed.

-- ===== How long things may take =====
ALTER TABLE public.cafe_settings
  ADD COLUMN handover_warn_minutes integer NOT NULL DEFAULT 15 CHECK (handover_warn_minutes BETWEEN 1 AND 120),
  ADD COLUMN handover_late_minutes integer NOT NULL DEFAULT 30,
  ADD COLUMN hold_minutes integer NOT NULL DEFAULT 60 CHECK (hold_minutes BETWEEN 5 AND 600),
  ADD CONSTRAINT cafe_settings_handover_late_check CHECK (handover_late_minutes > handover_warn_minutes AND handover_late_minutes <= 240);
COMMENT ON COLUMN public.cafe_settings.handover_warn_minutes IS 'After how many minutes something that is ready and waits for its customer or rider turns yellow. From then on another rider can be asked for.';
COMMENT ON COLUMN public.cafe_settings.handover_late_minutes IS 'After how many it turns red, and somebody has to call the customer.';
COMMENT ON COLUMN public.cafe_settings.hold_minutes IS 'How long a delivery that came back is kept for its customer, from when it is back at the branch.';

ALTER TABLE public.orders ADD COLUMN remade_at timestamptz;
COMMENT ON COLUMN public.orders.remade_at IS 'When the kitchen got it once more, because it did not reach its customer. It stays the same order: paid, counted and rewarded once.';
CREATE INDEX orders_out_idx ON public.orders (branch_id, status) WHERE status IN ('rider_assigned', 'picked_up', 'on_the_way', 'arrived');

-- ===== Tables =====
CREATE TABLE public.riders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 60),
  plate text NOT NULL UNIQUE CHECK (char_length(plate) BETWEEN 2 AND 12),
  active boolean NOT NULL DEFAULT true
);
COMMENT ON TABLE public.riders IS 'The demo''s pretend riders. A real delivery service takes their place, and its messages that of advance_delivery.';
INSERT INTO public.riders (name, plate) VALUES
  ('Amir', 'VDM 4821'), ('Mei Ling', 'WXQ 1095'), ('Kumar', 'BRT 7360'), ('Jun Hao', 'VFK 2548'), ('Siti', 'WYC 6913'),
  ('Suresh', 'VHA 3407'), ('Wei Jie', 'WTE 8152'), ('Hafiz', 'BQK 5026'), ('Prakash', 'VGR 1784'), ('Aiman', 'WSB 9630');

CREATE TABLE public.rider_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  rider_id uuid REFERENCES public.riders(id),
  rider_name text NOT NULL,
  rider_plate text NOT NULL,
  assigned_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz,
  arrived_at timestamptz,
  seen_by uuid,
  handed_at timestamptz,
  door_at timestamptz,
  ended_at timestamptz,
  end_reason text CHECK (end_reason IN ('mismatch', 'late', 'remade', 'over')),
  ended_by uuid,
  CHECK ((ended_at IS NULL) = (end_reason IS NULL))
);
COMMENT ON TABLE public.rider_assignments IS 'Which rider is to take an order, and every one before. Only the one that has not ended may get it.';
COMMENT ON COLUMN public.rider_assignments.due_at IS 'When the rider is expected at the branch.';
COMMENT ON COLUMN public.rider_assignments.seen_by IS 'Who said that the rider is there, when the rider''s own app had not.';
COMMENT ON COLUMN public.rider_assignments.door_at IS 'When the rider is expected at the customer''s.';
CREATE UNIQUE INDEX rider_assignments_valid_key ON public.rider_assignments (order_id) WHERE ended_at IS NULL;
CREATE INDEX rider_assignments_order_id_idx ON public.rider_assignments (order_id, assigned_at);
CREATE INDEX rider_assignments_rider_id_idx ON public.rider_assignments (rider_id) WHERE ended_at IS NULL;

CREATE TABLE public.delivery_failures (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  reported_at timestamptz NOT NULL DEFAULT now(),
  rider_name text,
  rider_calls integer NOT NULL DEFAULT 0 CHECK (rider_calls >= 0),
  staff_calls integer NOT NULL DEFAULT 0 CHECK (staff_calls >= 0),
  customer text NOT NULL DEFAULT 'unknown' CHECK (customer IN ('unknown', 'answered', 'no_answer', 'called_back')),
  customer_at timestamptz,
  meeting_note text CHECK (char_length(meeting_note) BETWEEN 1 AND 120),
  asked_at timestamptz,
  asked_name text,
  rider text NOT NULL DEFAULT 'waiting' CHECK (rider IN ('waiting', 'returning', 'back')),
  rider_since timestamptz NOT NULL DEFAULT now(),
  back_at timestamptz,
  returned_at timestamptz,
  returned_by uuid,
  hold_until timestamptz,
  decision text CHECK (decision IN ('retry', 'hold', 'remake', 'refund', 'closed')),
  decided_at timestamptz,
  decided_by uuid,
  decided_name text,
  decided_role text,
  reason text CHECK (reason IN ('no_answer', 'wrong_address', 'refused', 'other')),
  reason_note text CHECK (char_length(reason_note) BETWEEN 1 AND 200),
  ended_at timestamptz,
  CHECK ((decision IS NULL) = (decided_at IS NULL)),
  CHECK ((returned_at IS NULL) = (hold_until IS NULL)),
  CHECK (decision <> 'closed' OR (reason IS NOT NULL AND (reason <> 'other' OR reason_note IS NOT NULL)))
);
COMMENT ON TABLE public.delivery_failures IS 'A rider could not hand an order over. It stays open until somebody decided what becomes of the order, and until that is done.';
COMMENT ON COLUMN public.delivery_failures.meeting_note IS 'Where the customer waits, as they said on the phone. Gone when they delete their account.';
COMMENT ON COLUMN public.delivery_failures.asked_at IS 'When a manager was asked to decide.';
COMMENT ON COLUMN public.delivery_failures.rider IS 'waiting: near the customer, with the order. returning: on the way back with it. back: the rider says so; returned_at is when staff had it in their hands.';
COMMENT ON COLUMN public.delivery_failures.reason IS 'Why it was closed without a refund. The customer is told.';
CREATE UNIQUE INDEX delivery_failures_open_key ON public.delivery_failures (order_id) WHERE ended_at IS NULL;
CREATE INDEX delivery_failures_order_id_idx ON public.delivery_failures (order_id, reported_at);

CREATE TABLE public.handover_steps (
  id uuid PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('collected', 'handed', 'retry', 'hold')),
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'done', 'undone', 'dropped')),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_id uuid NOT NULL,
  actor_name text NOT NULL,
  actor_role text,
  device_id uuid REFERENCES public.staff_devices(id) ON DELETE SET NULL,
  device_name text,
  details jsonb NOT NULL DEFAULT '{}',
  ended_at timestamptz,
  CHECK ((state = 'waiting') = (ended_at IS NULL))
);
COMMENT ON TABLE public.handover_steps IS 'What somebody did with an order that can be taken back for five seconds. Until then it is only noted, here.';
COMMENT ON COLUMN public.handover_steps.id IS 'Made by the page for each tap, so the same tap arriving twice is one.';
COMMENT ON COLUMN public.handover_steps.state IS 'dropped: the order had changed by then, so it never counted.';
CREATE UNIQUE INDEX handover_steps_waiting_key ON public.handover_steps (order_id) WHERE state = 'waiting';
CREATE INDEX handover_steps_order_id_idx ON public.handover_steps (order_id);

CREATE TABLE public.order_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('scanned', 'called', 'collected', 'rider_found', 'rider_here', 'rider_replaced', 'handed', 'arrived', 'delivered',
    'failed', 'answered', 'no_answer', 'called_back', 'approved', 'decided', 'returned')),
  at timestamptz NOT NULL DEFAULT now(),
  request_id uuid UNIQUE,
  actor_id uuid,
  actor_name text,
  actor_role text,
  device_id uuid REFERENCES public.staff_devices(id) ON DELETE SET NULL,
  device_name text,
  from_status text,
  to_status text,
  details jsonb NOT NULL DEFAULT '{}'
);
COMMENT ON TABLE public.order_events IS 'What happened to an order on its way to its customer: when, who did it and on which tablet. It only grows, and never says who the customer is.';
CREATE INDEX order_events_order_id_idx ON public.order_events (order_id, at, id);

CREATE TABLE public.manager_approvals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  failure_id uuid NOT NULL REFERENCES public.delivery_failures(id) ON DELETE CASCADE,
  manager_id uuid NOT NULL,
  manager_name text NOT NULL,
  manager_role text NOT NULL,
  asked_by uuid NOT NULL,
  device_id uuid REFERENCES public.staff_devices(id) ON DELETE SET NULL,
  at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  used_at timestamptz
);
COMMENT ON TABLE public.manager_approvals IS 'A manager typed their PIN at a cashier''s tablet. It is good for one decision about one order, by whoever asked for it, and not for long.';
CREATE INDEX manager_approvals_failure_id_idx ON public.manager_approvals (failure_id);

ALTER TABLE public.order_refunds
  ADD COLUMN failure_id uuid REFERENCES public.delivery_failures(id),
  DROP CONSTRAINT order_refunds_check2,
  ADD CONSTRAINT order_refunds_two_people CHECK (failure_id IS NOT NULL OR approved_by IS DISTINCT FROM asked_by);
COMMENT ON COLUMN public.order_refunds.failure_id IS 'For an order that did not reach its customer. A manager decides that, and approves it with their own PIN. The delivery fee stays.';
CREATE INDEX order_refunds_failure_id_idx ON public.order_refunds (failure_id) WHERE failure_id IS NOT NULL;

ALTER TABLE public.riders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rider_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.delivery_failures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.handover_steps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.manager_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.riders, public.rider_assignments, public.delivery_failures, public.handover_steps, public.order_events, public.manager_approvals
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.riders, public.rider_assignments, public.delivery_failures, public.handover_steps, public.order_events TO service_role;

-- Orders that are on their way while this is applied keep the rider they were promised.
INSERT INTO public.rider_assignments (order_id, rider_name, rider_plate, assigned_at, due_at, arrived_at, handed_at, door_at)
  SELECT id, rider_name, rider_plate, COALESCE(paid_at, created_at),
      GREATEST(now(), COALESCE(paid_at, created_at) + make_interval(mins => COALESCE(prep_minutes, 15))),
      CASE WHEN status IN ('rider_assigned', 'picked_up', 'on_the_way', 'arrived') THEN status_changed_at END,
      CASE WHEN status IN ('picked_up', 'on_the_way', 'arrived') THEN status_changed_at END,
      CASE WHEN status IN ('picked_up', 'on_the_way', 'arrived') THEN status_changed_at + make_interval(mins => COALESCE(travel_minutes, 10)) END
    FROM public.orders
    WHERE mode = 'delivery' AND rider_name IS NOT NULL AND rider_plate IS NOT NULL
      AND status IN ('confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'arrived');

-- Where somebody waits is as private as their address, and goes with it.
CREATE FUNCTION public.forget_meeting_notes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.delivery_failures SET meeting_note = NULL
    WHERE meeting_note IS NOT NULL AND order_id IN (SELECT id FROM public.orders WHERE user_id = NEW.id);
  RETURN NULL;
END $$;
CREATE TRIGGER profiles_forget_meeting_notes AFTER UPDATE OF erased_at ON public.profiles
  FOR EACH ROW WHEN (OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL) EXECUTE FUNCTION public.forget_meeting_notes();

-- ===== Small helpers =====
CREATE FUNCTION public.note_order(p_order_id uuid, p_kind text, p_actor uuid DEFAULT NULL, p_desk uuid DEFAULT NULL, p_details jsonb DEFAULT '{}',
  p_at timestamptz DEFAULT now(), p_request_id uuid DEFAULT NULL, p_from text DEFAULT NULL, p_to text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.order_events (order_id, kind, at, request_id, actor_id, actor_name, actor_role, device_id, device_name, from_status, to_status, details)
    SELECT o.id, p_kind, p_at, p_request_id, p_actor, CASE WHEN p_actor IS NOT NULL THEN public.staff_name(p_actor) END, public.staff_role_at(p_actor, o.branch_id),
      d.id, d.name, p_from, p_to, p_details
    FROM public.orders o LEFT JOIN public.staff_devices d ON d.id = public.device_of(p_desk) WHERE o.id = p_order_id
    ON CONFLICT (request_id) DO NOTHING
$$;
-- The same from a step that counts now: whoever took it then, and where.
CREATE FUNCTION public.note_step(p_step public.handover_steps, p_kind text, p_details jsonb, p_from text, p_to text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.order_events (order_id, kind, at, request_id, actor_id, actor_name, actor_role, device_id, device_name, from_status, to_status, details)
    VALUES (p_step.order_id, p_kind, p_step.at, p_step.id, p_step.actor_id, p_step.actor_name, p_step.actor_role, p_step.device_id, p_step.device_name, p_from, p_to, p_details)
$$;

-- A time of day for a message to a customer, written as on every page of theirs.
CREATE FUNCTION public.clock_words(p_at timestamptz) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT to_char(p_at AT TIME ZONE 'Asia/Kuala_Lumpur', 'HH24:MI')
$$;
-- Why an order was closed, as its customer reads it.
CREATE FUNCTION public.close_words(p_reason text, p_note text) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT CASE p_reason
    WHEN 'no_answer' THEN jsonb_build_object('en', 'nobody could reach you', 'zh', '无法联系到您')
    WHEN 'wrong_address' THEN jsonb_build_object('en', 'the address was not right', 'zh', '地址有误')
    WHEN 'refused' THEN jsonb_build_object('en', 'the order was not accepted at the door', 'zh', '订单在门口被拒收')
    WHEN 'other' THEN jsonb_build_object('en', p_note, 'zh', p_note) END
$$;
-- Tells the customer how it goes on, once for each thing that happens to one undelivered order.
CREATE FUNCTION public.tell_customer(p_order public.orders, p_failure_id uuid, p_event text, p_more jsonb DEFAULT '{}') RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.add_notification(p_order.user_id, p_order.guest_token, 'orders', p_event, 'failure:' || p_failure_id || ':' || p_event,
    jsonb_build_object('orderId', p_order.id, 'number', p_order.order_no, 'mode', p_order.mode,
      'branch', (SELECT jsonb_build_object('en', b.name_en, 'zh', b.name_zh) FROM public.branches b WHERE b.id = p_order.branch_id)) || p_more)
$$;
-- It is on its way, or in the kitchen, once more: the customer hears of each step as they did the first time.
CREATE FUNCTION public.forget_news(p_order public.orders, VARIADIC p_events text[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  DELETE FROM public.notifications WHERE dedupe_key IN (SELECT 'order:' || p_order.id || ':' || e FROM unnest(p_events) AS e)
    AND (user_id = p_order.user_id OR guest_token_hash = substr(public.guest_orders_topic(p_order.guest_token), 14))
$$;

-- When an order counts as handed over already, although that could still be undone: every page that shows open orders
-- leaves it out from then on. A column that can be read with every order, only by the app's server.
CREATE FUNCTION public.leaving_at(p_order public.orders) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.at FROM public.handover_steps s WHERE s.order_id = p_order.id AND s.state = 'waiting' AND s.kind IN ('collected', 'handed')
$$;

-- What the customer may know of an order that did not reach them, or null. What can still be undone is not in it.
CREATE FUNCTION public.delivery_trouble(p_order public.orders) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.mode = 'delivery' THEN (
    SELECT jsonb_build_object('state', CASE
        WHEN f.decision IS NULL AND f.customer = 'called_back' THEN 'deciding'
        WHEN f.decision IS NULL THEN 'unreached'
        WHEN f.decision = 'hold' AND f.returned_at IS NULL THEN 'coming_back'
        WHEN f.decision = 'hold' AND f.ended_at IS NULL AND f.hold_until <= now() THEN 'hold_over'
        ELSE f.decision END,
      'at', public.ms(f.reported_at), 'backAt', public.ms(f.back_at), 'until', public.ms(f.hold_until), 'over', f.ended_at IS NOT NULL,
      'reason', public.close_words(f.reason, f.reason_note))
    FROM public.delivery_failures f WHERE f.order_id = p_order.id ORDER BY f.reported_at DESC LIMIT 1) END
$$;

-- ===== An order goes back only where somebody decided so =====
-- As it was, with two more ways back: a rider goes to the customer once more, or the kitchen makes it again. Whoever does
-- that says so for that one order. And an order is over when that happened, not when it was noticed.
CREATE OR REPLACE FUNCTION public.orders_status_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
     AND (v_old IS NULL OR v_new IS NULL OR v_new <= v_old)
     AND NOT (current_setting('mochi.put_back', true) IS NOT DISTINCT FROM OLD.id::text
              AND (OLD.status, NEW.status) IN (('ready', 'preparing'), ('arrived', 'on_the_way'), ('arrived', 'confirmed'))) THEN
    RAISE EXCEPTION 'status_backwards';
  END IF;
  IF NEW.status_changed_at IS NOT DISTINCT FROM OLD.status_changed_at THEN
    NEW.status_changed_at := now();
  END IF;
  -- The kitchen says when it was ready, which is a little earlier.
  IF NEW.status = 'ready' AND NEW.ready_at IS NOT DISTINCT FROM OLD.ready_at THEN NEW.ready_at := now(); END IF;
  IF NEW.status = 'delivery_failed' AND NEW.points_status = 'pending' THEN
    NEW.points_status := 'cancelled';
  END IF;
  IF NEW.status = 'done' THEN
    NEW.completed_at := NEW.status_changed_at;
    IF NEW.mode IN ('pickup', 'delivery') AND NEW.user_id IS NOT NULL THEN
      -- Collected or delivered: the order now counts towards the tier, and its points are released once.
      IF NEW.payment_status = 'paid' AND NEW.qualified_at IS NULL THEN NEW.qualified_at := now(); END IF;
      IF NEW.points_status = 'pending' THEN
        PERFORM public.grant_points(NEW.user_id, NEW.points_earned, 'earn', 'order', NEW.id);
        NEW.points_status := 'awarded';
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- Once an order is over, nobody has anything left to do for it.
CREATE FUNCTION public.orders_handover_over() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.rider_assignments SET ended_at = now(), end_reason = 'over' WHERE order_id = NEW.id AND ended_at IS NULL;
  UPDATE public.handover_steps SET state = 'dropped', ended_at = now() WHERE order_id = NEW.id AND state = 'waiting';
  UPDATE public.delivery_failures SET ended_at = now() WHERE order_id = NEW.id AND ended_at IS NULL;
  RETURN NULL;
END $$;
CREATE TRIGGER orders_handover_over AFTER UPDATE OF status ON public.orders
  FOR EACH ROW WHEN (NEW.status IN ('done', 'cancelled', 'delivery_failed') AND NEW.mode IN ('pickup', 'delivery'))
  EXECUTE FUNCTION public.orders_handover_over();

-- ===== The kitchen makes it again =====
-- As it was. Money that went back for an order that did not reach its customer takes nothing off it: it had been made.
CREATE OR REPLACE FUNCTION public.kitchen_lines(p_order_id uuid, p_lines jsonb) RETURNS TABLE (n bigint, key text, station text, qty integer, line jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.n, l.line ->> 'key', COALESCE(d.station, 'hot'), (l.line ->> 'qty')::integer - COALESCE(g.qty, 0)::integer, l.line
  FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS l(line, n)
  LEFT JOIN public.dish_stations d ON d.dish_id = l.line ->> 'dishId'
  LEFT JOIN (SELECT i ->> 'key' AS key, sum((i ->> 'qty')::integer) AS qty
             FROM public.order_refunds r CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i
             WHERE r.order_id = p_order_id AND r.state = 'completed' AND NOT r.is_full AND r.failure_id IS NULL GROUP BY 1) g ON g.key = l.line ->> 'key'
$$;

-- Its time in the kitchen begins when it got there the last time.
CREATE OR REPLACE FUNCTION public.prep_start_at(p_order public.orders) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.pickup_when = 'scheduled' AND p_order.collect_at IS NOT NULL
    THEN p_order.collect_at - make_interval(mins => COALESCE((SELECT late_minutes FROM public.branches WHERE id = p_order.branch_id), 15))
    ELSE COALESCE(p_order.remade_at, p_order.paid_at, p_order.created_at) END
$$;

-- As it was, and not once the order was handed over, also while that can still be undone.
CREATE OR REPLACE FUNCTION public.kitchen_put_back(p_actor uuid, p_order_id uuid, p_station text, p_desk uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_branch uuid;
  v_found boolean;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF NOT public.may_cook(p_actor, v_branch, p_desk) THEN RETURN 'forbidden'; END IF;
  IF NOT (v_order.status = 'ready' OR (v_order.status = 'preparing' AND p_station IS NOT NULL)) OR public.leaving_at(v_order) IS NOT NULL THEN RETURN 'changed'; END IF;
  IF p_station IS NOT NULL AND v_order.status = 'ready' THEN
    -- One that got here without the display has no stations noted yet: the others stay ready.
    INSERT INTO public.kitchen_stations (order_id, station, press_id, ready_at, settled)
      SELECT DISTINCT p_order_id, l.station, gen_random_uuid(), COALESCE(v_order.ready_at, now()), true
      FROM (SELECT DISTINCT k.station FROM public.kitchen_lines(p_order_id, v_order.lines) k WHERE k.qty > 0) l
      ON CONFLICT (order_id, station) DO NOTHING;
  END IF;
  DELETE FROM public.kitchen_stations WHERE order_id = p_order_id AND (p_station IS NULL OR station = p_station);
  v_found := FOUND;
  IF v_order.status = 'ready' AND (v_found OR p_station IS NULL) THEN
    PERFORM set_config('mochi.put_back', p_order_id::text, true);
    UPDATE public.orders SET status = 'preparing', ready_at = NULL, started_at = COALESCE(started_at, created_at) WHERE id = p_order_id;
    PERFORM set_config('mochi.put_back', '', true);
    -- It is not ready any more, and once it is again the customer hears of that like the first time.
    DELETE FROM public.notifications WHERE dedupe_key = 'order:' || p_order_id || ':' || v_order.mode || '_ready'
      AND (user_id = v_order.user_id OR guest_token_hash = substr(public.guest_orders_topic(v_order.guest_token), 14));
  ELSIF v_found THEN
    PERFORM public.ring_staff_at(v_branch);
  ELSE
    RETURN 'changed';
  END IF;
  RETURN 'back';
END $$;

-- As it was. A pickup is collected only once it is ready and paid for, and a delivery is over when its rider says so.
CREATE OR REPLACE FUNCTION public.staff_move_order(p_actor uuid, p_order_id uuid, p_status text, p_desk uuid DEFAULT NULL::uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_order public.orders;
  v_branch uuid;
  v_answer text;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF p_status NOT IN ('preparing', 'ready', 'done')
     OR NOT (public.staff_may(p_actor, 'orders', v_branch, p_desk)
             OR (p_status <> 'done' AND public.staff_may(p_actor, 'kitchen', v_branch, p_desk))) THEN
    RETURN 'forbidden';
  END IF;
  IF p_status = 'ready' THEN
    -- Asked twice, it is ready once.
    IF v_order.status = 'ready' OR (v_order.status = 'preparing' AND cardinality(public.stations_left(v_order)) = 0) THEN RETURN 'moved'; END IF;
    v_answer := public.kitchen_ready(p_actor, p_order_id, NULL, gen_random_uuid(), p_desk);
    RETURN CASE v_answer WHEN 'ready' THEN 'moved' ELSE v_answer END;
  END IF;
  IF p_status = 'done' AND (v_order.mode = 'delivery' OR public.leaving_at(v_order) IS NOT NULL
     OR (v_order.mode = 'pickup' AND (v_order.status <> 'ready' OR v_order.payment_status <> 'paid'))) THEN RETURN 'changed'; END IF;
  IF p_status = 'done' AND v_order.mode = 'pickup' THEN
    PERFORM public.note_order(p_order_id, 'collected', p_actor, p_desk, p_from => v_order.status, p_to => 'done');
  END IF;
  UPDATE public.orders SET status = p_status, started_at = COALESCE(started_at, now()) WHERE id = p_order_id;
  RETURN 'moved';
END $function$;

-- As it was. An order that was handed over leaves the display at once, and one that is made again says so.
CREATE OR REPLACE FUNCTION public.kitchen_board(p_actor uuid, p_branch_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_branch_id IS NULL OR NOT public.staff_may(p_actor, 'kitchen', p_branch_id, p_desk) THEN RETURN NULL; END IF;
  PERFORM public.settle_kitchen();
  RETURN (
    WITH here AS (
      SELECT o FROM public.orders o WHERE o.branch_id = p_branch_id AND o.status IN ('scheduled', 'confirmed', 'preparing', 'ready') AND public.leaving_at(o) IS NULL
      UNION ALL
      SELECT o FROM public.cafe_tables t JOIN public.dining_sessions s ON s.table_id = t.id JOIN public.orders o ON o.dining_session_id = s.id
        WHERE t.branch_id = p_branch_id AND o.branch_id IS NULL AND o.status IN ('preparing', 'ready')
      UNION ALL
      -- Cancelled, in whole or in part, and nobody has said that they saw it. After a day nobody is making it.
      SELECT o FROM public.orders o WHERE o.status NOT IN ('scheduled', 'confirmed', 'preparing', 'ready')
        AND o.id IN (SELECT n.order_id FROM public.kitchen_notices n WHERE n.seen_at IS NULL AND n.at > now() - interval '1 day')
        AND public.branch_of(o.branch_id, o.dining_session_id) = p_branch_id
    )
    SELECT jsonb_build_object('at', public.ms(clock_timestamp()), 'warn', b.warn_minutes, 'late', b.late_minutes,
      'tickets', COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', (o).id, 'mode', (o).mode, 'status', (o).status, 'orderNo', (o).order_no, 'pickupNo', (o).pickup_no, 'tableNo', (o).table_no,
        'round', CASE WHEN (o).dining_session_id IS NOT NULL THEN (SELECT count(*) FROM public.orders r
          WHERE r.dining_session_id = (o).dining_session_id AND (r.created_at, r.id) <= ((o).created_at, (o).id)) END,
        -- With a delivery it is for the rider, about the address.
        'note', CASE WHEN (o).mode <> 'delivery' THEN (o).remarks END,
        'again', (o).remade_at IS NOT NULL,
        'paidAt', public.ms(COALESCE((o).remade_at, (o).paid_at, (o).created_at)), 'prepStartAt', public.ms(public.prep_start_at(o)),
        'collectAt', CASE WHEN (o).pickup_when = 'scheduled' THEN public.ms((o).collect_at) END,
        'startedAt', public.ms(CASE WHEN (o).status IN ('scheduled', 'confirmed') OR ((o).mode = 'dinein' AND (o).status = 'preparing') THEN (o).started_at
          ELSE COALESCE((o).started_at, (o).status_changed_at) END),
        'readyAt', public.ms((o).ready_at),
        'lines', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', l.key, 'station', l.station, 'qty', l.qty, 'crossed', COALESCE(m.crossed, false),
            'dishId', l.line -> 'dishId', 'choices', l.line -> 'choices', 'name', l.line -> 'name', 'options', l.line -> 'options') ORDER BY l.n), '[]'::jsonb)
          FROM public.kitchen_lines((o).id, (o).lines) l LEFT JOIN public.kitchen_marks m ON m.order_id = (o).id AND m.line_key = l.key WHERE l.qty > 0),
        'ready', (SELECT COALESCE(jsonb_agg(jsonb_build_object('station', k.station, 'press', k.press_id, 'at', public.ms(k.ready_at), 'settled', k.settled)), '[]'::jsonb)
          FROM public.kitchen_stations k WHERE k.order_id = (o).id),
        'notices', (SELECT COALESCE(jsonb_agg(jsonb_build_object('id', n.id, 'station', n.station, 'items', n.items) ORDER BY n.id), '[]'::jsonb)
          FROM public.kitchen_notices n WHERE n.order_id = (o).id AND n.seen_at IS NULL AND n.at > now() - interval '1 day')
      )) FROM here), '[]'::jsonb))
    FROM public.branches b WHERE b.id = p_branch_id);
END $$;

-- ===== Steps that can be undone =====
CREATE FUNCTION public.step_json(p_step public.handover_steps, p_actor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_step.id IS NOT NULL THEN jsonb_build_object('id', p_step.id, 'kind', p_step.kind, 'at', public.ms(p_step.at), 'by', p_step.actor_name, 'device', p_step.device_name,
    'mine', p_step.actor_id = p_actor) || (p_step.details - 'decidedBy') END
$$;
-- Notes what somebody did. Whoever calls this has locked the order and looked that it can be done.
CREATE FUNCTION public.start_step(p_order public.orders, p_kind text, p_details jsonb, p_id uuid, p_actor uuid, p_desk uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_step public.handover_steps;
BEGIN
  INSERT INTO public.handover_steps (id, order_id, kind, actor_id, actor_name, actor_role, device_id, device_name, details)
    SELECT p_id, p_order.id, p_kind, p_actor, public.staff_name(p_actor), public.staff_role_at(p_actor, p_order.branch_id), d.id, d.name, p_details
    FROM (SELECT public.device_of(p_desk) AS id) x LEFT JOIN public.staff_devices d ON d.id = x.id
    RETURNING * INTO v_step;
  PERFORM public.ring_staff_at(p_order.branch_id);
  RETURN public.step_json(v_step, p_actor);
END $$;

-- The rider has the order from now on.
CREATE FUNCTION public.rider_takes(p_order_id uuid, p_at timestamptz) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_door timestamptz;
BEGIN
  SELECT p_at + make_interval(secs => 30, mins => GREATEST(COALESCE(travel_minutes, 10), 1)) INTO v_door FROM public.orders WHERE id = p_order_id;
  UPDATE public.rider_assignments SET handed_at = p_at, arrived_at = COALESCE(arrived_at, p_at), door_at = v_door WHERE order_id = p_order_id AND ended_at IS NULL;
  -- When it left too late for what the customer was promised, they see the new time.
  UPDATE public.orders SET status = 'picked_up', status_changed_at = p_at,
      eta_from = CASE WHEN v_door > eta_to THEN v_door - interval '5 minutes' ELSE eta_from END,
      eta_to = CASE WHEN v_door > eta_to THEN v_door + interval '5 minutes' ELSE eta_to END
    WHERE id = p_order_id;
END $$;

-- What was done more than five seconds ago now counts. Like settle_kitchen, which calls this, it does each only once.
-- Says with how many orders that was so.
CREATE FUNCTION public.settle_handover(p_order_id uuid DEFAULT NULL) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_step public.handover_steps;
  v_failure public.delivery_failures;
  v_eta timestamptz;
  v_count integer := 0;
BEGIN
  FOR v_order IN
    SELECT o.* FROM public.orders o
      WHERE o.id IN (SELECT s.order_id FROM public.handover_steps s
                     WHERE s.state = 'waiting' AND s.at <= now() - interval '5 seconds' AND (p_order_id IS NULL OR s.order_id = p_order_id))
      ORDER BY o.id FOR UPDATE SKIP LOCKED
  LOOP
    -- It may have been undone, or settled by somebody else, just before this got the lock.
    UPDATE public.handover_steps SET state = 'done', ended_at = now()
      WHERE order_id = v_order.id AND state = 'waiting' AND at <= now() - interval '5 seconds' RETURNING * INTO v_step;
    CONTINUE WHEN NOT FOUND;
    v_count := v_count + 1;
    SELECT * INTO v_failure FROM public.delivery_failures WHERE order_id = v_order.id AND ended_at IS NULL;

    IF v_step.kind = 'collected' AND v_order.payment_status = 'paid'
       AND ((v_order.mode = 'pickup' AND v_order.status = 'ready') OR (v_failure.returned_at IS NOT NULL AND v_failure.decision = 'hold')) THEN
      PERFORM public.note_step(v_step, 'collected', v_step.details, v_order.status, 'done');
      UPDATE public.orders SET status = 'done', status_changed_at = v_step.at WHERE id = v_order.id;

    ELSIF v_step.kind = 'handed' AND v_order.status IN ('ready', 'rider_assigned') AND v_order.payment_status = 'paid' AND EXISTS (
        SELECT 1 FROM public.rider_assignments a WHERE a.id = (v_step.details ->> 'assignmentId')::uuid AND a.ended_at IS NULL) THEN
      UPDATE public.rider_assignments SET seen_by = v_step.actor_id WHERE order_id = v_order.id AND ended_at IS NULL AND arrived_at IS NULL;
      PERFORM public.note_step(v_step, 'handed', v_step.details - 'assignmentId', v_order.status, 'picked_up');
      PERFORM public.rider_takes(v_order.id, v_step.at);

    ELSIF v_step.kind = 'retry' AND v_failure.id IS NOT NULL AND v_failure.decision IS NULL THEN
      v_eta := to_timestamp((v_step.details ->> 'eta')::numeric / 1000);
      UPDATE public.delivery_failures SET decision = 'retry', decided_at = v_step.at, decided_by = (v_step.details ->> 'decidedBy')::uuid,
          decided_name = v_step.details ->> 'decidedName', decided_role = v_step.details ->> 'decidedRole',
          customer = CASE WHEN v_step.details ->> 'answered' = 'true' THEN 'answered' ELSE customer END,
          customer_at = CASE WHEN v_step.details ->> 'answered' = 'true' THEN v_step.at ELSE customer_at END,
          staff_calls = staff_calls + CASE WHEN v_step.details ->> 'answered' = 'true' THEN 1 ELSE 0 END, ended_at = now()
        WHERE id = v_failure.id;
      PERFORM public.note_step(v_step, CASE WHEN v_step.details ->> 'answered' = 'true' THEN 'answered' ELSE 'decided' END,
        jsonb_build_object('choice', 'retry', 'name', v_step.details -> 'decidedName', 'role', v_step.details -> 'decidedRole'), v_order.status, 'on_the_way');
      UPDATE public.rider_assignments SET door_at = v_eta WHERE order_id = v_order.id AND ended_at IS NULL;
      PERFORM public.forget_news(v_order, 'delivery_arrived');
      PERFORM set_config('mochi.put_back', v_order.id::text, true);
      UPDATE public.orders SET status = 'on_the_way', status_changed_at = v_step.at, eta_from = v_eta - interval '5 minutes', eta_to = v_eta + interval '5 minutes' WHERE id = v_order.id;
      PERFORM set_config('mochi.put_back', '', true);
      PERFORM public.tell_customer(v_order, v_failure.id, 'delivery_retry', jsonb_build_object('time', public.clock_words(v_eta)));

    ELSIF v_step.kind = 'hold' AND v_failure.id IS NOT NULL AND v_failure.decision IS NULL THEN
      UPDATE public.delivery_failures SET decision = 'hold', decided_at = v_step.at, decided_by = (v_step.details ->> 'decidedBy')::uuid,
          decided_name = v_step.details ->> 'decidedName', decided_role = v_step.details ->> 'decidedRole',
          rider = CASE WHEN rider = 'waiting' THEN 'returning' ELSE rider END,
          rider_since = CASE WHEN rider = 'waiting' THEN v_step.at ELSE rider_since END,
          back_at = COALESCE(back_at, to_timestamp((v_step.details ->> 'backAt')::numeric / 1000))
        WHERE id = v_failure.id;
      PERFORM public.note_step(v_step, 'decided', jsonb_build_object('choice', 'hold', 'name', v_step.details -> 'decidedName', 'role', v_step.details -> 'decidedRole'), v_order.status, v_order.status);
      PERFORM public.ring_staff_at(v_order.branch_id);
      PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);

    ELSE
      -- It was cancelled or refunded in the meantime.
      UPDATE public.handover_steps SET state = 'dropped' WHERE id = v_step.id;
      PERFORM public.ring_staff_at(v_order.branch_id);
    END IF;
  END LOOP;
  RETURN v_count;
END $$;

-- As it was, and what was handed over counts in the same way.
CREATE OR REPLACE FUNCTION public.settle_kitchen(p_order_id uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order record;
BEGIN
  FOR v_order IN
    SELECT o.id, o.branch_id, o.dining_session_id FROM public.orders o
      WHERE o.id IN (SELECT k.order_id FROM public.kitchen_stations k
                     WHERE NOT k.settled AND k.ready_at <= now() - interval '5 seconds' AND (p_order_id IS NULL OR k.order_id = p_order_id))
      ORDER BY o.id FOR UPDATE SKIP LOCKED
  LOOP
    -- It may have been undone, or settled by somebody else, just before this got the lock.
    UPDATE public.kitchen_stations SET settled = true
      WHERE order_id = v_order.id AND NOT settled AND ready_at <= now() - interval '5 seconds';
    IF FOUND AND NOT public.finish_kitchen(v_order.id) THEN
      PERFORM public.ring_staff_at(public.branch_of(v_order.branch_id, v_order.dining_session_id));
    END IF;
  END LOOP;
  PERFORM public.settle_handover(p_order_id);
END $$;

-- As it was. What was handed to a customer or a rider also counts for them, once it cannot be undone any more.
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders(p_user_id uuid, p_guest_token uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_count integer;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
  PERFORM public.settle_kitchen(o.id) FROM public.orders o
    WHERE ((o.status = 'preparing' AND EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = o.id AND NOT k.settled))
        OR (o.status IN ('ready', 'rider_assigned', 'arrived') AND EXISTS (SELECT 1 FROM public.handover_steps s WHERE s.order_id = o.id AND s.state = 'waiting')))
      AND ((p_user_id IS NOT NULL AND o.user_id = p_user_id)
        OR (p_user_id IS NULL AND o.user_id IS NULL AND o.guest_token = p_guest_token));
  PERFORM public.advance_counter_payment(x.id) FROM (
    SELECT p.id FROM public.counter_payments p
      WHERE p.state IN ('waiting', 'checking') AND (p.demo_answer IS NOT NULL OR p.expires_at <= now())
        AND (p.user_id = p_user_id OR p.id IN (SELECT s.paying_id FROM public.dining_sessions s
          WHERE s.paying_id IS NOT NULL AND (s.user_id = p_user_id OR (p_user_id IS NULL AND s.guest_token = p_guest_token))))
      ORDER BY p.id) x;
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
END $function$;

-- Takes back what this person did, for as long as nobody was told of it.
CREATE FUNCTION public.undo_handover(p_actor uuid, p_step_id uuid, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_step public.handover_steps;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = (SELECT order_id FROM public.handover_steps WHERE id = p_step_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  SELECT * INTO v_step FROM public.handover_steps WHERE id = p_step_id FOR UPDATE;
  IF v_step.actor_id <> p_actor OR NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  IF v_step.state = 'undone' THEN RETURN 'undone'; END IF;
  -- A tap within the five seconds may take a moment to get here.
  IF v_step.state <> 'waiting' OR v_step.at <= clock_timestamp() - interval '8 seconds' THEN RETURN 'too_late'; END IF;
  UPDATE public.handover_steps SET state = 'undone', ended_at = now() WHERE id = p_step_id;
  PERFORM public.ring_staff_at(v_order.branch_id);
  RETURN 'undone';
END $$;

-- Who had an order handed over already, when and where: for whoever is about to do it again.
CREATE FUNCTION public.handed_before(p_order_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(
    (SELECT jsonb_build_object('by', s.actor_name, 'at', public.ms(s.at), 'device', s.device_name, 'rider', s.details -> 'rider')
      FROM public.handover_steps s WHERE s.order_id = p_order_id AND s.state = 'waiting' AND s.kind IN ('collected', 'handed')),
    (SELECT jsonb_build_object('by', e.actor_name, 'at', public.ms(e.at), 'device', e.device_name, 'rider', e.details -> 'rider')
      FROM public.order_events e WHERE e.order_id = p_order_id AND e.kind IN ('collected', 'handed') ORDER BY e.at DESC, e.id DESC LIMIT 1),
    (SELECT jsonb_build_object('by', NULL, 'at', public.ms(COALESCE(o.completed_at, o.status_changed_at)), 'device', NULL, 'rider', o.rider_name)
      FROM public.orders o WHERE o.id = p_order_id))
$$;

-- ===== Who collects it =====
-- Finds an order by the number the customer says, among today's at this branch, or by what their QR code says. Both are
-- looked up here, so no page can claim that it read a code. p_request_id is made by the page for each code it read.
CREATE FUNCTION public.find_pickup(p_actor uuid, p_branch_id uuid, p_number text, p_order_id uuid, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_number text;
  v_held boolean;
BEGIN
  IF p_branch_id IS NULL OR NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  PERFORM public.settle_kitchen();
  IF p_order_id IS NOT NULL THEN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND status <> 'awaiting_payment';
  ELSE
    SELECT * INTO v_order FROM public.orders WHERE branch_id = p_branch_id AND pickup_date = (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date AND pickup_no = 'P' || p_number;
  END IF;
  v_held := v_order.mode = 'delivery' AND EXISTS (SELECT 1 FROM public.delivery_failures f WHERE f.order_id = v_order.id AND f.decision = 'hold');
  IF v_order.id IS NULL OR NOT (v_order.mode = 'pickup' OR v_held) THEN RETURN '{"result": "none"}'; END IF;
  v_number := COALESCE(v_order.pickup_no, '#' || regexp_replace(v_order.order_no, '^.*-', ''));
  IF v_order.branch_id IS DISTINCT FROM p_branch_id THEN
    RETURN jsonb_build_object('result', 'elsewhere', 'number', v_number, 'branchId', v_order.branch_id);
  END IF;
  IF v_order.status = 'done' OR public.leaving_at(v_order) IS NOT NULL THEN
    RETURN public.handed_before(v_order.id) || jsonb_build_object('result', 'collected', 'number', v_number);
  END IF;
  IF v_order.status IN ('cancelled', 'delivery_failed') THEN RETURN jsonb_build_object('result', 'cancelled', 'number', v_number); END IF;
  IF p_order_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id) THEN
    PERFORM public.note_order(v_order.id, 'scanned', p_actor, p_desk, p_request_id => p_request_id);
  END IF;
  RETURN jsonb_build_object('result', 'found', 'number', v_number, 'orderId', v_order.id);
END $$;

-- Gives an order to whoever collects it: once, and only when all of it is ready and paid for. p_scan is the code that was
-- read for it (find_pickup); without one they were asked for the name on the order.
CREATE FUNCTION public.collect_order(p_actor uuid, p_order_id uuid, p_scan uuid, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_failure public.delivery_failures;
  v_step public.handover_steps;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  SELECT * INTO v_step FROM public.handover_steps WHERE id = p_request_id AND order_id = p_order_id;
  IF FOUND THEN RETURN jsonb_build_object('result', 'done', 'step', public.step_json(v_step, p_actor)); END IF;
  SELECT * INTO v_failure FROM public.delivery_failures WHERE order_id = p_order_id AND ended_at IS NULL;
  IF v_order.status = 'done' OR public.leaving_at(v_order) IS NOT NULL THEN RETURN public.handed_before(p_order_id) || '{"result": "already"}'; END IF;
  IF v_order.status IN ('cancelled', 'delivery_failed') OR v_order.payment_status <> 'paid' THEN RETURN '{"result": "closed"}'; END IF;
  IF NOT ((v_order.mode = 'pickup' AND v_order.status = 'ready') OR (v_order.mode = 'delivery' AND v_failure.decision = 'hold' AND v_failure.returned_at IS NOT NULL)) THEN
    RETURN '{"result": "not_ready"}';
  END IF;
  RETURN jsonb_build_object('result', 'done', 'step', public.start_step(v_order, 'collected', jsonb_build_object('checked',
    CASE WHEN EXISTS (SELECT 1 FROM public.order_events e WHERE e.request_id = p_scan AND e.order_id = p_order_id AND e.kind = 'scanned' AND e.actor_id = p_actor AND e.at > now() - interval '1 hour')
      THEN 'qr' ELSE 'name' END), p_request_id, p_actor, p_desk));
END $$;

-- Somebody called the customer from the shop phone, because their order has been waiting for long.
CREATE FUNCTION public.note_call(p_actor uuid, p_order_id uuid, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id) THEN RETURN 'noted'; END IF;
  IF v_order.mode NOT IN ('pickup', 'delivery') OR v_order.status IN ('done', 'cancelled', 'delivery_failed') THEN RETURN 'changed'; END IF;
  PERFORM public.note_order(p_order_id, 'called', p_actor, p_desk, p_request_id => p_request_id);
  PERFORM public.ring_staff_at(v_order.branch_id);
  RETURN 'noted';
END $$;

-- ===== Riders =====
-- Gives a delivery to its rider: only when all of it is ready, to the rider who is to take it now (p_assignment_id is the
-- one the page showed), and only once that rider is there. p_here says that staff see the rider, when the app has not told yet.
CREATE FUNCTION public.hand_to_rider(p_actor uuid, p_order_id uuid, p_assignment_id uuid, p_here boolean, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_rider public.rider_assignments;
  v_step public.handover_steps;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.mode <> 'delivery' THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  SELECT * INTO v_step FROM public.handover_steps WHERE id = p_request_id AND order_id = p_order_id;
  IF FOUND THEN RETURN jsonb_build_object('result', 'done', 'step', public.step_json(v_step, p_actor)); END IF;
  IF v_order.status IN ('picked_up', 'on_the_way', 'arrived', 'done') OR public.leaving_at(v_order) IS NOT NULL THEN
    RETURN public.handed_before(p_order_id) || '{"result": "already"}';
  END IF;
  IF v_order.status IN ('cancelled', 'delivery_failed') OR v_order.payment_status <> 'paid' THEN RETURN '{"result": "closed"}'; END IF;
  SELECT * INTO v_rider FROM public.rider_assignments WHERE order_id = p_order_id AND ended_at IS NULL;
  IF v_rider.id IS NULL OR v_rider.id IS DISTINCT FROM p_assignment_id THEN RETURN '{"result": "replaced"}'; END IF;
  IF v_order.status NOT IN ('ready', 'rider_assigned') THEN RETURN '{"result": "not_ready"}'; END IF;
  IF v_rider.arrived_at IS NULL AND NOT COALESCE(p_here, false) THEN RETURN '{"result": "not_here"}'; END IF;
  RETURN jsonb_build_object('result', 'done', 'step', public.start_step(v_order, 'handed',
    jsonb_build_object('assignmentId', v_rider.id, 'rider', v_rider.rider_name, 'plate', v_rider.rider_plate, 'seen', v_rider.arrived_at IS NULL), p_request_id, p_actor, p_desk));
END $$;

-- Asks for another rider: because the order number or the plate does not match, or because this one has kept the finished
-- order waiting for too long. The one before may not take it any more.
CREATE FUNCTION public.replace_rider(p_actor uuid, p_order_id uuid, p_assignment_id uuid, p_reason text, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_rider public.rider_assignments;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_order.mode <> 'delivery' THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id) THEN RETURN '{"result": "done"}'; END IF;
  IF v_order.status IN ('picked_up', 'on_the_way', 'arrived', 'done') OR public.leaving_at(v_order) IS NOT NULL THEN
    RETURN public.handed_before(p_order_id) || '{"result": "already"}';
  END IF;
  SELECT * INTO v_rider FROM public.rider_assignments WHERE order_id = p_order_id AND ended_at IS NULL;
  IF v_rider.id IS NULL OR v_rider.id IS DISTINCT FROM p_assignment_id OR v_order.status IN ('cancelled', 'delivery_failed') THEN RETURN '{"result": "replaced"}'; END IF;
  IF p_reason = 'late' AND (v_rider.arrived_at IS NOT NULL OR v_order.ready_at IS NULL OR GREATEST(v_order.ready_at, v_rider.assigned_at)
       > now() - make_interval(mins => (SELECT handover_warn_minutes FROM public.cafe_settings LIMIT 1))) THEN
    RETURN '{"result": "too_early"}';
  END IF;
  UPDATE public.rider_assignments SET ended_at = now(), end_reason = CASE WHEN p_reason = 'late' THEN 'late' ELSE 'mismatch' END, ended_by = p_actor WHERE id = v_rider.id;
  UPDATE public.orders SET rider_name = NULL, rider_plate = NULL WHERE id = p_order_id;
  PERFORM public.note_order(p_order_id, 'rider_replaced', p_actor, p_desk, jsonb_build_object('rider', v_rider.rider_name, 'plate', v_rider.rider_plate,
    'reason', CASE WHEN p_reason = 'late' THEN 'late' ELSE 'mismatch' END), p_request_id => p_request_id);
  PERFORM public.ring_staff_at(v_order.branch_id);
  PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  RETURN '{"result": "done"}';
END $$;

-- The rider could not hand it over. A real delivery service would tell us this.
CREATE FUNCTION public.report_undelivered(p_order public.orders, p_calls integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_failure public.delivery_failures;
BEGIN
  INSERT INTO public.delivery_failures (order_id, rider_name, rider_calls) VALUES (p_order.id, p_order.rider_name, p_calls) RETURNING * INTO v_failure;
  PERFORM public.note_order(p_order.id, 'failed', p_details => jsonb_build_object('rider', p_order.rider_name, 'calls', p_calls));
  PERFORM public.tell_customer(p_order, v_failure.id, 'delivery_unreached');
  PERFORM public.ring_staff_at(p_order.branch_id);
  PERFORM public.ring_customer(p_order.user_id, p_order.guest_token);
END $$;

-- Takes one demo delivery as far as its time has come, on this clock: a rider is found, comes to the branch, and once staff
-- handed the order over, brings it to the customer or back. Only the kitchen and staff do the rest. With p_force (the demo's
-- own button) it goes one step further at once, whoever would have to do that.
CREATE FUNCTION public.advance_delivery(p_order_id uuid, p_force boolean DEFAULT false) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_rider public.rider_assignments;
  v_failure public.delivery_failures;
  v_start timestamptz;
  v_next text;
  v_due timestamptz;
  v_at timestamptz;
  v_count integer := 0;
  -- What staff did with it counts first. Its customer may be the only one who still looks.
  v_settled integer := public.settle_handover(p_order_id);
BEGIN
  IF p_force THEN
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  ELSE
    -- Somebody else who looks at the same time does it.
    SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE SKIP LOCKED;
  END IF;
  IF NOT FOUND OR v_order.mode <> 'delivery' OR NOT v_order.delivery_simulated
     -- What a rider has goes on, also when its money was given back.
     OR NOT (v_order.payment_status = 'paid' OR (v_order.payment_status = 'refunded' AND v_order.status IN ('picked_up', 'on_the_way', 'arrived')))
     OR EXISTS (SELECT 1 FROM public.handover_steps WHERE order_id = p_order_id AND state = 'waiting') THEN
    RETURN v_settled;
  END IF;
  v_start := COALESCE(v_order.remade_at, v_order.paid_at, v_order.created_at);
  LOOP
    SELECT * INTO v_rider FROM public.rider_assignments WHERE order_id = p_order_id AND ended_at IS NULL;
    SELECT * INTO v_failure FROM public.delivery_failures WHERE order_id = p_order_id AND ended_at IS NULL;
    v_next := NULL;
    v_due := NULL;
    IF v_failure.id IS NOT NULL THEN
      IF v_failure.rider = 'returning' THEN v_next := 'back'; v_due := v_failure.back_at; END IF;
    ELSIF v_order.status = 'picked_up' THEN
      v_next := 'on_the_way'; v_due := v_order.status_changed_at + interval '30 seconds';
    ELSIF v_order.status = 'on_the_way' THEN
      v_next := 'arrived'; v_due := COALESCE(v_rider.door_at, v_order.status_changed_at + make_interval(mins => GREATEST(COALESCE(v_order.travel_minutes, 10), 1)));
    ELSIF v_order.status = 'arrived' THEN
      v_next := 'done'; v_due := v_order.status_changed_at + interval '60 seconds';
    ELSIF v_order.status IN ('confirmed', 'preparing') AND p_force THEN
      v_next := CASE v_order.status WHEN 'confirmed' THEN 'preparing' ELSE 'ready' END;
    ELSIF v_order.status IN ('confirmed', 'preparing', 'ready', 'rider_assigned') THEN
      IF v_rider.id IS NULL THEN
        v_next := 'found'; v_due := GREATEST(v_start, (SELECT max(a.ended_at) FROM public.rider_assignments a WHERE a.order_id = p_order_id)) + interval '60 seconds';
      ELSIF v_rider.arrived_at IS NULL THEN
        v_next := 'here'; v_due := v_rider.due_at;
      ELSIF p_force THEN
        v_next := 'picked_up';
      END IF;
    END IF;
    EXIT WHEN v_next IS NULL;
    IF v_due <= now() THEN v_at := v_due;
    ELSIF p_force AND v_count = 0 THEN v_at := now();
    ELSE EXIT; END IF;

    IF v_next = 'back' THEN
      UPDATE public.delivery_failures SET rider = 'back', rider_since = v_at, back_at = v_at WHERE id = v_failure.id;
    ELSIF v_next = 'found' THEN
      -- Somebody who was not asked for this order yet, and has nothing else to do.
      INSERT INTO public.rider_assignments (order_id, rider_id, rider_name, rider_plate, assigned_at, due_at)
        SELECT p_order_id, r.id, r.name, r.plate, v_at, GREATEST(v_at + interval '5 minutes', v_start + make_interval(mins => COALESCE(v_order.prep_minutes, 15)))
        FROM public.riders r WHERE r.active
        ORDER BY EXISTS (SELECT 1 FROM public.rider_assignments a WHERE a.order_id = p_order_id AND a.rider_id = r.id),
          (SELECT count(*) FROM public.rider_assignments a WHERE a.rider_id = r.id AND a.ended_at IS NULL), md5(r.id::text || p_order_id::text)
        LIMIT 1 RETURNING * INTO v_rider;
      EXIT WHEN NOT FOUND;
      UPDATE public.orders SET rider_name = v_rider.rider_name, rider_plate = v_rider.rider_plate WHERE id = p_order_id RETURNING * INTO v_order;
      PERFORM public.note_order(p_order_id, 'rider_found', p_details => jsonb_build_object('rider', v_rider.rider_name, 'plate', v_rider.rider_plate), p_at => v_at);
    ELSIF v_next = 'here' THEN
      UPDATE public.rider_assignments SET arrived_at = v_at WHERE id = v_rider.id;
      PERFORM public.note_order(p_order_id, 'rider_here', p_details => jsonb_build_object('rider', v_rider.rider_name), p_at => v_at);
    ELSIF v_next = 'picked_up' THEN
      PERFORM public.note_order(p_order_id, 'handed', p_details => jsonb_build_object('rider', v_rider.rider_name), p_at => v_at, p_from => v_order.status, p_to => v_next);
      PERFORM public.rider_takes(p_order_id, v_at);
      SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
    ELSE
      IF v_next IN ('arrived', 'done') THEN
        PERFORM public.note_order(p_order_id, CASE v_next WHEN 'done' THEN 'delivered' ELSE v_next END, p_details => jsonb_build_object('rider', v_order.rider_name),
          p_at => v_at, p_from => v_order.status, p_to => v_next);
      END IF;
      UPDATE public.orders SET status = v_next, status_changed_at = v_at WHERE id = p_order_id RETURNING * INTO v_order;
    END IF;
    v_count := v_count + 1;
    EXIT WHEN p_force OR v_order.status = 'done';
  END LOOP;
  IF v_count > 0 THEN
    PERFORM public.ring_staff_at(v_order.branch_id);
    PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  END IF;
  RETURN v_settled + v_count;
END $$;

CREATE OR REPLACE FUNCTION public.advance_delivery_orders(p_user_id uuid, p_guest_token uuid, p_force_order_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_id uuid;
  v_changed integer := 0;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
  FOR v_id IN
    SELECT id FROM public.orders
      WHERE mode = 'delivery' AND delivery_simulated
        AND status IN ('confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'arrived')
        AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
          OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
      -- The one somebody waits for first: it is the only one this waits for.
      ORDER BY id IS NOT DISTINCT FROM p_force_order_id DESC, created_at, id
  LOOP
    v_changed := v_changed + public.advance_delivery(v_id, v_id IS NOT DISTINCT FROM p_force_order_id);
  END LOOP;
  RETURN v_changed;
END $function$;

-- Two things that go wrong, for trying out the demo with one's own order: the rider takes long to get to the branch ('late'),
-- or stands at the door and nobody answers ('unreached').
CREATE FUNCTION public.demo_delivery(p_user_id uuid, p_guest_token uuid, p_order_id uuid, p_what text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND mode = 'delivery' AND delivery_simulated AND payment_status = 'paid'
    AND ((p_user_id IS NOT NULL AND user_id = p_user_id) OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token)) FOR UPDATE;
  IF NOT FOUND OR EXISTS (SELECT 1 FROM public.delivery_failures WHERE order_id = p_order_id AND ended_at IS NULL) THEN RETURN false; END IF;
  IF p_what = 'late' AND v_order.status IN ('confirmed', 'preparing', 'ready', 'rider_assigned') THEN
    UPDATE public.rider_assignments SET due_at = GREATEST(due_at, now() + interval '45 minutes') WHERE order_id = p_order_id AND ended_at IS NULL AND arrived_at IS NULL;
    IF NOT FOUND THEN RETURN false; END IF;
    PERFORM public.ring_staff_at(v_order.branch_id);
    RETURN true;
  ELSIF p_what = 'unreached' AND v_order.status IN ('on_the_way', 'arrived') THEN
    IF v_order.status = 'on_the_way' THEN
      PERFORM public.note_order(p_order_id, 'arrived', p_details => jsonb_build_object('rider', v_order.rider_name), p_from => v_order.status, p_to => 'arrived');
      UPDATE public.orders SET status = 'arrived' WHERE id = p_order_id RETURNING * INTO v_order;
    END IF;
    PERFORM public.report_undelivered(v_order, 2);
    RETURN true;
  END IF;
  RETURN false;
END $$;

-- ===== It did not reach its customer =====
-- What can be given back for it: all that was paid and not given back yet, without the delivery fee.
CREATE FUNCTION public.undelivered_sen(p_order public.orders) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.payment_status = 'paid' THEN GREATEST((p_order.total - p_order.delivery_fee) * 100 - p_order.refunded_sen, 0) ELSE 0 END
$$;
-- What can be decided about it now. Somebody who answered can get it, one way or another; for somebody who did not, it is
-- kept, paid back or closed. A rider can only try again with the food still in the bag, and it is kept only once.
CREATE FUNCTION public.failure_options(p_order public.orders, p_failure public.delivery_failures) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE
    WHEN p_failure.id IS NULL OR p_failure.ended_at IS NOT NULL OR EXISTS (SELECT 1 FROM public.handover_steps s WHERE s.order_id = p_order.id AND s.state = 'waiting') THEN '{}'::text[]
    WHEN p_failure.decision IS NULL AND p_failure.customer IN ('answered', 'called_back') THEN ARRAY['retry', 'hold', 'remake'] || x.refund
    WHEN p_failure.decision IS NULL THEN ARRAY['hold'] || x.refund || ARRAY['closed']
    WHEN p_failure.decision = 'hold' AND p_failure.hold_until <= now() THEN x.refund || ARRAY['closed']
    ELSE '{}'::text[] END
  FROM (SELECT CASE WHEN public.undelivered_sen(p_order) > 0 THEN ARRAY['refund'] ELSE '{}'::text[] END AS refund) x
$$;
-- When the rider would be at the customer's again, and back at the branch.
CREATE FUNCTION public.retry_at(p_order public.orders, p_failure public.delivery_failures) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT now() + interval '5 minutes' + CASE p_failure.rider WHEN 'waiting' THEN interval '0'
    WHEN 'returning' THEN LEAST(now() - p_failure.rider_since, make_interval(mins => COALESCE(p_order.travel_minutes, 10)))
    ELSE make_interval(mins => COALESCE(p_order.travel_minutes, 10)) END
$$;
CREATE FUNCTION public.back_at(p_order public.orders, p_failure public.delivery_failures) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(p_failure.back_at, now() + make_interval(mins => COALESCE(p_order.travel_minutes, 10)))
$$;
-- Somebody decided already: who, what and when.
CREATE FUNCTION public.decided_before(p_order_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('result', 'decided') || COALESCE(
    (SELECT jsonb_build_object('by', s.details -> 'decidedName', 'role', s.details -> 'decidedRole', 'choice', s.kind, 'at', public.ms(s.at))
      FROM public.handover_steps s WHERE s.order_id = p_order_id AND s.state = 'waiting' AND s.kind IN ('retry', 'hold')),
    (SELECT jsonb_build_object('by', f.decided_name, 'role', f.decided_role, 'choice', f.decision, 'at', public.ms(f.decided_at))
      FROM public.delivery_failures f WHERE f.order_id = p_order_id ORDER BY f.reported_at DESC LIMIT 1), '{}'::jsonb)
$$;

-- What the customer said on the phone. 'answered': the rider tries again, which can be undone. 'no_answer': the rider brings
-- it back, and a manager has to decide. 'called_back': they can be reached after all.
CREATE FUNCTION public.note_customer(p_actor uuid, p_failure_id uuid, p_what text, p_note text, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_failure public.delivery_failures;
  v_step public.handover_steps;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = (SELECT order_id FROM public.delivery_failures WHERE id = p_failure_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  SELECT * INTO v_step FROM public.handover_steps WHERE id = p_request_id AND order_id = v_order.id;
  IF FOUND THEN RETURN jsonb_build_object('result', 'done', 'step', public.step_json(v_step, p_actor)); END IF;
  IF EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id AND order_id = v_order.id) THEN RETURN '{"result": "done"}'; END IF;
  SELECT * INTO v_failure FROM public.delivery_failures WHERE id = p_failure_id FOR UPDATE;
  -- As long as somebody can still decide, something can change about that.
  IF cardinality(public.failure_options(v_order, v_failure)) = 0 THEN RETURN public.decided_before(v_order.id); END IF;

  IF p_what = 'answered' THEN
    IF v_failure.customer <> 'unknown' OR v_failure.decision IS NOT NULL OR v_failure.returned_at IS NOT NULL THEN RETURN '{"result": "changed"}'; END IF;
    RETURN jsonb_build_object('result', 'done', 'step', public.start_step(v_order, 'retry', jsonb_build_object('answered', true, 'eta', public.ms(public.retry_at(v_order, v_failure)),
      'decidedBy', p_actor, 'decidedName', public.staff_name(p_actor), 'decidedRole', public.staff_role_at(p_actor, v_order.branch_id)), p_request_id, p_actor, p_desk));
  ELSIF p_what = 'no_answer' THEN
    IF v_failure.customer <> 'unknown' THEN RETURN '{"result": "changed"}'; END IF;
    UPDATE public.delivery_failures SET customer = 'no_answer', customer_at = now(), staff_calls = staff_calls + 1, asked_at = now(),
        -- With more than one manager there, any of them can.
        asked_name = (SELECT CASE WHEN count(*) = 1 THEN min(m.name) END FROM public.staff_assignments a JOIN public.staff_members m ON m.user_id = a.user_id
          WHERE a.branch_id = v_order.branch_id AND a.role = 'manager' AND a.active),
        rider = CASE WHEN rider = 'waiting' THEN 'returning' ELSE rider END, rider_since = CASE WHEN rider = 'waiting' THEN now() ELSE rider_since END,
        back_at = public.back_at(v_order, v_failure)
      WHERE id = p_failure_id;
  ELSIF p_what = 'called_back' THEN
    IF v_failure.customer = 'unknown' OR v_failure.decision IS NOT NULL THEN RETURN '{"result": "changed"}'; END IF;
    UPDATE public.delivery_failures SET customer = 'called_back', customer_at = now(), meeting_note = nullif(btrim(p_note), '') WHERE id = p_failure_id;
  ELSE
    RETURN '{"result": "changed"}';
  END IF;
  PERFORM public.note_order(v_order.id, p_what, p_actor, p_desk, p_request_id => p_request_id);
  PERFORM public.ring_staff_at(v_order.branch_id);
  PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  RETURN '{"result": "done"}';
END $$;

-- Whose PIN this is, if they may approve refunds at that branch; with p_own only their own counts. A wrong one counts as it
-- does when a tablet is opened (enter_pin), and in somebody's own browser for that person. Nobody is told whose it is.
CREATE FUNCTION public.manager_pin(p_actor uuid, p_branch_id uuid, p_pin text, p_own boolean, p_desk uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_user uuid;
  v_left integer;
BEGIN
  IF p_own AND NOT EXISTS (SELECT 1 FROM public.staff_pins WHERE user_id = p_actor) THEN RETURN '{"result": "none"}'; END IF;
  IF p_desk IS NOT NULL THEN
    SELECT * INTO v_device FROM public.staff_devices WHERE id = public.device_of(p_desk) FOR NO KEY UPDATE;
    IF v_device.paused_at IS NOT NULL THEN RETURN '{"result": "paused"}'; END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('pin:' || p_actor::text, 0));
    v_left := public.own_pin_tries(p_actor);
    IF v_left <= 0 THEN RETURN '{"result": "paused"}'; END IF;
  END IF;
  SELECT p.user_id INTO v_user FROM public.staff_pins p JOIN auth.users u ON u.id = p.user_id
    WHERE p.pin_hash = public.pin_hash(p_pin) AND public.staff_role_can(public.staff_role_at(p.user_id, p_branch_id), 'refunds')
      AND (NOT p_own OR p.user_id = p_actor) AND (u.banned_until IS NULL OR u.banned_until < now());
  IF v_user IS NULL THEN
    IF p_desk IS NOT NULL THEN
      v_left := public.count_wrong_pin(v_device.id);
    ELSE
      PERFORM public.note_staff_change(p_actor, 'pin_wrong', p_actor, NULL, p_branch_id, NULL, NULL);
      v_left := v_left - 1;
    END IF;
    IF v_left <= 0 THEN RETURN '{"result": "paused"}'; END IF;
    RETURN jsonb_build_object('result', 'wrong', 'left', v_left);
  END IF;
  UPDATE public.staff_devices SET wrong_pins = 0 WHERE id = v_device.id;
  RETURN jsonb_build_object('result', 'ok', 'user', v_user);
END $$;

-- A manager comes to the cashier's tablet and types their PIN: for one decision about this order. They are not signed in.
CREATE FUNCTION public.approve_decision(p_actor uuid, p_failure_id uuid, p_pin text, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_failure public.delivery_failures;
  v_approval public.manager_approvals;
  v_pin jsonb;
  v_user uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = (SELECT order_id FROM public.delivery_failures WHERE id = p_failure_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  SELECT * INTO v_failure FROM public.delivery_failures WHERE id = p_failure_id;
  IF cardinality(public.failure_options(v_order, v_failure)) = 0 THEN RETURN public.decided_before(v_order.id); END IF;
  v_pin := public.manager_pin(p_actor, v_order.branch_id, p_pin, false, p_desk);
  IF v_pin ->> 'result' <> 'ok' THEN RETURN v_pin; END IF;
  v_user := (v_pin ->> 'user')::uuid;
  INSERT INTO public.manager_approvals (failure_id, manager_id, manager_name, manager_role, asked_by, device_id)
    VALUES (p_failure_id, v_user, public.staff_name(v_user), public.staff_role_at(v_user, v_order.branch_id), p_actor, public.device_of(p_desk)) RETURNING * INTO v_approval;
  PERFORM public.note_order(v_order.id, 'approved', p_actor, p_desk, jsonb_build_object('name', v_approval.manager_name, 'role', v_approval.manager_role));
  RETURN jsonb_build_object('result', 'approved', 'approval', v_approval.id, 'name', v_approval.manager_name, 'role', v_approval.manager_role);
END $$;

-- What becomes of it: 'retry', 'hold', 'remake', 'refund' or 'closed'. A manager decides, signed in or with their PIN at the
-- cashier's (p_approval). The first one counts, and everybody else is told whose that was. A refund needs the manager's own PIN.
CREATE FUNCTION public.decide_failure(p_actor uuid, p_failure_id uuid, p_choice text, p_reason text, p_note text, p_expected_sen integer, p_approval uuid, p_pin text,
  p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_failure public.delivery_failures;
  v_approval public.manager_approvals;
  v_step public.handover_steps;
  v_refund public.order_refunds;
  v_who uuid := p_actor;
  v_role text;
  v_pin jsonb;
  v_quote jsonb;
  v_sen integer;
  v_details jsonb;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = (SELECT order_id FROM public.delivery_failures WHERE id = p_failure_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF NOT public.staff_may(p_actor, CASE WHEN p_approval IS NULL THEN 'refunds' ELSE 'orders' END, v_order.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  -- The same request arriving twice.
  SELECT * INTO v_step FROM public.handover_steps WHERE id = p_request_id AND order_id = v_order.id;
  IF FOUND THEN RETURN jsonb_build_object('result', 'done', 'step', public.step_json(v_step, p_actor)); END IF;
  IF EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id AND order_id = v_order.id) THEN RETURN '{"result": "done"}'; END IF;

  SELECT * INTO v_failure FROM public.delivery_failures WHERE id = p_failure_id FOR UPDATE;
  IF cardinality(public.failure_options(v_order, v_failure)) = 0 THEN RETURN public.decided_before(v_order.id); END IF;
  IF p_approval IS NOT NULL THEN
    SELECT * INTO v_approval FROM public.manager_approvals WHERE id = p_approval AND failure_id = p_failure_id AND asked_by = p_actor
      AND device_id IS NOT DISTINCT FROM public.device_of(p_desk) AND used_at IS NULL AND expires_at > now() FOR UPDATE;
    -- They may have lost their role since.
    IF NOT FOUND OR NOT public.staff_role_can(public.staff_role_at(v_approval.manager_id, v_order.branch_id), 'refunds') THEN RETURN '{"result": "expired"}'; END IF;
    v_who := v_approval.manager_id;
  END IF;
  IF NOT p_choice = ANY (public.failure_options(v_order, v_failure)) THEN RETURN '{"result": "changed"}'; END IF;
  v_role := public.staff_role_at(v_who, v_order.branch_id);
  v_details := jsonb_build_object('choice', p_choice, 'name', public.staff_name(v_who), 'role', v_role);

  IF p_choice = 'refund' THEN
    IF EXISTS (SELECT 1 FROM public.order_refunds WHERE order_id = v_order.id AND state IN ('asked', 'approved', 'sending', 'failed')) THEN RETURN '{"result": "refunding"}'; END IF;
    v_sen := public.undelivered_sen(v_order);
    IF v_sen IS DISTINCT FROM p_expected_sen THEN RETURN jsonb_build_object('result', 'changed', 'amount', v_sen); END IF;
    IF p_approval IS NULL THEN
      IF p_pin IS NULL THEN RETURN '{"result": "expired"}'; END IF;
      v_pin := public.manager_pin(p_actor, v_order.branch_id, p_pin, true, p_desk);
      IF v_pin ->> 'result' <> 'ok' THEN RETURN v_pin; END IF;
    END IF;
  ELSIF p_choice = 'closed' AND (p_reason IS NULL OR (p_reason = 'other' AND nullif(btrim(p_note), '') IS NULL)) THEN
    RETURN '{"result": "changed"}';
  END IF;
  UPDATE public.manager_approvals SET used_at = now() WHERE id = v_approval.id;

  IF p_choice IN ('retry', 'hold') THEN
    RETURN jsonb_build_object('result', 'done', 'step', public.start_step(v_order, p_choice, jsonb_build_object(
      'eta', CASE WHEN p_choice = 'retry' THEN public.ms(public.retry_at(v_order, v_failure)) END, 'backAt', CASE WHEN p_choice = 'hold' THEN public.ms(public.back_at(v_order, v_failure)) END,
      'decidedBy', v_who, 'decidedName', public.staff_name(v_who), 'decidedRole', v_role), p_request_id, p_actor, p_desk));
  END IF;

  -- From here on it counts at once. The food comes back to the branch, and nobody gets it any more.
  UPDATE public.delivery_failures SET decision = p_choice, decided_at = now(), decided_by = v_who, decided_name = public.staff_name(v_who), decided_role = v_role,
      reason = CASE WHEN p_choice = 'closed' THEN p_reason END, reason_note = CASE WHEN p_choice = 'closed' AND p_reason = 'other' THEN btrim(p_note) END,
      rider = CASE WHEN rider = 'waiting' THEN 'returning' ELSE rider END, rider_since = CASE WHEN rider = 'waiting' THEN now() ELSE rider_since END, back_at = public.back_at(v_order, v_failure),
      ended_at = CASE WHEN p_choice = 'remake' THEN now() END
    WHERE id = p_failure_id;
  PERFORM public.note_order(v_order.id, 'decided', p_actor, p_desk, v_details || CASE WHEN p_choice = 'refund' THEN jsonb_build_object('amount', v_sen) ELSE '{}'::jsonb END,
    p_request_id => p_request_id, p_from => v_order.status, p_to => CASE WHEN p_choice = 'remake' THEN 'confirmed' ELSE 'delivery_failed' END);

  IF p_choice = 'remake' THEN
    -- The same order once more: nobody pays, earns or uses a coupon twice. Another rider takes it.
    UPDATE public.rider_assignments SET ended_at = now(), end_reason = 'remade', ended_by = v_who WHERE order_id = v_order.id AND ended_at IS NULL;
    DELETE FROM public.kitchen_stations WHERE order_id = v_order.id;
    DELETE FROM public.kitchen_marks WHERE order_id = v_order.id;
    PERFORM public.forget_news(v_order, 'delivery_ready', 'delivery_arrived');
    PERFORM set_config('mochi.put_back', v_order.id::text, true);
    UPDATE public.orders SET status = 'confirmed', remade_at = now(), started_at = NULL, ready_at = NULL, rider_name = NULL, rider_plate = NULL,
        eta_from = now() + make_interval(mins => COALESCE(eta_min_minutes, 30)), eta_to = now() + make_interval(mins => COALESCE(eta_max_minutes, 40))
      WHERE id = v_order.id;
    PERFORM set_config('mochi.put_back', '', true);
    PERFORM public.tell_customer(v_order, p_failure_id, 'delivery_remade');
  ELSIF p_choice = 'refund' THEN
    -- Everything that is left, less the delivery: the rider did come.
    v_quote := public.refund_quote(v_order.id, NULL);
    INSERT INTO public.order_refunds (request_id, branch_id, order_id, method, is_full, items, reason, gross_sen, coupon_sen, fee_sen, rounding_sen, amount_sen, points, coupon_back,
        state, asked_by, asked_name, approved_by, approved_name, approved_at, failure_id)
      VALUES (p_request_id, v_order.branch_id, v_order.id, v_quote ->> 'method', false, v_quote -> 'items', 'not_delivered', (v_quote ->> 'gross')::integer, (v_quote ->> 'coupon')::integer, 0,
        (v_quote ->> 'rounding')::integer, (v_quote ->> 'amount')::integer - (v_quote ->> 'fee')::integer, (v_quote ->> 'points')::integer, (v_quote ->> 'couponBack')::boolean,
        'sending', p_actor, public.staff_name(p_actor), v_who, public.staff_name(v_who), now(), p_failure_id) RETURNING * INTO v_refund;
    PERFORM public.note_refund(v_refund.id, v_who, 'refund_approved');
    PERFORM public.complete_refund(v_refund.id, p_actor);
    UPDATE public.orders SET status = 'delivery_failed' WHERE id = v_order.id;
  ELSE
    UPDATE public.orders SET status = 'delivery_failed' WHERE id = v_order.id;
    PERFORM public.tell_customer(v_order, p_failure_id, 'delivery_closed', jsonb_build_object('reason', public.close_words(p_reason, btrim(p_note))));
  END IF;
  RETURN '{"result": "done"}';
END $$;

-- Staff have the order in their hands again. From now on it is kept for its customer, who is told until when.
CREATE FUNCTION public.confirm_return(p_actor uuid, p_failure_id uuid, p_request_id uuid, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_failure public.delivery_failures;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = (SELECT order_id FROM public.delivery_failures WHERE id = p_failure_id) FOR UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', v_order.branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.order_events WHERE request_id = p_request_id) THEN RETURN 'done'; END IF;
  SELECT * INTO v_failure FROM public.delivery_failures WHERE id = p_failure_id FOR UPDATE;
  IF v_failure.decision IS DISTINCT FROM 'hold' OR v_failure.returned_at IS NOT NULL OR v_failure.ended_at IS NOT NULL THEN RETURN 'changed'; END IF;
  IF v_failure.rider <> 'back' THEN RETURN 'not_back'; END IF;
  UPDATE public.delivery_failures SET returned_at = now(), returned_by = p_actor, hold_until = now() + make_interval(mins => (SELECT hold_minutes FROM public.cafe_settings LIMIT 1))
    WHERE id = p_failure_id RETURNING * INTO v_failure;
  UPDATE public.rider_assignments SET ended_at = now(), end_reason = 'over', ended_by = p_actor WHERE order_id = v_order.id AND ended_at IS NULL;
  PERFORM public.note_order(v_order.id, 'returned', p_actor, p_desk, p_request_id => p_request_id);
  PERFORM public.tell_customer(v_order, p_failure_id, 'delivery_held', jsonb_build_object('time', public.clock_words(v_failure.hold_until)));
  PERFORM public.ring_staff_at(v_order.branch_id);
  PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  RETURN 'done';
END $$;

-- As it was. Nothing is given back another way while somebody still decides about an undelivered order, and the delivery
-- fee stays once that was decided.
CREATE OR REPLACE FUNCTION public.refund_base(p_order_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('paymentId', p.id, 'method', CASE WHEN o.mode = 'dinein' THEN COALESCE(p.method, 'cash') ELSE o.payment_method END,
    'paid', o.total * 100, 'refunded', o.refunded_sen,
    'done', COALESCE((SELECT jsonb_object_agg(d.key, d.qty) FROM (
      SELECT i ->> 'key' AS key, sum((i ->> 'qty')::integer) AS qty FROM public.order_refunds r CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i
      WHERE r.order_id = o.id AND r.state = 'completed' GROUP BY 1) d), '{}'::jsonb))
  FROM public.orders o
  LEFT JOIN public.dining_sessions s ON s.id = o.dining_session_id
  LEFT JOIN public.counter_payments p ON p.state = 'paid' AND (p.order_id = o.id
    OR p.id = (SELECT b.payment_id FROM public.counter_payment_bills b JOIN public.counter_payments q ON q.id = b.payment_id AND q.state = 'paid'
               WHERE b.session_id = o.dining_session_id LIMIT 1))
  WHERE o.id = p_order_id AND o.status <> 'awaiting_payment'
    AND CASE WHEN o.mode = 'dinein' THEN s.payment_status = 'paid' AND o.status <> 'cancelled' AND o.payment_status = 'offline'
             ELSE o.payment_status = 'paid' END
    AND NOT EXISTS (SELECT 1 FROM public.delivery_failures f WHERE f.order_id = o.id AND f.ended_at IS NULL AND f.decision IS DISTINCT FROM 'refund')
    AND NOT EXISTS (SELECT 1 FROM public.order_refunds r WHERE r.order_id = o.id AND r.failure_id IS NOT NULL AND r.state = 'completed')
$$;

-- ===== Everybody who waits for it =====
-- As it was. Of an order that did not reach them customers hear how it goes on instead (tell_customer), and one that came
-- back was collected, not delivered.
CREATE OR REPLACE FUNCTION public.notification_order_event()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE e text; j jsonb;
BEGIN
 j:=jsonb_build_object('orderId',NEW.id,'number',CASE WHEN NEW.mode='takeaway' THEN regexp_replace(NEW.order_no,'^.*-0?(?=\d{3})','T') ELSE coalesce(NEW.pickup_no,NEW.order_no) END,'mode',NEW.mode,'sessionId',NEW.dining_session_id,'amount',NEW.total);
 IF NEW.payment_status='refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_refunds r WHERE r.order_id=NEW.id AND r.state='completed' AND r.is_full) THEN
   e:='order_refunded'; j:=j||jsonb_build_object('couponRestored',NEW.coupon_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.coupons WHERE id=NEW.coupon_id AND used_at IS NULL));
  END IF;
 ELSIF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
  e:=CASE WHEN NEW.cancel_reason='payment_expired' THEN 'payment_expired' ELSE 'order_cancelled' END;
 ELSIF NEW.status='delivery_failed' AND OLD.status IS DISTINCT FROM NEW.status THEN
  IF NOT EXISTS(SELECT 1 FROM public.delivery_failures f WHERE f.order_id=NEW.id AND f.decision IS NOT NULL) THEN e:='delivery_failed'; END IF;
 ELSIF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.mode IN ('pickup','delivery') THEN e:='order_confirmed';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  e:=CASE WHEN NEW.status='ready' AND NEW.mode='pickup' THEN 'pickup_ready' WHEN NEW.status='ready' AND NEW.mode='dinein' THEN 'dinein_ready'
   WHEN NEW.status='ready' AND NEW.mode='takeaway' AND NEW.user_id IS NOT NULL THEN 'takeaway_ready' WHEN NEW.status='ready' AND NEW.mode='delivery' THEN 'delivery_ready'
   WHEN NEW.status='arrived' AND NEW.mode='delivery' THEN 'delivery_arrived'
   WHEN NEW.status='done' AND NEW.mode='delivery' THEN CASE WHEN EXISTS(SELECT 1 FROM public.delivery_failures f WHERE f.order_id=NEW.id AND f.decision='hold') THEN 'pickup_done' ELSE 'delivery_done' END
   WHEN NEW.status='done' AND NEW.mode='pickup' THEN 'pickup_done' END;
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders',e,'order:'||NEW.id||':'||e,j); END IF; RETURN NEW;
END $function$;

-- As it was. A rider is found after it was paid for (advance_delivery), not promised before.
CREATE OR REPLACE FUNCTION public.pay_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_branch public.branches;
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

  UPDATE public.orders SET
      status = 'confirmed', payment_status = 'paid', payment_method = p_method, paid_at = now(),
      eta_from = now() + make_interval(mins => COALESCE(eta_min_minutes, 30)),
      eta_to = now() + make_interval(mins => COALESCE(eta_max_minutes, 40)),
      delivery_simulated = true
    WHERE id = v_order.id;
  INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
    VALUES (v_order.id, p_method, 'paid', v_order.total,
            'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)));
  RETURN 'paid';
END $function$;

-- As it was. What the kitchen makes again was paid for and prepared once already: then staff decide, not the customer.
CREATE OR REPLACE FUNCTION public.cancel_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_reason text)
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
  IF v_order.status NOT IN ('awaiting_payment', 'confirmed') OR v_order.remade_at IS NOT NULL THEN RETURN 'too_late'; END IF;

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

-- ===== What the pages show =====
-- One order with everything about handing it over. Only for whoever works at the desk of its branch.
CREATE FUNCTION public.handover_json(p_order public.orders, p_actor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'id', p_order.id, 'branchId', p_order.branch_id, 'mode', p_order.mode, 'orderNo', p_order.order_no, 'pickupNo', p_order.pickup_no, 'status', p_order.status,
    'paidAt', public.ms(COALESCE(p_order.paid_at, p_order.created_at)), 'collectAt', CASE WHEN p_order.pickup_when = 'scheduled' THEN public.ms(p_order.collect_at) END,
    'prepStartAt', public.ms(public.prep_start_at(p_order)), 'startedAt', public.ms(CASE WHEN p_order.status NOT IN ('scheduled', 'confirmed') THEN COALESCE(p_order.started_at, p_order.status_changed_at) END),
    'readyAt', public.ms(p_order.ready_at), 'remadeAt', public.ms(p_order.remade_at), 'changedAt', public.ms(p_order.status_changed_at),
    'etaTo', public.ms(p_order.eta_to), 'name', p_order.customer_name, 'phone', p_order.customer_phone, 'street', p_order.delivery_address ->> 'line',
    'total', p_order.total, 'fee', p_order.delivery_fee, 'refundedSen', p_order.refunded_sen, 'payment', p_order.payment_status,
    'lines', (SELECT COALESCE(jsonb_agg(jsonb_build_object('key', l.key, 'dishId', l.line -> 'dishId', 'choices', l.line -> 'choices', 'qty', l.qty, 'name', l.line -> 'name', 'options', l.line -> 'options',
        'made', p_order.status NOT IN ('scheduled', 'confirmed', 'preparing') OR k.station IS NOT NULL) ORDER BY l.n), '[]'::jsonb)
      FROM public.kitchen_lines(p_order.id, p_order.lines) l LEFT JOIN public.kitchen_stations k ON k.order_id = p_order.id AND k.station = l.station AND k.settled WHERE l.qty > 0),
    'rider', (SELECT jsonb_build_object('id', a.id, 'name', a.rider_name, 'plate', a.rider_plate, 'assignedAt', public.ms(a.assigned_at), 'dueAt', public.ms(a.due_at),
        'arrivedAt', public.ms(a.arrived_at), 'handedAt', public.ms(a.handed_at), 'doorAt', public.ms(a.door_at))
      FROM public.rider_assignments a WHERE a.order_id = p_order.id AND a.ended_at IS NULL),
    'step', (SELECT public.step_json(s, p_actor) FROM public.handover_steps s WHERE s.order_id = p_order.id AND s.state = 'waiting'),
    'failure', (SELECT jsonb_build_object('id', f.id, 'at', public.ms(f.reported_at), 'riderName', f.rider_name, 'riderCalls', f.rider_calls, 'staffCalls', f.staff_calls,
        'customer', f.customer, 'customerAt', public.ms(f.customer_at), 'note', f.meeting_note, 'askedAt', public.ms(f.asked_at), 'askedName', f.asked_name,
        'rider', f.rider, 'backAt', public.ms(public.back_at(p_order, f)), 'retryAt', public.ms(public.retry_at(p_order, f)), 'returnedAt', public.ms(f.returned_at), 'holdUntil', public.ms(f.hold_until),
        'decision', f.decision, 'decidedAt', public.ms(f.decided_at), 'decidedBy', f.decided_name, 'decidedRole', f.decided_role, 'reason', f.reason, 'reasonNote', f.reason_note,
        'options', to_jsonb(public.failure_options(p_order, f)), 'refundSen', public.undelivered_sen(p_order), 'ended', f.ended_at IS NOT NULL,
        'refund', (SELECT jsonb_build_object('amount', r.amount_sen, 'by', r.approved_name, 'at', public.ms(r.approved_at)) FROM public.order_refunds r WHERE r.failure_id = f.id AND r.state = 'completed'))
      FROM public.delivery_failures f WHERE f.order_id = p_order.id ORDER BY f.reported_at DESC LIMIT 1),
    'events', (SELECT COALESCE(jsonb_agg(e.details || jsonb_build_object('id', e.id, 'kind', e.kind, 'at', public.ms(e.at), 'by', e.actor_name) ORDER BY e.at, e.id), '[]'::jsonb)
      FROM public.order_events e WHERE e.order_id = p_order.id AND e.kind NOT IN ('scanned', 'approved')))
$$;

-- All pickups and deliveries that are not over yet, at one branch, or for an admin (null) in the whole café.
CREATE FUNCTION public.handover_board(p_actor uuid, p_branch_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN NULL; END IF;
  PERFORM public.settle_kitchen();
  PERFORM public.advance_delivery(o.id) FROM public.orders o
    WHERE o.mode = 'delivery' AND o.delivery_simulated AND o.status IN ('confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'arrived')
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id);
  RETURN (SELECT jsonb_build_object('at', public.ms(clock_timestamp()), 'warn', s.handover_warn_minutes, 'late', s.handover_late_minutes, 'hold', s.hold_minutes,
      'orders', COALESCE((SELECT jsonb_agg(public.handover_json(o, p_actor)) FROM public.orders o
        WHERE o.status IN ('scheduled', 'confirmed', 'preparing', 'ready', 'rider_assigned', 'picked_up', 'on_the_way', 'arrived')
          AND o.mode IN ('pickup', 'delivery') AND o.payment_status IN ('paid', 'refunded') AND (p_branch_id IS NULL OR o.branch_id = p_branch_id)), '[]'::jsonb))
    FROM public.cafe_settings s LIMIT 1);
END $$;

-- One of them, also once it is over: for the page where a manager decides.
CREATE FUNCTION public.handover_order(p_actor uuid, p_order_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_branch uuid;
BEGIN
  SELECT branch_id INTO v_branch FROM public.orders WHERE id = p_order_id AND mode IN ('pickup', 'delivery') AND payment_status IN ('paid', 'refunded');
  IF NOT FOUND OR NOT public.staff_may(p_actor, 'orders', v_branch, p_desk) THEN RETURN NULL; END IF;
  PERFORM public.settle_kitchen(p_order_id);
  PERFORM public.advance_delivery(p_order_id);
  RETURN (SELECT jsonb_build_object('at', public.ms(clock_timestamp()), 'warn', s.handover_warn_minutes, 'late', s.handover_late_minutes, 'hold', s.hold_minutes,
      'orders', jsonb_build_array(public.handover_json(o, p_actor)))
    FROM public.cafe_settings s, public.orders o WHERE o.id = p_order_id LIMIT 1);
END $$;

-- ===== Only for the app's server =====
REVOKE EXECUTE ON FUNCTION
  public.forget_meeting_notes(), public.note_order(uuid, text, uuid, uuid, jsonb, timestamptz, uuid, text, text), public.note_step(public.handover_steps, text, jsonb, text, text),
  public.clock_words(timestamptz), public.close_words(text, text), public.tell_customer(public.orders, uuid, text, jsonb), public.forget_news(public.orders, text[]),
  public.leaving_at(public.orders), public.delivery_trouble(public.orders), public.orders_handover_over(), public.step_json(public.handover_steps, uuid),
  public.start_step(public.orders, text, jsonb, uuid, uuid, uuid), public.rider_takes(uuid, timestamptz), public.settle_handover(uuid), public.undo_handover(uuid, uuid, uuid),
  public.handed_before(uuid), public.find_pickup(uuid, uuid, text, uuid, uuid, uuid), public.collect_order(uuid, uuid, uuid, uuid, uuid), public.note_call(uuid, uuid, uuid, uuid),
  public.hand_to_rider(uuid, uuid, uuid, boolean, uuid, uuid), public.replace_rider(uuid, uuid, uuid, text, uuid, uuid), public.report_undelivered(public.orders, integer),
  public.advance_delivery(uuid, boolean), public.demo_delivery(uuid, uuid, uuid, text), public.failure_options(public.orders, public.delivery_failures), public.undelivered_sen(public.orders),
  public.retry_at(public.orders, public.delivery_failures), public.back_at(public.orders, public.delivery_failures), public.decided_before(uuid),
  public.note_customer(uuid, uuid, text, text, uuid, uuid), public.manager_pin(uuid, uuid, text, boolean, uuid), public.approve_decision(uuid, uuid, text, uuid),
  public.decide_failure(uuid, uuid, text, text, text, integer, uuid, text, uuid, uuid), public.confirm_return(uuid, uuid, uuid, uuid),
  public.handover_json(public.orders, uuid), public.handover_board(uuid, uuid, uuid), public.handover_order(uuid, uuid, uuid)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  -- Called by advance_delivery_orders, which works as whoever asks.
  public.advance_delivery(uuid, boolean),
  public.leaving_at(public.orders), public.delivery_trouble(public.orders), public.undo_handover(uuid, uuid, uuid), public.find_pickup(uuid, uuid, text, uuid, uuid, uuid),
  public.collect_order(uuid, uuid, uuid, uuid, uuid), public.note_call(uuid, uuid, uuid, uuid), public.hand_to_rider(uuid, uuid, uuid, boolean, uuid, uuid),
  public.replace_rider(uuid, uuid, uuid, text, uuid, uuid), public.demo_delivery(uuid, uuid, uuid, text), public.note_customer(uuid, uuid, text, text, uuid, uuid),
  public.approve_decision(uuid, uuid, text, uuid), public.decide_failure(uuid, uuid, text, text, text, integer, uuid, text, uuid, uuid), public.confirm_return(uuid, uuid, uuid, uuid),
  public.handover_board(uuid, uuid, uuid), public.handover_order(uuid, uuid, uuid)
  TO service_role;
