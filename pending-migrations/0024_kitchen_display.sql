-- The kitchen display. One kitchen ticket is one order, so for a table it is one round: nothing is copied, and
-- what is added later is an order and a ticket of its own. Every dish belongs to one station. "Ready" is first
-- only noted for a station; the order itself moves on, and anybody is told, when the five seconds to undo it
-- are over. Every rule is checked here, again for every request.

-- ===== How long an order may take =====
ALTER TABLE public.branches
  ADD COLUMN warn_minutes integer NOT NULL DEFAULT 8,
  ADD COLUMN late_minutes integer NOT NULL DEFAULT 15,
  ADD CONSTRAINT branches_limits_check CHECK (warn_minutes >= 1 AND late_minutes > warn_minutes AND late_minutes <= 120);
COMMENT ON COLUMN public.branches.warn_minutes IS 'After how many minutes an order that is still being made turns yellow, on every staff page.';
COMMENT ON COLUMN public.branches.late_minutes IS 'After how many it is late and turns red. A booked pickup comes to the kitchen this long before its time.';

ALTER TABLE public.staff_audit
  DROP CONSTRAINT staff_audit_action_check,
  ADD CONSTRAINT staff_audit_action_check CHECK (action IN (
    'invited', 'invite_renewed', 'invite_cancelled', 'invite_accepted', 'added', 'role_changed', 'activated', 'deactivated',
    'device_authorised', 'device_renamed', 'device_revoked', 'device_offline', 'device_online', 'pin_created', 'pin_reset', 'pin_refused', 'pin_wrong', 'pin_paused',
    'signed_in', 'staff_switched', 'screen_locked', 'auto_locked', 'access_ended',
    'refund_asked', 'refund_approved', 'refund_sent', 'refund_failed', 'refund_completed', 'refund_cancelled',
    'limits_changed', 'items_cancelled'));

-- Only for those who run the branch. At a kitchen display everybody is only kitchen staff, so not there.
CREATE FUNCTION public.set_branch_limits(p_actor uuid, p_branch_id uuid, p_warn integer, p_late integer, p_desk uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_branch public.branches;
BEGIN
  IF NOT public.staff_may(p_actor, 'team', p_branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id FOR NO KEY UPDATE;
  IF v_branch.warn_minutes = p_warn AND v_branch.late_minutes = p_late THEN RETURN 'saved'; END IF;
  UPDATE public.branches SET warn_minutes = p_warn, late_minutes = p_late WHERE id = p_branch_id;
  PERFORM public.note_staff_change(p_actor, 'limits_changed', NULL, NULL, p_branch_id,
    jsonb_build_object('warn', v_branch.warn_minutes, 'late', v_branch.late_minutes), jsonb_build_object('warn', p_warn, 'late', p_late));
  PERFORM public.ring_staff_at(p_branch_id);
  RETURN 'saved';
END $$;

-- ===== Stations =====
CREATE TABLE public.dish_stations (
  dish_id text PRIMARY KEY,
  station text NOT NULL CHECK (station IN ('drinks', 'bakery', 'hot'))
);
COMMENT ON TABLE public.dish_stations IS 'Where each dish of the menu is made. One that is missing here is made at Hot food, so it is never lost.';
INSERT INTO public.dish_stations (dish_id, station) VALUES
  ('latte', 'drinks'), ('macchiato', 'drinks'), ('peach', 'drinks'), ('boba', 'drinks'),
  ('roll', 'bakery'), ('toast', 'bakery'), ('bun', 'bakery'), ('shortcake', 'bakery'), ('basque', 'bakery'), ('cookies', 'bakery'),
  ('onigiri', 'hot'), ('curry', 'hot');

-- What the kitchen did with an order. A station is in here from the moment somebody tapped Ready for it.
CREATE TABLE public.kitchen_stations (
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  station text NOT NULL,
  press_id uuid NOT NULL,
  ready_at timestamptz NOT NULL,
  ready_by uuid,
  settled boolean NOT NULL DEFAULT false,
  PRIMARY KEY (order_id, station)
);
COMMENT ON COLUMN public.kitchen_stations.press_id IS 'Which tap it was. One on "All stations" is for several stations, which are also undone together.';
COMMENT ON COLUMN public.kitchen_stations.settled IS 'The time to undo it is over, and those who had to know were told.';
CREATE INDEX kitchen_stations_unsettled_idx ON public.kitchen_stations (ready_at) WHERE NOT settled;

CREATE TABLE public.kitchen_marks (
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  line_key text NOT NULL,
  crossed boolean NOT NULL,
  changed_at timestamptz NOT NULL,
  changed_by uuid,
  PRIMARY KEY (order_id, line_key)
);
COMMENT ON TABLE public.kitchen_marks IS 'Items crossed off on the kitchen display. That helps the cooks and decides nothing. The latest tap counts, whenever it arrives.';

CREATE TABLE public.kitchen_notices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id uuid NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  station text NOT NULL,
  items jsonb,
  at timestamptz NOT NULL DEFAULT now(),
  seen_at timestamptz,
  seen_by uuid
);
COMMENT ON TABLE public.kitchen_notices IS 'What was cancelled while it was in the kitchen, for each station that had to make it. It stays on the display until somebody there taps Got it.';
COMMENT ON COLUMN public.kitchen_notices.items IS 'Empty when it was the whole order.';
CREATE INDEX kitchen_notices_order_id_idx ON public.kitchen_notices (order_id) WHERE seen_at IS NULL;

-- Every read of the staff pages starts from these.
CREATE INDEX orders_open_idx ON public.orders (branch_id, status) WHERE status IN ('scheduled', 'confirmed', 'preparing', 'ready');

ALTER TABLE public.dish_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_marks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kitchen_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dish_stations, public.kitchen_stations, public.kitchen_marks, public.kitchen_notices FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.dish_stations, public.kitchen_stations, public.kitchen_marks, public.kitchen_notices TO service_role;

-- ===== What there is to make =====
-- When an order's time in the kitchen begins. A booked pickup begins as long before its time as an order may
-- take, so it turns red when that time has come.
CREATE FUNCTION public.prep_start_at(p_order public.orders) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.pickup_when = 'scheduled' AND p_order.collect_at IS NOT NULL
    THEN p_order.collect_at - make_interval(mins => COALESCE((SELECT late_minutes FROM public.branches WHERE id = p_order.branch_id), 15))
    ELSE COALESCE(p_order.paid_at, p_order.created_at) END
$$;
CREATE FUNCTION public.in_kitchen(p_order public.orders) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_order.status = 'preparing' OR (p_order.status IN ('scheduled', 'confirmed') AND public.prep_start_at(p_order) <= now())
$$;

-- Its lines and where each is made. qty is what is left to make: less what was given back since. When all of it is
-- given back the order is cancelled, which says enough.
CREATE FUNCTION public.kitchen_lines(p_order_id uuid, p_lines jsonb)
RETURNS TABLE (n bigint, key text, station text, qty integer, line jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT l.n, l.line ->> 'key', COALESCE(d.station, 'hot'), (l.line ->> 'qty')::integer - COALESCE(g.qty, 0)::integer, l.line
  FROM jsonb_array_elements(p_lines) WITH ORDINALITY AS l(line, n)
  LEFT JOIN public.dish_stations d ON d.dish_id = l.line ->> 'dishId'
  LEFT JOIN (SELECT i ->> 'key' AS key, sum((i ->> 'qty')::integer) AS qty
             FROM public.order_refunds r CROSS JOIN LATERAL jsonb_array_elements(r.items) AS i
             WHERE r.order_id = p_order_id AND r.state = 'completed' AND NOT r.is_full GROUP BY 1) g ON g.key = l.line ->> 'key'
$$;

-- Where something of an order is still to be made: a column that can be read with every order, only by the app's server.
CREATE FUNCTION public.stations_left(p_order public.orders) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.status IN ('scheduled', 'confirmed', 'preparing') THEN
    ARRAY(SELECT DISTINCT l.station FROM public.kitchen_lines(p_order.id, p_order.lines) l
          WHERE l.qty > 0 AND NOT EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = p_order.id AND k.station = l.station) ORDER BY 1)
    ELSE '{}' END
$$;
-- And which of its lines are finished already, by their keys, while it is still being made. Not before that is certain.
CREATE FUNCTION public.lines_made(p_order public.orders) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_order.status = 'preparing' AND EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = p_order.id AND k.settled) THEN
    ARRAY(SELECT l.key FROM public.kitchen_lines(p_order.id, p_order.lines) l
          JOIN public.kitchen_stations k ON k.order_id = p_order.id AND k.station = l.station AND k.settled ORDER BY l.n)
    ELSE '{}' END
$$;

-- Tells the kitchen that something it has on its display is not wanted any more: all of the order as it was, or these items.
CREATE FUNCTION public.tell_kitchen(p_order public.orders, p_items jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.in_kitchen(p_order) THEN RETURN; END IF;
  INSERT INTO public.kitchen_notices (order_id, station, items)
    SELECT p_order.id, w.station, CASE WHEN p_items IS NOT NULL THEN jsonb_agg(w.item ORDER BY w.n) END
    FROM (
      SELECT k.n, k.station, NULL::jsonb AS item FROM public.kitchen_lines(p_order.id, p_order.lines) k WHERE p_items IS NULL AND k.qty > 0
      UNION ALL
      SELECT i.n, COALESCE(d.station, 'hot'), jsonb_build_object('key', i.item -> 'key', 'qty', i.item -> 'qty', 'dishId', i.item -> 'dishId', 'name', i.item -> 'name', 'options', i.item -> 'options')
        FROM jsonb_array_elements(p_items) WITH ORDINALITY AS i(item, n) LEFT JOIN public.dish_stations d ON d.dish_id = i.item ->> 'dishId'
    ) w
    -- What a station has finished with cannot be stopped there.
    WHERE NOT EXISTS (SELECT 1 FROM public.kitchen_stations s WHERE s.order_id = p_order.id AND s.station = w.station AND s.settled)
    GROUP BY w.station;
END $$;

-- ===== Ready =====
-- The order is ready once every station that has something to make for it is. Whoever calls this has locked the order.
CREATE FUNCTION public.finish_kitchen(p_order_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.orders o SET status = 'ready', ready_at = (SELECT max(k.ready_at) FROM public.kitchen_stations k WHERE k.order_id = o.id)
    WHERE o.id = p_order_id AND o.status = 'preparing'
      AND EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = o.id AND k.settled)
      AND NOT EXISTS (SELECT 1 FROM public.kitchen_lines(o.id, o.lines) l WHERE l.qty > 0
        AND NOT EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = o.id AND k.station = l.station AND k.settled));
  RETURN FOUND;
END $$;

-- What was marked ready more than five seconds ago now counts, and those who wait for it hear of it. Nothing runs by
-- itself here, so every page that shows orders asks for this before it reads. It does each only once.
CREATE FUNCTION public.settle_kitchen(p_order_id uuid DEFAULT NULL) RETURNS void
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
END $$;

-- An order may only go forward. The one way back is this: the kitchen puts back what it said was ready, while it is
-- still there. kitchen_put_back says so for that one order.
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
     AND NOT (OLD.status = 'ready' AND NEW.status = 'preparing' AND current_setting('mochi.put_back', true) IS NOT DISTINCT FROM OLD.id::text) THEN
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
    NEW.completed_at := now();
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

-- Who may take an order along: the kitchen, and whoever manages the orders there.
CREATE FUNCTION public.may_cook(p_actor uuid, p_branch_id uuid, p_desk uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.staff_may(p_actor, 'kitchen', p_branch_id, p_desk) OR public.staff_may(p_actor, 'orders', p_branch_id, p_desk)
$$;

-- Marks one station of an order ready, or (null) all that are not yet. p_press_id is made by the page for each tap, so
-- the same tap arriving twice is one.
CREATE FUNCTION public.kitchen_ready(p_actor uuid, p_order_id uuid, p_station text, p_press_id uuid, p_desk uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_branch uuid;
  v_now timestamptz;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF NOT public.may_cook(p_actor, v_branch, p_desk) THEN RETURN 'forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.kitchen_stations WHERE order_id = p_order_id AND press_id = p_press_id) THEN RETURN 'ready'; END IF;
  -- A round at a table is "preparing" from the beginning, and is started on only then.
  IF v_order.status <> 'preparing' OR (v_order.mode = 'dinein' AND v_order.started_at IS NULL) THEN RETURN 'changed'; END IF;
  -- The five seconds begin now, however long it waited for its turn.
  v_now := clock_timestamp();
  INSERT INTO public.kitchen_stations (order_id, station, press_id, ready_at, ready_by)
    SELECT DISTINCT p_order_id, l.station, p_press_id, v_now, p_actor FROM public.kitchen_lines(p_order_id, v_order.lines) l
      WHERE l.qty > 0 AND (p_station IS NULL OR l.station = p_station)
    ON CONFLICT (order_id, station) DO NOTHING;
  IF NOT FOUND THEN RETURN 'changed'; END IF;
  PERFORM public.ring_staff_at(v_branch);
  RETURN 'ready';
END $$;

-- Takes a tap on Ready back, for as long as nobody was told of it.
CREATE FUNCTION public.kitchen_undo(p_actor uuid, p_order_id uuid, p_press_id uuid, p_desk uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_branch uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF NOT public.may_cook(p_actor, v_branch, p_desk) THEN RETURN 'forbidden'; END IF;
  IF EXISTS (SELECT 1 FROM public.kitchen_stations WHERE order_id = p_order_id AND press_id = p_press_id AND settled) THEN RETURN 'too_late'; END IF;
  DELETE FROM public.kitchen_stations WHERE order_id = p_order_id AND press_id = p_press_id;
  IF FOUND THEN PERFORM public.ring_staff_at(v_branch); END IF;
  RETURN 'undone';
END $$;

-- Puts back what was ready: one station's part of an order, or (null) all of it. Not once it was handed over, a rider has
-- it, or it was cancelled.
CREATE FUNCTION public.kitchen_put_back(p_actor uuid, p_order_id uuid, p_station text, p_desk uuid DEFAULT NULL)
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
  IF NOT (v_order.status = 'ready' OR (v_order.status = 'preparing' AND p_station IS NOT NULL)) THEN RETURN 'changed'; END IF;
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

-- The same step on the other staff pages. "Ready" there is one for all stations, with the same time to undo it.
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
  UPDATE public.orders SET status = p_status, started_at = COALESCE(started_at, now()) WHERE id = p_order_id;
  RETURN 'moved';
END $function$;

-- ===== Crossing off =====
-- Taps on items, also those from while the display had no connection. p_marks: [{orderId, key, crossed, at}], at in
-- milliseconds. The latest counts, and what is closed, ready or cancelled is left alone.
CREATE FUNCTION public.kitchen_cross(p_actor uuid, p_branch_id uuid, p_marks jsonb, p_desk uuid DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_count integer;
BEGIN
  IF NOT public.may_cook(p_actor, p_branch_id, p_desk) THEN RETURN NULL; END IF;
  INSERT INTO public.kitchen_marks AS m (order_id, line_key, crossed, changed_at, changed_by)
    SELECT DISTINCT ON (o.id, l.key) o.id, l.key, (t ->> 'crossed')::boolean, LEAST(to_timestamp((t ->> 'at')::numeric / 1000), now()), p_actor
    FROM jsonb_array_elements(p_marks) AS t
    JOIN public.orders o ON o.id = (t ->> 'orderId')::uuid AND o.status IN ('scheduled', 'confirmed', 'preparing')
      AND public.branch_of(o.branch_id, o.dining_session_id) = p_branch_id
    CROSS JOIN LATERAL public.kitchen_lines(o.id, o.lines) l
    WHERE l.key = t ->> 'key' AND l.qty > 0
      AND NOT EXISTS (SELECT 1 FROM public.kitchen_stations s WHERE s.order_id = o.id AND s.station = l.station)
    ORDER BY o.id, l.key, (t ->> 'at')::numeric DESC
    ON CONFLICT (order_id, line_key) DO UPDATE SET crossed = EXCLUDED.crossed, changed_at = EXCLUDED.changed_at, changed_by = EXCLUDED.changed_by
      WHERE m.changed_at < EXCLUDED.changed_at;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN PERFORM public.ring_staff_at(p_branch_id); END IF;
  RETURN v_count;
END $$;

-- ===== Cancelled =====
-- Whoever cancels an order: the kitchen hears of it when it had it on its display.
CREATE FUNCTION public.orders_tell_kitchen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.tell_kitchen(OLD, NULL);
  -- A tap on Ready that still could be undone does not count any more.
  DELETE FROM public.kitchen_stations WHERE order_id = NEW.id AND NOT settled;
  RETURN NULL;
END $$;
-- Its name puts it before the triggers that ring, which matters little: signals travel once everything is saved.
CREATE TRIGGER orders_kitchen_cancelled AFTER UPDATE OF status ON public.orders
  FOR EACH ROW WHEN (NEW.status = 'cancelled' AND OLD.status IN ('scheduled', 'confirmed', 'preparing'))
  EXECUTE FUNCTION public.orders_tell_kitchen();

-- Money that goes back for some items of an order that is still being made: nobody has to make those any more.
CREATE FUNCTION public.refund_tell_kitchen() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = NEW.order_id FOR UPDATE;
  IF v_order.status IN ('scheduled', 'confirmed', 'preparing') THEN
    PERFORM public.tell_kitchen(v_order, NEW.items);
    -- That may have been the last thing it waited for.
    PERFORM public.finish_kitchen(v_order.id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER order_refunds_tell_kitchen AFTER UPDATE OF state ON public.order_refunds
  FOR EACH ROW WHEN (NEW.state = 'completed' AND OLD.state <> 'completed' AND NOT NEW.is_full)
  EXECUTE FUNCTION public.refund_tell_kitchen();

-- Somebody at the display has seen these.
CREATE FUNCTION public.kitchen_got_it(p_actor uuid, p_branch_id uuid, p_notices bigint[], p_desk uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.may_cook(p_actor, p_branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  UPDATE public.kitchen_notices n SET seen_at = now(), seen_by = p_actor
    FROM public.orders o
    WHERE n.id = ANY (p_notices) AND n.seen_at IS NULL AND o.id = n.order_id AND public.branch_of(o.branch_id, o.dining_session_id) = p_branch_id;
  IF FOUND THEN PERFORM public.ring_staff_at(p_branch_id); END IF;
  RETURN 'seen';
END $$;

-- Takes items off a round whose bill is not paid yet, or (null) all of it, with the PIN of a manager or admin. Once it is
-- paid, that is a refund. Only what the kitchen has not finished: what is on the table is paid for.
CREATE FUNCTION public.cancel_round_items(p_actor uuid, p_branch_id uuid, p_order_id uuid, p_items jsonb, p_request_id uuid, p_pin text, p_desk uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_bill public.dining_sessions;
  v_device public.staff_devices;
  v_coupon public.coupons;
  v_session uuid;
  v_user uuid;
  v_left integer;
  v_off jsonb;
  v_lines jsonb;
  v_subtotal integer;
  v_discount integer := 0;
BEGIN
  IF NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  -- The bill first, as whoever pays it does.
  SELECT dining_session_id INTO v_session FROM public.orders WHERE id = p_order_id;
  IF v_session IS NULL THEN RETURN '{"result": "gone"}'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('bill:' || v_session::text, 0));
  SELECT * INTO v_bill FROM public.dining_sessions WHERE id = v_session FOR UPDATE;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF v_order.dining_session_id IS DISTINCT FROM v_session OR public.branch_of(v_order.branch_id, v_session) IS DISTINCT FROM p_branch_id THEN RETURN '{"result": "gone"}'; END IF;
  -- The same request arriving twice.
  IF EXISTS (SELECT 1 FROM public.staff_audit WHERE action = 'items_cancelled' AND branch_id = p_branch_id AND new_values ->> 'request' = p_request_id::text) THEN RETURN '{"result": "cancelled"}'; END IF;
  IF v_bill.payment_status = 'paid' THEN RETURN '{"result": "paid"}'; END IF;
  IF v_bill.paying_id IS NOT NULL THEN RETURN '{"result": "paying"}'; END IF;
  IF v_order.status <> 'preparing' THEN RETURN '{"result": "changed"}'; END IF;

  -- What goes, and what stays.
  SELECT jsonb_agg(x.line || jsonb_build_object('qty', x.goes) ORDER BY x.n) FILTER (WHERE x.goes > 0),
         COALESCE(jsonb_agg(x.line || jsonb_build_object('qty', x.had - x.goes) ORDER BY x.n) FILTER (WHERE x.had > x.goes), '[]'::jsonb),
         COALESCE(sum((x.had - x.goes) * (x.line ->> 'unitPrice')::integer), 0)
    INTO v_off, v_lines, v_subtotal
    FROM (SELECT l.line, l.n, (l.line ->> 'qty')::integer AS had,
            CASE WHEN p_items IS NULL THEN (l.line ->> 'qty')::integer ELSE LEAST(GREATEST(COALESCE((p_items ->> l.key)::integer, 0), 0), (l.line ->> 'qty')::integer) END AS goes
          FROM public.kitchen_lines(v_order.id, v_order.lines) l) x;
  IF v_off IS NULL OR EXISTS (SELECT 1 FROM jsonb_each_text(COALESCE(p_items, '{}'::jsonb)) w
       LEFT JOIN jsonb_array_elements(v_order.lines) l ON l ->> 'key' = w.key WHERE l IS NULL OR w.value::integer > (l ->> 'qty')::integer) THEN
    RETURN '{"result": "changed"}';
  END IF;
  IF EXISTS (SELECT 1 FROM public.kitchen_stations s JOIN public.kitchen_lines(v_order.id, v_order.lines) l ON l.station = s.station
             JOIN jsonb_array_elements(v_off) g ON g ->> 'key' = l.key WHERE s.order_id = v_order.id) THEN
    RETURN '{"result": "made"}';
  END IF;

  -- Whose PIN it is decides, as for a refund. Here it may be the one who asks: no money leaves the till.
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
      AND (u.banned_until IS NULL OR u.banned_until < now());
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

  -- The round's coupon is looked at again for what is left. When it does not fit any more, it is the customer's again.
  IF v_order.coupon_id IS NOT NULL THEN
    SELECT * INTO v_coupon FROM public.coupons WHERE id = v_order.coupon_id FOR UPDATE;
    -- It was good when it was used, so its last day does not matter here.
    v_coupon.used_at := NULL;
    v_coupon.expires_at := NULL;
    BEGIN
      SELECT s.product_off INTO v_discount FROM public.coupon_saving(v_coupon, 'dinein', v_subtotal, v_lines, 0) AS s;
    EXCEPTION WHEN raise_exception THEN
      v_discount := 0;
      UPDATE public.coupons SET used_at = NULL, held_for = NULL WHERE id = v_order.coupon_id AND voided_at IS NULL;
      UPDATE public.dining_sessions SET coupon_id = NULL WHERE id = v_session AND coupon_id = v_order.coupon_id;
    END;
  END IF;
  IF v_lines = '[]'::jsonb THEN
    UPDATE public.orders SET status = 'cancelled', cancelled_at = now(), cancel_reason = 'other',
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
      WHERE id = v_order.id;
  ELSE
    PERFORM public.tell_kitchen(v_order, v_off);
    UPDATE public.orders SET lines = v_lines, subtotal = v_subtotal, discount = v_discount, total = v_subtotal - v_discount,
        points_earned = CASE WHEN user_id IS NULL THEN 0 ELSE floor((v_subtotal - v_discount) * points_multiplier)::integer END,
        coupon_id = CASE WHEN v_discount > 0 THEN coupon_id END
      WHERE id = v_order.id;
    PERFORM public.finish_kitchen(v_order.id);
  END IF;
  INSERT INTO public.staff_audit (actor_id, action, user_id, branch_id, device_id, old_values, new_values)
    VALUES (p_actor, 'items_cancelled', v_user, p_branch_id, v_device.id, jsonb_build_object('total', v_order.total),
      jsonb_build_object('request', p_request_id, 'order', v_order.id, 'items', v_off, 'total', v_subtotal - v_discount));
  PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  PERFORM public.ring_staff_at(p_branch_id);
  RETURN '{"result": "cancelled"}';
END $$;

-- ===== What the display shows =====
-- All of it at one moment, for the kitchen of one branch: no money, and nothing about who the customer is.
CREATE FUNCTION public.kitchen_board(p_actor uuid, p_branch_id uuid, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_branch_id IS NULL OR NOT public.staff_may(p_actor, 'kitchen', p_branch_id, p_desk) THEN RETURN NULL; END IF;
  PERFORM public.settle_kitchen();
  RETURN (
    WITH here AS (
      SELECT o FROM public.orders o WHERE o.branch_id = p_branch_id AND o.status IN ('scheduled', 'confirmed', 'preparing', 'ready')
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
        'paidAt', public.ms(COALESCE((o).paid_at, (o).created_at)), 'prepStartAt', public.ms(public.prep_start_at(o)),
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

-- ===== Kitchen mode =====
-- A shared tablet that shows the display stays on it: it does not lock by itself, whoever is there is only kitchen
-- staff, and only a PIN or a password ends that. Both begin a new session, which is an ordinary one.
ALTER TABLE public.staff_device_sessions ADD COLUMN kitchen boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.staff_device_sessions.kitchen IS 'It shows the kitchen display since somebody opened that. Nothing takes this back but a new session.';

CREATE OR REPLACE FUNCTION public.open_desk(p_desk uuid)
 RETURNS TABLE(device_id uuid, branch_id uuid, user_id uuid, role text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT d.id, d.branch_id, s.user_id, CASE WHEN d.kind = 'kitchen' OR s.kitchen THEN 'kitchen' ELSE r.role END
  FROM public.staff_device_sessions s
  JOIN public.staff_devices d ON d.id = s.device_id
  CROSS JOIN LATERAL (SELECT public.staff_role_at(s.user_id, d.branch_id) AS role, CASE WHEN NOT s.kitchen THEN public.device_lock_minutes(d.kind) END AS minutes) r
  WHERE s.id = p_desk AND s.ended_at IS NULL AND d.revoked_at IS NULL AND d.expires_at > now() AND r.role IS NOT NULL
    AND (r.minutes IS NULL OR s.active_at > now() - make_interval(mins => r.minutes + 2))
$function$;

CREATE FUNCTION public.enter_kitchen(p_actor uuid, p_desk uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device uuid;
BEGIN
  SELECT o.device_id INTO v_device FROM public.open_desk(p_desk) o WHERE o.user_id = p_actor AND public.staff_role_can(o.role, 'kitchen');
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.staff_device_sessions SET kitchen = true WHERE id = p_desk AND NOT kitchen;
  IF FOUND THEN PERFORM public.ring_device((SELECT live_key FROM public.staff_devices WHERE id = v_device)); END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.check_device(p_secret text, p_desk uuid DEFAULT NULL::uuid, p_idle integer DEFAULT NULL::integer, p_closed uuid DEFAULT NULL::uuid, p_idle_lock boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_device public.staff_devices;
  v_desk record;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_device.revoked_at IS NOT NULL OR v_device.expires_at <= now() THEN
    RETURN jsonb_build_object('status', CASE WHEN v_device.revoked_by IS NULL THEN 'expired' ELSE 'revoked' END,
                              'name', v_device.name, 'branchId', v_device.branch_id);
  END IF;
  -- It missed three calls: it was switched off, asleep or without a connection.
  IF v_device.last_seen_at < now() - interval '3 minutes' THEN
    PERFORM public.note_device(v_device, 'device_offline', p_at => v_device.last_seen_at);
    PERFORM public.note_device(v_device, 'device_online');
  END IF;
  UPDATE public.staff_devices SET last_seen_at = now(),
      expires_at = now() + make_interval(days => COALESCE((SELECT device_unused_days FROM public.cafe_settings LIMIT 1), 30))
    WHERE id = v_device.id;

  IF p_closed IS NOT NULL THEN
    PERFORM public.close_desk(v_device, CASE WHEN p_idle_lock THEN 'auto_locked' ELSE 'screen_locked' END, p_closed);
  END IF;
  SELECT s.id, s.kitchen, o.user_id, o.role INTO v_desk FROM public.staff_device_sessions s
    LEFT JOIN LATERAL public.open_desk(s.id) o ON true WHERE s.device_id = v_device.id AND s.ended_at IS NULL;
  IF v_desk.id IS NOT NULL AND v_desk.user_id IS NULL THEN
    -- Left alone too long, or they do not work there any more.
    PERFORM public.close_desk(v_device, CASE WHEN EXISTS (SELECT 1 FROM public.staff_device_sessions s
      WHERE s.id = v_desk.id AND public.staff_role_at(s.user_id, v_device.branch_id) IS NOT NULL) THEN 'auto_locked' ELSE 'access_ended' END);
  ELSIF v_desk.id = p_desk AND p_idle >= 0 THEN
    UPDATE public.staff_device_sessions SET active_at = GREATEST(active_at, now() - make_interval(secs => LEAST(p_idle, 86400))) WHERE id = p_desk;
  END IF;
  RETURN jsonb_build_object('status', 'active', 'id', v_device.id, 'name', v_device.name, 'branchId', v_device.branch_id, 'kind', v_device.kind,
    'topic', 'staff-device:' || v_device.live_key::text, 'paused', v_device.paused_at IS NOT NULL,
    'lockMinutes', CASE WHEN v_desk.user_id IS NULL OR NOT v_desk.kitchen THEN public.device_lock_minutes(v_device.kind) END,
    'desk', CASE WHEN v_desk.user_id IS NOT NULL THEN jsonb_build_object('id', v_desk.id, 'userId', v_desk.user_id, 'role', v_desk.role, 'kitchen', v_desk.kitchen,
      'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = v_desk.user_id)) END);
END $function$;

-- How many more wrong PINs somebody may type in their own browser, where no tablet counts them.
CREATE FUNCTION public.own_pin_tries(p_actor uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT 5 - count(*)::integer FROM public.staff_audit WHERE action = 'pin_wrong' AND device_id IS NULL AND actor_id = p_actor AND at > now() - interval '15 minutes'
$$;
-- Whether this is their own PIN, in their own browser. Somebody else's is simply a wrong one: the pages there are theirs.
CREATE FUNCTION public.check_own_pin(p_actor uuid, p_pin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_left integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('pin:' || p_actor::text, 0));
  IF NOT EXISTS (SELECT 1 FROM public.staff_pins WHERE user_id = p_actor) THEN RETURN '{"result": "none"}'; END IF;
  v_left := public.own_pin_tries(p_actor);
  IF v_left <= 0 THEN RETURN '{"result": "paused"}'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_pins WHERE user_id = p_actor AND pin_hash = public.pin_hash(p_pin)) THEN RETURN '{"result": "open"}'; END IF;
  PERFORM public.note_staff_change(p_actor, 'pin_wrong', p_actor, NULL, NULL, NULL, NULL);
  IF v_left = 1 THEN RETURN '{"result": "paused"}'; END IF;
  RETURN jsonb_build_object('result', 'wrong', 'left', v_left - 1);
END $$;

-- ===== Everybody who waits for it =====
-- Customers now also hear when an order for the counter or for a rider is ready. One that nobody has an account for was
-- paid for at the counter, and is called there. A takeaway goes by the last part of its number: T012 is 261229-0012.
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
 ELSIF NEW.status='delivery_failed' AND OLD.status IS DISTINCT FROM NEW.status THEN e:='delivery_failed';
 ELSIF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.mode IN ('pickup','delivery') THEN e:='order_confirmed';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  e:=CASE WHEN NEW.status='ready' AND NEW.mode='pickup' THEN 'pickup_ready' WHEN NEW.status='ready' AND NEW.mode='dinein' THEN 'dinein_ready'
   WHEN NEW.status='ready' AND NEW.mode='takeaway' AND NEW.user_id IS NOT NULL THEN 'takeaway_ready' WHEN NEW.status='ready' AND NEW.mode='delivery' THEN 'delivery_ready'
   WHEN NEW.status='arrived' AND NEW.mode='delivery' THEN 'delivery_arrived' WHEN NEW.status='done' AND NEW.mode='delivery' THEN 'delivery_done' WHEN NEW.status='done' AND NEW.mode='pickup' THEN 'pickup_done' END;
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders',e,'order:'||NEW.id||':'||e,j); END IF; RETURN NEW;
END $function$;

-- Before a customer's orders are read: what the kitchen has finished in the meantime counts for them too.
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders(p_user_id uuid, p_guest_token uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_count integer;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
  PERFORM public.settle_kitchen(o.id) FROM public.orders o
    WHERE o.status = 'preparing' AND EXISTS (SELECT 1 FROM public.kitchen_stations k WHERE k.order_id = o.id AND NOT k.settled)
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

-- A demo delivery no longer starts or finishes in the kitchen by itself: the kitchen does that. Its rider still comes by
-- itself, and the demo's own button still takes it one step further at any time.
CREATE OR REPLACE FUNCTION public.advance_delivery_orders(p_user_id uuid, p_guest_token uuid, p_force_order_id uuid)
 RETURNS integer
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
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
        WHEN 'ready' THEN 60
        WHEN 'rider_assigned' THEN 120
        WHEN 'picked_up' THEN 30
        WHEN 'on_the_way' THEN GREATEST(COALESCE(v_order.travel_minutes, 10), 1) * 60
        WHEN 'arrived' THEN 60 END;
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
END $function$;

-- ===== Only for the app's server =====
REVOKE EXECUTE ON FUNCTION
  public.set_branch_limits(uuid, uuid, integer, integer, uuid), public.prep_start_at(public.orders), public.in_kitchen(public.orders), public.kitchen_lines(uuid, jsonb),
  public.stations_left(public.orders), public.lines_made(public.orders), public.tell_kitchen(public.orders, jsonb), public.finish_kitchen(uuid), public.settle_kitchen(uuid), public.may_cook(uuid, uuid, uuid),
  public.kitchen_ready(uuid, uuid, text, uuid, uuid), public.kitchen_undo(uuid, uuid, uuid, uuid), public.kitchen_put_back(uuid, uuid, text, uuid),
  public.kitchen_cross(uuid, uuid, jsonb, uuid), public.orders_tell_kitchen(), public.refund_tell_kitchen(), public.kitchen_got_it(uuid, uuid, bigint[], uuid),
  public.cancel_round_items(uuid, uuid, uuid, jsonb, uuid, text, uuid), public.kitchen_board(uuid, uuid, uuid), public.enter_kitchen(uuid, uuid),
  public.own_pin_tries(uuid), public.check_own_pin(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  -- Called by the functions and triggers of orders, which work as whoever asks.
  public.settle_kitchen(uuid), public.orders_tell_kitchen(),
  public.stations_left(public.orders), public.lines_made(public.orders), public.set_branch_limits(uuid, uuid, integer, integer, uuid),
  public.kitchen_ready(uuid, uuid, text, uuid, uuid), public.kitchen_undo(uuid, uuid, uuid, uuid), public.kitchen_put_back(uuid, uuid, text, uuid),
  public.kitchen_cross(uuid, uuid, jsonb, uuid), public.kitchen_got_it(uuid, uuid, bigint[], uuid),
  public.cancel_round_items(uuid, uuid, uuid, jsonb, uuid, text, uuid), public.kitchen_board(uuid, uuid, uuid), public.enter_kitchen(uuid, uuid),
  public.check_own_pin(uuid, text)
  TO service_role;
