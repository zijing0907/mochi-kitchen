-- Rules for every status change, whoever makes it: a completed or cancelled order stays as it is,
-- an unpaid order cannot move on, a status only moves forward (or to cancelled), and a pickup order's
-- pending points become spendable exactly once, when it is completed (collected). Dine-in points are
-- released by confirm_dining_payment only.
CREATE OR REPLACE FUNCTION public.orders_status_rules() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_old integer := array_position(ARRAY['awaiting_payment', 'scheduled', 'preparing', 'ready', 'done'],
                                  CASE WHEN OLD.status = 'confirmed' THEN 'scheduled' ELSE OLD.status END);
  v_new integer := array_position(ARRAY['awaiting_payment', 'scheduled', 'preparing', 'ready', 'done'],
                                  CASE WHEN NEW.status = 'confirmed' THEN 'scheduled' ELSE NEW.status END);
BEGIN
  IF OLD.status IN ('done', 'cancelled') THEN RAISE EXCEPTION 'order_closed'; END IF;
  IF NEW.status = 'awaiting_payment' THEN RAISE EXCEPTION 'order_not_paid'; END IF;
  IF OLD.status = 'awaiting_payment' AND NEW.status <> 'cancelled' AND NEW.payment_status <> 'paid' THEN
    RAISE EXCEPTION 'order_not_paid';
  END IF;
  IF NEW.status <> 'cancelled' AND (v_old IS NULL OR v_new IS NULL OR v_new <= v_old) THEN
    RAISE EXCEPTION 'status_backwards';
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