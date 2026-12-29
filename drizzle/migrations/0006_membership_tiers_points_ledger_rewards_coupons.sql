-- ===== Configurable membership rules =====
CREATE TABLE public.membership_tiers (
  code text PRIMARY KEY,
  rank integer NOT NULL UNIQUE,
  name_en text NOT NULL,
  name_zh text NOT NULL,
  upgrade_spend integer NOT NULL,
  renewal_spend integer NOT NULL,
  points_multiplier numeric(4,2) NOT NULL DEFAULT 1,
  validity_months integer NOT NULL DEFAULT 12,
  birthday_reward text,
  monthly_reward text,
  CONSTRAINT membership_tiers_rules_check CHECK (
    rank >= 1 AND upgrade_spend >= 0 AND renewal_spend >= 0 AND renewal_spend <= upgrade_spend
    AND points_multiplier >= 1 AND validity_months > 0)
);
COMMENT ON TABLE public.membership_tiers IS 'Amounts are whole Malaysian Ringgit (RM). Rank 1 is the permanent entry tier.';
GRANT SELECT ON public.membership_tiers TO anon, authenticated;
GRANT ALL ON public.membership_tiers TO service_role;
ALTER TABLE public.membership_tiers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read membership tiers" ON public.membership_tiers FOR SELECT TO anon, authenticated USING (true);

CREATE TABLE public.membership_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  qualifying_months integer NOT NULL DEFAULT 12 CHECK (qualifying_months > 0),
  points_expiry_months integer NOT NULL DEFAULT 12 CHECK (points_expiry_months > 0),
  expiring_soon_days integer NOT NULL DEFAULT 30 CHECK (expiring_soon_days > 0),
  renewal_reminder_days integer NOT NULL DEFAULT 60 CHECK (renewal_reminder_days > 0),
  welcome_bonus_points integer NOT NULL DEFAULT 50 CHECK (welcome_bonus_points >= 0)
);
GRANT SELECT ON public.membership_settings TO anon, authenticated;
GRANT ALL ON public.membership_settings TO service_role;
ALTER TABLE public.membership_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read membership settings" ON public.membership_settings FOR SELECT TO anon, authenticated USING (true);
INSERT INTO public.membership_settings (id) VALUES (true);

CREATE TABLE public.rewards_catalog (
  code text PRIMARY KEY,
  title_en text NOT NULL,
  title_zh text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('fixed', 'percent', 'free_delivery', 'free_item', 'free_topping')),
  amount_off integer NOT NULL DEFAULT 0 CHECK (amount_off >= 0),
  percent_off integer CHECK (percent_off IS NULL OR percent_off BETWEEN 1 AND 100),
  max_discount integer CHECK (max_discount IS NULL OR max_discount > 0),
  min_spend integer NOT NULL DEFAULT 0 CHECK (min_spend >= 0),
  item_categories text[],
  modes text[],
  points_cost integer CHECK (points_cost IS NULL OR points_cost > 0),
  min_tier_rank integer NOT NULL DEFAULT 1,
  monthly_limit integer CHECK (monthly_limit IS NULL OR monthly_limit > 0),
  valid_days integer NOT NULL DEFAULT 30 CHECK (valid_days > 0),
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0
);
COMMENT ON TABLE public.rewards_catalog IS 'Vouchers that can be issued. points_cost is set for Points Mall rewards and empty for birthday and tier vouchers. Amounts are whole RM.';
GRANT SELECT ON public.rewards_catalog TO anon, authenticated;
GRANT ALL ON public.rewards_catalog TO service_role;
ALTER TABLE public.rewards_catalog ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read the rewards catalogue" ON public.rewards_catalog FOR SELECT TO anon, authenticated USING (true);

INSERT INTO public.rewards_catalog
  (code, title_en, title_zh, kind, amount_off, max_discount, item_categories, modes, points_cost, monthly_limit, sort_order) VALUES
  ('rm3', 'RM 3 voucher', 'RM 3 代金券', 'fixed', 3, NULL, NULL, NULL, 100, 5, 10),
  ('topping', 'Free topping', '免费加料', 'free_topping', 0, 3, NULL, NULL, 120, 5, 20),
  ('rm5', 'RM 5 voucher', 'RM 5 代金券', 'fixed', 5, NULL, NULL, NULL, 160, 5, 30),
  ('delivery', 'Free delivery voucher', '免配送费券', 'free_delivery', 0, NULL, NULL, ARRAY['delivery'], 180, 4, 40),
  ('drink', 'Free drink', '免费饮品', 'free_item', 0, NULL, ARRAY['coffee', 'tea'], NULL, 380, 2, 50),
  ('cake', 'Free cake', '免费蛋糕', 'free_item', 0, NULL, ARRAY['cake'], NULL, 480, 2, 60),
  ('bday_rm5', 'Birthday RM 5 voucher', '生日 RM 5 代金券', 'fixed', 5, NULL, NULL, NULL, NULL, NULL, 110),
  ('bday_drink', 'Birthday free drink', '生日免费饮品', 'free_item', 0, NULL, ARRAY['coffee', 'tea'], NULL, NULL, NULL, 120),
  ('bday_cake', 'Birthday free cake', '生日免费蛋糕', 'free_item', 0, NULL, ARRAY['cake'], NULL, NULL, NULL, 130),
  ('tier_delivery', 'Member free delivery', '会员免配送费券', 'free_delivery', 0, NULL, NULL, ARRAY['delivery'], NULL, NULL, 140);

INSERT INTO public.membership_tiers
  (code, rank, name_en, name_zh, upgrade_spend, renewal_spend, points_multiplier, birthday_reward, monthly_reward) VALUES
  ('little', 1, 'Little Bear', '小熊', 0, 0, 1.0, NULL, NULL),
  ('honey', 2, 'Honey Bear', '蜂蜜熊', 250, 150, 1.2, 'bday_rm5', NULL),
  ('blossom', 3, 'Blossom Bear', '花花熊', 700, 500, 1.5, 'bday_drink', 'tier_delivery'),
  ('royal', 4, 'Royal Bear', '皇家熊', 1500, 1000, 2.0, 'bday_cake', NULL);

-- ===== Members =====
CREATE FUNCTION public.new_member_code() RETURNS text
LANGUAGE sql VOLATILE SET search_path TO '' AS $$
  SELECT 'MLK-' || pg_catalog.substr(s, 1, 4) || '-' || pg_catalog.substr(s, 5, 4)
  FROM (
    SELECT pg_catalog.string_agg(
      pg_catalog.substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + pg_catalog.get_byte(b, i) % 32, 1), '' ORDER BY i) AS s
    FROM (SELECT pg_catalog.uuid_send(pg_catalog.gen_random_uuid()) AS b) r,
         pg_catalog.unnest(ARRAY[0, 1, 2, 3, 4, 5, 10, 11]) AS i
  ) x
$$;
REVOKE EXECUTE ON FUNCTION public.new_member_code() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.new_member_code() TO service_role;

ALTER TABLE public.profiles
  ADD COLUMN member_code text NOT NULL DEFAULT public.new_member_code(),
  ADD COLUMN avatar_key text NOT NULL DEFAULT 'bear1',
  ADD COLUMN full_name text,
  ADD COLUMN date_of_birth date,
  ADD COLUMN tier_code text NOT NULL DEFAULT 'little' REFERENCES public.membership_tiers(code),
  ADD COLUMN tier_started_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN tier_expires_at timestamptz,
  ADD COLUMN welcome_rewarded_at timestamptz,
  ADD COLUMN erased_at timestamptz;
CREATE UNIQUE INDEX profiles_member_code_key ON public.profiles (member_code);
CREATE INDEX profiles_tier_code_idx ON public.profiles (tier_code);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_points_check CHECK (points >= 0);
COMMENT ON COLUMN public.profiles.member_code IS 'Shown on the membership card and in its QR code. Not personal data and not the account id.';
COMMENT ON COLUMN public.profiles.tier_expires_at IS 'Start of the Malaysia day the tier is reassessed; empty for the entry tier.';
UPDATE public.profiles p SET welcome_rewarded_at = p.created_at
  WHERE EXISTS (SELECT 1 FROM public.coupons c WHERE c.user_id = p.id);

-- ===== Coupons =====
ALTER TABLE public.coupons
  ADD COLUMN kind text NOT NULL DEFAULT 'fixed',
  ADD COLUMN title_en text,
  ADD COLUMN title_zh text,
  ADD COLUMN percent_off integer,
  ADD COLUMN max_discount integer,
  ADD COLUMN item_categories text[],
  ADD COLUMN modes text[],
  ADD COLUMN expires_at timestamptz,
  ADD COLUMN source text NOT NULL DEFAULT 'welcome',
  ADD COLUMN reward_code text,
  ADD COLUMN period_key text,
  ADD COLUMN voided_at timestamptz;
ALTER TABLE public.coupons
  ADD CONSTRAINT coupons_kind_check CHECK (kind IN ('fixed', 'percent', 'free_delivery', 'free_item', 'free_topping')),
  ADD CONSTRAINT coupons_source_check CHECK (source IN ('welcome', 'redeemed', 'birthday', 'tier', 'promo'));
COMMENT ON COLUMN public.coupons.period_key IS 'Year or month a birthday or tier voucher was issued for; one per member, source and period.';
CREATE UNIQUE INDEX coupons_period_key ON public.coupons (user_id, source, period_key) WHERE period_key IS NOT NULL;

-- ===== Orders =====
ALTER TABLE public.orders
  ADD COLUMN qualified_at timestamptz,
  ADD COLUMN points_multiplier numeric(4,2) NOT NULL DEFAULT 1,
  ADD COLUMN fee_discount integer NOT NULL DEFAULT 0;
COMMENT ON COLUMN public.orders.qualified_at IS 'When the order was paid and fulfilled and began counting towards the membership tier.';
COMMENT ON COLUMN public.orders.fee_discount IS 'Delivery fee waived by a free-delivery voucher, whole RM; delivery_fee is already net of it.';
CREATE INDEX orders_qualified_idx ON public.orders (user_id, qualified_at) WHERE qualified_at IS NOT NULL;

UPDATE public.orders o SET qualified_at = COALESCE(
    o.completed_at,
    (SELECT s.paid_at FROM public.dining_sessions s WHERE s.id = o.dining_session_id),
    o.created_at)
  WHERE o.user_id IS NOT NULL AND o.points_status = 'awarded'
    AND o.status NOT IN ('cancelled', 'delivery_failed', 'awaiting_payment')
    AND o.payment_status IN ('paid', 'offline')
    AND (o.mode NOT IN ('pickup', 'delivery') OR o.payment_status = 'offline' OR o.status = 'done')
    AND (o.mode <> 'dinein' OR EXISTS (
      SELECT 1 FROM public.dining_sessions s WHERE s.id = o.dining_session_id AND s.payment_status = 'paid'));

-- ===== Points ledger =====
CREATE TABLE public.points_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('earn', 'bonus', 'redeem', 'expire', 'adjustment', 'clawback')),
  points integer NOT NULL CHECK (points <> 0),
  remaining integer NOT NULL DEFAULT 0 CHECK (remaining >= 0),
  order_id uuid REFERENCES public.orders(id),
  redemption_id uuid,
  reason text NOT NULL,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.points_ledger IS 'Append-only. remaining is what is left of a positive entry; the oldest-expiring is spent first. profiles.points is the running total.';
CREATE UNIQUE INDEX points_ledger_order_earn_key ON public.points_ledger (order_id) WHERE entry_type = 'earn';
CREATE UNIQUE INDEX points_ledger_order_clawback_key ON public.points_ledger (order_id) WHERE entry_type = 'clawback';
CREATE INDEX points_ledger_order_id_idx ON public.points_ledger (order_id);
CREATE INDEX points_ledger_user_idx ON public.points_ledger (user_id, created_at DESC, id);
CREATE INDEX points_ledger_lots_idx ON public.points_ledger (user_id, expires_at) WHERE remaining > 0;
GRANT SELECT ON public.points_ledger TO authenticated;
GRANT ALL ON public.points_ledger TO service_role;
ALTER TABLE public.points_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own points history" ON public.points_ledger FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

INSERT INTO public.points_ledger (user_id, entry_type, points, remaining, reason, expires_at)
  SELECT id, 'adjustment', points, points, 'opening', now() + interval '12 months'
  FROM public.profiles WHERE points > 0;

CREATE TABLE public.reward_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  reward_code text NOT NULL REFERENCES public.rewards_catalog(code),
  title_en text NOT NULL,
  title_zh text NOT NULL,
  points_cost integer NOT NULL,
  coupon_id uuid NOT NULL REFERENCES public.coupons(id),
  request_id uuid NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reward_redemptions_user_idx ON public.reward_redemptions (user_id, created_at DESC, id);
CREATE INDEX reward_redemptions_reward_idx ON public.reward_redemptions (reward_code);
CREATE INDEX reward_redemptions_coupon_idx ON public.reward_redemptions (coupon_id);
GRANT SELECT ON public.reward_redemptions TO authenticated;
GRANT ALL ON public.reward_redemptions TO service_role;
ALTER TABLE public.reward_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own redemptions" ON public.reward_redemptions FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

CREATE TABLE public.membership_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  event text NOT NULL CHECK (event IN ('upgrade', 'renew', 'downgrade')),
  from_tier text NOT NULL REFERENCES public.membership_tiers(code),
  to_tier text NOT NULL REFERENCES public.membership_tiers(code),
  qualifying_spend integer NOT NULL,
  period_start timestamptz NOT NULL,
  period_end timestamptz,
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX membership_history_user_idx ON public.membership_history (user_id, created_at DESC, id);
GRANT SELECT ON public.membership_history TO authenticated;
GRANT ALL ON public.membership_history TO service_role;
ALTER TABLE public.membership_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own membership history" ON public.membership_history FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()));

-- ===== Helpers =====
CREATE FUNCTION public.member_qualifying_spend(p_user_id uuid, p_from timestamptz, p_to timestamptz)
RETURNS integer LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT COALESCE(sum(GREATEST(subtotal - discount, 0)), 0)::integer
  FROM public.orders
  WHERE user_id = p_user_id AND qualified_at > p_from AND qualified_at <= p_to
    AND status NOT IN ('cancelled', 'delivery_failed')
    AND payment_status NOT IN ('refunded', 'void')
$$;

-- The start of the Malaysia day p_months after p_start: a tier is valid through the day before.
CREATE FUNCTION public.membership_period_end(p_start timestamptz, p_months integer)
RETURNS timestamptz LANGUAGE sql IMMUTABLE SET search_path TO '' AS $$
  SELECT (pg_catalog.date_trunc('day', p_start AT TIME ZONE 'Asia/Kuala_Lumpur')
          + pg_catalog.make_interval(months => p_months)) AT TIME ZONE 'Asia/Kuala_Lumpur'
$$;

CREATE FUNCTION public.grant_points(p_user_id uuid, p_points integer, p_type text, p_reason text, p_order_id uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_months integer;
BEGIN
  IF p_user_id IS NULL OR p_points IS NULL OR p_points <= 0 THEN RETURN false; END IF;
  SELECT points_expiry_months INTO v_months FROM public.membership_settings;
  INSERT INTO public.points_ledger (user_id, entry_type, points, remaining, order_id, reason, expires_at)
    VALUES (p_user_id, p_type, p_points, p_points, p_order_id, p_reason,
            now() + make_interval(months => COALESCE(v_months, 12)))
    ON CONFLICT DO NOTHING;
  -- The same order never earns twice.
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.profiles (id, points, created_at) VALUES (p_user_id, p_points, 'epoch')
    ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
  RETURN true;
END $$;

CREATE FUNCTION public.issue_coupon(p_user_id uuid, p_reward_code text, p_source text, p_period_key text, p_expires_at timestamptz)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_r public.rewards_catalog;
  v_id uuid;
BEGIN
  SELECT * INTO v_r FROM public.rewards_catalog WHERE code = p_reward_code;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO public.coupons (user_id, amount_off, min_spend, kind, title_en, title_zh, percent_off,
      max_discount, item_categories, modes, expires_at, source, reward_code, period_key)
    VALUES (p_user_id, v_r.amount_off, v_r.min_spend, v_r.kind, v_r.title_en, v_r.title_zh, v_r.percent_off,
      v_r.max_discount, v_r.item_categories, v_r.modes, p_expires_at, p_source, v_r.code, p_period_key)
    ON CONFLICT DO NOTHING
    RETURNING id INTO v_id;
  RETURN v_id;
END $$;

-- What a coupon takes off this order: the food, or the delivery fee. Refuses a coupon that does not apply.
CREATE FUNCTION public.coupon_saving(p_coupon public.coupons, p_mode text, p_subtotal integer, p_lines jsonb, p_fee integer,
  OUT product_off integer, OUT fee_off integer)
LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
BEGIN
  product_off := 0;
  fee_off := 0;
  IF p_coupon.used_at IS NOT NULL OR p_coupon.voided_at IS NOT NULL
     OR (p_coupon.expires_at IS NOT NULL AND p_coupon.expires_at <= now())
     OR p_coupon.min_spend > p_subtotal
     OR (p_coupon.modes IS NOT NULL AND NOT (p_mode = ANY (p_coupon.modes))) THEN
    RAISE EXCEPTION 'coupon_not_usable';
  END IF;
  IF p_coupon.kind = 'fixed' THEN
    product_off := LEAST(p_coupon.amount_off, p_subtotal);
  ELSIF p_coupon.kind = 'percent' THEN
    product_off := LEAST(floor(p_subtotal * COALESCE(p_coupon.percent_off, 0) / 100.0)::integer,
                         COALESCE(p_coupon.max_discount, p_subtotal), p_subtotal);
  ELSIF p_coupon.kind = 'free_item' THEN
    -- The base price of one serving; options and extras are still charged.
    SELECT COALESCE(max((l ->> 'base')::integer), 0) INTO product_off
      FROM jsonb_array_elements(p_lines) AS l
      WHERE l ->> 'cat' = ANY (COALESCE(p_coupon.item_categories, ARRAY[]::text[]));
    product_off := LEAST(product_off, COALESCE(p_coupon.max_discount, product_off), p_subtotal);
  ELSIF p_coupon.kind = 'free_topping' THEN
    SELECT COALESCE(max((l ->> 'top')::integer), 0) INTO product_off FROM jsonb_array_elements(p_lines) AS l;
    product_off := LEAST(product_off, COALESCE(p_coupon.max_discount, product_off), p_subtotal);
  ELSIF p_coupon.kind = 'free_delivery' THEN
    fee_off := LEAST(GREATEST(COALESCE(p_fee, 0), 0), COALESCE(p_coupon.max_discount, GREATEST(COALESCE(p_fee, 0), 0)));
  END IF;
  IF COALESCE(product_off, 0) + COALESCE(fee_off, 0) <= 0 THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
END $$;

-- Birthday and tier vouchers the member is due right now.
CREATE FUNCTION public.issue_member_rewards(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_p public.profiles;
  v_rank integer;
  v_my date := (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  v_year text := to_char((now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date, 'YYYY');
  v_month_end timestamptz := (date_trunc('month', now() AT TIME ZONE 'Asia/Kuala_Lumpur') + interval '1 month')
                             AT TIME ZONE 'Asia/Kuala_Lumpur';
  v_bday text;
  v_bday_rank integer;
  v_c public.coupons;
  v_code text;
BEGIN
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT rank INTO v_rank FROM public.membership_tiers WHERE code = v_p.tier_code;
  IF NOT FOUND THEN RETURN; END IF;

  -- One birthday voucher a year, by the current tier; higher tiers fall back to a lower tier's when they have none.
  IF v_p.date_of_birth IS NOT NULL AND extract(month FROM v_p.date_of_birth) = extract(month FROM v_my) THEN
    SELECT birthday_reward, rank INTO v_bday, v_bday_rank FROM public.membership_tiers
      WHERE rank <= v_rank AND birthday_reward IS NOT NULL ORDER BY rank DESC LIMIT 1;
    IF FOUND THEN
      SELECT * INTO v_c FROM public.coupons
        WHERE user_id = p_user_id AND source = 'birthday' AND period_key IN (v_year, v_year || '+')
        ORDER BY created_at DESC, id LIMIT 1;
      IF NOT FOUND THEN
        PERFORM public.issue_coupon(p_user_id, v_bday, 'birthday', v_year, v_month_end);
      ELSIF v_c.period_key = v_year AND v_c.used_at IS NULL AND v_c.voided_at IS NULL
            AND v_c.reward_code IS DISTINCT FROM v_bday
            AND v_bday_rank > COALESCE((SELECT max(rank) FROM public.membership_tiers WHERE birthday_reward = v_c.reward_code), 0)
            AND NOT EXISTS (SELECT 1 FROM public.orders WHERE coupon_id = v_c.id AND status = 'awaiting_payment') THEN
        -- Upgraded during the birthday month with the voucher unused: swapped once for the higher tier's.
        UPDATE public.coupons SET voided_at = now() WHERE id = v_c.id;
        PERFORM public.issue_coupon(p_user_id, v_bday, 'birthday', v_year || '+', v_month_end);
      END IF;
    END IF;
  END IF;

  -- Monthly tier vouchers, inherited by higher tiers.
  FOR v_code IN SELECT DISTINCT monthly_reward FROM public.membership_tiers
                WHERE monthly_reward IS NOT NULL AND rank <= v_rank LOOP
    PERFORM public.issue_coupon(p_user_id, v_code, 'tier', to_char(v_my, 'YYYY-MM') || ':' || v_code, v_month_end);
  END LOOP;
END $$;

-- Brings a member up to date: overdue renewals first, then expired points, then upgrades, then vouchers.
CREATE FUNCTION public.evaluate_membership(p_user_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_p public.profiles;
  v_tier public.membership_tiers;
  v_best public.membership_tiers;
  v_next public.membership_tiers;
  v_months integer;
  v_spend integer;
  v_end timestamptz;
  v_event text;
  v_guard integer := 0;
  v_lot record;
  v_expired integer := 0;
BEGIN
  IF p_user_id IS NULL THEN RETURN; END IF;
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT qualifying_months INTO v_months FROM public.membership_settings;
  v_months := COALESCE(v_months, 12);
  SELECT * INTO v_tier FROM public.membership_tiers WHERE code = v_p.tier_code;

  -- 1. Each validity period that has ended is assessed on the 12 months before its end.
  WHILE v_tier.rank > 1 AND v_p.tier_expires_at IS NOT NULL AND v_p.tier_expires_at <= now() AND v_guard < 30 LOOP
    v_guard := v_guard + 1;
    v_end := v_p.tier_expires_at;
    v_spend := public.member_qualifying_spend(p_user_id, v_end - make_interval(months => v_months), v_end);
    SELECT * INTO v_best FROM public.membership_tiers WHERE upgrade_spend <= v_spend ORDER BY rank DESC LIMIT 1;
    IF v_best.rank > v_tier.rank THEN
      v_next := v_best; v_event := 'upgrade';
    ELSIF v_spend >= v_tier.renewal_spend THEN
      v_next := v_tier; v_event := 'renew';
    ELSE
      -- A soft downgrade: one tier at most.
      SELECT * INTO v_next FROM public.membership_tiers WHERE rank < v_tier.rank ORDER BY rank DESC LIMIT 1;
      v_event := 'downgrade';
    END IF;
    UPDATE public.profiles SET tier_code = v_next.code, tier_started_at = v_end,
        tier_expires_at = CASE WHEN v_next.rank > 1 THEN public.membership_period_end(v_end, v_next.validity_months) END
      WHERE id = p_user_id RETURNING * INTO v_p;
    INSERT INTO public.membership_history (user_id, event, from_tier, to_tier, qualifying_spend, period_start, period_end)
      VALUES (p_user_id, v_event, v_tier.code, v_next.code, v_spend, v_end, v_p.tier_expires_at);
    v_tier := v_next;
  END LOOP;

  -- 2. Points past their expiry leave the balance.
  FOR v_lot IN SELECT id, remaining FROM public.points_ledger
      WHERE user_id = p_user_id AND remaining > 0 AND expires_at IS NOT NULL AND expires_at <= now()
      ORDER BY expires_at, created_at, id FOR UPDATE LOOP
    INSERT INTO public.points_ledger (user_id, entry_type, points, reason) VALUES (p_user_id, 'expire', -v_lot.remaining, 'expired');
    UPDATE public.points_ledger SET remaining = 0 WHERE id = v_lot.id;
    v_expired := v_expired + v_lot.remaining;
  END LOOP;
  IF v_expired > 0 THEN
    UPDATE public.profiles SET points = GREATEST(points - v_expired, 0) WHERE id = p_user_id;
  END IF;

  -- 3. Upgrades are immediate, on the last 12 months, and may skip tiers. Each starts a new validity period.
  v_spend := public.member_qualifying_spend(p_user_id, now() - make_interval(months => v_months), now());
  SELECT * INTO v_best FROM public.membership_tiers WHERE upgrade_spend <= v_spend ORDER BY rank DESC LIMIT 1;
  IF FOUND AND v_best.rank > v_tier.rank THEN
    UPDATE public.profiles SET tier_code = v_best.code, tier_started_at = now(),
        tier_expires_at = public.membership_period_end(now(), v_best.validity_months)
      WHERE id = p_user_id RETURNING * INTO v_p;
    INSERT INTO public.membership_history (user_id, event, from_tier, to_tier, qualifying_spend, period_start, period_end)
      VALUES (p_user_id, 'upgrade', v_tier.code, v_best.code, v_spend, now(), v_p.tier_expires_at);
  END IF;

  -- 4. Birthday and tier vouchers.
  PERFORM public.issue_member_rewards(p_user_id);
END $$;

CREATE FUNCTION public.orders_membership_after() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM public.evaluate_membership(NEW.user_id);
  RETURN NULL;
END $$;

-- ===== Welcome rewards: once per member =====
CREATE OR REPLACE FUNCTION public.ensure_member(p_user_id uuid, p_email text, p_name text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_email text := nullif(lower(trim(p_email)), '');
  v_name text := COALESCE(nullif(trim(p_name), ''), split_part(v_email, '@', 1));
  v_bonus integer;
BEGIN
  INSERT INTO public.profiles (id, display_name, email) VALUES (p_user_id, v_name, v_email)
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    display_name = COALESCE(public.profiles.display_name, EXCLUDED.display_name),
    created_at = CASE WHEN public.profiles.created_at = 'epoch' THEN now() ELSE public.profiles.created_at END;
  -- Claimed in one step, so two sign-ins at once cannot both hand out the welcome rewards.
  UPDATE public.profiles SET welcome_rewarded_at = now() WHERE id = p_user_id AND welcome_rewarded_at IS NULL;
  IF FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.coupons WHERE user_id = p_user_id AND source = 'welcome') THEN
      INSERT INTO public.coupons (user_id, amount_off, min_spend, source) VALUES (p_user_id, 5, 30, 'welcome'), (p_user_id, 10, 60, 'welcome');
    END IF;
    SELECT welcome_bonus_points INTO v_bonus FROM public.membership_settings;
    PERFORM public.grant_points(p_user_id, COALESCE(v_bonus, 0), 'bonus', 'welcome', NULL);
  END IF;
  IF v_email IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
      SELECT p_user_id, i.role FROM public.role_invites i WHERE i.email = v_email
      ON CONFLICT (user_id, role) DO NOTHING;
    DELETE FROM public.role_invites WHERE email = v_email;
  END IF;
END $function$;

-- ===== Points release =====
CREATE OR REPLACE FUNCTION public.confirm_dining_payment(p_session_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_user uuid;
  v_guest uuid;
  v_o record;
BEGIN
  -- The member's row is taken first, the same order every other points change uses.
  SELECT user_id INTO v_user FROM public.dining_sessions WHERE id = p_session_id;
  IF v_user IS NOT NULL THEN
    PERFORM 1 FROM public.profiles WHERE id = v_user FOR UPDATE;
  END IF;
  UPDATE public.dining_sessions
    SET payment_status = 'paid', paid_at = now(), status = 'closed'
    WHERE id = p_session_id AND payment_status = 'unpaid'
    RETURNING user_id, guest_token INTO v_user, v_guest;
  IF NOT FOUND THEN RETURN false; END IF;
  FOR v_o IN SELECT id, user_id, points_earned, points_status FROM public.orders
      WHERE dining_session_id = p_session_id AND status <> 'cancelled'
      ORDER BY created_at, id FOR UPDATE LOOP
    IF v_o.points_status = 'pending' AND v_o.user_id IS NOT NULL THEN
      PERFORM public.grant_points(v_o.user_id, v_o.points_earned, 'earn', 'order', v_o.id);
    END IF;
    UPDATE public.orders SET
        points_status = CASE WHEN points_status = 'pending' THEN 'awarded' ELSE points_status END,
        qualified_at = COALESCE(qualified_at, now())
      WHERE id = v_o.id;
  END LOOP;
  BEGIN
    IF v_user IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || v_user::text, true);
    ELSIF v_guest IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', public.guest_orders_topic(v_guest), true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'confirm_dining_payment signal failed: %', SQLERRM;
  END;
  RETURN true;
END $function$;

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
     AND (v_old IS NULL OR v_new IS NULL OR v_new <= v_old) THEN
    RAISE EXCEPTION 'status_backwards';
  END IF;
  IF NEW.status_changed_at IS NOT DISTINCT FROM OLD.status_changed_at THEN
    NEW.status_changed_at := now();
  END IF;
  IF NEW.status = 'ready' THEN NEW.ready_at := now(); END IF;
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

CREATE TRIGGER orders_membership AFTER UPDATE ON public.orders FOR EACH ROW
  WHEN (NEW.qualified_at IS NOT NULL AND OLD.qualified_at IS NULL AND NEW.user_id IS NOT NULL)
  EXECUTE FUNCTION public.orders_membership_after();

-- ===== Ordering: coupon types and the tier multiplier =====
CREATE OR REPLACE FUNCTION public.place_order(p_user_id uuid, p_guest_token uuid, p_table_no text, p_mode text, p_pickup_when text, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid)
 RETURNS orders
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

  -- The member's tier and points are brought up to date before anything depends on them.
  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
  END IF;

  SELECT * INTO v_table FROM public.cafe_tables
    WHERE code = upper(trim(COALESCE(p_table_no, ''))) AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'table_not_available'; END IF;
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
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'dinein', 'asap', p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END,
    v_mult,
    CASE WHEN p_user_id IS NOT NULL THEN 'pending' ELSE 'awarded' END,
    p_coupon_id, v_session.id, p_request_id
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

CREATE OR REPLACE FUNCTION public.place_pickup_order(p_user_id uuid, p_guest_token uuid, p_branch_id uuid, p_when text, p_collect_at timestamp with time zone, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid, p_name text, p_phone text, p_remarks text)
 RETURNS orders
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_branch public.branches;
  v_order public.orders;
  v_discount integer := 0;
  v_total integer;
  v_collect timestamptz;
  v_name text := trim(COALESCE(p_name, ''));
  v_remarks text := nullif(trim(COALESCE(p_remarks, '')), '');
  v_coupon public.coupons;
  v_mult numeric := 1;
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 60 OR p_phone IS NULL OR p_phone !~ '^\+601[0-9]{8,9}$'
     OR length(COALESCE(v_remarks, '')) > 200 THEN
    RAISE EXCEPTION 'contact_required';
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_order.status <> 'cancelled' AND v_order.mode = 'pickup'
       AND ((p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
         OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token)) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = p_branch_id AND active;
  IF NOT FOUND THEN RAISE EXCEPTION 'branch_not_available'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = v_branch.id AND NOT o.available
  ) THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;
  v_collect := public.pickup_collect_time(v_branch, p_when, p_collect_at);

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT s.product_off INTO v_discount FROM public.coupon_saving(v_coupon, 'pickup', p_subtotal, p_lines, 0) AS s;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);

  UPDATE public.orders
    SET status = 'cancelled', payment_status = 'void', cancelled_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE mode = 'pickup' AND status = 'awaiting_payment'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET phone = p_phone WHERE id = p_user_id AND phone IS DISTINCT FROM p_phone;
  END IF;

  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, total,
    points_earned, points_multiplier, points_status, coupon_id, request_id, status, payment_status,
    branch_id, collect_at, customer_name, customer_phone, remarks
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'pickup', p_when, p_lines, p_subtotal, p_subtotal - v_total, v_total,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_total * v_mult)::integer END,
    v_mult,
    CASE WHEN p_user_id IS NULL OR v_total = 0 THEN 'awarded' ELSE 'pending' END,
    p_coupon_id, p_request_id, 'awaiting_payment', 'pending',
    v_branch.id, v_collect, v_name, p_phone, v_remarks
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

CREATE OR REPLACE FUNCTION public.place_delivery_order(p_user_id uuid, p_guest_token uuid, p_lines jsonb, p_subtotal integer, p_coupon_id uuid, p_request_id uuid, p_name text, p_phone text, p_address jsonb, p_lat double precision, p_lng double precision, p_pref text, p_remarks text)
 RETURNS orders
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_set public.delivery_settings;
  v_branch public.branches;
  v_branch_id uuid;
  v_km double precision;
  v_fee integer;
  v_fee_off integer := 0;
  v_order public.orders;
  v_discount integer := 0;
  v_net integer;
  v_travel integer;
  v_eta integer;
  v_name text := trim(COALESCE(p_name, ''));
  v_remarks text := nullif(trim(COALESCE(p_remarks, '')), '');
  v_line text := trim(COALESCE(p_address ->> 'line', ''));
  v_building text := trim(COALESCE(p_address ->> 'building', ''));
  v_unit text := trim(COALESCE(p_address ->> 'unit', ''));
  v_postcode text := trim(COALESCE(p_address ->> 'postcode', ''));
  v_city text := trim(COALESCE(p_address ->> 'city', ''));
  v_state text := trim(COALESCE(p_address ->> 'state', ''));
  v_label text := COALESCE(p_address ->> 'label', 'other');
  v_coupon public.coupons;
  v_mult numeric := 1;
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_request_id IS NULL THEN RAISE EXCEPTION 'no_request_id'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 60 OR p_phone IS NULL OR p_phone !~ '^\+601[0-9]{8,9}$'
     OR length(COALESCE(v_remarks, '')) > 200 THEN
    RAISE EXCEPTION 'contact_required';
  END IF;
  IF length(v_line) NOT BETWEEN 3 AND 120 OR length(v_building) > 80 OR length(v_unit) > 40
     OR (v_postcode <> '' AND v_postcode !~ '^[0-9]{5}$') OR length(v_city) > 60 OR length(v_state) > 60
     OR v_label NOT IN ('home', 'work', 'other')
     OR p_pref IS NULL OR p_pref NOT IN ('hand', 'door', 'reception', 'call')
     OR p_lat IS NULL OR p_lng IS NULL THEN
    RAISE EXCEPTION 'address_required';
  END IF;
  IF p_lat NOT BETWEEN 0.8 AND 7.5 OR p_lng NOT BETWEEN 99 AND 105 THEN RAISE EXCEPTION 'out_of_range'; END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('order:' || p_request_id::text, 0));
  SELECT * INTO v_order FROM public.orders WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_order.status <> 'cancelled' AND v_order.mode = 'delivery'
       AND ((p_user_id IS NOT NULL AND v_order.user_id = p_user_id)
         OR (p_user_id IS NULL AND v_order.user_id IS NULL AND v_order.guest_token = p_guest_token)) THEN
      RETURN v_order;
    END IF;
    RAISE EXCEPTION 'request_conflict';
  END IF;

  IF p_user_id IS NOT NULL THEN
    PERFORM public.evaluate_membership(p_user_id);
    SELECT t.points_multiplier INTO v_mult FROM public.profiles p
      JOIN public.membership_tiers t ON t.code = p.tier_code WHERE p.id = p_user_id;
    v_mult := COALESCE(v_mult, 1);
  END IF;

  SELECT * INTO v_set FROM public.delivery_settings;
  IF NOT FOUND THEN RAISE EXCEPTION 'out_of_range'; END IF;

  -- The nearest branch that is within range and can make the order now; a closed one is passed over.
  SELECT b.id, public.distance_km(p_lat, p_lng, b.lat, b.lng) INTO v_branch_id, v_km
    FROM public.branches b
    WHERE b.active AND public.distance_km(p_lat, p_lng, b.lat, b.lng) <= v_set.max_km
      AND public.branch_open_for_asap(b)
    ORDER BY 2, b.sort_order, b.id LIMIT 1;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.branches b
               WHERE b.active AND public.distance_km(p_lat, p_lng, b.lat, b.lng) <= v_set.max_km) THEN
      RAISE EXCEPTION 'branch_closed';
    END IF;
    RAISE EXCEPTION 'out_of_range';
  END IF;
  SELECT * INTO v_branch FROM public.branches WHERE id = v_branch_id;

  SELECT fee INTO v_fee FROM public.delivery_fee_tiers WHERE up_to_km >= v_km ORDER BY up_to_km LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'out_of_range'; END IF;
  -- Minimum spend and free delivery look at the product subtotal before any coupon.
  IF p_subtotal < v_set.min_order THEN RAISE EXCEPTION 'below_minimum'; END IF;
  IF v_set.free_from IS NOT NULL AND p_subtotal >= v_set.free_from THEN v_fee := 0; END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(p_lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = v_branch.id AND NOT o.available
  ) THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;

  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT * INTO v_coupon FROM public.coupons WHERE id = p_coupon_id AND user_id = p_user_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT s.product_off, s.fee_off INTO v_discount, v_fee_off
      FROM public.coupon_saving(v_coupon, 'delivery', p_subtotal, p_lines, v_fee) AS s;
    v_fee := v_fee - v_fee_off;
  END IF;
  v_net := GREATEST(p_subtotal - v_discount, 0);
  -- The road multiplier only stretches the travel time; coverage and the fee use the straight line.
  v_travel := GREATEST(ceil(v_km * v_set.road_factor * v_set.minutes_per_km)::integer, 1);
  v_eta := v_branch.prep_minutes + v_travel + v_set.buffer_minutes;

  UPDATE public.orders
    SET status = 'cancelled', payment_status = 'void', cancelled_at = now(),
        points_status = CASE WHEN points_status = 'pending' THEN 'cancelled' ELSE points_status END
    WHERE mode = 'delivery' AND status = 'awaiting_payment'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token));

  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET phone = p_phone WHERE id = p_user_id AND phone IS NULL;
  END IF;

  -- Points count the food after the coupon, never the delivery fee, times the tier multiplier, rounded down.
  INSERT INTO public.orders (
    user_id, guest_token, order_no, mode, pickup_when, lines, subtotal, discount, delivery_fee, fee_discount, total,
    points_earned, points_multiplier, points_status, coupon_id, request_id, status, payment_status,
    branch_id, customer_name, customer_phone, remarks,
    delivery_address, delivery_lat, delivery_lng, delivery_km, delivery_pref,
    prep_minutes, travel_minutes, eta_min_minutes, eta_max_minutes
  )
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    to_char(now() AT TIME ZONE 'Asia/Kuala_Lumpur', 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    'delivery', 'asap', p_lines, p_subtotal, p_subtotal - v_net, v_fee, v_fee_off, v_net + v_fee,
    CASE WHEN p_user_id IS NULL THEN 0 ELSE floor(v_net * v_mult)::integer END,
    v_mult,
    CASE WHEN p_user_id IS NULL OR v_net = 0 THEN 'awarded' ELSE 'pending' END,
    p_coupon_id, p_request_id, 'awaiting_payment', 'pending',
    v_branch.id, v_name, p_phone, v_remarks,
    jsonb_build_object('label', v_label, 'line', v_line, 'building', v_building, 'unit', v_unit,
                       'postcode', v_postcode, 'city', v_city, 'state', v_state),
    p_lat, p_lng, round(v_km::numeric, 2), p_pref,
    v_branch.prep_minutes, v_travel, v_eta, v_eta + v_set.eta_spread_minutes
  )
  RETURNING * INTO v_order;
  RETURN v_order;
END $function$;

-- Paying uses the coupon: it must still be unused, not withdrawn and not expired.
CREATE OR REPLACE FUNCTION public.pay_pickup_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_branch public.branches;
  v_collect timestamptz;
  v_date date;
  v_no integer;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'pickup'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.payment_status = 'paid' THEN RETURN 'already_paid'; END IF;
  IF v_order.status <> 'awaiting_payment' OR p_method IS NULL
     OR p_method NOT IN ('tng', 'duitnow', 'fpx', 'card') THEN
    RETURN 'not_payable';
  END IF;

  IF NOT COALESCE(p_succeed, false) THEN
    INSERT INTO public.order_payments (order_id, method, outcome, amount)
      VALUES (v_order.id, p_method, 'failed', v_order.total);
    RETURN 'payment_failed';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_order.branch_id AND active;
  IF NOT FOUND THEN RETURN 'branch_closed'; END IF;
  BEGIN
    v_collect := public.pickup_collect_time(v_branch, v_order.pickup_when, v_order.collect_at);
  EXCEPTION WHEN raise_exception THEN
    RETURN SQLERRM;
  END;

  IF v_order.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_at = now()
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL
        AND voided_at IS NULL AND (expires_at IS NULL OR expires_at > now());
    IF NOT FOUND THEN RETURN 'coupon_not_usable'; END IF;
  END IF;

  v_date := (v_collect AT TIME ZONE 'Asia/Kuala_Lumpur')::date;
  INSERT INTO public.pickup_counters (branch_id, pickup_date, last_no) VALUES (v_branch.id, v_date, 1)
    ON CONFLICT (branch_id, pickup_date) DO UPDATE SET last_no = public.pickup_counters.last_no + 1
    RETURNING last_no INTO v_no;

  UPDATE public.orders SET
      status = CASE WHEN pickup_when = 'scheduled' THEN 'scheduled' ELSE 'confirmed' END,
      payment_status = 'paid', payment_method = p_method, paid_at = now(),
      collect_at = v_collect, pickup_date = v_date,
      pickup_no = 'P' || lpad(v_no::text, GREATEST(3, length(v_no::text)), '0')
    WHERE id = v_order.id;
  INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
    VALUES (v_order.id, p_method, 'paid', v_order.total,
            'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)));
  RETURN 'paid';
END $function$;

CREATE OR REPLACE FUNCTION public.pay_delivery_order(p_order_id uuid, p_user_id uuid, p_guest_token uuid, p_method text, p_succeed boolean)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_order public.orders;
  v_branch public.branches;
  v_hash bigint;
BEGIN
  SELECT * INTO v_order FROM public.orders
    WHERE id = p_order_id AND mode = 'delivery'
      AND ((p_user_id IS NOT NULL AND user_id = p_user_id)
        OR (p_user_id IS NULL AND user_id IS NULL AND guest_token = p_guest_token))
    FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_order.payment_status = 'paid' THEN RETURN 'already_paid'; END IF;
  IF v_order.status <> 'awaiting_payment' OR p_method IS NULL
     OR p_method NOT IN ('tng', 'duitnow', 'fpx', 'card') THEN
    RETURN 'not_payable';
  END IF;

  IF NOT COALESCE(p_succeed, false) THEN
    INSERT INTO public.order_payments (order_id, method, outcome, amount)
      VALUES (v_order.id, p_method, 'failed', v_order.total);
    RETURN 'payment_failed';
  END IF;

  SELECT * INTO v_branch FROM public.branches WHERE id = v_order.branch_id;
  IF NOT FOUND OR NOT public.branch_open_for_asap(v_branch) THEN RETURN 'branch_closed'; END IF;

  IF v_order.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_at = now()
      WHERE id = v_order.coupon_id AND user_id = v_order.user_id AND used_at IS NULL
        AND voided_at IS NULL AND (expires_at IS NULL OR expires_at > now());
    IF NOT FOUND THEN RETURN 'coupon_not_usable'; END IF;
  END IF;

  v_hash := abs(hashtextextended(v_order.id::text, 0));
  UPDATE public.orders SET
      status = 'confirmed', payment_status = 'paid', payment_method = p_method, paid_at = now(),
      eta_from = now() + make_interval(mins => COALESCE(eta_min_minutes, 30)),
      eta_to = now() + make_interval(mins => COALESCE(eta_max_minutes, 40)),
      delivery_simulated = true,
      rider_name = (ARRAY['Amir', 'Mei Ling', 'Kumar', 'Farah', 'Jun Hao'])[1 + (v_hash % 5)::integer],
      rider_plate = (ARRAY['VDM', 'WXQ', 'BRT', 'VFK', 'WYC'])[1 + ((v_hash / 5) % 5)::integer]
                    || ' ' || lpad(((v_hash / 25) % 9000 + 1000)::text, 4, '0')
    WHERE id = v_order.id;
  INSERT INTO public.order_payments (order_id, method, outcome, amount, reference)
    VALUES (v_order.id, p_method, 'paid', v_order.total,
            'DEMO-' || upper(substr(md5(gen_random_uuid()::text), 1, 10)));
  RETURN 'paid';
END $function$;

-- ===== Points Mall =====
CREATE FUNCTION public.redeem_reward(p_user_id uuid, p_reward_code text, p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_r public.rewards_catalog;
  v_p public.profiles;
  v_red public.reward_redemptions;
  v_rank integer;
  v_count integer;
  v_left integer;
  v_take integer;
  v_lot record;
  v_coupon uuid;
  v_id uuid := gen_random_uuid();
  v_month_start timestamptz := date_trunc('month', now() AT TIME ZONE 'Asia/Kuala_Lumpur') AT TIME ZONE 'Asia/Kuala_Lumpur';
BEGIN
  IF p_user_id IS NULL OR p_request_id IS NULL THEN RETURN jsonb_build_object('status', 'failed'); END IF;
  -- The same request arriving twice waits here, then gets the first redemption back.
  PERFORM pg_advisory_xact_lock(hashtextextended('redeem:' || p_request_id::text, 0));
  SELECT * INTO v_red FROM public.reward_redemptions WHERE request_id = p_request_id;
  IF FOUND THEN
    IF v_red.user_id = p_user_id AND v_red.reward_code = p_reward_code THEN
      RETURN jsonb_build_object('status', 'already', 'coupon_id', v_red.coupon_id);
    END IF;
    RETURN jsonb_build_object('status', 'failed');
  END IF;

  -- Expired points leave first; this also holds the member's row until the end, so two redemptions queue.
  PERFORM public.evaluate_membership(p_user_id);
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'failed'); END IF;
  SELECT * INTO v_r FROM public.rewards_catalog WHERE code = p_reward_code AND active AND points_cost IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status', 'not_available'); END IF;
  SELECT rank INTO v_rank FROM public.membership_tiers WHERE code = v_p.tier_code;
  IF COALESCE(v_rank, 1) < v_r.min_tier_rank THEN RETURN jsonb_build_object('status', 'tier_required'); END IF;
  IF v_r.monthly_limit IS NOT NULL THEN
    SELECT count(*) INTO v_count FROM public.reward_redemptions
      WHERE user_id = p_user_id AND reward_code = v_r.code AND created_at >= v_month_start;
    IF v_count >= v_r.monthly_limit THEN RETURN jsonb_build_object('status', 'limit_reached'); END IF;
  END IF;
  IF v_p.points < v_r.points_cost THEN RETURN jsonb_build_object('status', 'insufficient_points'); END IF;

  -- The points that expire soonest are spent first.
  v_left := v_r.points_cost;
  FOR v_lot IN SELECT id, remaining FROM public.points_ledger
      WHERE user_id = p_user_id AND remaining > 0
      ORDER BY expires_at NULLS LAST, created_at, id FOR UPDATE LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(v_lot.remaining, v_left);
    UPDATE public.points_ledger SET remaining = remaining - v_take WHERE id = v_lot.id;
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0 THEN RAISE EXCEPTION 'insufficient_points'; END IF;

  v_coupon := public.issue_coupon(p_user_id, v_r.code, 'redeemed', NULL, now() + make_interval(days => v_r.valid_days));
  IF v_coupon IS NULL THEN RAISE EXCEPTION 'redeem_failed'; END IF;
  INSERT INTO public.reward_redemptions (id, user_id, reward_code, title_en, title_zh, points_cost, coupon_id, request_id)
    VALUES (v_id, p_user_id, v_r.code, v_r.title_en, v_r.title_zh, v_r.points_cost, v_coupon, p_request_id);
  INSERT INTO public.points_ledger (user_id, entry_type, points, redemption_id, reason)
    VALUES (p_user_id, 'redeem', -v_r.points_cost, v_id, 'reward');
  UPDATE public.profiles SET points = points - v_r.points_cost WHERE id = p_user_id;
  RETURN jsonb_build_object('status', 'redeemed', 'coupon_id', v_coupon);
END $$;

-- ===== Profile =====
CREATE FUNCTION public.update_member_profile(p_user_id uuid, p_display_name text, p_full_name text, p_phone text, p_avatar text, p_dob date)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_p public.profiles;
  v_name text := trim(COALESCE(p_display_name, ''));
  v_full text := nullif(trim(COALESCE(p_full_name, '')), '');
  v_phone text := nullif(trim(COALESCE(p_phone, '')), '');
BEGIN
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF length(v_name) NOT BETWEEN 1 AND 40 OR length(COALESCE(v_full, '')) > 80
     OR p_avatar IS NULL OR p_avatar !~ '^bear[1-8]$' THEN
    RETURN 'invalid';
  END IF;
  IF v_phone IS NOT NULL AND v_phone !~ '^\+601[0-9]{8,9}$' THEN RETURN 'phone_invalid'; END IF;
  IF p_dob IS NOT NULL AND v_p.date_of_birth IS NOT NULL AND p_dob <> v_p.date_of_birth THEN RETURN 'dob_locked'; END IF;
  IF p_dob IS NOT NULL AND v_p.date_of_birth IS NULL
     AND (p_dob < DATE '1900-01-01' OR p_dob > (now() AT TIME ZONE 'Asia/Kuala_Lumpur')::date) THEN
    RETURN 'dob_invalid';
  END IF;
  UPDATE public.profiles SET display_name = v_name, full_name = v_full, phone = v_phone, avatar_key = p_avatar,
      date_of_birth = COALESCE(date_of_birth, p_dob)
    WHERE id = p_user_id;
  -- A birthday saved in its own month brings this year's voucher straight away.
  PERFORM public.evaluate_membership(p_user_id);
  RETURN 'saved';
END $$;

CREATE FUNCTION public.ack_membership_events(p_user_id uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.membership_history SET seen_at = now() WHERE user_id = p_user_id AND seen_at IS NULL
$$;

-- Removes a member's personal details. Orders stay, without the contact details; rewards already given are not given again.
CREATE FUNCTION public.erase_member(p_user_id uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_p public.profiles;
BEGIN
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF EXISTS (SELECT 1 FROM public.orders WHERE user_id = p_user_id
             AND status NOT IN ('done', 'cancelled', 'delivery_failed') AND mode <> 'dinein')
     OR EXISTS (SELECT 1 FROM public.dining_sessions WHERE user_id = p_user_id AND payment_status = 'unpaid'
                AND EXISTS (SELECT 1 FROM public.orders o WHERE o.dining_session_id = public.dining_sessions.id
                            AND o.status <> 'cancelled')) THEN
    RETURN 'open_orders';
  END IF;
  DELETE FROM public.delivery_addresses WHERE user_id = p_user_id;
  UPDATE public.coupons SET voided_at = now() WHERE user_id = p_user_id AND used_at IS NULL AND voided_at IS NULL;
  IF v_p.points > 0 THEN
    INSERT INTO public.points_ledger (user_id, entry_type, points, reason) VALUES (p_user_id, 'adjustment', -v_p.points, 'erased');
  END IF;
  UPDATE public.points_ledger SET remaining = 0 WHERE user_id = p_user_id AND remaining > 0;
  UPDATE public.orders SET customer_name = NULL, customer_phone = NULL, remarks = NULL, delivery_address = NULL,
      delivery_lat = NULL, delivery_lng = NULL, review_comment = NULL
    WHERE user_id = p_user_id;
  UPDATE public.profiles SET display_name = NULL, full_name = NULL, email = NULL, phone = NULL, date_of_birth = NULL,
      avatar_key = 'bear1', points = 0, erased_at = now()
    WHERE id = p_user_id;
  RETURN 'erased';
END $$;

-- Everything the membership screens show, after bringing the member up to date.
CREATE FUNCTION public.membership_snapshot(p_user_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_p public.profiles;
  v_set public.membership_settings;
  v_event jsonb;
  v_soon integer;
  v_soon_at timestamptz;
BEGIN
  PERFORM public.evaluate_membership(p_user_id);
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO v_set FROM public.membership_settings;
  SELECT jsonb_build_object('event', h.event, 'from', h.from_tier, 'to', h.to_tier) INTO v_event
    FROM public.membership_history h WHERE h.user_id = p_user_id AND h.seen_at IS NULL
    ORDER BY h.created_at DESC, h.id LIMIT 1;
  SELECT COALESCE(sum(remaining), 0)::integer, min(expires_at) INTO v_soon, v_soon_at
    FROM public.points_ledger
    WHERE user_id = p_user_id AND remaining > 0 AND expires_at IS NOT NULL
      AND expires_at <= now() + make_interval(days => v_set.expiring_soon_days);
  RETURN jsonb_build_object(
    'member_code', v_p.member_code,
    'avatar', v_p.avatar_key,
    'full_name', v_p.full_name,
    'date_of_birth', v_p.date_of_birth,
    'member_since', CASE WHEN v_p.created_at > 'epoch' THEN v_p.created_at END,
    'tier', v_p.tier_code,
    'tier_started_at', v_p.tier_started_at,
    'tier_expires_at', v_p.tier_expires_at,
    'rolling_spend', public.member_qualifying_spend(p_user_id, now() - make_interval(months => v_set.qualifying_months), now()),
    'renewal_spend', CASE WHEN v_p.tier_expires_at IS NULL THEN 0 ELSE public.member_qualifying_spend(
        p_user_id, v_p.tier_expires_at - make_interval(months => v_set.qualifying_months), v_p.tier_expires_at) END,
    'pending_points', (SELECT COALESCE(sum(points_earned), 0)::integer FROM public.orders
        WHERE user_id = p_user_id AND points_status = 'pending'
          AND status NOT IN ('cancelled', 'delivery_failed', 'awaiting_payment')),
    'expiring_points', v_soon,
    'expiring_at', v_soon_at,
    'event', v_event);
END $$;

REVOKE EXECUTE ON FUNCTION
  public.member_qualifying_spend(uuid, timestamptz, timestamptz),
  public.membership_period_end(timestamptz, integer),
  public.grant_points(uuid, integer, text, text, uuid),
  public.issue_coupon(uuid, text, text, text, timestamptz),
  public.coupon_saving(public.coupons, text, integer, jsonb, integer),
  public.issue_member_rewards(uuid),
  public.evaluate_membership(uuid),
  public.orders_membership_after(),
  public.redeem_reward(uuid, text, uuid),
  public.update_member_profile(uuid, text, text, text, text, date),
  public.ack_membership_events(uuid),
  public.erase_member(uuid),
  public.membership_snapshot(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.member_qualifying_spend(uuid, timestamptz, timestamptz),
  public.membership_period_end(timestamptz, integer),
  public.grant_points(uuid, integer, text, text, uuid),
  public.issue_coupon(uuid, text, text, text, timestamptz),
  public.coupon_saving(public.coupons, text, integer, jsonb, integer),
  public.issue_member_rewards(uuid),
  public.evaluate_membership(uuid),
  public.redeem_reward(uuid, text, uuid),
  public.update_member_profile(uuid, text, text, text, text, date),
  public.ack_membership_events(uuid),
  public.erase_member(uuid),
  public.membership_snapshot(uuid)
  TO service_role;

-- Existing members: tier from the last 12 months of completed orders, and any voucher due now.
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT id FROM public.profiles LOOP
    PERFORM public.evaluate_membership(r.id);
  END LOOP;
END $$;