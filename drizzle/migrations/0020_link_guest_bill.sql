-- A guest who signs in while their table's bill is still unpaid can take that bill into their account.
-- The bill, its rounds, the enquiries about them and their notices move in one step or not at all, and
-- the guest's private code opens none of it any more.

-- A customer has one open bill at a table. Someone who already has one there gets everything on that
-- bill; the emptied one stays as a closed row that names it, and can never be paid.
ALTER TABLE public.dining_sessions
  ADD COLUMN merged_into uuid REFERENCES public.dining_sessions (id),
  ADD CONSTRAINT dining_sessions_merged_is_closed CHECK (
    merged_into IS NULL OR (merged_into <> id AND status = 'closed' AND payment_status = 'unpaid'));
COMMENT ON COLUMN public.dining_sessions.merged_into IS 'The bill that took over all rounds of this one. This one is empty and closed.';

-- 'linked' (also when it already was), or why not: 'not_found', 'paid', 'expired' (its time at the table
-- ran out) or 'erased' (the account was deleted). Nothing has changed then, nor after an error.
CREATE FUNCTION public.link_guest_bill(p_user_id uuid, p_guest_token uuid, p_session_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_bill public.dining_sessions;
  v_table uuid;
  v_into uuid;
  v_mult numeric;
  v_orders uuid[];
  v_tickets uuid[];
BEGIN
  IF p_user_id IS NULL OR p_guest_token IS NULL OR p_session_id IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;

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
  IF v_bill.status <> 'open' OR v_bill.access_expires_at <= now() THEN RETURN 'expired'; END IF;

  -- The member's own bill that place_order would put their next round on, if there is one.
  SELECT id INTO v_into FROM public.dining_sessions
    WHERE user_id = p_user_id AND table_id = v_table
      AND status = 'open' AND payment_status = 'unpaid' AND access_expires_at > now()
    ORDER BY created_at DESC LIMIT 1
    FOR UPDATE;
  IF v_into IS NULL THEN
    v_into := p_session_id;
    UPDATE public.dining_sessions SET user_id = p_user_id, guest_token = NULL WHERE id = p_session_id;
  ELSE
    -- Its coupon stays the only one: a guest's bill never has any.
    UPDATE public.dining_sessions SET access_expires_at = GREATEST(access_expires_at, v_bill.access_expires_at)
      WHERE id = v_into;
    UPDATE public.dining_sessions SET user_id = p_user_id, guest_token = NULL, status = 'closed', merged_into = v_into
      WHERE id = p_session_id;
  END IF;

  -- Points as for a member's own round: at the level they have now, and theirs once the bill is paid.
  WITH moved AS (
    UPDATE public.orders SET user_id = p_user_id, guest_token = NULL, dining_session_id = v_into,
        points_earned = CASE WHEN status = 'cancelled' THEN points_earned ELSE floor(total * v_mult)::integer END,
        points_multiplier = CASE WHEN status = 'cancelled' THEN points_multiplier ELSE v_mult END,
        points_status = CASE WHEN status = 'cancelled' THEN points_status ELSE 'pending' END
      WHERE dining_session_id = p_session_id AND user_id IS NULL AND guest_token = p_guest_token
      RETURNING id)
  SELECT COALESCE(array_agg(id), '{}') INTO v_orders FROM moved;

  -- Enquiries first, then what hangs on them: a message that is just being sent is finished by then.
  WITH moved AS (
    UPDATE public.support_tickets t SET user_id = p_user_id, guest_token = NULL, dining_session_id = v_into,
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
      payload = CASE WHEN payload ? 'sessionId' THEN jsonb_set(payload, '{sessionId}', to_jsonb(v_into)) ELSE payload END
    WHERE user_id IS NULL AND guest_token_hash = substr(public.guest_orders_topic(p_guest_token), 14)
      AND (payload ->> 'orderId' = ANY (v_orders::text[]) OR payload ->> 'ticketId' = ANY (v_tickets::text[]));

  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || p_user_id::text, true);
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', public.guest_orders_topic(p_guest_token), true);
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'Bill link signal failed: %', SQLERRM;
  END;
  RETURN 'linked';
END $$;
REVOKE EXECUTE ON FUNCTION public.link_guest_bill(uuid, uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.link_guest_bill(uuid, uuid, uuid) TO service_role;

-- As it was, with two additions: a payment waits for a bill that is just being linked, so it is certain
-- who gets the points, and a bill whose rounds went to another one is refused instead of paid.
CREATE OR REPLACE FUNCTION public.confirm_dining_payment(p_session_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_user uuid; v_guest uuid; v_into uuid; v_o record;
BEGIN
 PERFORM pg_advisory_xact_lock(hashtextextended('bill:'||p_session_id::text,0));
 SELECT user_id,merged_into INTO v_user,v_into FROM public.dining_sessions WHERE id=p_session_id;
 IF v_into IS NOT NULL THEN RAISE EXCEPTION 'bill_combined'; END IF;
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
