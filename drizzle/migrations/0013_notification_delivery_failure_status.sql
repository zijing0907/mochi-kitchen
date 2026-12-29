CREATE OR REPLACE FUNCTION public.notification_order_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e text; j jsonb;
BEGIN
 j:=jsonb_build_object('orderId',NEW.id,'number',coalesce(NEW.pickup_no,NEW.order_no),'mode',NEW.mode,'sessionId',NEW.dining_session_id,'amount',NEW.total);
 IF NEW.payment_status='refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
  e:='order_refunded'; j:=j||jsonb_build_object('couponRestored',NEW.coupon_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.coupons WHERE id=NEW.coupon_id AND used_at IS NULL));
 ELSIF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
  e:=CASE WHEN NEW.cancel_reason='payment_expired' THEN 'payment_expired' ELSE 'order_cancelled' END;
 ELSIF NEW.status='delivery_failed' AND OLD.status IS DISTINCT FROM NEW.status THEN e:='delivery_failed';
 ELSIF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.mode IN ('pickup','delivery') THEN e:='order_confirmed';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  e:=CASE WHEN NEW.status='ready' AND NEW.mode='pickup' THEN 'pickup_ready' WHEN NEW.status='ready' AND NEW.mode='dinein' THEN 'dinein_ready' WHEN NEW.status='arrived' AND NEW.mode='delivery' THEN 'delivery_arrived' WHEN NEW.status='done' AND NEW.mode='delivery' THEN 'delivery_done' WHEN NEW.status='done' AND NEW.mode='pickup' THEN 'pickup_done' END;
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders',e,'order:'||NEW.id||':'||e,j); END IF; RETURN NEW;
END $$;
