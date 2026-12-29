CREATE TABLE public.notifications (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, guest_token_hash text,
 category text NOT NULL CHECK(category IN ('orders','rewards')), event_type text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}', dedupe_key text NOT NULL, read_at timestamptz,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT (now()+interval '90 days'),
 CHECK ((user_id IS NOT NULL)::int+(guest_token_hash IS NOT NULL)::int=1),
 CHECK (guest_token_hash IS NULL OR guest_token_hash ~ '^[0-9a-f]{64}$')
);
GRANT SELECT ON public.notifications TO authenticated; GRANT ALL ON public.notifications TO service_role;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own notifications" ON public.notifications FOR SELECT TO authenticated USING(user_id=(select auth.uid()));
CREATE UNIQUE INDEX notifications_member_dedupe ON public.notifications(user_id,dedupe_key) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX notifications_guest_dedupe ON public.notifications(guest_token_hash,dedupe_key) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX notifications_member_page ON public.notifications(user_id,created_at DESC,id DESC);
CREATE INDEX notifications_guest_page ON public.notifications(guest_token_hash,created_at DESC,id DESC);
CREATE INDEX notifications_member_unread ON public.notifications(user_id,expires_at) WHERE read_at IS NULL;
CREATE INDEX notifications_guest_unread ON public.notifications(guest_token_hash,expires_at) WHERE read_at IS NULL;
CREATE TABLE public.announcements (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), slug text UNIQUE NOT NULL,
 title_en text NOT NULL,title_zh text NOT NULL,summary_en text NOT NULL,summary_zh text NOT NULL,
 body_en text NOT NULL,body_zh text NOT NULL,cta_path text NOT NULL DEFAULT '/menu',
 audience text NOT NULL DEFAULT 'all' CHECK(audience IN ('all','members','guests')),
 is_demo boolean NOT NULL DEFAULT true,is_active boolean NOT NULL DEFAULT true,
 starts_at timestamptz NOT NULL DEFAULT now(),ends_at timestamptz NOT NULL DEFAULT(now()+interval '90 days'),created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.announcements TO service_role;
ALTER TABLE public.announcements ENABLE ROW LEVEL SECURITY;
CREATE INDEX announcements_active_window ON public.announcements(ends_at,starts_at) WHERE is_active;
CREATE TABLE public.announcement_reads (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), announcement_id uuid NOT NULL REFERENCES public.announcements(id) ON DELETE CASCADE,
 user_id uuid, guest_token_hash text,read_at timestamptz NOT NULL DEFAULT now(),
 CHECK ((user_id IS NOT NULL)::int+(guest_token_hash IS NOT NULL)::int=1)
);
GRANT SELECT ON public.announcement_reads TO authenticated;GRANT ALL ON public.announcement_reads TO service_role;
ALTER TABLE public.announcement_reads ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own announcement receipts" ON public.announcement_reads FOR SELECT TO authenticated USING(user_id=(select auth.uid()));
CREATE UNIQUE INDEX announcement_reads_member ON public.announcement_reads(user_id,announcement_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX announcement_reads_guest ON public.announcement_reads(guest_token_hash,announcement_id) WHERE guest_token_hash IS NOT NULL;
CREATE INDEX announcement_reads_campaign ON public.announcement_reads(announcement_id);
INSERT INTO public.announcements(slug,title_en,title_zh,summary_en,summary_zh,body_en,body_zh,cta_path,audience) VALUES
 ('seasonal-sips','A little seasonal inspiration','季节饮品小灵感','Explore our drinks — a demo announcement.','探索我们的饮品——示范公告。','Demo preview only. No special price or redeemable offer is included. Menu availability and normal prices apply.','仅为示范预览，不提供特别价格或可兑换优惠。以菜单供应及正常价格为准。','/menu','all'),
 ('bakery-preview','Fresh bakes, happy bears','新鲜烘焙，开心小熊','A bakery preview for your next visit.','为下次到访准备的烘焙预览。','Sample announcement, not a promotion you can redeem. Browse the current menu for available bakes.','示范公告，并非可兑换优惠。请查看当前菜单的烘焙商品。','/menu','all'),
 ('member-perks','Discover your bear benefits','探索小熊会员福利','Learn about the existing membership programme.','了解现有会员计划。','Demo announcement. Existing tier, points and coupon rules remain unchanged. No extra rewards are granted by this announcement.','示范公告。现有等级、积分和优惠券规则不变。本公告不会发放额外奖励。','/membership','members'),
 ('festive-preview','A cosy festive preview','温馨节庆预览','A sample announcement from Mochi.','来自 Mochi 的示范公告。','For demonstration only. No festive discount, double points or free delivery campaign is active through this announcement.','仅供示范。本公告不启动节庆折扣、双倍积分或免配送费活动。','/menu','all');
CREATE FUNCTION public.add_notification(p_user uuid,p_guest uuid,p_category text,p_event text,p_key text,p_payload jsonb) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF p_user IS NULL AND p_guest IS NULL THEN RETURN;END IF;
 INSERT INTO public.notifications(user_id,guest_token_hash,category,event_type,dedupe_key,payload)
 VALUES(p_user,CASE WHEN p_user IS NULL THEN substr(public.guest_orders_topic(p_guest),14) END,p_category,p_event,p_key,p_payload)
 ON CONFLICT DO NOTHING;
END $$;
CREATE FUNCTION public.notification_order_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e text; j jsonb;
BEGIN
 j:=jsonb_build_object('orderId',NEW.id,'number',coalesce(NEW.pickup_no,NEW.order_no),'mode',NEW.mode,'sessionId',NEW.dining_session_id,'amount',NEW.total);
 IF NEW.payment_status='refunded' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
  e:='order_refunded'; j:=j||jsonb_build_object('couponRestored',NEW.coupon_id IS NOT NULL AND EXISTS(SELECT 1 FROM public.coupons WHERE id=NEW.coupon_id AND used_at IS NULL));
 ELSIF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM NEW.status THEN
  e:=CASE WHEN NEW.cancel_reason='payment_expired' THEN 'payment_expired' ELSE 'order_cancelled' END;
 ELSIF NEW.status='failed' AND OLD.status IS DISTINCT FROM NEW.status THEN e:='delivery_failed';
 ELSIF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status AND NEW.mode IN ('pickup','delivery') THEN e:='order_confirmed';
 ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
  e:=CASE WHEN NEW.status='ready' AND NEW.mode='pickup' THEN 'pickup_ready' WHEN NEW.status='ready' AND NEW.mode='dinein' THEN 'dinein_ready' WHEN NEW.status='arrived' AND NEW.mode='delivery' THEN 'delivery_arrived' WHEN NEW.status='done' AND NEW.mode='delivery' THEN 'delivery_done' WHEN NEW.status='done' AND NEW.mode='pickup' THEN 'pickup_done' END;
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders',e,'order:'||NEW.id||':'||e,j); END IF; RETURN NEW;
END $$;
CREATE TRIGGER notification_order_update AFTER UPDATE ON public.orders FOR EACH ROW EXECUTE FUNCTION public.notification_order_event();
CREATE FUNCTION public.notification_visit_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE o public.orders;
BEGIN
 IF NEW.payment_status='paid' AND OLD.payment_status IS DISTINCT FROM NEW.payment_status THEN
 SELECT * INTO o FROM public.orders WHERE dining_session_id=NEW.id AND status<>'cancelled' ORDER BY created_at DESC,id DESC LIMIT 1;
 IF FOUND THEN PERFORM public.add_notification(NEW.user_id,NEW.guest_token,'orders','dining_paid','visit:'||NEW.id||':paid',jsonb_build_object('orderId',o.id,'sessionId',NEW.id,'number',o.order_no));END IF;
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER notification_visit_update AFTER UPDATE ON public.dining_sessions FOR EACH ROW EXECUTE FUNCTION public.notification_visit_event();
CREATE FUNCTION public.notification_reward_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e text; j jsonb; k text;
BEGIN
 IF TG_TABLE_NAME='points_ledger' THEN
  IF NEW.entry_type='earn' THEN e:='points_awarded'; ELSIF NEW.entry_type='refund' THEN e:='points_reversed'; END IF;
  j:=jsonb_build_object('points',abs(NEW.points),'orderId',NEW.order_id);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='membership_history' THEN
  e:=CASE WHEN NEW.event IN ('upgrade','upgraded') THEN 'tier_upgraded' WHEN NEW.event IN ('renew','renewed','renewal') THEN 'tier_renewed' WHEN NEW.event IN ('downgrade','downgraded') THEN 'tier_downgraded' END;
  j:=jsonb_build_object('tier',NEW.to_tier);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='reward_redemptions' THEN
  e:='reward_redeemed';j:=jsonb_build_object('couponId',NEW.coupon_id,'name',jsonb_build_object('en',NEW.title_en,'zh',NEW.title_zh),'points',NEW.points_cost);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='coupons' THEN
  e:=CASE WHEN NEW.source='birthday' THEN 'birthday_reward' WHEN NEW.source='monthly' THEN 'monthly_reward' END;
  j:=jsonb_build_object('couponId',NEW.id);k:=NEW.source||':'||coalesce(NEW.period_key,NEW.id::text);
 ELSIF TG_TABLE_NAME='profiles' THEN
  IF NEW.welcome_rewarded_at IS NOT NULL AND OLD.welcome_rewarded_at IS NULL THEN e:='welcome_rewards';END IF;
  j:='{}';k:='welcome';
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(CASE WHEN TG_TABLE_NAME='profiles' THEN NEW.id ELSE NEW.user_id END,NULL,'rewards',e,k||':'||e,j);END IF;RETURN NEW;
END $$;
CREATE TRIGGER notification_points_insert AFTER INSERT ON public.points_ledger FOR EACH ROW EXECUTE FUNCTION public.notification_reward_event();
CREATE TRIGGER notification_tier_insert AFTER INSERT ON public.membership_history FOR EACH ROW EXECUTE FUNCTION public.notification_reward_event();
CREATE TRIGGER notification_redemption_insert AFTER INSERT ON public.reward_redemptions FOR EACH ROW EXECUTE FUNCTION public.notification_reward_event();
CREATE TRIGGER notification_coupon_insert AFTER INSERT ON public.coupons FOR EACH ROW EXECUTE FUNCTION public.notification_reward_event();
CREATE TRIGGER notification_welcome_update AFTER UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION public.notification_reward_event();
CREATE FUNCTION public.notification_ring() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE r record;
BEGIN
 FOR r IN SELECT DISTINCT user_id,guest_token_hash FROM new_rows LOOP
  BEGIN PERFORM realtime.send('{}'::jsonb,'notifications_changed',CASE WHEN r.user_id IS NOT NULL THEN 'member-orders:'||r.user_id ELSE 'guest-orders:'||r.guest_token_hash END,true);
  EXCEPTION WHEN OTHERS THEN RAISE WARNING 'Notification signal unavailable'; END;
 END LOOP;RETURN NULL;
END $$;
CREATE TRIGGER notification_insert_ring AFTER INSERT ON public.notifications REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notification_ring();
CREATE TRIGGER notification_read_ring AFTER UPDATE ON public.notifications REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notification_ring();
CREATE TRIGGER announcement_read_ring AFTER INSERT ON public.announcement_reads REFERENCING NEW TABLE AS new_rows FOR EACH STATEMENT EXECUTE FUNCTION public.notification_ring();
CREATE FUNCTION public.sync_notification_reminders(p_user uuid,p_guest uuid) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE r record; days integer; h text; v_spend integer; v_renew integer;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner';END IF;
 PERFORM public.expire_unpaid_orders(p_user,p_guest);
 IF p_user IS NOT NULL THEN
  PERFORM public.evaluate_membership(p_user);
  FOR r IN SELECT (expires_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS day,sum(remaining)::int AS points FROM public.points_ledger WHERE user_id=p_user AND remaining>0 AND expires_at>now() GROUP BY 1 LOOP
   days:=r.day-(now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
   IF days BETWEEN 1 AND 30 THEN PERFORM public.add_notification(p_user,NULL,'rewards','points_expiring','points:'||r.day||':'||CASE WHEN days<=7 THEN '7' ELSE '30' END,jsonb_build_object('points',r.points,'expiryDate',r.day));END IF;
  END LOOP;
  FOR r IN SELECT id,expires_at FROM public.coupons WHERE user_id=p_user AND used_at IS NULL AND voided_at IS NULL AND expires_at>now() AND expires_at<=now()+interval '3 days' LOOP
   PERFORM public.add_notification(p_user,NULL,'rewards','coupon_expiring','coupon:'||r.id||':3',jsonb_build_object('couponId',r.id,'expiryDate',r.expires_at));
  END LOOP;
  SELECT * INTO r FROM public.profiles WHERE id=p_user AND tier_expires_at>now() AND tier_expires_at<=now()+interval '30 days';
  IF FOUND THEN
   SELECT renewal_spend INTO v_renew FROM public.membership_tiers WHERE code=r.tier_code;
   v_spend:=public.member_qualifying_spend(p_user,r.tier_expires_at-interval '12 months',now());
   IF v_spend<v_renew THEN PERFORM public.add_notification(p_user,NULL,'rewards','tier_expiring','tier:'||r.tier_expires_at::text,jsonb_build_object('expiryDate',r.tier_expires_at,'tier',r.tier_code));END IF;
  END IF;
 END IF;
 FOR r IN SELECT id,order_no,pickup_no,collect_at FROM public.orders WHERE mode='pickup' AND pickup_when='scheduled' AND payment_status='paid' AND status IN ('scheduled','confirmed','preparing','ready') AND collect_at>now() AND collect_at<=now()+interval '15 minutes' AND ((p_user IS NOT NULL AND user_id=p_user) OR (p_user IS NULL AND user_id IS NULL AND guest_token=p_guest)) LOOP
  PERFORM public.add_notification(p_user,p_guest,'orders','pickup_reminder','pickup:'||r.id||':reminder',jsonb_build_object('orderId',r.id,'number',coalesce(r.pickup_no,r.order_no),'collectAt',r.collect_at));
 END LOOP;
 -- Existing reminder rows disappear when the referenced entitlement is no longer eligible.
 h:=CASE WHEN p_guest IS NOT NULL THEN substr(public.guest_orders_topic(p_guest),14) END;
 UPDATE public.notifications n SET expires_at=now() WHERE expires_at>now() AND ((p_user IS NOT NULL AND n.user_id=p_user) OR (p_user IS NULL AND n.user_id IS NULL AND n.guest_token_hash=h)) AND (
  (event_type='coupon_expiring' AND NOT EXISTS(SELECT 1 FROM public.coupons c WHERE c.id=(n.payload->>'couponId')::uuid AND c.used_at IS NULL AND c.voided_at IS NULL AND c.expires_at>now())) OR
  (event_type='points_expiring' AND NOT EXISTS(SELECT 1 FROM public.points_ledger l WHERE l.user_id=p_user AND l.remaining>0 AND l.expires_at>now() AND (l.expires_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date=(n.payload->>'expiryDate')::date)) OR
  (event_type='tier_expiring' AND NOT EXISTS(SELECT 1 FROM public.profiles p JOIN public.membership_tiers t ON t.code=p.tier_code WHERE p.id=p_user AND p.tier_expires_at=(n.payload->>'expiryDate')::timestamptz AND p.tier_expires_at>now() AND public.member_qualifying_spend(p_user,p.tier_expires_at-interval '12 months',now())<t.renewal_spend)) OR
  (event_type='pickup_reminder' AND NOT EXISTS(SELECT 1 FROM public.orders o WHERE o.id=(n.payload->>'orderId')::uuid AND o.status IN ('scheduled','confirmed','preparing','ready') AND o.payment_status='paid' AND o.collect_at>now()))
 );
 UPDATE public.notifications n SET payload=jsonb_set(n.payload,'{points}',to_jsonb(s.points)) FROM (SELECT (expires_at AT TIME ZONE 'Asia/Kuala_Lumpur')::date AS day,sum(remaining)::int points FROM public.points_ledger WHERE user_id=p_user AND remaining>0 AND expires_at>now() GROUP BY 1) s WHERE n.user_id=p_user AND n.event_type='points_expiring' AND n.expires_at>now() AND (n.payload->>'expiryDate')::date=s.day AND (n.payload->>'points')::int IS DISTINCT FROM s.points;
END $$;
CREATE FUNCTION public.notification_feed(p_user uuid,p_guest uuid,p_tab text,p_before timestamptz DEFAULT NULL,p_before_id text DEFAULT NULL,p_limit int DEFAULT 21) RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE h text; result jsonb;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner';END IF;
 h:=CASE WHEN p_guest IS NOT NULL THEN substr(public.guest_orders_topic(p_guest),14) END;
 WITH feed AS (
 SELECT n.id::text AS id,n.category,n.event_type,n.payload,n.read_at,n.created_at AS at,n.expires_at,false AS announcement FROM public.notifications n WHERE n.expires_at>now() AND ((p_user IS NOT NULL AND n.user_id=p_user) OR(p_user IS NULL AND n.user_id IS NULL AND n.guest_token_hash=h))
 UNION ALL
 SELECT 'a:'||a.id,'promotions','announcement',jsonb_build_object('announcementId',a.id,'title',jsonb_build_object('en',a.title_en,'zh',a.title_zh),'summary',jsonb_build_object('en',a.summary_en,'zh',a.summary_zh),'demo',a.is_demo),r.read_at,a.starts_at,a.ends_at,true FROM public.announcements a LEFT JOIN public.announcement_reads r ON r.announcement_id=a.id AND ((p_user IS NOT NULL AND r.user_id=p_user) OR(p_user IS NULL AND r.user_id IS NULL AND r.guest_token_hash=h)) WHERE a.is_active AND a.starts_at<=now() AND a.ends_at>now() AND (a.audience='all' OR(a.audience='members' AND p_user IS NOT NULL) OR(a.audience='guests' AND p_user IS NULL))
 ), page AS(SELECT * FROM feed WHERE (p_tab='all' OR category=p_tab) AND(p_before IS NULL OR(at,id)<(p_before,coalesce(p_before_id,''))) ORDER BY at DESC,id DESC LIMIT least(greatest(p_limit,0),51))
 SELECT jsonb_build_object('items',coalesce((SELECT jsonb_agg(to_jsonb(page) ORDER BY at DESC,id DESC) FROM page),'[]'::jsonb),'counts',jsonb_build_object('all',count(*) FILTER(WHERE read_at IS NULL),'orders',count(*) FILTER(WHERE read_at IS NULL AND category='orders'),'rewards',count(*) FILTER(WHERE read_at IS NULL AND category='rewards'),'promotions',count(*) FILTER(WHERE read_at IS NULL AND category='promotions')),'now',now(),'nextCheck', (SELECT min(due) FROM (SELECT payment_expires_at due FROM public.orders WHERE status='awaiting_payment' AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest)) UNION ALL SELECT CASE WHEN collect_at-interval '15 minutes'>now() THEN collect_at-interval '15 minutes' ELSE collect_at END FROM public.orders WHERE mode='pickup' AND pickup_when='scheduled' AND payment_status='paid' AND status IN ('scheduled','confirmed','preparing','ready') AND collect_at>now() AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token=p_guest))) d WHERE due>now())) INTO result FROM feed;
 RETURN result;
END $$;
CREATE FUNCTION public.read_notifications(p_user uuid,p_guest uuid,p_tab text,p_id text DEFAULT NULL,p_through timestamptz DEFAULT now()) RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
DECLARE h text;
BEGIN
 IF (p_user IS NULL)=(p_guest IS NULL) THEN RAISE EXCEPTION 'Invalid owner';END IF;
 h:=CASE WHEN p_guest IS NOT NULL THEN substr(public.guest_orders_topic(p_guest),14) END;
 UPDATE public.notifications SET read_at=now() WHERE read_at IS NULL AND expires_at>now() AND created_at<=p_through AND ((p_user IS NOT NULL AND user_id=p_user) OR(p_user IS NULL AND user_id IS NULL AND guest_token_hash=h)) AND (p_tab='all' OR category=p_tab) AND(p_id IS NULL OR id::text=p_id);
 IF p_tab IN ('all','promotions') THEN
 INSERT INTO public.announcement_reads(announcement_id,user_id,guest_token_hash)
 SELECT id,p_user,h FROM public.announcements WHERE is_active AND starts_at<=least(now(),p_through) AND ends_at>now() AND (audience='all' OR(audience='members' AND p_user IS NOT NULL) OR(audience='guests' AND p_user IS NULL)) AND(p_id IS NULL OR 'a:'||id=p_id) ON CONFLICT DO NOTHING;
 END IF;
END $$;
REVOKE ALL ON FUNCTION public.add_notification(uuid,uuid,text,text,text,jsonb),public.notification_order_event(),public.notification_visit_event(),public.notification_reward_event(),public.notification_ring(),public.sync_notification_reminders(uuid,uuid),public.notification_feed(uuid,uuid,text,timestamptz,text,int),public.read_notifications(uuid,uuid,text,text,timestamptz) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.add_notification(uuid,uuid,text,text,text,jsonb),public.sync_notification_reminders(uuid,uuid),public.notification_feed(uuid,uuid,text,timestamptz,text,int),public.read_notifications(uuid,uuid,text,text,timestamptz) TO service_role;