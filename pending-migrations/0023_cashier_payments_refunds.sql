-- The cashier's desk. Staff take orders at the counter, send a table's rounds to the kitchen, take payments for
-- takeaway orders and for tables' bills, put orders on hold, give receipts, and refund with a manager's PIN.
-- Money that can be less than a whole Ringgit is in sen (RM 17.75 is 1775), in columns that end in _sen.
-- Card and DuitNow QR are pretend payments: demo_answer stands where a real provider's answer would be.
-- Every rule is checked here, again for every request.

-- ===== Orders =====
ALTER TABLE public.orders
  DROP CONSTRAINT orders_mode_check,
  ADD CONSTRAINT orders_mode_check CHECK (mode IN ('pickup', 'delivery', 'express', 'dinein', 'takeaway')),
  DROP CONSTRAINT orders_payment_method_check,
  ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IS NULL OR payment_method IN ('tng', 'duitnow', 'fpx', 'card', 'cash')),
  ADD COLUMN taken_by uuid,
  ADD COLUMN refunded_sen integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT orders_refunded_sen_check CHECK (refunded_sen BETWEEN 0 AND total * 100);
COMMENT ON COLUMN public.orders.taken_by IS 'Who of the staff took it at the counter; empty when the customer ordered it themselves.';
COMMENT ON COLUMN public.orders.refunded_sen IS 'How much of it was given back so far. All of it once payment_status is refunded.';

-- Whoever gives all of it back, it says so in both places. A customer who cancels an order themselves gets all of it
-- back at once, so they cannot do that any more when the staff gave some of it back, or are about to give it back.
CREATE FUNCTION public.orders_refunded_in_full() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.order_refunds WHERE order_id = NEW.id AND state = 'completed' AND is_full) THEN
    IF OLD.refunded_sen > 0 OR EXISTS (SELECT 1 FROM public.order_refunds WHERE order_id = NEW.id AND state IN ('approved', 'sending')) THEN
      RAISE EXCEPTION 'refund_by_staff';
    END IF;
    UPDATE public.order_refunds SET state = 'cancelled', ended_at = now() WHERE order_id = NEW.id AND state IN ('asked', 'failed');
  END IF;
  NEW.refunded_sen := NEW.total * 100;
  RETURN NEW;
END $$;
UPDATE public.orders SET refunded_sen = total * 100 WHERE payment_status = 'refunded';
CREATE TRIGGER orders_refunded_in_full BEFORE UPDATE OF payment_status ON public.orders
  FOR EACH ROW WHEN (NEW.payment_status = 'refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status)
  EXECUTE FUNCTION public.orders_refunded_in_full();

-- ===== Coupons =====
-- One that is kept for a payment or an unpaid bill counts as used, so nobody else can use it, until that is
-- over: then it is either really used, or free again.
ALTER TABLE public.coupons
  ADD COLUMN held_for uuid,
  ADD CONSTRAINT coupons_held_is_taken CHECK (held_for IS NULL OR used_at IS NOT NULL);
COMMENT ON COLUMN public.coupons.held_for IS 'The counter payment or the unpaid bill it is kept for.';

-- ===== Payments at the counter =====
CREATE TABLE public.counter_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  cashier_id uuid NOT NULL,
  cashier_name text NOT NULL,
  device_id uuid REFERENCES public.staff_devices(id),
  method text NOT NULL CHECK (method IN ('cash', 'card', 'duitnow')),
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'checking', 'paid', 'declined', 'cancelled', 'expired')),
  amount_sen integer NOT NULL CHECK (amount_sen >= 0),
  received_sen integer CHECK (received_sen BETWEEN amount_sen AND 1000000),
  change_sen integer CHECK (change_sen = received_sen - amount_sen),
  cart_id uuid,
  takeaway jsonb,
  user_id uuid REFERENCES public.profiles(id),
  coupon_id uuid REFERENCES public.coupons(id),
  order_id uuid REFERENCES public.orders(id),
  expires_at timestamptz,
  demo_answer text CHECK (demo_answer IN ('approved', 'declined')),
  demo_silent_until timestamptz,
  reference text,
  receipt jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  CHECK ((cart_id IS NULL) = (takeaway IS NULL)),
  CHECK ((state = 'paid') = (receipt IS NOT NULL)),
  CHECK ((method = 'cash') = (received_sen IS NOT NULL)),
  CHECK ((received_sen IS NULL) = (change_sen IS NULL))
);
COMMENT ON COLUMN public.counter_payments.state IS 'checking: the provider did not answer, so nobody knows yet whether the money was taken.';
COMMENT ON COLUMN public.counter_payments.cart_id IS 'The counter''s own number for a takeaway order that is only placed once it is paid; it becomes the order''s request_id.';
COMMENT ON COLUMN public.counter_payments.receipt IS 'Everything the receipt says, as it was when the money was taken.';
-- One order is paid once: not while another payment for it is running, unclear or done.
CREATE UNIQUE INDEX counter_payments_cart_key ON public.counter_payments (cart_id) WHERE state IN ('waiting', 'checking', 'paid');
CREATE INDEX counter_payments_open_idx ON public.counter_payments (branch_id, created_at) WHERE state IN ('waiting', 'checking');
CREATE INDEX counter_payments_order_id_idx ON public.counter_payments (order_id);

CREATE INDEX counter_payments_user_id_idx ON public.counter_payments (user_id) WHERE state IN ('waiting', 'checking');
CREATE TRIGGER counter_payments_owner_not_erased BEFORE INSERT ON public.counter_payments
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();

-- The bills a payment is for.
CREATE TABLE public.counter_payment_bills (
  payment_id uuid NOT NULL REFERENCES public.counter_payments(id),
  session_id uuid NOT NULL REFERENCES public.dining_sessions(id),
  amount_sen integer NOT NULL CHECK (amount_sen >= 0),
  PRIMARY KEY (payment_id, session_id)
);
CREATE INDEX counter_payment_bills_session_id_idx ON public.counter_payment_bills (session_id);

ALTER TABLE public.dining_sessions ADD COLUMN paying_id uuid REFERENCES public.counter_payments(id);
COMMENT ON COLUMN public.dining_sessions.paying_id IS 'The payment that is being taken for it now. Until that is over, nothing can be added to it and nobody else can take its money.';
CREATE INDEX dining_sessions_paying_id_idx ON public.dining_sessions (paying_id) WHERE paying_id IS NOT NULL;

-- What was paid stays as it is, also its receipt.
CREATE FUNCTION public.keep_what_is_done() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'already_done';
END $$;
CREATE TRIGGER counter_payments_keep BEFORE UPDATE OR DELETE ON public.counter_payments
  FOR EACH ROW WHEN (OLD.state IN ('paid', 'declined', 'cancelled', 'expired')) EXECUTE FUNCTION public.keep_what_is_done();

-- ===== Orders on hold =====
CREATE TABLE public.held_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  business_date date NOT NULL,
  number integer NOT NULL CHECK (number > 0),
  cart jsonb NOT NULL,
  total_sen integer NOT NULL CHECK (total_sen >= 0),
  user_id uuid REFERENCES public.profiles(id),
  customer_name text CHECK (char_length(customer_name) BETWEEN 1 AND 40),
  held_by uuid NOT NULL,
  held_name text NOT NULL,
  held_at timestamptz NOT NULL DEFAULT now(),
  state text NOT NULL DEFAULT 'held' CHECK (state IN ('held', 'resumed', 'deleted')),
  ended_by uuid,
  ended_name text,
  ended_at_device text,
  ended_at timestamptz,
  ended_request uuid,
  UNIQUE (branch_id, business_date, number),
  CHECK ((state = 'held') = (ended_at IS NULL))
);
COMMENT ON COLUMN public.held_orders.number IS 'H03 is the third one of that day.';
CREATE INDEX held_orders_user_id_idx ON public.held_orders (user_id) WHERE user_id IS NOT NULL;
CREATE TRIGGER held_orders_owner_not_erased BEFORE INSERT ON public.held_orders
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE INDEX held_orders_held_idx ON public.held_orders (branch_id, held_at) WHERE state = 'held';
CREATE INDEX held_orders_ended_idx ON public.held_orders (branch_id, ended_at) WHERE state <> 'held';

-- ===== Refunds =====
CREATE TABLE public.order_refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  order_id uuid NOT NULL REFERENCES public.orders(id),
  payment_id uuid REFERENCES public.counter_payments(id),
  method text NOT NULL,
  is_full boolean NOT NULL,
  items jsonb NOT NULL,
  reason text NOT NULL CHECK (reason IN ('duplicate', 'wrong_item', 'quality', 'sold_out', 'changed_mind', 'not_delivered', 'other')),
  other_order_no text,
  note text CHECK (char_length(note) BETWEEN 1 AND 200),
  gross_sen integer NOT NULL CHECK (gross_sen >= 0),
  coupon_sen integer NOT NULL CHECK (coupon_sen >= 0),
  fee_sen integer NOT NULL DEFAULT 0 CHECK (fee_sen >= 0),
  rounding_sen integer NOT NULL,
  amount_sen integer NOT NULL CHECK (amount_sen > 0 AND amount_sen = gross_sen - coupon_sen + fee_sen + rounding_sen),
  points integer NOT NULL DEFAULT 0 CHECK (points >= 0),
  points_left integer,
  coupon_back boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'asked' CHECK (state IN ('asked', 'approved', 'sending', 'failed', 'completed', 'cancelled')),
  asked_by uuid NOT NULL,
  asked_name text NOT NULL,
  asked_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_name text,
  approved_at timestamptz,
  ended_by uuid,
  ended_name text,
  ended_at timestamptz,
  demo_answer text CHECK (demo_answer IN ('approved', 'declined')),
  demo_silent_until timestamptz,
  reference text,
  receipt jsonb,
  CHECK (reason <> 'duplicate' OR other_order_no IS NOT NULL),
  CHECK (approved_by IS DISTINCT FROM asked_by),
  CHECK (state NOT IN ('approved', 'sending', 'failed', 'completed') OR approved_by IS NOT NULL),
  CHECK ((state = 'completed') = (receipt IS NOT NULL))
);
COMMENT ON COLUMN public.order_refunds.state IS 'asked: waits for a manager. approved: the cash has to be handed over. sending: the provider was asked to pay it back. failed: it refused, and nothing was given back.';
COMMENT ON COLUMN public.order_refunds.points IS 'How many points it takes back; once it is completed, how many it really took.';
-- One at a time, so two people cannot give the same money back.
CREATE UNIQUE INDEX order_refunds_open_key ON public.order_refunds (order_id) WHERE state IN ('asked', 'approved', 'sending', 'failed');
CREATE INDEX order_refunds_order_id_idx ON public.order_refunds (order_id, asked_at);
CREATE TRIGGER order_refunds_keep BEFORE UPDATE OR DELETE ON public.order_refunds
  FOR EACH ROW WHEN (OLD.state IN ('completed', 'cancelled')) EXECUTE FUNCTION public.keep_what_is_done();

-- Every copy of a receipt that was printed or sent, or could not be. Of an address only a masked form is kept.
CREATE TABLE public.receipt_copies (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL UNIQUE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  payment_id uuid REFERENCES public.counter_payments(id),
  order_id uuid REFERENCES public.orders(id),
  refund_id uuid REFERENCES public.order_refunds(id),
  way text NOT NULL CHECK (way IN ('print', 'email')),
  worked boolean NOT NULL,
  reprint boolean NOT NULL,
  sent_to text,
  staff_id uuid NOT NULL,
  staff_name text NOT NULL,
  at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(payment_id, order_id, refund_id) = 1)
);
CREATE INDEX receipt_copies_payment_id_idx ON public.receipt_copies (payment_id);
CREATE INDEX receipt_copies_order_id_idx ON public.receipt_copies (order_id);
CREATE INDEX receipt_copies_refund_id_idx ON public.receipt_copies (refund_id);

-- An order that is refunded in parts gives points back in parts.
ALTER TABLE public.points_ledger ADD COLUMN refund_id uuid REFERENCES public.order_refunds(id);
DROP INDEX public.points_ledger_order_clawback_key;
CREATE UNIQUE INDEX points_ledger_order_clawback_key ON public.points_ledger (order_id) WHERE entry_type = 'clawback' AND refund_id IS NULL;
CREATE UNIQUE INDEX points_ledger_refund_id_key ON public.points_ledger (refund_id) WHERE refund_id IS NOT NULL;

-- The app's server reads these; only the functions below change them.
ALTER TABLE public.counter_payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.counter_payment_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.held_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_refunds ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_copies ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.counter_payments, public.counter_payment_bills, public.held_orders, public.order_refunds, public.receipt_copies
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON public.counter_payments, public.counter_payment_bills, public.held_orders, public.order_refunds, public.receipt_copies TO service_role;

-- The team's history also holds every step of a refund.
ALTER TABLE public.staff_audit
  DROP CONSTRAINT staff_audit_action_check,
  ADD CONSTRAINT staff_audit_action_check CHECK (action IN (
    'invited', 'invite_renewed', 'invite_cancelled', 'invite_accepted', 'added', 'role_changed', 'activated', 'deactivated',
    'device_authorised', 'device_renamed', 'device_revoked', 'device_offline', 'device_online',
    'pin_created', 'pin_reset', 'pin_refused', 'pin_wrong', 'pin_paused',
    'signed_in', 'staff_switched', 'screen_locked', 'auto_locked', 'access_ended',
    'refund_asked', 'refund_approved', 'refund_sent', 'refund_failed', 'refund_completed', 'refund_cancelled'));
CREATE INDEX staff_audit_own_pin_wrong_idx ON public.staff_audit (actor_id, at) WHERE action = 'pin_wrong' AND device_id IS NULL;

-- ===== Small helpers =====
CREATE FUNCTION public.ms(p_at timestamptz) RETURNS bigint
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$ SELECT floor(extract(epoch FROM p_at) * 1000)::bigint $$;

CREATE FUNCTION public.staff_name(p_user_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT m.name FROM public.staff_members m WHERE m.user_id = p_user_id), '—')
$$;
CREATE FUNCTION public.device_of(p_desk uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.device_id FROM public.staff_device_sessions s WHERE s.id = p_desk
$$;

-- The pages of a branch, those of the whole café, and the branch's tablets. No data travels with it.
CREATE FUNCTION public.ring_staff_at(p_branch_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders', true);
    IF p_branch_id IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders:' || p_branch_id::text, true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Pages also look again on a timer; a failed signal must never stop a payment.
    RAISE WARNING 'ring_staff_at failed: %', SQLERRM;
  END;
  PERFORM public.ring_devices_at(p_branch_id);
END $$;
CREATE FUNCTION public.ring_customer(p_user_id uuid, p_guest_token uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_user_id IS NOT NULL THEN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || p_user_id::text, true);
  ELSIF p_guest_token IS NOT NULL THEN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', public.guest_orders_topic(p_guest_token), true);
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'ring_customer failed: %', SQLERRM;
END $$;

-- What a branch stops or starts selling shows at its counter at once.
CREATE FUNCTION public.ring_menu_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ring_staff_at(CASE WHEN TG_OP = 'DELETE' THEN OLD.branch_id ELSE NEW.branch_id END);
  RETURN NULL;
END $$;
CREATE TRIGGER branch_menu_overrides_ring AFTER INSERT OR UPDATE OR DELETE ON public.branch_menu_overrides
  FOR EACH ROW EXECUTE FUNCTION public.ring_menu_change();

-- The dishes among these that the branch does not sell.
CREATE FUNCTION public.unsold_at(p_branch_id uuid, p_lines jsonb) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(jsonb_agg(DISTINCT o.dish_id), '[]'::jsonb) FROM jsonb_array_elements(p_lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = p_branch_id AND NOT o.available
$$;
CREATE OR REPLACE FUNCTION public.refuse_unsold_dishes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- A takeaway order was checked before its money was taken, and must not be refused afterwards.
  IF NEW.mode <> 'takeaway'
     AND public.unsold_at(public.branch_of(NEW.branch_id, NEW.dining_session_id), NEW.lines) <> '[]'::jsonb THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;
  RETURN NEW;
END $$;

-- What sells best at a branch, best first.
CREATE FUNCTION public.popular_dishes(p_branch_id uuid, p_days integer DEFAULT 30) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(array_agg(d.dish ORDER BY d.sold DESC, d.dish), '{}') FROM (
    SELECT l ->> 'dishId' AS dish, sum((l ->> 'qty')::integer) AS sold
    FROM public.orders o
    LEFT JOIN public.dining_sessions s ON s.id = o.dining_session_id
    LEFT JOIN public.cafe_tables t ON t.id = s.table_id
    CROSS JOIN LATERAL jsonb_array_elements(o.lines) AS l
    WHERE o.created_at > now() - make_interval(days => p_days) AND o.status NOT IN ('awaiting_payment', 'cancelled')
      AND COALESCE(o.branch_id, t.branch_id) = p_branch_id
    GROUP BY 1) d
$$;

-- What a member's coupon takes off a counter order, in whole Ringgit; null when it cannot be used, also because
-- somebody else is using it right now. The coupon stays locked until the order or payment is in.
CREATE FUNCTION public.counter_coupon_off(p_coupon_id uuid, p_member_id uuid, p_mode text, p_subtotal integer, p_lines jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_coupon public.coupons;
BEGIN
  SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_member_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  RETURN (SELECT s.product_off FROM public.coupon_saving(v_coupon, p_mode, p_subtotal, p_lines, 0) AS s);
EXCEPTION WHEN raise_exception THEN
  RETURN NULL;
END $$;

-- How many points one Ringgit gives a member at their level now. Their level is brought up to date first,
-- which also keeps them locked. Null when there is no such member any more.
CREATE FUNCTION public.member_multiplier(p_member_id uuid) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_member_id IS NULL THEN RETURN NULL; END IF;
  PERFORM public.evaluate_membership(p_member_id);
  RETURN (SELECT COALESCE(t.points_multiplier, 1) FROM public.profiles p
    LEFT JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_member_id AND p.erased_at IS NULL);
END $$;

-- ===== Taking a payment =====
-- Locks are always taken in this order: the payment, the bills, their members, the bills' own rows.

-- What a payment is about, for the page that shows it.
CREATE FUNCTION public.counter_payment_json(p_payment_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', p.id, 'branchId', p.branch_id, 'state', p.state, 'method', p.method, 'amount', p.amount_sen,
    'received', p.received_sen, 'change', p.change_sen, 'startedAt', public.ms(p.created_at), 'endsAt', public.ms(p.expires_at),
    'settledAt', public.ms(p.settled_at),
    'reference', p.reference, 'cashier', p.cashier_name, 'cartId', p.cart_id, 'takeaway', p.takeaway, 'orderId', p.order_id,
    'bills', COALESCE((SELECT jsonb_agg(b.session_id ORDER BY b.session_id) FROM public.counter_payment_bills b WHERE b.payment_id = p.id), '[]'::jsonb),
    'receipt', p.receipt,
    -- Whose orders these are now, by order. It is not in the receipt, which stays when an account is deleted.
    'members', (SELECT jsonb_object_agg(o.id, m.display_name) FROM public.orders o JOIN public.profiles m ON m.id = o.user_id
      WHERE p.state = 'paid' AND (o.id = p.order_id OR o.dining_session_id IN (SELECT b.session_id FROM public.counter_payment_bills b WHERE b.payment_id = p.id))),
    'now', public.ms(clock_timestamp()))
  FROM public.counter_payments p WHERE p.id = p_payment_id
$$;

-- What a coupon is called on a receipt.
CREATE FUNCTION public.coupon_words(p_coupon_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('title', CASE WHEN title_en IS NOT NULL AND title_zh IS NOT NULL THEN jsonb_build_object('en', title_en, 'zh', title_zh) END,
    'amountOff', amount_off, 'source', source) FROM public.coupons WHERE id = p_coupon_id
$$;

-- Everything the receipt says. No names of customers: a member is only a number of points here.
CREATE FUNCTION public.counter_receipt(p_payment_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  WITH pay AS (SELECT * FROM public.counter_payments WHERE id = p_payment_id),
  paid AS (
    SELECT o.*, COALESCE(o.dining_session_id, o.id) AS bill FROM public.orders o
    WHERE o.id = (SELECT order_id FROM pay)
       OR (o.dining_session_id IN (SELECT session_id FROM public.counter_payment_bills WHERE payment_id = p_payment_id) AND o.status <> 'cancelled')
  ), bills AS (
    SELECT bill, min(created_at) AS first_at, jsonb_build_object(
      'tableNo', CASE WHEN min(mode) = 'dinein' THEN min(table_no) END,
      'points', CASE WHEN min(user_id::text) IS NOT NULL THEN jsonb_build_object('earned', sum(points_earned),
        'balance', (SELECT points FROM public.profiles WHERE id = min(user_id::text)::uuid)) END,
      'orders', jsonb_agg(jsonb_build_object('id', id, 'orderNo', order_no, 'mode', mode, 'placedAt', public.ms(created_at), 'lines', lines,
        'subtotal', subtotal, 'discount', discount, 'total', total,
        'coupon', public.coupon_words(coupon_id))
        ORDER BY created_at, id)) AS says
    FROM paid GROUP BY bill
  )
  SELECT jsonb_build_object(
    'branch', (SELECT jsonb_build_object('name', jsonb_build_object('en', b.name_en, 'zh', b.name_zh), 'address', jsonb_build_object('en', b.address_en, 'zh', b.address_zh))
               FROM public.branches b WHERE b.id = pay.branch_id),
    'cashier', pay.cashier_name, 'paidAt', public.ms(now()), 'method', pay.method, 'amount', pay.amount_sen, 'received', pay.received_sen, 'change', pay.change_sen,
    'bills', (SELECT jsonb_agg(says ORDER BY first_at, bill) FROM bills))
  FROM pay
$$;

-- The money is there: everything that hangs on it happens now, all of it or nothing.
CREATE FUNCTION public.settle_counter_payment(p_payment_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pay public.counter_payments;
  v_bill uuid;
  v_mult numeric;
  v_member uuid;
  v_total integer;
  v_order uuid;
  v_reference text := 'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10));
BEGIN
  SELECT * INTO v_pay FROM public.counter_payments WHERE id = p_payment_id FOR UPDATE;
  IF v_pay.takeaway IS NULL THEN
    FOR v_bill IN SELECT session_id FROM public.counter_payment_bills WHERE payment_id = v_pay.id ORDER BY session_id LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('bill:' || v_bill::text, 0));
    END LOOP;
    PERFORM 1 FROM public.profiles WHERE id IN (SELECT s.user_id FROM public.dining_sessions s WHERE s.paying_id = v_pay.id) ORDER BY id FOR UPDATE;
    UPDATE public.dining_sessions SET paying_id = NULL WHERE paying_id = v_pay.id;
    FOR v_bill IN SELECT session_id FROM public.counter_payment_bills WHERE payment_id = v_pay.id ORDER BY session_id LOOP
      IF NOT public.confirm_dining_payment(v_bill) THEN RAISE EXCEPTION 'bill_already_paid'; END IF;
    END LOOP;
  ELSE
    -- Somebody who deleted their account in this very minute still gets what they paid for.
    v_mult := public.member_multiplier(v_pay.user_id);
    v_member := CASE WHEN v_mult IS NOT NULL THEN v_pay.user_id END;
    v_total := v_pay.amount_sen / 100;
    INSERT INTO public.orders (user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, total, points_earned, points_multiplier,
        points_status, coupon_id, request_id, status, branch_id, customer_name, remarks, payment_status, payment_method, paid_at, taken_by)
      VALUES (v_member, CASE WHEN v_member IS NULL THEN gen_random_uuid() END, public.next_order_no(), 'takeaway', 'asap', v_pay.takeaway -> 'lines',
        (v_pay.takeaway ->> 'subtotal')::integer, (v_pay.takeaway ->> 'subtotal')::integer - v_total, v_total,
        CASE WHEN v_member IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END, COALESCE(v_mult, 1), 'awarded', v_pay.coupon_id, v_pay.cart_id, 'confirmed',
        v_pay.branch_id, CASE WHEN v_member IS NOT DISTINCT FROM v_pay.user_id THEN v_pay.takeaway ->> 'name' END,
        CASE WHEN v_member IS NOT DISTINCT FROM v_pay.user_id THEN v_pay.takeaway ->> 'note' END, 'paid', v_pay.method, now(), v_pay.cashier_id)
      RETURNING id INTO v_order;
    INSERT INTO public.order_payments (order_id, method, outcome, amount, reference, demo)
      VALUES (v_order, v_pay.method, 'paid', v_total, v_reference, v_pay.method <> 'cash');
    IF v_member IS NOT NULL THEN
      PERFORM public.grant_points(v_member, floor(v_total * v_mult)::integer, 'earn', 'order', v_order);
      UPDATE public.orders SET qualified_at = now() WHERE id = v_order;
    END IF;
    UPDATE public.coupons SET used_at = now(), held_for = NULL WHERE id = v_pay.coupon_id;
    UPDATE public.counter_payments SET order_id = v_order WHERE id = v_pay.id;
  END IF;
  -- The name and the note are with the order now, where they go when an account is deleted.
  UPDATE public.counter_payments SET state = 'paid', settled_at = now(), reference = v_reference, receipt = public.counter_receipt(v_pay.id),
      takeaway = takeaway - 'name' - 'note' WHERE id = v_pay.id;
  PERFORM public.ring_staff_at(v_pay.branch_id);
END $$;

-- No money was taken: what was kept for it is free again.
CREATE FUNCTION public.end_counter_payment(p_payment_id uuid, p_state text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_branch uuid;
BEGIN
  UPDATE public.counter_payments SET state = p_state, settled_at = now(), takeaway = takeaway - 'name' - 'note' WHERE id = p_payment_id RETURNING branch_id INTO v_branch;
  UPDATE public.dining_sessions SET paying_id = NULL WHERE paying_id = p_payment_id;
  UPDATE public.coupons SET used_at = NULL, held_for = NULL WHERE held_for = p_payment_id;
  PERFORM public.ring_staff_at(v_branch);
END $$;

-- Asks the provider how it went, and does what follows. Only this decides whether a payment succeeded.
CREATE FUNCTION public.advance_counter_payment(p_payment_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pay public.counter_payments;
BEGIN
  SELECT * INTO v_pay FROM public.counter_payments WHERE id = p_payment_id FOR UPDATE;
  IF NOT FOUND OR v_pay.state NOT IN ('waiting', 'checking') THEN RETURN; END IF;
  IF v_pay.demo_silent_until > now() THEN
    IF v_pay.state = 'waiting' THEN
      UPDATE public.counter_payments SET state = 'checking' WHERE id = v_pay.id;
      PERFORM public.ring_staff_at(v_pay.branch_id);
    END IF;
  ELSIF v_pay.demo_answer = 'approved' THEN
    PERFORM public.settle_counter_payment(v_pay.id);
  ELSIF v_pay.demo_answer = 'declined' THEN
    PERFORM public.end_counter_payment(v_pay.id, 'declined');
  ELSIF v_pay.expires_at <= now() THEN
    PERFORM public.end_counter_payment(v_pay.id, 'expired');
  END IF;
END $$;

-- Payments nobody looks at any more, because their tablet was closed, must not keep a bill or coupon for ever.
CREATE FUNCTION public.advance_counter_payments_at(p_branch_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid;
BEGIN
  FOR v_id IN SELECT id FROM public.counter_payments
      WHERE branch_id = p_branch_id AND state IN ('waiting', 'checking') AND (demo_answer IS NOT NULL OR expires_at <= now())
      ORDER BY created_at, id LOOP
    PERFORM public.advance_counter_payment(v_id);
  END LOOP;
END $$;

-- The same when a customer looks, for the coupon or bill of theirs that such a payment still keeps.
CREATE OR REPLACE FUNCTION public.expire_unpaid_orders(p_user_id uuid, p_guest_token uuid) RETURNS integer
LANGUAGE plpgsql SET search_path = 'public' AS $$
DECLARE v_count integer;
BEGIN
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RETURN 0; END IF;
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
END $$;

-- Starts a payment for one or more bills, or for a takeaway order. p_expected_sen is what the cashier and the
-- customer see: if that is not right any more, nothing happens and the page asks again. Cash is taken at once.
CREATE FUNCTION public.start_counter_payment(p_actor uuid, p_branch_id uuid, p_request_id uuid, p_method text, p_expected_sen integer,
  p_received_sen integer, p_bills uuid[], p_cart jsonb, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_id uuid := gen_random_uuid();
  v_old public.counter_payments;
  v_bills uuid[] := (SELECT array_agg(DISTINCT b ORDER BY b) FROM unnest(p_bills) AS b);
  v_bill uuid;
  v_cart uuid := (p_cart ->> 'id')::uuid;
  v_member uuid := (p_cart ->> 'memberId')::uuid;
  v_coupon uuid := (p_cart ->> 'couponId')::uuid;
  v_subtotal integer := (p_cart ->> 'subtotal')::integer;
  v_off integer := 0;
  v_amount integer;
BEGIN
  IF NOT public.staff_may(p_actor, 'payments', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  IF (v_bills IS NULL) = (v_cart IS NULL) OR p_request_id IS NULL OR p_expected_sen IS NULL OR v_subtotal <= 0 THEN
    RAISE EXCEPTION 'Invalid request';
  END IF;
  -- The same tap arriving twice waits here, then gets the first payment back.
  PERFORM pg_advisory_xact_lock(hashtextextended('counter:' || p_request_id::text, 0));
  SELECT * INTO v_old FROM public.counter_payments WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_old.branch_id <> p_branch_id THEN RETURN '{"result": "forbidden"}'; END IF;
    RETURN jsonb_build_object('result', 'started', 'payment', public.counter_payment_json(v_old.id));
  END IF;

  IF v_bills IS NOT NULL THEN
    PERFORM public.advance_counter_payment(x.paying_id)
      FROM (SELECT DISTINCT s.paying_id FROM public.dining_sessions s WHERE s.id = ANY (v_bills) AND s.paying_id IS NOT NULL ORDER BY 1) x;
    FOREACH v_bill IN ARRAY v_bills LOOP
      PERFORM pg_advisory_xact_lock(hashtextextended('bill:' || v_bill::text, 0));
    END LOOP;
    PERFORM 1 FROM public.profiles WHERE id IN (SELECT s.user_id FROM public.dining_sessions s WHERE s.id = ANY (v_bills)) ORDER BY id FOR UPDATE;
    -- A round that is just being added is finished by then, and counts. After this none can be added.
    PERFORM 1 FROM public.dining_sessions WHERE id = ANY (v_bills) ORDER BY id FOR UPDATE;
    IF (SELECT count(*) FROM public.dining_sessions s JOIN public.cafe_tables t ON t.id = s.table_id
        WHERE s.id = ANY (v_bills) AND t.branch_id = p_branch_id AND s.merged_into IS NULL) < cardinality(v_bills) THEN
      RETURN '{"result": "gone"}';
    END IF;
    IF EXISTS (SELECT 1 FROM public.dining_sessions WHERE id = ANY (v_bills) AND payment_status = 'paid') THEN RETURN '{"result": "paid"}'; END IF;
    SELECT p.* INTO v_old FROM public.dining_sessions s JOIN public.counter_payments p ON p.id = s.paying_id WHERE s.id = ANY (v_bills) LIMIT 1;
    IF FOUND THEN RETURN jsonb_build_object('result', 'busy', 'paymentId', v_old.id, 'cashier', v_old.cashier_name); END IF;
    SELECT COALESCE(sum(total), 0) * 100 INTO v_amount FROM public.orders WHERE dining_session_id = ANY (v_bills) AND status <> 'cancelled';
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('order:' || v_cart::text, 0));
    PERFORM public.advance_counter_payment(id) FROM public.counter_payments WHERE cart_id = v_cart AND state IN ('waiting', 'checking');
    SELECT * INTO v_old FROM public.counter_payments WHERE cart_id = v_cart AND state IN ('waiting', 'checking', 'paid');
    IF FOUND THEN RETURN jsonb_build_object('result', 'busy', 'paymentId', v_old.id, 'cashier', v_old.cashier_name); END IF;
    IF EXISTS (SELECT 1 FROM public.orders WHERE request_id = v_cart) THEN RETURN '{"result": "sent"}'; END IF;
    IF public.unsold_at(p_branch_id, p_cart -> 'lines') <> '[]'::jsonb THEN
      RETURN jsonb_build_object('result', 'unsold', 'dishes', public.unsold_at(p_branch_id, p_cart -> 'lines'));
    END IF;
    IF v_member IS NOT NULL AND public.member_multiplier(v_member) IS NULL THEN RETURN '{"result": "member"}'; END IF;
    IF v_coupon IS NOT NULL THEN
      v_off := public.counter_coupon_off(v_coupon, v_member, 'takeaway', v_subtotal, p_cart -> 'lines');
      IF v_off IS NULL THEN RETURN '{"result": "coupon"}'; END IF;
    END IF;
    v_amount := (v_subtotal - v_off) * 100;
  END IF;

  IF v_amount <> p_expected_sen THEN RETURN jsonb_build_object('result', 'changed', 'amount', v_amount); END IF;
  IF p_method = 'cash' AND COALESCE(p_received_sen, -1) < v_amount THEN RETURN '{"result": "short"}'; END IF;
  -- There is nothing to charge a card for.
  IF p_method <> 'cash' AND v_amount = 0 THEN RAISE EXCEPTION 'Invalid request'; END IF;

  INSERT INTO public.counter_payments (id, request_id, branch_id, cashier_id, cashier_name, device_id, method, amount_sen, received_sen, change_sen,
      cart_id, takeaway, user_id, coupon_id, expires_at)
    VALUES (v_id, p_request_id, p_branch_id, p_actor, public.staff_name(p_actor), public.device_of(p_desk), p_method, v_amount,
      CASE WHEN p_method = 'cash' THEN p_received_sen END, CASE WHEN p_method = 'cash' THEN p_received_sen - v_amount END,
      v_cart, CASE WHEN v_cart IS NOT NULL THEN jsonb_build_object('lines', p_cart -> 'lines', 'subtotal', v_subtotal, 'discount', v_off,
        'note', nullif(btrim(p_cart ->> 'note'), ''), 'name', nullif(btrim(p_cart ->> 'name'), '')) END,
      v_member, v_coupon, CASE p_method WHEN 'card' THEN now() + interval '3 minutes' WHEN 'duitnow' THEN now() + interval '2 minutes' END);
  INSERT INTO public.counter_payment_bills (payment_id, session_id, amount_sen)
    SELECT v_id, b, (SELECT COALESCE(sum(o.total), 0) * 100 FROM public.orders o WHERE o.dining_session_id = b AND o.status <> 'cancelled') FROM unnest(v_bills) AS b;
  UPDATE public.dining_sessions SET paying_id = v_id WHERE id = ANY (v_bills);
  UPDATE public.coupons SET used_at = now(), held_for = v_id WHERE id = v_coupon;
  IF p_method = 'cash' THEN PERFORM public.settle_counter_payment(v_id); ELSE PERFORM public.ring_staff_at(p_branch_id); END IF;
  RETURN jsonb_build_object('result', 'started', 'payment', public.counter_payment_json(v_id));
END $$;

-- How a payment is doing; null for whoever may not know. p_do: 'look', 'cancel', or in the demo what the pretend
-- terminal or bank answers: 'approve', 'decline', and the same after the connection was gone for a while.
CREATE FUNCTION public.counter_payment(p_actor uuid, p_payment_id uuid, p_do text DEFAULT 'look', p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_pay public.counter_payments;
BEGIN
  SELECT * INTO v_pay FROM public.counter_payments WHERE id = p_payment_id;
  IF NOT FOUND OR NOT public.staff_may(p_actor, 'payments', v_pay.branch_id, p_desk) THEN RETURN NULL; END IF;
  IF p_do IN ('approve', 'decline', 'lost_approve', 'lost_decline') THEN
    -- The provider answers once.
    UPDATE public.counter_payments SET demo_answer = CASE WHEN p_do LIKE '%approve' THEN 'approved' ELSE 'declined' END,
        demo_silent_until = CASE WHEN p_do LIKE 'lost%' THEN clock_timestamp() + interval '20 seconds' END
      WHERE id = v_pay.id AND state = 'waiting' AND demo_answer IS NULL AND expires_at > now();
  END IF;
  PERFORM public.advance_counter_payment(v_pay.id);
  IF p_do = 'cancel' THEN
    -- Too late when it was paid for in the meantime, and not possible while nobody knows.
    PERFORM public.end_counter_payment(id, 'cancelled') FROM (SELECT id FROM public.counter_payments WHERE id = v_pay.id AND state = 'waiting' FOR UPDATE) x;
  END IF;
  RETURN public.counter_payment_json(v_pay.id);
END $$;

-- Marks one bill as paid. Still the only place where the points that wait for it are given.
CREATE OR REPLACE FUNCTION public.confirm_dining_payment(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE v_user uuid; v_guest uuid; v_into uuid; v_paying uuid; v_table uuid; v_coupon uuid; v_o record;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('bill:'||p_session_id::text,0));
 SELECT user_id,merged_into INTO v_user,v_into FROM public.dining_sessions WHERE id=p_session_id;
 IF v_into IS NOT NULL THEN RAISE EXCEPTION 'bill_combined'; END IF;
 IF v_user IS NOT NULL THEN PERFORM 1 FROM public.profiles WHERE id=v_user FOR UPDATE; END IF;
 -- The counter is taking money for it, and says when it is paid.
 SELECT paying_id INTO v_paying FROM public.dining_sessions WHERE id=p_session_id FOR UPDATE;
 IF v_paying IS NOT NULL THEN RAISE EXCEPTION 'bill_being_paid'; END IF;
 UPDATE public.dining_sessions SET payment_status='paid',paid_at=now(),status='closed'
 WHERE id=p_session_id AND payment_status='unpaid' RETURNING user_id,guest_token,table_id,coupon_id INTO v_user,v_guest,v_table,v_coupon;
 IF NOT FOUND THEN RETURN false; END IF;
 FOR v_o IN SELECT id,user_id,points_earned,points_status,status FROM public.orders WHERE dining_session_id=p_session_id AND status<>'cancelled' ORDER BY created_at,id FOR UPDATE LOOP
  IF v_o.points_status='pending' AND v_o.user_id IS NOT NULL THEN
   PERFORM public.grant_points(v_o.user_id,v_o.points_earned,'earn','order',v_o.id);
  END IF;
  UPDATE public.orders SET points_status=CASE WHEN points_status='pending' THEN 'awarded' ELSE points_status END,
   qualified_at=CASE WHEN status='done' THEN COALESCE(qualified_at,now()) ELSE qualified_at END WHERE id=v_o.id;
 END LOOP;
 UPDATE public.coupons SET held_for=NULL WHERE id=v_coupon AND held_for=p_session_id;
 PERFORM public.ring_customer(v_user,v_guest);
 PERFORM public.ring_staff_at((SELECT branch_id FROM public.cafe_tables WHERE id=v_table));
 RETURN true;
END $$;

-- ===== Rounds sent from the counter =====
-- Places a round at a free table (p_table_id), as a new bill of that member or of a guest, or adds one to a bill
-- that is there (p_session_id), whoever's it is. Paid later, or right after.
CREATE FUNCTION public.staff_send_round(p_actor uuid, p_branch_id uuid, p_request_id uuid, p_table_id uuid, p_session_id uuid, p_member_id uuid,
  p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_note text, p_expected_sen integer, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_table public.cafe_tables;
  v_bill public.dining_sessions;
  v_member uuid := p_member_id;
  v_mult numeric := 1;
  v_off integer := 0;
  v_total integer;
BEGIN
  IF NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  IF (p_table_id IS NULL) = (p_session_id IS NULL) OR p_request_id IS NULL OR p_subtotal IS NULL OR p_subtotal <= 0 OR char_length(p_note) > 200 THEN
    RAISE EXCEPTION 'Invalid request';
  END IF;
  -- The same order arriving twice waits here, and goes to the kitchen once.
  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('result', CASE WHEN v_order.mode = 'dinein' AND v_order.lines = p_lines THEN 'sent' ELSE 'other' END,
      'orderId', v_order.id, 'orderNo', v_order.order_no, 'billId', v_order.dining_session_id);
  END IF;
  IF EXISTS (SELECT 1 FROM public.counter_payments WHERE cart_id = p_request_id AND state IN ('waiting', 'checking')) THEN RETURN '{"result": "paying"}'; END IF;
  IF public.unsold_at(p_branch_id, p_lines) <> '[]'::jsonb THEN
    RETURN jsonb_build_object('result', 'unsold', 'dishes', public.unsold_at(p_branch_id, p_lines));
  END IF;

  IF p_session_id IS NOT NULL THEN
    PERFORM public.advance_counter_payment(paying_id) FROM public.dining_sessions WHERE id = p_session_id AND paying_id IS NOT NULL;
    PERFORM pg_advisory_xact_lock(hashtextextended('bill:' || p_session_id::text, 0));
    -- Whose bill it is decides whose round it is, not who stands at the counter.
    SELECT user_id INTO v_member FROM public.dining_sessions WHERE id = p_session_id;
  END IF;
  IF v_member IS NOT NULL THEN
    v_mult := public.member_multiplier(v_member);
    IF v_mult IS NULL THEN RETURN '{"result": "member"}'; END IF;
  END IF;
  IF p_session_id IS NOT NULL THEN
    SELECT s.* INTO v_bill FROM public.dining_sessions s WHERE s.id = p_session_id FOR UPDATE;
    SELECT * INTO v_table FROM public.cafe_tables WHERE id = v_bill.table_id;
    IF v_table.branch_id IS DISTINCT FROM p_branch_id OR v_bill.merged_into IS NOT NULL THEN RETURN '{"result": "gone"}'; END IF;
    IF v_bill.payment_status = 'paid' THEN RETURN '{"result": "paid"}'; END IF;
    IF v_bill.paying_id IS NOT NULL THEN RETURN jsonb_build_object('result', 'busy', 'paymentId', v_bill.paying_id); END IF;
  ELSE
    -- Two cashiers who pick the same table wait for each other here.
    PERFORM pg_advisory_xact_lock(hashtextextended('table:' || p_table_id::text, 0));
    SELECT * INTO v_table FROM public.cafe_tables WHERE id = p_table_id AND branch_id = p_branch_id AND active;
    IF NOT FOUND THEN RETURN '{"result": "table_off"}'; END IF;
    IF EXISTS (SELECT 1 FROM public.dining_sessions s JOIN public.orders o ON o.dining_session_id = s.id AND o.status <> 'cancelled'
               WHERE s.table_id = p_table_id AND ((s.payment_status = 'unpaid' AND s.merged_into IS NULL) OR o.status <> 'done')) THEN
      RETURN '{"result": "table_used"}';
    END IF;
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    IF v_bill.coupon_id IS NOT NULL THEN RETURN '{"result": "coupon"}'; END IF;
    v_off := public.counter_coupon_off(p_coupon_id, v_member, 'dinein', p_subtotal, p_lines);
    IF v_off IS NULL THEN RETURN '{"result": "coupon"}'; END IF;
  END IF;
  v_total := p_subtotal - v_off;
  IF v_total * 100 <> p_expected_sen THEN RETURN jsonb_build_object('result', 'changed', 'amount', v_total * 100); END IF;

  IF p_session_id IS NULL THEN
    -- A guest's bill gets a code that nobody has: it is only paid at the counter.
    INSERT INTO public.dining_sessions (table_id, table_code, user_id, guest_token, access_expires_at)
      VALUES (v_table.id, v_table.code, v_member, CASE WHEN v_member IS NULL THEN gen_random_uuid() END,
        now() + make_interval(mins => COALESCE((SELECT dining_access_minutes FROM public.cafe_settings LIMIT 1), 180)))
      RETURNING * INTO v_bill;
  END IF;
  IF p_coupon_id IS NOT NULL THEN
    UPDATE public.dining_sessions SET coupon_id = p_coupon_id WHERE id = v_bill.id;
    UPDATE public.coupons SET used_at = now(), held_for = v_bill.id WHERE id = p_coupon_id;
  END IF;
  INSERT INTO public.orders (user_id, guest_token, table_no, order_no, mode, pickup_when, lines, subtotal, discount, total, points_earned, points_multiplier,
      points_status, coupon_id, dining_session_id, request_id, remarks, taken_by)
    VALUES (v_bill.user_id, v_bill.guest_token, v_table.code, public.next_order_no(), 'dinein', 'asap', p_lines, p_subtotal, v_off, v_total,
      CASE WHEN v_member IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END, v_mult,
      CASE WHEN v_member IS NULL THEN 'awarded' ELSE 'pending' END, p_coupon_id, v_bill.id, p_request_id, nullif(btrim(p_note), ''), p_actor)
    RETURNING * INTO v_order;
  RETURN jsonb_build_object('result', 'sent', 'orderId', v_order.id, 'orderNo', v_order.order_no, 'billId', v_bill.id);
END $$;

-- A customer's own next round has to wait while their bill is being paid.
CREATE OR REPLACE FUNCTION public.place_order(p_user_id uuid, p_guest_token uuid, p_table_no text, p_mode text, p_pickup_when text, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid)
 RETURNS public.orders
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

  SELECT * INTO v_table FROM public.cafe_tables
    WHERE code = upper(trim(COALESCE(p_table_no, ''))) AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'table_not_available'; END IF;
  -- A payment that somebody left behind at the counter does not count. Looked at before anything is locked.
  PERFORM public.advance_counter_payment(paying_id) FROM public.dining_sessions
    WHERE table_id = v_table.id AND paying_id IS NOT NULL
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  -- The member's tier and points are brought up to date before anything depends on them.
  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
  END IF;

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
  IF v_session.paying_id IS NOT NULL THEN RAISE EXCEPTION 'bill_being_paid'; END IF;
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

-- A guest who signs in takes their bill along, but not while it is being paid.
CREATE OR REPLACE FUNCTION public.link_guest_bill(p_user_id uuid, p_guest_token uuid, p_session_id uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_bill public.dining_sessions;
  v_table uuid;
  v_into public.dining_sessions;
  v_mult numeric;
  v_orders uuid[];
  v_tickets uuid[];
BEGIN
  IF p_user_id IS NULL OR p_guest_token IS NULL OR p_session_id IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;

  -- Payments that somebody left behind at the counter do not count. Looked at before anything is locked.
  PERFORM public.advance_counter_payment(x.paying_id) FROM (
    SELECT DISTINCT s.paying_id FROM public.dining_sessions s
      WHERE s.paying_id IS NOT NULL AND (s.user_id = p_user_id OR (s.id = p_session_id AND s.guest_token = p_guest_token)) ORDER BY 1) x;
  -- Locks, always in this order: the bill (its payment waits here too), then the member (their orders
  -- and an account deletion wait), then what the guest may still be sending: a round or an enquiry.
  PERFORM pg_advisory_xact_lock(hashtextextended('bill:' || p_session_id::text, 0));
  PERFORM public.evaluate_membership(p_user_id);
  SELECT COALESCE(t.points_multiplier, 1) INTO v_mult FROM public.profiles p
    LEFT JOIN public.membership_tiers t ON t.code = p.tier_code
    WHERE p.id = p_user_id AND p.erased_at IS NULL;
  IF NOT FOUND THEN RETURN 'erased'; END IF;
  IF EXISTS (SELECT 1 FROM public.dining_sessions WHERE id = p_session_id AND user_id = p_user_id) THEN
    RETURN 'linked';
  END IF;
  -- The table never decides whose bill it is: only the code it was ordered with does.
  SELECT table_id INTO v_table FROM public.dining_sessions
    WHERE id = p_session_id AND user_id IS NULL AND guest_token = p_guest_token;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('dine:' || p_guest_token::text || ':' || v_table::text, 0));
  PERFORM pg_advisory_xact_lock(hashtextextended('support:' || p_guest_token::text, 0));

  SELECT * INTO v_bill FROM public.dining_sessions WHERE id = p_session_id FOR UPDATE;
  IF v_bill.payment_status = 'paid' THEN RETURN 'paid'; END IF;
  IF v_bill.paying_id IS NOT NULL THEN RETURN 'paying'; END IF;
  IF v_bill.status <> 'open' OR v_bill.access_expires_at <= now() THEN RETURN 'expired'; END IF;

  -- The member's own bill that place_order would put their next round on, if there is one.
  SELECT * INTO v_into FROM public.dining_sessions
    WHERE user_id = p_user_id AND table_id = v_table
      AND status = 'open' AND payment_status = 'unpaid' AND access_expires_at > now()
    ORDER BY created_at DESC LIMIT 1
    FOR UPDATE;
  IF v_into.paying_id IS NOT NULL THEN RETURN 'paying'; END IF;
  IF v_into.id IS NULL THEN
    v_into.id := p_session_id;
    UPDATE public.dining_sessions SET user_id = p_user_id, guest_token = NULL WHERE id = p_session_id;
  ELSE
    -- Its coupon stays the only one: a guest's bill never has any.
    UPDATE public.dining_sessions SET access_expires_at = GREATEST(access_expires_at, v_bill.access_expires_at)
      WHERE id = v_into.id;
    UPDATE public.dining_sessions SET user_id = p_user_id, guest_token = NULL, status = 'closed', merged_into = v_into.id
      WHERE id = p_session_id;
  END IF;

  -- Points as for a member's own round: at the level they have now, and theirs once the bill is paid.
  WITH moved AS (
    UPDATE public.orders SET user_id = p_user_id, guest_token = NULL, dining_session_id = v_into.id,
        points_earned = CASE WHEN status = 'cancelled' THEN points_earned ELSE floor(total * v_mult)::integer END,
        points_multiplier = CASE WHEN status = 'cancelled' THEN points_multiplier ELSE v_mult END,
        points_status = CASE WHEN status = 'cancelled' THEN points_status ELSE 'pending' END
      WHERE dining_session_id = p_session_id AND user_id IS NULL AND guest_token = p_guest_token
      RETURNING id)
  SELECT COALESCE(array_agg(id), '{}') INTO v_orders FROM moved;

  -- Enquiries first, then what hangs on them: a message that is just being sent is finished by then.
  WITH moved AS (
    UPDATE public.support_tickets t SET user_id = p_user_id, guest_token = NULL, dining_session_id = v_into.id,
        -- Sent once as a guest and, after a lost answer, again as a member: both are kept.
        request_id = CASE WHEN EXISTS (
            SELECT 1 FROM public.support_tickets x WHERE x.user_id = p_user_id AND x.request_id = t.request_id)
          THEN gen_random_uuid() ELSE t.request_id END
      WHERE t.user_id IS NULL AND t.guest_token = p_guest_token
        AND (t.dining_session_id = p_session_id OR t.order_id = ANY (v_orders))
      RETURNING t.id)
  SELECT COALESCE(array_agg(id), '{}') INTO v_tickets FROM moved;
  -- An enquiry that moved and one that stayed no longer point at each other.
  UPDATE public.support_tickets SET parent_ticket_id = NULL
    WHERE (id = ANY (v_tickets) AND parent_ticket_id <> ALL (v_tickets))
      OR (parent_ticket_id = ANY (v_tickets) AND id <> ALL (v_tickets));
  UPDATE public.support_attachments SET user_id = p_user_id, guest_token = NULL WHERE ticket_id = ANY (v_tickets);
  UPDATE public.notifications SET user_id = p_user_id, guest_token_hash = NULL,
      payload = CASE WHEN payload ? 'sessionId' THEN jsonb_set(payload, '{sessionId}', to_jsonb(v_into.id)) ELSE payload END
    WHERE user_id IS NULL AND guest_token_hash = substr(public.guest_orders_topic(p_guest_token), 14)
      AND (payload ->> 'orderId' = ANY (v_orders::text[]) OR payload ->> 'ticketId' = ANY (v_tickets::text[]));

  PERFORM public.ring_customer(p_user_id, NULL);
  PERFORM public.ring_customer(NULL, p_guest_token);
  -- The counter may have this very bill open.
  PERFORM public.ring_staff_at((SELECT branch_id FROM public.cafe_tables WHERE id = v_table));
  RETURN 'linked';
END $function$;

-- ===== Orders on hold =====
-- Nothing of a held order is with the kitchen, and no coupon or point is touched: it is only a note of what was chosen.
CREATE FUNCTION public.put_on_hold(p_actor uuid, p_branch_id uuid, p_hold jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_day date := (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  v_cart uuid := (p_hold -> 'cart' ->> 'id')::uuid;
  v_held public.held_orders;
BEGIN
  IF v_cart IS NULL OR jsonb_array_length(p_hold -> 'cart' -> 'lines') = 0 THEN RAISE EXCEPTION 'Invalid request'; END IF;
  -- Numbers are given out one at a time, and a repeated request waits here too.
  PERFORM pg_advisory_xact_lock(hashtextextended('held:' || p_branch_id::text, 0));
  SELECT * INTO v_held FROM public.held_orders WHERE request_id = (p_hold ->> 'requestId')::uuid;
  IF FOUND THEN RETURN jsonb_build_object('result', 'held', 'id', v_held.id, 'number', v_held.number); END IF;
  IF EXISTS (SELECT 1 FROM public.counter_payments WHERE cart_id = v_cart AND state IN ('waiting', 'checking', 'paid'))
     OR EXISTS (SELECT 1 FROM public.orders WHERE request_id = v_cart) THEN
    RETURN '{"result": "sent"}';
  END IF;
  INSERT INTO public.held_orders (request_id, branch_id, business_date, number, cart, total_sen, user_id, customer_name, held_by, held_name)
    VALUES ((p_hold ->> 'requestId')::uuid, p_branch_id, v_day,
      (SELECT COALESCE(max(number), 0) + 1 FROM public.held_orders WHERE branch_id = p_branch_id AND (business_date = v_day OR state = 'held')),
      p_hold -> 'cart', (p_hold ->> 'total')::integer, (p_hold ->> 'memberId')::uuid, nullif(btrim(p_hold ->> 'name'), ''), p_actor, public.staff_name(p_actor))
    RETURNING * INTO v_held;
  RETURN jsonb_build_object('result', 'held', 'id', v_held.id, 'number', v_held.number);
END $$;
CREATE FUNCTION public.hold_order(p_actor uuid, p_branch_id uuid, p_hold jsonb, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_answer jsonb;
BEGIN
  IF NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  v_answer := public.put_on_hold(p_actor, p_branch_id, p_hold);
  PERFORM public.ring_staff_at(p_branch_id);
  RETURN v_answer;
END $$;

-- Takes an order off hold: only one device gets it. With p_hold, the order that is open there is put on hold in
-- the same step, so none is ever lost in between. p_action 'delete' throws it away instead.
CREATE FUNCTION public.end_held_order(p_actor uuid, p_branch_id uuid, p_held_id uuid, p_action text, p_request_id uuid, p_hold jsonb DEFAULT NULL, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_held public.held_orders;
  v_other jsonb;
BEGIN
  IF p_action NOT IN ('resume', 'delete') OR p_request_id IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;
  IF NOT public.staff_may(p_actor, 'orders', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  -- The same lock as for putting one on hold, which may follow.
  PERFORM pg_advisory_xact_lock(hashtextextended('held:' || p_branch_id::text, 0));
  SELECT * INTO v_held FROM public.held_orders WHERE id = p_held_id AND branch_id = p_branch_id FOR UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  -- The answer to the first request got lost on its way: here it is again.
  IF v_held.ended_request IS DISTINCT FROM p_request_id THEN
    IF v_held.state <> 'held' THEN
      RETURN jsonb_build_object('result', v_held.state, 'by', v_held.ended_name, 'device', v_held.ended_at_device, 'at', public.ms(v_held.ended_at));
    END IF;
    IF p_hold IS NOT NULL THEN
      v_other := public.put_on_hold(p_actor, p_branch_id, p_hold);
      IF v_other ->> 'result' <> 'held' THEN RETURN jsonb_build_object('result', 'not_held'); END IF;
    END IF;
    UPDATE public.held_orders SET state = CASE p_action WHEN 'resume' THEN 'resumed' ELSE 'deleted' END, ended_by = p_actor, ended_name = public.staff_name(p_actor),
        ended_at_device = (SELECT d.name FROM public.staff_devices d WHERE d.id = public.device_of(p_desk)), ended_at = now(), ended_request = p_request_id
      WHERE id = v_held.id;
    PERFORM public.ring_staff_at(p_branch_id);
  END IF;
  RETURN jsonb_build_object('result', 'done', 'number', v_held.number, 'cart', v_held.cart, 'memberId', v_held.user_id, 'name', v_held.customer_name);
END $$;

-- A member who deletes their account is forgotten here too; what was chosen can still be sold.
CREATE FUNCTION public.forget_member_on_hold() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  UPDATE public.held_orders SET user_id = NULL, customer_name = NULL, cart = cart - 'couponId' - 'note' WHERE user_id = NEW.id;
  RETURN NULL;
END $$;
CREATE TRIGGER profiles_forget_on_hold AFTER UPDATE OF erased_at ON public.profiles
  FOR EACH ROW WHEN (OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL) EXECUTE FUNCTION public.forget_member_on_hold();

-- ===== Receipts =====
-- Notes a copy, and says whether it is one more of a receipt that was given out before. p_later: asked for from
-- the order history, where every copy is one. Nothing here can change the payment.
CREATE FUNCTION public.note_receipt_copy(p_actor uuid, p_request_id uuid, p_payment_id uuid, p_order_id uuid, p_refund_id uuid, p_way text, p_worked boolean,
  p_sent_to text, p_later boolean, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_branch uuid := COALESCE((SELECT branch_id FROM public.counter_payments WHERE id = p_payment_id), (SELECT branch_id FROM public.order_refunds WHERE id = p_refund_id),
    (SELECT public.branch_of(branch_id, dining_session_id) FROM public.orders WHERE id = p_order_id));
  v_copy public.receipt_copies;
BEGIN
  IF v_branch IS NULL OR NOT public.staff_may(p_actor, 'payments', v_branch, p_desk) THEN RETURN NULL; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('receipt:' || COALESCE(p_payment_id, p_order_id, p_refund_id)::text, 0));
  SELECT * INTO v_copy FROM public.receipt_copies WHERE request_id = p_request_id;
  IF NOT FOUND THEN
    INSERT INTO public.receipt_copies (request_id, branch_id, payment_id, order_id, refund_id, way, worked, reprint, sent_to, staff_id, staff_name)
      VALUES (p_request_id, v_branch, p_payment_id, p_order_id, p_refund_id, p_way, p_worked,
        p_later OR EXISTS (SELECT 1 FROM public.receipt_copies c WHERE c.worked AND c.way = p_way
          AND c.payment_id IS NOT DISTINCT FROM p_payment_id AND c.order_id IS NOT DISTINCT FROM p_order_id AND c.refund_id IS NOT DISTINCT FROM p_refund_id),
        p_sent_to, p_actor, public.staff_name(p_actor))
      RETURNING * INTO v_copy;
  END IF;
  RETURN jsonb_build_object('worked', v_copy.worked, 'reprint', v_copy.reprint, 'at', public.ms(v_copy.at));
END $$;

-- ===== Refunds =====
-- Takes points back that an order earned: from that order's own first, then from the member's others, and never
-- more than they have. Says how many it took.
CREATE FUNCTION public.take_back_points(p_user_id uuid, p_order_id uuid, p_points integer, p_refund_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE v_deduct integer; v_left integer; v_take integer; v_lot record;
BEGIN
 SELECT LEAST(points,p_points) INTO v_deduct FROM public.profiles WHERE id=p_user_id FOR UPDATE;
 IF COALESCE(v_deduct,0)<=0 THEN RETURN 0; END IF;
 v_left:=v_deduct;
 FOR v_lot IN SELECT id,remaining FROM public.points_ledger WHERE user_id=p_user_id AND remaining>0
  ORDER BY (order_id=p_order_id) DESC NULLS LAST, expires_at NULLS LAST,created_at,id FOR UPDATE LOOP
  EXIT WHEN v_left<=0; v_take:=LEAST(v_left,v_lot.remaining);
  UPDATE public.points_ledger SET remaining=remaining-v_take WHERE id=v_lot.id;
  v_left:=v_left-v_take;
 END LOOP;
 INSERT INTO public.points_ledger(user_id,entry_type,points,order_id,reason,refund_id) VALUES(p_user_id,'clawback',-v_deduct,p_order_id,'refund',p_refund_id);
 UPDATE public.profiles SET points=points-v_deduct WHERE id=p_user_id;
 RETURN v_deduct;
END $$;
-- An order that is refunded in full gives back what earlier refunds of it left.
CREATE OR REPLACE FUNCTION public.refund_member_points() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = 'public' AS $$
DECLARE v_left integer;
BEGIN
 IF NEW.user_id IS NULL THEN RETURN NULL; END IF;
 PERFORM 1 FROM public.profiles WHERE id=NEW.user_id FOR UPDATE;
 SELECT sum(points) INTO v_left FROM public.points_ledger WHERE order_id=NEW.id AND entry_type IN ('earn','clawback');
 IF v_left>0 THEN PERFORM public.take_back_points(NEW.user_id,NEW.id,v_left,NULL); END IF;
 PERFORM public.evaluate_membership(NEW.user_id);
 RETURN NULL;
END $$;
-- Money that was given back does not count towards a level.
CREATE OR REPLACE FUNCTION public.member_qualifying_spend(p_user_id uuid, p_from timestamptz, p_to timestamptz) RETURNS integer
LANGUAGE sql STABLE SET search_path = 'public' AS $$
  SELECT COALESCE(floor(sum(GREATEST((subtotal - discount) * 100 - refunded_sen, 0)) / 100.0), 0)::integer
  FROM public.orders
  WHERE user_id = p_user_id AND qualified_at > p_from AND qualified_at <= p_to
    AND status NOT IN ('cancelled', 'delivery_failed')
    AND payment_status NOT IN ('refunded', 'void')
$$;

-- How an order was paid for and what can still be given back of it; null when it was not paid for.
CREATE FUNCTION public.refund_base(p_order_id uuid) RETURNS jsonb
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
$$;

-- What a refund of these items comes to. The coupon is shared out by what each item cost; cash is rounded to 5 sen;
-- and whatever is left, with the delivery fee, goes with the last item. The page works out the same (refundQuote).
CREATE FUNCTION public.refund_quote(p_order_id uuid, p_items jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_base jsonb := public.refund_base(p_order_id);
  v_items jsonb;
  v_gross integer;
  v_share integer;
  v_net integer;
  v_round integer := 0;
  v_fee integer := 0;
  v_left integer;
  v_all boolean;
  v_kept integer;
BEGIN
  IF v_base IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  v_left := (v_base ->> 'paid')::integer - (v_base ->> 'refunded')::integer;
  -- What is still there of every line, and how much of that is wanted: all of it, unless items are named.
  SELECT jsonb_agg(jsonb_build_object('key', x.key, 'qty', x.wanted, 'name', x.line -> 'name', 'options', x.line -> 'options', 'dishId', x.line ->> 'dishId',
           'price', (x.line ->> 'unitPrice')::integer) ORDER BY x.at) FILTER (WHERE x.wanted > 0),
         COALESCE(sum(x.wanted * (x.line ->> 'unitPrice')::integer), 0) * 100, bool_and(x.wanted = x.there)
    INTO v_items, v_gross, v_all
    FROM (SELECT l AS line, l ->> 'key' AS key, n AS at, (l ->> 'qty')::integer - COALESCE((v_base -> 'done' ->> (l ->> 'key'))::integer, 0) AS there,
            CASE WHEN p_items IS NULL THEN (l ->> 'qty')::integer - COALESCE((v_base -> 'done' ->> (l ->> 'key'))::integer, 0)
                 ELSE COALESCE((p_items ->> (l ->> 'key'))::integer, 0) END AS wanted
          FROM jsonb_array_elements(v_order.lines) WITH ORDINALITY AS e(l, n)) x;
  IF p_items IS NOT NULL AND (v_items IS NULL OR EXISTS (
       SELECT 1 FROM jsonb_each_text(p_items) AS w LEFT JOIN jsonb_array_elements(v_order.lines) AS l ON l ->> 'key' = w.key
       WHERE l IS NULL OR w.value::integer < 0 OR w.value::integer > (l ->> 'qty')::integer - COALESCE((v_base -> 'done' ->> w.key)::integer, 0))) THEN
    RETURN NULL;
  END IF;
  v_share := CASE WHEN v_order.subtotal > 0 THEN round(v_gross::numeric * v_order.discount / v_order.subtotal)::integer ELSE 0 END;
  IF v_all THEN
    v_net := v_left;
    v_fee := v_order.delivery_fee * 100;
    v_round := v_left - (v_gross - v_share + v_fee);
  ELSE
    v_net := v_gross - v_share;
    IF v_base ->> 'method' = 'cash' THEN v_round := (round(v_net / 5.0) * 5)::integer - v_net; END IF;
    v_round := LEAST(v_net + v_round, v_left - v_order.delivery_fee * 100) - v_net;
    v_net := v_net + v_round;
  END IF;
  -- The points that go with the money that stays, as if only that had been paid.
  v_kept := (v_order.subtotal - v_order.discount) * 100 - v_order.refunded_sen;
  RETURN v_base || jsonb_build_object('items', COALESCE(v_items, '[]'::jsonb), 'full', v_all, 'gross', v_gross, 'coupon', v_share, 'fee', v_fee, 'rounding', v_round, 'amount', v_net,
    'points', CASE WHEN v_order.user_id IS NULL OR v_order.points_status = 'cancelled' THEN 0 ELSE
      floor(GREATEST(v_kept, 0) / 100.0 * v_order.points_multiplier)::integer - CASE WHEN v_all THEN 0 ELSE floor(GREATEST(v_kept - v_net, 0) / 100.0 * v_order.points_multiplier)::integer END END,
    'couponBack', v_all AND v_order.coupon_id IS NOT NULL AND v_order.user_id IS NOT NULL);
END $$;

-- What a refund is about, for the pages that show it.
CREATE FUNCTION public.refund_json(p_refund_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object('id', r.id, 'orderId', r.order_id, 'branchId', r.branch_id, 'state', r.state, 'method', r.method, 'full', r.is_full, 'items', r.items,
    'reason', r.reason, 'otherOrderNo', r.other_order_no, 'note', r.note, 'gross', r.gross_sen, 'coupon', r.coupon_sen, 'fee', r.fee_sen, 'rounding', r.rounding_sen, 'amount', r.amount_sen,
    'points', r.points, 'pointsLeft', r.points_left, 'couponBack', r.coupon_back, 'askedBy', r.asked_name, 'askedAt', public.ms(r.asked_at), 'approvedBy', r.approved_name, 'approvedAt', public.ms(r.approved_at),
    'endedBy', r.ended_name, 'endedAt', public.ms(r.ended_at), 'silentUntil', CASE WHEN r.state = 'sending' THEN public.ms(r.demo_silent_until) END,
    'reference', r.reference, 'receipt', r.receipt, 'now', public.ms(clock_timestamp()))
  FROM public.order_refunds r WHERE r.id = p_refund_id
$$;
CREATE FUNCTION public.note_refund(p_refund_id uuid, p_actor uuid, p_action text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.note_staff_change(p_actor, p_action, r.asked_by, NULL, r.branch_id, NULL, jsonb_build_object('refund', r.id, 'order', o.order_no, 'amount_sen', r.amount_sen,
      'reason', r.reason, 'requester', r.asked_by, 'approver', r.approved_by))
    FROM public.order_refunds r JOIN public.orders o ON o.id = r.order_id WHERE r.id = p_refund_id
$$;

-- A customer hears of such a refund from complete_refund: they did not cancel anything themselves.
CREATE OR REPLACE FUNCTION public.notification_order_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE e text; j jsonb;
BEGIN
 j:=jsonb_build_object('orderId',NEW.id,'number',coalesce(NEW.pickup_no,NEW.order_no),'mode',NEW.mode,'sessionId',NEW.dining_session_id,'amount',NEW.total);
 IF NEW.payment_status='refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
  IF NOT EXISTS(SELECT 1 FROM public.order_refunds r WHERE r.order_id=NEW.id AND r.state='completed' AND r.is_full) THEN
   e:='order_refunded'; j:=j||jsonb_build_object('couponRestored',NEW.coupon_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.coupons WHERE id=NEW.coupon_id AND used_at IS NULL));
  END IF;
 ELSIF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
  e:=CASE WHEN NEW.cancel_reason='payment_expired' THEN 'payment_expired' ELSE 'order_cancelled' END;
 ELSIF NEW.status='delivery_failed' AND OLD.status IS DISTINCT FROM NEW.status THEN e:='delivery_failed';
 ELSIF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.mode IN ('pickup','delivery') THEN e:='order_confirmed';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  e:=CASE WHEN NEW.status='ready' AND NEW.mode='pickup' THEN 'pickup_ready' WHEN NEW.status='ready' AND NEW.mode='dinein' THEN 'dinein_ready' WHEN NEW.status='arrived' AND NEW.mode='delivery' THEN 'delivery_arrived' WHEN NEW.status='done' AND NEW.mode='delivery' THEN 'delivery_done' WHEN NEW.status='done' AND NEW.mode='pickup' THEN 'pickup_done' END;
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders',e,'order:'||NEW.id||':'||e,j); END IF; RETURN NEW;
END $$;

-- The money was given back: the points and the coupon follow now, and not before.
CREATE FUNCTION public.complete_refund(p_refund_id uuid, p_actor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_refund public.order_refunds;
  v_order public.orders;
  v_points integer := 0;
  v_reference text := 'DEMO-REFUND-' || upper(substr(md5(gen_random_uuid()::text), 1, 8));
BEGIN
  SELECT * INTO v_refund FROM public.order_refunds WHERE id = p_refund_id FOR UPDATE;
  SELECT * INTO v_order FROM public.orders WHERE id = v_refund.order_id FOR UPDATE;
  IF v_order.user_id IS NOT NULL THEN
    PERFORM 1 FROM public.profiles WHERE id = v_order.user_id FOR UPDATE;
    IF v_order.points_status = 'awarded' THEN
      v_points := public.take_back_points(v_order.user_id, v_order.id, v_refund.points, v_refund.id);
    ELSIF v_order.points_status = 'pending' THEN
      v_points := v_refund.points;
    END IF;
  END IF;
  IF v_refund.coupon_back THEN
    -- It ends when it always did.
    UPDATE public.coupons SET used_at = NULL, held_for = NULL WHERE id = v_order.coupon_id AND voided_at IS NULL;
  END IF;
  -- Before the order: what happens there looks at this.
  UPDATE public.order_refunds SET state = 'completed', points = v_points, points_left = (SELECT points FROM public.profiles WHERE id = v_order.user_id),
      ended_by = p_actor, ended_name = public.staff_name(p_actor), ended_at = now(), reference = v_reference,
      receipt = jsonb_build_object(
        'branch', (SELECT jsonb_build_object('name', jsonb_build_object('en', b.name_en, 'zh', b.name_zh), 'address', jsonb_build_object('en', b.address_en, 'zh', b.address_zh))
                   FROM public.branches b WHERE b.id = v_refund.branch_id),
        'orderNo', v_order.order_no, 'mode', v_order.mode, 'tableNo', v_order.table_no, 'refundedAt', public.ms(now()), 'cashier', public.staff_name(p_actor),
        'approvedBy', v_refund.approved_name, 'method', v_refund.method, 'items', v_refund.items, 'gross', v_refund.gross_sen, 'coupon', v_refund.coupon_sen,
        'used', public.coupon_words(v_order.coupon_id), 'fee', v_refund.fee_sen, 'rounding', v_refund.rounding_sen, 'amount', v_refund.amount_sen, 'points', v_points, 'couponBack', v_refund.coupon_back, 'full', v_refund.is_full)
    WHERE id = v_refund.id;
  IF v_refund.is_full THEN
    INSERT INTO public.order_payments (order_id, method, outcome, amount, reference, demo)
      VALUES (v_order.id, v_refund.method, 'refunded', v_order.total, v_reference, v_refund.method <> 'cash');
    -- Nobody has to go on making it. What a rider has already is on its way.
    UPDATE public.orders SET payment_status = 'refunded', refunded_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END,
        status = CASE WHEN status IN ('scheduled', 'confirmed', 'preparing', 'ready') THEN 'cancelled' ELSE status END,
        cancelled_at = CASE WHEN status IN ('scheduled', 'confirmed', 'preparing', 'ready') THEN now() ELSE cancelled_at END,
        cancel_reason = CASE WHEN status IN ('scheduled', 'confirmed', 'preparing', 'ready') THEN 'other' ELSE cancel_reason END
      WHERE id = v_order.id;
  ELSE
    UPDATE public.orders SET refunded_sen = refunded_sen + v_refund.amount_sen,
        points_earned = CASE WHEN points_status = 'pending' THEN GREATEST(points_earned - v_refund.points, 0) ELSE points_earned END
      WHERE id = v_order.id;
    IF v_order.user_id IS NOT NULL THEN PERFORM public.evaluate_membership(v_order.user_id); END IF;
  END IF;
  PERFORM public.note_refund(v_refund.id, p_actor, 'refund_completed');
  PERFORM public.add_notification(v_order.user_id, v_order.guest_token, 'orders', 'refund_done', 'refund:' || v_refund.id,
    jsonb_build_object('orderId', v_order.id, 'number', COALESCE(v_order.pickup_no, v_order.order_no), 'mode', v_order.mode, 'sessionId', v_order.dining_session_id,
      'amount', to_char(v_refund.amount_sen / 100.0, 'FM999990.00'), 'couponRestored', v_refund.coupon_back));
  PERFORM public.ring_customer(v_order.user_id, v_order.guest_token);
  PERFORM public.ring_staff_at(v_refund.branch_id);
END $$;

-- Asks for a refund: of everything that is left (p_items is null), or of some items ({"latte|…": 1}). p_expected_sen is
-- what the page showed. Nothing is given back before a manager approves it.
CREATE FUNCTION public.ask_refund(p_actor uuid, p_branch_id uuid, p_request_id uuid, p_order_id uuid, p_items jsonb, p_reason text, p_other_order_no text, p_note text,
  p_expected_sen integer, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_refund public.order_refunds;
  v_quote jsonb;
  v_other text := nullif(upper(btrim(p_other_order_no, ' #')), '');
BEGIN
  IF NOT public.staff_may(p_actor, 'payments', p_branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND OR public.branch_of(v_order.branch_id, v_order.dining_session_id) IS DISTINCT FROM p_branch_id THEN RETURN '{"result": "gone"}'; END IF;
  SELECT * INTO v_refund FROM public.order_refunds WHERE request_id = p_request_id OR (order_id = p_order_id AND state IN ('asked', 'approved', 'sending', 'failed')) LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('result', CASE WHEN v_refund.request_id = p_request_id THEN 'asked' ELSE 'open' END, 'refund', public.refund_json(v_refund.id));
  END IF;
  IF v_order.payment_status = 'refunded' THEN RETURN '{"result": "refunded"}'; END IF;
  v_quote := public.refund_quote(p_order_id, p_items);
  IF v_quote IS NULL OR (v_quote ->> 'amount')::integer <= 0 THEN RETURN '{"result": "nothing"}'; END IF;
  IF (v_quote ->> 'amount')::integer <> p_expected_sen THEN RETURN jsonb_build_object('result', 'changed', 'amount', (v_quote ->> 'amount')::integer); END IF;
  -- Which other order it was ordered twice with. Only noted: numbers from long ago can repeat.
  IF p_reason = 'duplicate' AND NOT EXISTS (SELECT 1 FROM public.orders o WHERE o.order_no = v_other AND o.id <> p_order_id
      AND public.branch_of(o.branch_id, o.dining_session_id) = p_branch_id) THEN
    RETURN '{"result": "no_other"}';
  END IF;
  INSERT INTO public.order_refunds (request_id, branch_id, order_id, payment_id, method, is_full, items, reason, other_order_no, note, gross_sen, coupon_sen, fee_sen, rounding_sen,
      amount_sen, points, coupon_back, asked_by, asked_name)
    VALUES (p_request_id, p_branch_id, p_order_id, (v_quote ->> 'paymentId')::uuid, v_quote ->> 'method', (v_quote ->> 'full')::boolean, v_quote -> 'items', p_reason,
      CASE WHEN p_reason = 'duplicate' THEN v_other END, nullif(btrim(p_note), ''), (v_quote ->> 'gross')::integer, (v_quote ->> 'coupon')::integer, (v_quote ->> 'fee')::integer, (v_quote ->> 'rounding')::integer,
      (v_quote ->> 'amount')::integer, (v_quote ->> 'points')::integer, (v_quote ->> 'couponBack')::boolean, p_actor, public.staff_name(p_actor))
    RETURNING * INTO v_refund;
  PERFORM public.note_refund(v_refund.id, p_actor, 'refund_asked');
  PERFORM public.ring_staff_at(p_branch_id);
  RETURN jsonb_build_object('result', 'asked', 'refund', public.refund_json(v_refund.id));
END $$;

-- A wrong PIN at a tablet, whatever it was meant for. Says how many tries are left; at 0 it takes no PIN any more.
CREATE FUNCTION public.count_wrong_pin(p_device_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_left integer;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE id = p_device_id FOR NO KEY UPDATE;
  PERFORM public.note_device(v_device, 'pin_wrong');
  v_left := GREATEST(LEAST(5 - (v_device.wrong_pins + 1), 20 - (SELECT count(*) FROM public.staff_audit a WHERE a.device_id = v_device.id
    AND a.action = 'pin_wrong' AND a.at > GREATEST(now() - interval '1 hour', v_device.password_at))), 0);
  UPDATE public.staff_devices SET wrong_pins = wrong_pins + 1, paused_at = CASE WHEN v_left = 0 THEN now() END WHERE id = v_device.id;
  IF v_left = 0 THEN
    -- Whoever is still signed in there stays; only PINs are refused.
    PERFORM public.note_device(v_device, 'pin_paused');
    PERFORM public.ring_device(v_device.live_key);
  END IF;
  RETURN v_left;
END $$;
CREATE OR REPLACE FUNCTION public.enter_pin(p_secret text, p_pin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_user uuid;
  v_left integer;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret AND revoked_at IS NULL AND expires_at > now() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF v_device.paused_at IS NOT NULL THEN RETURN '{"result": "paused"}'; END IF;
  SELECT p.user_id INTO v_user FROM public.staff_pins p JOIN auth.users u ON u.id = p.user_id
    WHERE p.pin_hash = public.pin_hash(p_pin) AND public.staff_role_at(p.user_id, v_device.branch_id) IS NOT NULL
      AND (u.banned_until IS NULL OR u.banned_until < now());
  IF v_user IS NOT NULL THEN
    PERFORM public.start_desk(v_device, v_user, 'pin');
    RETURN '{"result": "open"}';
  END IF;
  v_left := public.count_wrong_pin(v_device.id);
  IF v_left = 0 THEN RETURN '{"result": "paused"}'; END IF;
  RETURN jsonb_build_object('result', 'wrong', 'left', v_left);
END $$;

-- A manager of that branch, or an admin, approves this one refund with their PIN. Whoever is at the tablet stays
-- there. Wrong PINs count as they do when it is opened (enter_pin): five in a row, and it takes no PIN any more. In
-- somebody's own browser they count for that person: five within a quarter of an hour.
CREATE FUNCTION public.approve_refund(p_actor uuid, p_refund_id uuid, p_amount_sen integer, p_pin text, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_refund public.order_refunds;
  v_device public.staff_devices;
  v_user uuid;
  v_left integer;
BEGIN
  -- The order first, as whoever cancels or pays it does.
  PERFORM 1 FROM public.orders WHERE id = (SELECT order_id FROM public.order_refunds WHERE id = p_refund_id) FOR UPDATE;
  SELECT * INTO v_refund FROM public.order_refunds WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND OR NOT public.staff_may(p_actor, 'payments', v_refund.branch_id, p_desk) THEN RETURN '{"result": "forbidden"}'; END IF;
  IF v_refund.state <> 'asked' OR v_refund.amount_sen <> p_amount_sen THEN RETURN jsonb_build_object('result', 'changed', 'refund', public.refund_json(v_refund.id)); END IF;
  IF p_desk IS NOT NULL THEN
    SELECT * INTO v_device FROM public.staff_devices WHERE id = public.device_of(p_desk) FOR NO KEY UPDATE;
    IF v_device.paused_at IS NOT NULL THEN RETURN '{"result": "paused"}'; END IF;
  ELSE
    PERFORM pg_advisory_xact_lock(hashtextextended('pin:' || p_actor::text, 0));
    v_left := 5 - (SELECT count(*) FROM public.staff_audit WHERE action = 'pin_wrong' AND device_id IS NULL AND actor_id = p_actor AND at > now() - interval '15 minutes');
    IF v_left <= 0 THEN RETURN '{"result": "paused"}'; END IF;
  END IF;

  -- Somebody else's PIN is simply a wrong one here: whose it is, nobody is told.
  SELECT p.user_id INTO v_user FROM public.staff_pins p JOIN auth.users u ON u.id = p.user_id
    WHERE p.pin_hash = public.pin_hash(p_pin) AND public.staff_role_can(public.staff_role_at(p.user_id, v_refund.branch_id), 'refunds')
      AND (u.banned_until IS NULL OR u.banned_until < now());
  IF v_user IS NULL THEN
    IF p_desk IS NOT NULL THEN
      v_left := public.count_wrong_pin(v_device.id);
    ELSE
      PERFORM public.note_staff_change(p_actor, 'pin_wrong', p_actor, NULL, v_refund.branch_id, NULL, NULL);
      v_left := v_left - 1;
    END IF;
    IF v_left <= 0 THEN RETURN '{"result": "paused"}'; END IF;
    RETURN jsonb_build_object('result', 'wrong', 'left', v_left);
  END IF;
  IF v_user = v_refund.asked_by THEN RETURN '{"result": "own"}'; END IF;

  UPDATE public.staff_devices SET wrong_pins = 0 WHERE id = v_device.id;
  UPDATE public.order_refunds SET approved_by = v_user, approved_name = public.staff_name(v_user), approved_at = now(),
      state = CASE WHEN method = 'cash' THEN 'approved' ELSE 'sending' END WHERE id = v_refund.id;
  PERFORM public.note_refund(v_refund.id, v_user, 'refund_approved');
  PERFORM public.ring_staff_at(v_refund.branch_id);
  RETURN jsonb_build_object('result', 'approved', 'refund', public.refund_json(v_refund.id));
END $$;

-- How a refund is doing; null for whoever may not know. p_do: 'look', 'cancel', 'returned' (the cash was handed over),
-- 'again' (asks the provider once more), or in the demo what the provider answers.
CREATE FUNCTION public.order_refund(p_actor uuid, p_refund_id uuid, p_do text DEFAULT 'look', p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_refund public.order_refunds;
BEGIN
  -- The order first, as whoever cancels or pays it does.
  PERFORM 1 FROM public.orders WHERE id = (SELECT order_id FROM public.order_refunds WHERE id = p_refund_id) FOR UPDATE;
  SELECT * INTO v_refund FROM public.order_refunds WHERE id = p_refund_id FOR UPDATE;
  IF NOT FOUND OR NOT public.staff_may(p_actor, 'payments', v_refund.branch_id, p_desk) THEN RETURN NULL; END IF;
  IF p_do IN ('approve', 'decline', 'lost_approve', 'lost_decline') AND v_refund.state = 'sending' AND v_refund.demo_answer IS NULL THEN
    UPDATE public.order_refunds SET demo_answer = CASE WHEN p_do LIKE '%approve' THEN 'approved' ELSE 'declined' END,
        demo_silent_until = CASE WHEN p_do LIKE 'lost%' THEN clock_timestamp() + interval '20 seconds' END
      WHERE id = v_refund.id RETURNING * INTO v_refund;
  END IF;

  IF v_refund.state = 'sending' AND (v_refund.demo_silent_until IS NULL OR v_refund.demo_silent_until <= now()) THEN
    IF v_refund.demo_answer = 'approved' THEN
      PERFORM public.complete_refund(v_refund.id, p_actor);
    ELSIF v_refund.demo_answer = 'declined' THEN
      UPDATE public.order_refunds SET state = 'failed', demo_answer = NULL, demo_silent_until = NULL WHERE id = v_refund.id;
      PERFORM public.note_refund(v_refund.id, p_actor, 'refund_failed');
      PERFORM public.ring_staff_at(v_refund.branch_id);
    END IF;
  ELSIF p_do = 'returned' AND v_refund.state = 'approved' THEN
    PERFORM public.complete_refund(v_refund.id, p_actor);
  ELSIF p_do = 'again' AND v_refund.state = 'failed' THEN
    -- It is the same refund, so the approval still stands.
    UPDATE public.order_refunds SET state = 'sending' WHERE id = v_refund.id;
    PERFORM public.note_refund(v_refund.id, p_actor, 'refund_sent');
    PERFORM public.ring_staff_at(v_refund.branch_id);
  ELSIF p_do = 'cancel' AND v_refund.state IN ('asked', 'approved', 'failed') THEN
    PERFORM public.note_refund(v_refund.id, p_actor, 'refund_cancelled');
    UPDATE public.order_refunds SET state = 'cancelled', ended_by = p_actor, ended_name = public.staff_name(p_actor), ended_at = now() WHERE id = v_refund.id;
    PERFORM public.ring_staff_at(v_refund.branch_id);
  END IF;
  RETURN public.refund_json(v_refund.id);
END $$;

-- ===== Only for the app's server =====
REVOKE EXECUTE ON FUNCTION
  public.orders_refunded_in_full(), public.keep_what_is_done(), public.ms(timestamptz), public.staff_name(uuid), public.device_of(uuid), public.ring_staff_at(uuid),
  public.ring_customer(uuid, uuid), public.ring_menu_change(), public.unsold_at(uuid, jsonb), public.popular_dishes(uuid, integer),
  public.counter_coupon_off(uuid, uuid, text, integer, jsonb), public.member_multiplier(uuid), public.counter_payment_json(uuid), public.coupon_words(uuid), public.counter_receipt(uuid),
  public.settle_counter_payment(uuid), public.end_counter_payment(uuid, text), public.advance_counter_payment(uuid), public.advance_counter_payments_at(uuid),
  public.start_counter_payment(uuid, uuid, uuid, text, integer, integer, uuid[], jsonb, uuid), public.counter_payment(uuid, uuid, text, uuid),
  public.staff_send_round(uuid, uuid, uuid, uuid, uuid, uuid, jsonb, integer, uuid, text, integer, uuid),
  public.put_on_hold(uuid, uuid, jsonb), public.hold_order(uuid, uuid, jsonb, uuid), public.end_held_order(uuid, uuid, uuid, text, uuid, jsonb, uuid),
  public.note_receipt_copy(uuid, uuid, uuid, uuid, uuid, text, boolean, text, boolean, uuid), public.take_back_points(uuid, uuid, integer, uuid),
  public.refund_base(uuid), public.refund_quote(uuid, jsonb), public.refund_json(uuid), public.note_refund(uuid, uuid, text), public.complete_refund(uuid, uuid),
  public.ask_refund(uuid, uuid, uuid, uuid, jsonb, text, text, text, integer, uuid), public.approve_refund(uuid, uuid, integer, text, uuid),
  public.order_refund(uuid, uuid, text, uuid), public.count_wrong_pin(uuid), public.forget_member_on_hold()
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  -- Called by place_order and by a trigger, which work as whoever asks.
  public.advance_counter_payment(uuid), public.orders_refunded_in_full(),
  public.popular_dishes(uuid, integer), public.advance_counter_payments_at(uuid),
  public.start_counter_payment(uuid, uuid, uuid, text, integer, integer, uuid[], jsonb, uuid), public.counter_payment(uuid, uuid, text, uuid),
  public.staff_send_round(uuid, uuid, uuid, uuid, uuid, uuid, jsonb, integer, uuid, text, integer, uuid),
  public.hold_order(uuid, uuid, jsonb, uuid), public.end_held_order(uuid, uuid, uuid, text, uuid, jsonb, uuid),
  public.note_receipt_copy(uuid, uuid, uuid, uuid, uuid, text, boolean, text, boolean, uuid),
  public.refund_base(uuid), public.ask_refund(uuid, uuid, uuid, uuid, jsonb, text, text, text, integer, uuid),
  public.approve_refund(uuid, uuid, integer, text, uuid), public.order_refund(uuid, uuid, text, uuid)
  TO service_role;
