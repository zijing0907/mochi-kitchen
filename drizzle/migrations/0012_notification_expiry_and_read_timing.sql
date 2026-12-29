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
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY at DESC,id DESC) FROM page),'[]'::jsonb),'counts',jsonb_build_object('all',count(*) FILTER(WHERE read_at IS NULL),'orders',count(*) FILTER(WHERE read_at IS NULL AND category='orders'),'rewards',count(*) FILTER(WHERE read_at IS NULL AND category='rewards'),'promotions',count(*) FILTER(WHERE read_at IS NULL AND category='promotions')),'now',now(),'nextCheck', (SELECT min(due) FROM (SELECT payment_expires_at due FROM public.orders WHERE status='awaiting_payment' AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest)) UNION ALL SELECT CASE WHEN collect_at-interval '15 minutes'>now() THEN collect_at-interval '15 minutes' ELSE collect_at END FROM public.orders WHERE mode='pickup' AND pickup_when='scheduled' AND payment_status='paid' AND status IN ('scheduled','confirmed','preparing','ready') AND collect_at>now() AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest))) d WHERE due>now()),'expiresNext',(SELECT min(expires_at) FROM feed)) INTO result FROM feed;
 RETURN result;
END $$;
CREATE OR REPLACE FUNCTION public.read_notifications(p_user uuid,p_guest uuid,p_tab text,p_id text DEFAULT NULL,p_through timestamptz DEFAULT now()) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE h text;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner';END IF;
 h:=CASE WHEN p_guest IS NOT NULL THEN substr(public.guest_orders_topic(p_guest),14) END;
 UPDATE public.notifications SET read_at=now() WHERE read_at IS NULL AND expires_at>now() AND (p_id IS NOT NULL OR created_at<=least(now(),p_through)) AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token_hash=h)) AND (p_tab='all' OR category=p_tab) AND(p_id IS NULL OR id::text=p_id);
 IF p_tab IN ('all','promotions') THEN
 INSERT INTO public.announcement_reads(announcement_id,user_id,guest_token_hash)
 SELECT id,p_user,h FROM public.announcements WHERE is_active AND starts_at<=least(now(),p_through) AND ends_at>now() AND (audience='all' OR(audience='members' AND p_user IS NOT NULL) OR(audience='guests' AND p_user IS NULL)) AND(p_id IS NULL OR 'a:'||id=p_id) ON CONFLICT DO NOTHING;
 END IF;
END $$;
