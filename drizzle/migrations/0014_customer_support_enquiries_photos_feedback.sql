-- Customer support: private enquiries, conversations, photos and acknowledgement-only feedback.
ALTER TABLE public.cafe_settings ADD COLUMN support_reopen_days integer NOT NULL DEFAULT 7 CHECK (support_reopen_days BETWEEN 0 AND 90);
CREATE SEQUENCE public.support_ticket_no;
GRANT USAGE, SELECT ON SEQUENCE public.support_ticket_no TO service_role;

CREATE TABLE public.support_tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 reference text NOT NULL UNIQUE,
 user_id uuid, guest_token uuid,
 category text NOT NULL CHECK (category IN ('missing_item','wrong_item','quality','damaged','late','not_received','bill','payment','refund','points','coupon','membership','account','technical','other')),
 subject text NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 120),
 status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','in_review','awaiting_customer','resolved','closed')),
 order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
 dining_session_id uuid REFERENCES public.dining_sessions(id) ON DELETE SET NULL,
 branch_id uuid REFERENCES public.branches(id) ON DELETE SET NULL,
 parent_ticket_id uuid REFERENCES public.support_tickets(id) ON DELETE SET NULL,
 preferred_resolution text CHECK (preferred_resolution IN ('explain','replace','refund_review')),
 contact_name text, contact_phone text,
 resolution_summary text,
 close_reason text CHECK (close_reason IN ('withdrawn','confirmed','expired','staff')),
 reopen_count integer NOT NULL DEFAULT 0,
 request_id uuid NOT NULL,
 customer_read_at timestamptz NOT NULL DEFAULT now(),
 last_message_at timestamptz NOT NULL DEFAULT now(),
 resolved_at timestamptz, closed_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((user_id IS NOT NULL)::int+(guest_token IS NOT NULL)::int=1)
);
GRANT SELECT ON public.support_tickets TO authenticated; GRANT ALL ON public.support_tickets TO service_role;
ALTER TABLE public.support_tickets ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own enquiries" ON public.support_tickets FOR SELECT TO authenticated USING (user_id=(select auth.uid()));
CREATE UNIQUE INDEX support_tickets_member_request ON public.support_tickets(user_id,request_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX support_tickets_guest_request ON public.support_tickets(guest_token,request_id) WHERE guest_token IS NOT NULL;
CREATE INDEX support_tickets_member_page ON public.support_tickets(user_id,last_message_at DESC,id DESC);
CREATE INDEX support_tickets_guest_page ON public.support_tickets(guest_token,last_message_at DESC,id DESC);
CREATE INDEX support_tickets_order ON public.support_tickets(order_id);
CREATE INDEX support_tickets_session ON public.support_tickets(dining_session_id);
CREATE INDEX support_tickets_branch ON public.support_tickets(branch_id);
CREATE INDEX support_tickets_parent ON public.support_tickets(parent_ticket_id);
CREATE INDEX support_tickets_queue ON public.support_tickets(status,last_message_at);

CREATE TABLE public.support_messages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
 author text NOT NULL CHECK (author IN ('customer','staff')),
 staff_user_id uuid,
 body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
 request_id uuid NOT NULL DEFAULT gen_random_uuid(),
 created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE (ticket_id,request_id),
 CHECK ((author='staff')=(staff_user_id IS NOT NULL))
);
GRANT SELECT ON public.support_messages TO authenticated; GRANT ALL ON public.support_messages TO service_role;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read messages of their own enquiries" ON public.support_messages FOR SELECT TO authenticated USING (ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id=(select auth.uid())));
CREATE INDEX support_messages_page ON public.support_messages(ticket_id,created_at DESC,id DESC);

CREATE TABLE public.support_attachments (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid, guest_token uuid,
 ticket_id uuid REFERENCES public.support_tickets(id) ON DELETE CASCADE,
 message_id uuid REFERENCES public.support_messages(id) ON DELETE CASCADE,
 object_path text NOT NULL UNIQUE,
 mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp')),
 size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 5242880),
 width integer NOT NULL CHECK (width BETWEEN 1 AND 4096), height integer NOT NULL CHECK (height BETWEEN 1 AND 4096),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((user_id IS NOT NULL)::int+(guest_token IS NOT NULL)::int=1),
 CHECK ((ticket_id IS NULL)=(message_id IS NULL))
);
GRANT SELECT ON public.support_attachments TO authenticated; GRANT ALL ON public.support_attachments TO service_role;
ALTER TABLE public.support_attachments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own enquiry photos" ON public.support_attachments FOR SELECT TO authenticated USING (user_id=(select auth.uid()));
CREATE INDEX support_attachments_message ON public.support_attachments(message_id);
CREATE INDEX support_attachments_ticket ON public.support_attachments(ticket_id);
CREATE INDEX support_attachments_member_pending ON public.support_attachments(user_id,created_at) WHERE message_id IS NULL;
CREATE INDEX support_attachments_guest_pending ON public.support_attachments(guest_token,created_at) WHERE message_id IS NULL;

CREATE TABLE public.support_ticket_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
 event text NOT NULL CHECK (event IN ('submitted','status_changed','reopened','withdrawn','confirmed','resolved','closed')),
 from_status text, to_status text NOT NULL,
 actor text NOT NULL CHECK (actor IN ('customer','staff','system')),
 staff_user_id uuid,
 created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.support_ticket_events TO authenticated; GRANT ALL ON public.support_ticket_events TO service_role;
ALTER TABLE public.support_ticket_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read the history of their own enquiries" ON public.support_ticket_events FOR SELECT TO authenticated USING (ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id=(select auth.uid())));
CREATE INDEX support_ticket_events_ticket ON public.support_ticket_events(ticket_id,created_at,id);

CREATE TABLE public.support_ticket_items (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 ticket_id uuid NOT NULL REFERENCES public.support_tickets(id) ON DELETE CASCADE,
 order_id uuid REFERENCES public.orders(id) ON DELETE SET NULL,
 order_no text NOT NULL,
 line_index integer NOT NULL CHECK (line_index>=0),
 line jsonb NOT NULL,
 quantity integer NOT NULL CHECK (quantity>0),
 UNIQUE (ticket_id,order_id,line_index)
);
GRANT SELECT ON public.support_ticket_items TO authenticated; GRANT ALL ON public.support_ticket_items TO service_role;
ALTER TABLE public.support_ticket_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read the items of their own enquiries" ON public.support_ticket_items FOR SELECT TO authenticated USING (ticket_id IN (SELECT id FROM public.support_tickets WHERE user_id=(select auth.uid())));
CREATE INDEX support_ticket_items_order ON public.support_ticket_items(order_id);

-- General feedback is kept apart from enquiries and from order ratings: no thread, no status.
CREATE TABLE public.support_feedback (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid, guest_token uuid,
 topic text NOT NULL CHECK (topic IN ('food','service','app','idea','other')),
 body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
 request_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((user_id IS NOT NULL)::int+(guest_token IS NOT NULL)::int=1)
);
GRANT SELECT ON public.support_feedback TO authenticated; GRANT ALL ON public.support_feedback TO service_role;
ALTER TABLE public.support_feedback ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own feedback" ON public.support_feedback FOR SELECT TO authenticated USING (user_id=(select auth.uid()));
CREATE UNIQUE INDEX support_feedback_member_request ON public.support_feedback(user_id,request_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX support_feedback_guest_request ON public.support_feedback(guest_token,request_id) WHERE guest_token IS NOT NULL;

ALTER TABLE public.notifications DROP CONSTRAINT notifications_category_check;
ALTER TABLE public.notifications ADD CONSTRAINT notifications_category_check CHECK (category IN ('orders','rewards','support'));

-- A data-free signal on the owner's private topic whenever one of their enquiries changes.
CREATE FUNCTION public.support_ring() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 BEGIN PERFORM realtime.send('{}'::jsonb,'notifications_changed',CASE WHEN NEW.user_id IS NOT NULL THEN 'member-orders:'||NEW.user_id ELSE public.guest_orders_topic(NEW.guest_token) END,true);
 EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Support signal unavailable'; END;
 RETURN NULL;
END $$;
CREATE TRIGGER support_ticket_ring AFTER INSERT OR UPDATE ON public.support_tickets FOR EACH ROW EXECUTE FUNCTION public.support_ring();

-- Resolved enquiries close by themselves once the reopening window has passed.
CREATE FUNCTION public.support_expire_resolved(p_user uuid,p_guest uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 WITH done AS (
  UPDATE public.support_tickets t SET status='closed',close_reason='expired',closed_at=now(),updated_at=now()
  WHERE t.status='resolved' AND t.resolved_at<=now()-make_interval(days=>(SELECT support_reopen_days FROM public.cafe_settings LIMIT 1))
   AND ((p_user IS NOT NULL AND t.user_id=p_user) OR (p_user IS NULL AND t.user_id IS NULL AND t.guest_token=p_guest))
  RETURNING t.id)
 INSERT INTO public.support_ticket_events(ticket_id,event,from_status,to_status,actor) SELECT id,'closed','resolved','closed','system' FROM done;
END $$;

CREATE FUNCTION public.support_attach(p_user uuid,p_guest uuid,p_ticket uuid,p_message uuid,p_attachments uuid[]) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE n integer;
BEGIN
 IF coalesce(cardinality(p_attachments),0)=0 THEN RETURN; END IF;
 IF cardinality(p_attachments)>3 THEN RAISE EXCEPTION 'Too many photos' USING ERRCODE='22023'; END IF;
 UPDATE public.support_attachments a SET ticket_id=p_ticket,message_id=p_message
 WHERE a.id=ANY(p_attachments) AND a.message_id IS NULL
  AND ((p_user IS NOT NULL AND a.user_id=p_user) OR (p_user IS NULL AND a.user_id IS NULL AND a.guest_token=p_guest));
 GET DIAGNOSTICS n=ROW_COUNT;
 IF n<>cardinality(p_attachments) THEN RAISE EXCEPTION 'Photo not available' USING ERRCODE='22023'; END IF;
END $$;

CREATE FUNCTION public.support_submit_ticket(p_user uuid,p_guest uuid,p_request_id uuid,p_category text,p_subject text,p_body text,p_order_id uuid DEFAULT NULL,p_items jsonb DEFAULT '[]'::jsonb,p_resolution text DEFAULT NULL,p_attachments uuid[] DEFAULT '{}'::uuid[],p_parent uuid DEFAULT NULL,p_force boolean DEFAULT false) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; o public.orders; io public.orders; parent public.support_tickets; pr public.profiles;
 v_order uuid:=p_order_id; v_msg uuid; item jsonb; idx integer; qty integer;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner'; END IF;
 -- One submission at a time per customer: retries and double taps meet the first result.
 PERFORM pg_advisory_xact_lock(hashtextextended('support:'||coalesce(p_user,p_guest)::text,0));
 SELECT * INTO t FROM public.support_tickets s WHERE s.request_id=p_request_id AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest));
 IF FOUND THEN RETURN jsonb_build_object('status','saved','id',t.id,'reference',t.reference); END IF;
 IF p_user IS NULL AND p_category IN ('points','coupon','membership') THEN RAISE EXCEPTION 'Members only' USING ERRCODE='22023'; END IF;
 PERFORM public.support_expire_resolved(p_user,p_guest);
 IF p_parent IS NOT NULL THEN
  SELECT * INTO parent FROM public.support_tickets s WHERE s.id=p_parent AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest));
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF parent.status<>'closed' THEN RETURN jsonb_build_object('status','parent_open','id',parent.id,'reference',parent.reference); END IF;
  v_order:=coalesce(v_order,parent.order_id);
 END IF;
 IF v_order IS NOT NULL THEN
  SELECT * INTO o FROM public.orders r WHERE r.id=v_order AND ((p_user IS NOT NULL AND r.user_id=p_user) OR (p_user IS NULL AND r.user_id IS NULL AND r.guest_token=p_guest));
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
 END IF;
 IF o.id IS NULL AND p_category IN ('missing_item','wrong_item','quality','damaged','late','not_received','bill') THEN RAISE EXCEPTION 'Order needed' USING ERRCODE='22023'; END IF;
 IF (p_category='not_received' AND o.mode<>'delivery') OR (p_category='bill' AND o.mode<>'dinein') OR (p_category='late' AND o.mode='dinein')
  OR (p_category IN ('missing_item','wrong_item','quality','damaged','late','not_received') AND o.status='awaiting_payment') THEN RAISE EXCEPTION 'Issue does not fit this order' USING ERRCODE='22023'; END IF;
 IF jsonb_typeof(p_items)<>'array' OR jsonb_array_length(p_items)>30 THEN RAISE EXCEPTION 'Invalid items' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_items)=0 AND p_category IN ('missing_item','wrong_item') THEN RAISE EXCEPTION 'Items needed' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_items)>0 AND p_category NOT IN ('missing_item','wrong_item','quality','damaged') THEN RAISE EXCEPTION 'Items not expected' USING ERRCODE='22023'; END IF;
 IF NOT p_force AND p_parent IS NULL AND o.id IS NOT NULL THEN
  SELECT * INTO t FROM public.support_tickets s WHERE s.category=p_category AND s.status IN ('submitted','in_review','awaiting_customer')
   AND (s.order_id=o.id OR (o.dining_session_id IS NOT NULL AND s.dining_session_id=o.dining_session_id))
   AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest))
   ORDER BY s.created_at DESC LIMIT 1;
  IF FOUND THEN RETURN jsonb_build_object('status','existing','id',t.id,'reference',t.reference); END IF;
 END IF;
 IF p_user IS NOT NULL THEN SELECT * INTO pr FROM public.profiles WHERE id=p_user; END IF;
 INSERT INTO public.support_tickets(reference,user_id,guest_token,category,subject,order_id,dining_session_id,branch_id,parent_ticket_id,preferred_resolution,contact_name,contact_phone,request_id)
 VALUES('TK-'||lpad(nextval('public.support_ticket_no')::text,6,'0'),p_user,CASE WHEN p_user IS NULL THEN p_guest END,p_category,btrim(p_subject),o.id,o.dining_session_id,o.branch_id,parent.id,p_resolution,
  coalesce(o.customer_name,pr.full_name,pr.display_name),coalesce(o.customer_phone,pr.phone),p_request_id) RETURNING * INTO t;
 INSERT INTO public.support_messages(ticket_id,author,body,request_id) VALUES(t.id,'customer',btrim(p_body),p_request_id) RETURNING id INTO v_msg;
 FOR item IN SELECT * FROM jsonb_array_elements(p_items) LOOP
  SELECT * INTO io FROM public.orders r WHERE r.id=(item->>'orderId')::uuid AND (r.id=o.id OR (o.dining_session_id IS NOT NULL AND r.dining_session_id=o.dining_session_id))
   AND ((p_user IS NOT NULL AND r.user_id=p_user) OR (p_user IS NULL AND r.user_id IS NULL AND r.guest_token=p_guest));
  IF NOT FOUND THEN RAISE EXCEPTION 'Item is not on this order' USING ERRCODE='22023'; END IF;
  idx:=(item->>'line')::integer; qty:=(item->>'qty')::integer;
  IF idx IS NULL OR qty IS NULL OR idx<0 OR idx>=jsonb_array_length(io.lines) OR qty<1 OR qty>(io.lines->idx->>'qty')::integer THEN RAISE EXCEPTION 'Invalid item quantity' USING ERRCODE='22023'; END IF;
  INSERT INTO public.support_ticket_items(ticket_id,order_id,order_no,line_index,line,quantity) VALUES(t.id,io.id,io.order_no,idx,io.lines->idx,qty);
 END LOOP;
 PERFORM public.support_attach(p_user,p_guest,t.id,v_msg,p_attachments);
 INSERT INTO public.support_ticket_events(ticket_id,event,to_status,actor) VALUES(t.id,'submitted','submitted','customer');
 PERFORM public.add_notification(p_user,p_guest,'support','support_submitted','support:'||t.id||':submitted',jsonb_build_object('ticketId',t.id,'reference',t.reference));
 RETURN jsonb_build_object('status','saved','id',t.id,'reference',t.reference);
END $$;

-- The customer adds information, or reopens a resolved enquiry inside the window. History is only ever added to.
CREATE FUNCTION public.support_add_message(p_user uuid,p_guest uuid,p_ticket uuid,p_request_id uuid,p_body text,p_attachments uuid[] DEFAULT '{}'::uuid[],p_reopen boolean DEFAULT false) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; v_msg uuid; v_result text:='saved';
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner'; END IF;
 SELECT * INTO t FROM public.support_tickets s WHERE s.id=p_ticket AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest)) FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF EXISTS(SELECT 1 FROM public.support_messages m WHERE m.ticket_id=t.id AND m.request_id=p_request_id) THEN RETURN 'saved'; END IF;
 IF t.status='closed' THEN RETURN 'closed'; END IF;
 IF t.status='resolved' THEN
  IF t.resolved_at<=now()-make_interval(days=>(SELECT support_reopen_days FROM public.cafe_settings LIMIT 1)) THEN RETURN 'too_late'; END IF;
  IF NOT p_reopen THEN RETURN 'resolved'; END IF;
  UPDATE public.support_tickets SET status='in_review',resolved_at=NULL,reopen_count=reopen_count+1 WHERE id=t.id;
  INSERT INTO public.support_ticket_events(ticket_id,event,from_status,to_status,actor) VALUES(t.id,'reopened','resolved','in_review','customer');
  v_result:='reopened';
 ELSIF p_reopen THEN RETURN 'not_resolved';
 ELSIF t.status='awaiting_customer' THEN
  UPDATE public.support_tickets SET status='in_review' WHERE id=t.id;
  INSERT INTO public.support_ticket_events(ticket_id,event,from_status,to_status,actor) VALUES(t.id,'status_changed','awaiting_customer','in_review','customer');
 END IF;
 INSERT INTO public.support_messages(ticket_id,author,body,request_id) VALUES(t.id,'customer',btrim(p_body),p_request_id) RETURNING id INTO v_msg;
 PERFORM public.support_attach(p_user,p_guest,t.id,v_msg,p_attachments);
 UPDATE public.support_tickets SET last_message_at=now(),customer_read_at=now(),updated_at=now() WHERE id=t.id;
 RETURN v_result;
END $$;

-- Withdrawing or confirming only closes the conversation; it never touches an order, a payment, a coupon or points.
CREATE FUNCTION public.support_close_ticket(p_user uuid,p_guest uuid,p_ticket uuid,p_action text) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; v_reason text:=CASE p_action WHEN 'withdraw' THEN 'withdrawn' WHEN 'confirm' THEN 'confirmed' END;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) OR v_reason IS NULL THEN RAISE EXCEPTION 'Invalid request'; END IF;
 SELECT * INTO t FROM public.support_tickets s WHERE s.id=p_ticket AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest)) FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF t.status='closed' THEN RETURN CASE WHEN t.close_reason=v_reason THEN 'saved' ELSE 'closed' END; END IF;
 IF (p_action='withdraw')=(t.status='resolved') THEN RETURN 'not_allowed'; END IF;
 UPDATE public.support_tickets SET status='closed',close_reason=v_reason,closed_at=now(),updated_at=now() WHERE id=t.id;
 INSERT INTO public.support_ticket_events(ticket_id,event,from_status,to_status,actor) VALUES(t.id,v_reason,t.status,'closed','customer');
 RETURN 'saved';
END $$;

CREATE FUNCTION public.support_mark_read(p_user uuid,p_guest uuid,p_ticket uuid,p_message uuid) RETURNS void LANGUAGE sql SET search_path='' AS $$
 UPDATE public.support_tickets s SET customer_read_at=m.created_at FROM public.support_messages m
 WHERE s.id=p_ticket AND m.id=p_message AND m.ticket_id=s.id AND s.customer_read_at<m.created_at
  AND (p_user IS NULL)<>(p_guest IS NULL)
  AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest));
$$;

-- The single entry point for a team member's reply or status change (no screen uses it yet).
CREATE FUNCTION public.support_staff_update(p_ticket uuid,p_staff uuid,p_body text DEFAULT NULL,p_status text DEFAULT NULL,p_request_id uuid DEFAULT gen_random_uuid()) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; v_msg uuid; v_event uuid; v_body text:=nullif(btrim(coalesce(p_body,'')),''); v_to text; v_name text;
BEGIN
 IF p_staff IS NULL OR NOT (public.has_role(p_staff,'staff') OR public.has_role(p_staff,'admin')) THEN RAISE EXCEPTION 'Staff only'; END IF;
 IF p_status IS NOT NULL AND p_status NOT IN ('in_review','awaiting_customer','resolved','closed') THEN RAISE EXCEPTION 'Invalid status'; END IF;
 SELECT * INTO t FROM public.support_tickets WHERE id=p_ticket FOR UPDATE;
 IF NOT FOUND THEN RETURN 'not_found'; END IF;
 IF EXISTS(SELECT 1 FROM public.support_messages m WHERE m.ticket_id=t.id AND m.request_id=p_request_id) THEN RETURN 'saved'; END IF;
 IF t.status='closed' THEN RETURN 'closed'; END IF;
 v_to:=CASE WHEN p_status IS DISTINCT FROM t.status THEN p_status END;
 IF v_to IN ('awaiting_customer','resolved') AND v_body IS NULL THEN RAISE EXCEPTION 'A message is needed'; END IF;
 IF v_body IS NULL AND v_to IS NULL THEN RETURN 'unchanged'; END IF;
 IF v_body IS NOT NULL THEN
  INSERT INTO public.support_messages(ticket_id,author,staff_user_id,body,request_id) VALUES(t.id,'staff',p_staff,v_body,p_request_id) RETURNING id INTO v_msg;
 END IF;
 IF v_to IS NOT NULL THEN
  INSERT INTO public.support_ticket_events(ticket_id,event,from_status,to_status,actor,staff_user_id)
  VALUES(t.id,CASE v_to WHEN 'resolved' THEN 'resolved' WHEN 'closed' THEN 'closed' ELSE 'status_changed' END,t.status,v_to,'staff',p_staff) RETURNING id INTO v_event;
 END IF;
 UPDATE public.support_tickets SET status=coalesce(v_to,status),
  resolved_at=CASE WHEN v_to='resolved' THEN now() WHEN v_to IS NOT NULL THEN NULL ELSE resolved_at END,
  resolution_summary=CASE WHEN v_to='resolved' THEN v_body ELSE resolution_summary END,
  closed_at=CASE WHEN v_to='closed' THEN now() END,close_reason=CASE WHEN v_to='closed' THEN 'staff' END,
  last_message_at=CASE WHEN v_msg IS NOT NULL THEN now() ELSE last_message_at END,updated_at=now() WHERE id=t.id;
 v_name:=CASE v_to WHEN 'resolved' THEN 'support_resolved' WHEN 'closed' THEN 'support_closed' WHEN 'awaiting_customer' THEN 'support_info_requested' ELSE CASE WHEN v_msg IS NOT NULL THEN 'support_reply' END END;
 IF v_name IS NOT NULL THEN
  PERFORM public.add_notification(t.user_id,t.guest_token,'support',v_name,'support:'||coalesce(v_msg,v_event),jsonb_build_object('ticketId',t.id,'reference',t.reference));
 END IF;
 RETURN 'saved';
END $$;

CREATE FUNCTION public.support_submit_feedback(p_user uuid,p_guest uuid,p_request_id uuid,p_topic text,p_body text) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner'; END IF;
 INSERT INTO public.support_feedback(user_id,guest_token,topic,body,request_id) VALUES(p_user,CASE WHEN p_user IS NULL THEN p_guest END,p_topic,btrim(p_body),p_request_id) ON CONFLICT DO NOTHING;
 RETURN 'saved';
END $$;

CREATE FUNCTION public.support_ticket_list(p_user uuid,p_guest uuid,p_filter text DEFAULT 'all',p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 21) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner'; END IF;
 PERFORM public.support_expire_resolved(p_user,p_guest);
 WITH mine AS (
  SELECT s.*,(SELECT count(*) FROM public.support_messages m WHERE m.ticket_id=s.id AND m.author='staff' AND m.created_at>s.customer_read_at)::int AS unread
  FROM public.support_tickets s WHERE (p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest)
 ), page AS (
  SELECT * FROM mine WHERE (p_filter='all' OR (p_filter='open' AND status IN ('submitted','in_review','awaiting_customer')) OR status=p_filter)
   AND (p_before IS NULL OR (last_message_at,id)<(p_before,p_before_id)) ORDER BY last_message_at DESC,id DESC LIMIT least(greatest(p_limit,0),51)
 )
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'reference',p.reference,'category',p.category,'subject',p.subject,'status',p.status,'at',p.last_message_at,'createdAt',p.created_at,'unread',p.unread,
   'order',(SELECT jsonb_build_object('id',o.id,'orderNo',o.order_no,'mode',o.mode,'pickupNo',o.pickup_no,'tableNo',o.table_no) FROM public.orders o WHERE o.id=p.order_id),
   'preview',(SELECT jsonb_build_object('author',m.author,'body',left(m.body,140)) FROM public.support_messages m WHERE m.ticket_id=p.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1)) ORDER BY p.last_message_at DESC,p.id DESC) FROM page p),'[]'::jsonb),
  'unread',coalesce(sum(unread),0),'unreadTickets',count(*) FILTER(WHERE unread>0),'total',count(*),'now',now()) INTO result FROM mine;
 RETURN result;
END $$;

-- One enquiry with a page of its conversation; null unless it belongs to the caller.
CREATE FUNCTION public.support_ticket_detail(p_user uuid,p_guest uuid,p_ticket uuid,p_before timestamptz DEFAULT NULL,p_before_id uuid DEFAULT NULL,p_limit integer DEFAULT 31) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; v_days integer;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner'; END IF;
 PERFORM public.support_expire_resolved(p_user,p_guest);
 SELECT * INTO t FROM public.support_tickets s WHERE s.id=p_ticket AND ((p_user IS NOT NULL AND s.user_id=p_user) OR (p_user IS NULL AND s.user_id IS NULL AND s.guest_token=p_guest));
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT support_reopen_days INTO v_days FROM public.cafe_settings LIMIT 1;
 RETURN jsonb_build_object(
  'ticket',jsonb_build_object('id',t.id,'reference',t.reference,'category',t.category,'subject',t.subject,'status',t.status,'createdAt',t.created_at,'resolvedAt',t.resolved_at,'closedAt',t.closed_at,
   'closeReason',t.close_reason,'resolution',t.resolution_summary,'preferred',t.preferred_resolution,'readAt',t.customer_read_at,
   'reopenUntil',CASE WHEN t.status='resolved' THEN t.resolved_at+make_interval(days=>v_days) END,
   'unread',(SELECT count(*) FROM public.support_messages m WHERE m.ticket_id=t.id AND m.author='staff' AND m.created_at>t.customer_read_at),
   'parent',(SELECT jsonb_build_object('id',x.id,'reference',x.reference) FROM public.support_tickets x WHERE x.id=t.parent_ticket_id),
   'followUps',coalesce((SELECT jsonb_agg(jsonb_build_object('id',x.id,'reference',x.reference) ORDER BY x.created_at) FROM public.support_tickets x WHERE x.parent_ticket_id=t.id),'[]'::jsonb)),
  'order',(SELECT jsonb_build_object('id',o.id,'orderNo',o.order_no,'mode',o.mode,'pickupNo',o.pickup_no,'tableNo',o.table_no) FROM public.orders o WHERE o.id=t.order_id),
  'items',coalesce((SELECT jsonb_agg(jsonb_build_object('orderNo',i.order_no,'line',i.line,'qty',i.quantity) ORDER BY i.order_no,i.line_index) FROM public.support_ticket_items i WHERE i.ticket_id=t.id),'[]'::jsonb),
  'events',coalesce((SELECT jsonb_agg(jsonb_build_object('id',e.id,'event',e.event,'from',e.from_status,'to',e.to_status,'actor',e.actor,'at',e.created_at) ORDER BY e.created_at,e.id) FROM public.support_ticket_events e WHERE e.ticket_id=t.id),'[]'::jsonb),
  'messages',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.at DESC,q.id DESC) FROM (
    SELECT m.id,m.author,m.body,m.created_at AS at,
     coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'path',a.object_path,'width',a.width,'height',a.height) ORDER BY a.created_at,a.id) FROM public.support_attachments a WHERE a.message_id=m.id),'[]'::jsonb) AS photos
    FROM public.support_messages m WHERE m.ticket_id=t.id AND (p_before IS NULL OR (m.created_at,m.id)<(p_before,p_before_id))
    ORDER BY m.created_at DESC,m.id DESC LIMIT least(greatest(p_limit,1),51)) q),'[]'::jsonb),
  'now',now());
END $$;

REVOKE ALL ON FUNCTION public.support_ring(),public.support_expire_resolved(uuid,uuid),public.support_attach(uuid,uuid,uuid,uuid,uuid[]),
 public.support_submit_ticket(uuid,uuid,uuid,text,text,text,uuid,jsonb,text,uuid[],uuid,boolean),public.support_add_message(uuid,uuid,uuid,uuid,text,uuid[],boolean),
 public.support_close_ticket(uuid,uuid,uuid,text),public.support_mark_read(uuid,uuid,uuid,uuid),public.support_staff_update(uuid,uuid,text,text,uuid),
 public.support_submit_feedback(uuid,uuid,uuid,text,text),public.support_ticket_list(uuid,uuid,text,timestamptz,uuid,integer),public.support_ticket_detail(uuid,uuid,uuid,timestamptz,uuid,integer) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.support_expire_resolved(uuid,uuid),public.support_attach(uuid,uuid,uuid,uuid,uuid[]),
 public.support_submit_ticket(uuid,uuid,uuid,text,text,text,uuid,jsonb,text,uuid[],uuid,boolean),public.support_add_message(uuid,uuid,uuid,uuid,text,uuid[],boolean),
 public.support_close_ticket(uuid,uuid,uuid,text),public.support_mark_read(uuid,uuid,uuid,uuid),public.support_staff_update(uuid,uuid,text,text,uuid),
 public.support_submit_feedback(uuid,uuid,uuid,text,text),public.support_ticket_list(uuid,uuid,text,timestamptz,uuid,integer),public.support_ticket_detail(uuid,uuid,uuid,timestamptz,uuid,integer) TO service_role;

-- The notification list now also counts unread support updates.
CREATE OR REPLACE FUNCTION public.notification_feed(p_user uuid,p_guest uuid,p_tab text,p_before timestamptz DEFAULT NULL,p_before_id text DEFAULT NULL,p_limit int DEFAULT 21) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE h text; result jsonb;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner';END IF;
 h:=CASE WHEN p_guest IS NOT NULL THEN substr(public.guest_orders_topic(p_guest),14) END;
 WITH feed AS (
 SELECT n.id::text AS id,n.category,n.event_type,n.payload,n.read_at,n.created_at AS at,n.expires_at,false AS announcement FROM public.notifications n WHERE n.expires_at>now() AND ((p_user IS NOT NULL AND n.user_id=p_user) OR(p_user IS NULL AND n.user_id IS NULL AND n.guest_token_hash=h))
 UNION ALL
 SELECT 'a:'||a.id,'promotions','announcement',jsonb_build_object('announcementId',a.id,'title',jsonb_build_object('en',a.title_en,'zh',a.title_zh),'summary',jsonb_build_object('en',a.summary_en,'zh',a.summary_zh),'demo',a.is_demo),r.read_at,a.starts_at,a.ends_at,true FROM public.announcements a LEFT JOIN public.announcement_reads r ON r.announcement_id=a.id AND ((p_user IS NOT NULL AND r.user_id=p_user) OR(p_user IS NULL AND r.user_id IS NULL AND r.guest_token_hash=h)) WHERE a.is_active AND a.starts_at<=now() AND a.ends_at>now() AND (a.audience='all' OR(a.audience='members' AND p_user IS NOT NULL) OR(a.audience='guests' AND p_user IS NULL))
 ), page AS(SELECT * FROM feed WHERE (p_tab='all' OR category=p_tab) AND(p_before IS NULL OR(at,id)<(p_before,coalesce(p_before_id,''))) ORDER BY at DESC,id DESC LIMIT least(greatest(p_limit,0),51))
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY at DESC,id DESC) FROM page),'[]'::jsonb),'counts',jsonb_build_object('all',count(*) FILTER(WHERE read_at IS NULL),'orders',count(*) FILTER(WHERE read_at IS NULL AND category='orders'),'rewards',count(*) FILTER(WHERE read_at IS NULL AND category='rewards'),'promotions',count(*) FILTER(WHERE read_at IS NULL AND category='promotions'),'support',count(*) FILTER(WHERE read_at IS NULL AND category='support')),'now',now(),'nextCheck', (SELECT min(due) FROM (SELECT payment_expires_at due FROM public.orders WHERE status='awaiting_payment' AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest)) UNION ALL SELECT CASE WHEN collect_at-interval '15 minutes'>now() THEN collect_at-interval '15 minutes' ELSE collect_at END FROM public.orders WHERE mode='pickup' AND pickup_when='scheduled' AND payment_status='paid' AND status IN ('scheduled','confirmed','preparing','ready') AND collect_at>now() AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest))) d WHERE due>now()),'expiresNext',(SELECT min(expires_at) FROM feed)) INTO result FROM feed;
 RETURN result;
END $$;
