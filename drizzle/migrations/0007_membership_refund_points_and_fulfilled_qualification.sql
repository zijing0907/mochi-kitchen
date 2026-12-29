-- Tier qualification is separate from points availability. Both payment and fulfillment are needed.
CREATE OR REPLACE FUNCTION public.confirm_dining_payment(p_session_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid; v_guest uuid; v_o record;
BEGIN
 SELECT user_id INTO v_user FROM public.dining_sessions WHERE id=p_session_id;
 IF v_user IS NOT NULL THEN PERFORM 1 FROM public.profiles WHERE id=v_user FOR UPDATE; END IF;
 UPDATE public.dining_sessions SET payment_status='paid',paid_at=now(),status='closed'
 WHERE id=p_session_id AND payment_status='unpaid' RETURNING user_id,guest_token INTO v_user,v_guest;
 IF NOT FOUND THEN RETURN false; END IF;
 FOR v_o IN SELECT id,user_id,points_earned,points_status,status FROM public.orders WHERE dining_session_id=p_session_id AND status<>'cancelled' ORDER BY created_at,id FOR UPDATE LOOP
  IF v_o.points_status='pending' AND v_o.user_id IS NOT NULL THEN
   PERFORM public.grant_points(v_o.user_id,v_o.points_earned,'earn','order',v_o.id);
  END IF;
  UPDATE public.orders SET points_status=CASE WHEN points_status='pending' THEN 'awarded' ELSE points_status END,
   qualified_at=CASE WHEN status='done' THEN COALESCE(qualified_at,now()) ELSE qualified_at END WHERE id=v_o.id;
 END LOOP;
 BEGIN
  IF v_user IS NOT NULL THEN PERFORM realtime.send('{}'::jsonb,'orders_changed','member-orders:'||v_user::text,true);
  ELSIF v_guest IS NOT NULL THEN PERFORM realtime.send('{}'::jsonb,'orders_changed',public.guest_orders_topic(v_guest),true); END IF;
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Dining payment signal failed: %',SQLERRM;
 END;
 RETURN true;
END $$;

CREATE FUNCTION public.dining_qualified_before() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
 IF NEW.mode='dinein' AND NEW.status='done' AND NEW.qualified_at IS NULL
  AND EXISTS(SELECT 1 FROM public.dining_sessions WHERE id=NEW.dining_session_id AND payment_status='paid') THEN
  NEW.qualified_at:=now();
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER orders_dining_qualified BEFORE UPDATE ON public.orders FOR EACH ROW WHEN(NEW.mode='dinein' AND NEW.status='done' AND NEW.qualified_at IS NULL) EXECUTE FUNCTION public.dining_qualified_before();

CREATE FUNCTION public.refund_member_points() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_balance integer; v_earned integer; v_left integer; v_take integer; v_deduct integer; v_lot record;
BEGIN
 IF NEW.user_id IS NULL THEN RETURN NULL; END IF;
 SELECT points INTO v_balance FROM public.profiles WHERE id=NEW.user_id FOR UPDATE;
 SELECT points INTO v_earned FROM public.points_ledger WHERE order_id=NEW.id AND entry_type='earn';
 IF NOT FOUND OR COALESCE(v_earned,0)<=0 THEN RETURN NULL; END IF;
 IF EXISTS(SELECT 1 FROM public.points_ledger WHERE order_id=NEW.id AND entry_type='clawback') THEN RETURN NULL; END IF;
 -- The refunded order's points first, then other available lots. No negative balance.
 v_deduct:=LEAST(COALESCE(v_balance,0),v_earned); v_left:=v_deduct;
 FOR v_lot IN SELECT id,remaining FROM public.points_ledger WHERE user_id=NEW.user_id AND remaining>0
  ORDER BY (order_id=NEW.id) DESC NULLS LAST, expires_at NULLS LAST,created_at,id FOR UPDATE LOOP
  EXIT WHEN v_left<=0; v_take:=LEAST(v_left,v_lot.remaining);
  UPDATE public.points_ledger SET remaining=remaining-v_take WHERE id=v_lot.id;
  v_left:=v_left-v_take;
 END LOOP;
 IF v_deduct>0 THEN
  INSERT INTO public.points_ledger(user_id,entry_type,points,order_id,reason) VALUES(NEW.user_id,'clawback',-v_deduct,NEW.id,'refund');
  UPDATE public.profiles SET points=points-v_deduct WHERE id=NEW.user_id;
 END IF;
 PERFORM public.evaluate_membership(NEW.user_id);
 RETURN NULL;
END $$;
CREATE TRIGGER orders_refund_points AFTER UPDATE OF payment_status ON public.orders FOR EACH ROW WHEN(NEW.payment_status='refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status) EXECUTE FUNCTION public.refund_member_points();

CREATE FUNCTION public.member_points_history(p_user_id uuid,p_filter text,p_offset integer,p_limit integer)
RETURNS TABLE(id uuid,entry_type text,points integer,reason text,created_at timestamptz,expires_at timestamptz,order_id uuid,order_no text,mode text)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
 WITH history AS (
 SELECT l.id,l.entry_type,l.points,l.reason,l.created_at,l.expires_at,l.order_id,o.order_no,o.mode
 FROM public.points_ledger l LEFT JOIN public.orders o ON o.id=l.order_id WHERE l.user_id=p_user_id
 UNION ALL
 SELECT o.id,'pending',o.points_earned,'order',o.created_at,NULL::timestamptz,o.id,o.order_no,o.mode FROM public.orders o
 WHERE o.user_id=p_user_id AND o.points_status='pending' AND o.status NOT IN('cancelled','delivery_failed','awaiting_payment')
 ) SELECT * FROM history h WHERE p_filter='all' OR (p_filter='earned' AND h.entry_type IN('earn','bonus'))
 OR (p_filter='redeemed' AND h.entry_type='redeem') OR (p_filter='pending' AND h.entry_type='pending')
 OR (p_filter='expired' AND h.entry_type='expire') OR (p_filter='adjustments' AND h.entry_type IN('adjustment','clawback'))
 ORDER BY h.created_at DESC,h.id LIMIT LEAST(GREATEST(p_limit,1),21) OFFSET GREATEST(p_offset,0)
$$;
REVOKE EXECUTE ON FUNCTION public.dining_qualified_before(), public.refund_member_points(), public.member_points_history(uuid,text,integer,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.member_points_history(uuid,text,integer,integer) TO service_role;