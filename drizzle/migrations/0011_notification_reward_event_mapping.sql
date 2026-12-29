CREATE OR REPLACE FUNCTION public.notification_reward_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE e text; j jsonb; k text; owner_id uuid; n jsonb:=to_jsonb(NEW);
BEGIN
 owner_id:=CASE WHEN TG_TABLE_NAME='profiles' THEN (n->>'id')::uuid ELSE (n->>'user_id')::uuid END;
 IF TG_TABLE_NAME='points_ledger' THEN
  IF NEW.entry_type='earn' THEN e:='points_awarded'; ELSIF NEW.entry_type='clawback' THEN e:='points_reversed'; END IF;
  j:=jsonb_build_object('points',abs(NEW.points),'orderId',NEW.order_id);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='membership_history' THEN
  e:=CASE WHEN NEW.event='upgrade' THEN 'tier_upgraded' WHEN NEW.event='renew' THEN 'tier_renewed' WHEN NEW.event='downgrade' THEN 'tier_downgraded' END;
  j:=jsonb_build_object('tier',NEW.to_tier);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='reward_redemptions' THEN
  e:='reward_redeemed';j:=jsonb_build_object('couponId',NEW.coupon_id,'name',jsonb_build_object('en',NEW.title_en,'zh',NEW.title_zh),'points',NEW.points_cost);k:=NEW.id::text;
 ELSIF TG_TABLE_NAME='coupons' THEN
  e:=CASE WHEN NEW.source='birthday' THEN 'birthday_reward' WHEN NEW.source='tier' THEN 'monthly_reward' END;
  j:=jsonb_build_object('couponId',NEW.id);k:=NEW.source||':'||split_part(coalesce(NEW.period_key,NEW.id::text),'+',1);
 ELSIF TG_TABLE_NAME='profiles' THEN
  IF NEW.welcome_rewarded_at IS NOT NULL AND OLD.welcome_rewarded_at IS NULL THEN e:='welcome_rewards';END IF;
  j:='{}';k:='welcome';
 END IF;
 IF e IS NOT NULL THEN PERFORM public.add_notification(owner_id,NULL,'rewards',e,k||':'||e,j);END IF;RETURN NEW;
END $$;