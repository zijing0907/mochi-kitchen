-- Imported from the exported project's drizzle migrations 0000-0002, adapted for Lovable Auth:
-- members are not rows in auth.users, so user ids are plain uuids and the sign-up trigger is the
-- server-only function public.ensure_member, called from the sign-in hook.

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY,
  display_name text,
  email text,
  points integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX profiles_email_idx ON public.profiles (lower(email));
GRANT SELECT ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own profile" ON public.profiles
  FOR SELECT TO authenticated USING (id = (select auth.uid()));

CREATE TABLE public.coupons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  amount_off integer NOT NULL,
  min_spend integer NOT NULL DEFAULT 0,
  used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX coupons_user_id_idx ON public.coupons (user_id, created_at);
GRANT SELECT ON public.coupons TO authenticated;
GRANT ALL ON public.coupons TO service_role;
ALTER TABLE public.coupons ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own coupons" ON public.coupons
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

CREATE TYPE public.app_role AS ENUM ('admin', 'staff');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role)
$$;
REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE POLICY "People read their own roles, admins read all" ON public.user_roles
  FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.has_role((select auth.uid()), 'admin')));

-- Guest orders have no member; they are found again by a private code kept in the guest's browser.
CREATE TABLE public.orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid,
  order_no text NOT NULL,
  mode text NOT NULL,
  pickup_when text NOT NULL,
  lines jsonb NOT NULL,
  subtotal integer NOT NULL,
  discount integer NOT NULL DEFAULT 0,
  total integer NOT NULL,
  points_earned integer NOT NULL DEFAULT 0,
  coupon_id uuid REFERENCES public.coupons(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  guest_token uuid,
  table_no text,
  status text NOT NULL DEFAULT 'preparing',
  CONSTRAINT orders_owner_check CHECK (user_id IS NOT NULL OR guest_token IS NOT NULL),
  CONSTRAINT orders_status_check CHECK (status IN ('preparing', 'ready', 'done'))
);
CREATE INDEX orders_user_id_idx ON public.orders (user_id, created_at DESC);
CREATE INDEX orders_coupon_id_idx ON public.orders (coupon_id);
CREATE INDEX orders_guest_token_idx ON public.orders (guest_token, created_at DESC);
CREATE INDEX orders_created_at_idx ON public.orders (created_at DESC);
GRANT SELECT ON public.orders TO authenticated;
GRANT ALL ON public.orders TO service_role;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Members read their own orders, staff read all" ON public.orders
  FOR SELECT TO authenticated
  USING (
    user_id = (select auth.uid())
    OR (select public.has_role((select auth.uid()), 'staff'))
    OR (select public.has_role((select auth.uid()), 'admin'))
  );

-- Places an order in one step. Members may use a coupon and earn 1 point per ¥1 paid; guests do neither.
-- Only the app's server may call it, after it has priced the cart itself.
CREATE FUNCTION public.place_order(
  p_user_id uuid, p_guest_token uuid, p_table_no text, p_mode text, p_pickup_when text,
  p_lines jsonb, p_subtotal integer, p_coupon_id uuid
) RETURNS public.orders
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  v_discount integer := 0;
  v_total integer;
  v_points integer;
  v_order public.orders;
BEGIN
  IF p_subtotal <= 0 THEN RAISE EXCEPTION 'empty_order'; END IF;
  IF p_user_id IS NULL AND p_guest_token IS NULL THEN RAISE EXCEPTION 'no_owner'; END IF;
  IF p_coupon_id IS NOT NULL THEN
    IF p_user_id IS NULL THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    SELECT amount_off INTO v_discount FROM public.coupons
      WHERE id = p_coupon_id AND user_id = p_user_id AND used_at IS NULL AND min_spend <= p_subtotal
      FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'coupon_not_usable'; END IF;
    UPDATE public.coupons SET used_at = now() WHERE id = p_coupon_id;
  END IF;
  v_total := GREATEST(p_subtotal - v_discount, 0);
  v_points := CASE WHEN p_user_id IS NULL THEN 0 ELSE v_total END;
  INSERT INTO public.orders (user_id, guest_token, table_no, order_no, mode, pickup_when, lines, subtotal, discount, total, points_earned, coupon_id)
  VALUES (
    p_user_id,
    CASE WHEN p_user_id IS NULL THEN p_guest_token END,
    p_table_no,
    to_char(now(), 'MMDD') || lpad(floor(random() * 10000)::int::text, 4, '0'),
    p_mode, p_pickup_when, p_lines, p_subtotal, p_subtotal - v_total, v_total, v_points, p_coupon_id
  )
  RETURNING * INTO v_order;
  IF p_user_id IS NOT NULL THEN
    UPDATE public.profiles SET points = points + v_total WHERE id = p_user_id;
    IF NOT FOUND THEN
      -- A member whose welcome step has not run yet: it will still add the welcome coupons later.
      INSERT INTO public.profiles (id, points, created_at) VALUES (p_user_id, v_total, 'epoch')
      ON CONFLICT (id) DO UPDATE SET points = public.profiles.points + EXCLUDED.points;
    END IF;
  END IF;
  RETURN v_order;
END $$;
REVOKE EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, jsonb, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.place_order(uuid, uuid, text, text, text, jsonb, integer, uuid) TO service_role;

CREATE TABLE public.role_invites (
  email text NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, role)
);
GRANT ALL ON public.role_invites TO service_role;
ALTER TABLE public.role_invites ENABLE ROW LEVEL SECURITY;

-- Runs on every sign-in, from the app's server only. New members get a profile and two welcome
-- coupons, plus any role an admin set aside for their email. Safe to run again.
CREATE FUNCTION public.ensure_member(p_user_id uuid, p_email text, p_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text := nullif(lower(trim(p_email)), '');
  v_name text := COALESCE(nullif(trim(p_name), ''), split_part(v_email, '@', 1));
  v_new boolean;
BEGIN
  INSERT INTO public.profiles (id, display_name, email) VALUES (p_user_id, v_name, v_email)
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, public.profiles.email),
    display_name = COALESCE(public.profiles.display_name, EXCLUDED.display_name),
    created_at = CASE WHEN public.profiles.created_at = 'epoch' THEN now() ELSE public.profiles.created_at END
  RETURNING (xmax = 0 OR created_at > now() - interval '1 second') INTO v_new;
  IF v_new AND NOT EXISTS (SELECT 1 FROM public.coupons WHERE user_id = p_user_id) THEN
    INSERT INTO public.coupons (user_id, amount_off, min_spend) VALUES (p_user_id, 5, 30), (p_user_id, 10, 60);
  END IF;
  IF v_email IS NOT NULL THEN
    INSERT INTO public.user_roles (user_id, role)
      SELECT p_user_id, i.role FROM public.role_invites i WHERE i.email = v_email
      ON CONFLICT (user_id, role) DO NOTHING;
    DELETE FROM public.role_invites WHERE email = v_email;
  END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.ensure_member(uuid, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ensure_member(uuid, text, text) TO service_role;

-- Team management, for the app's server only (it checks the caller is an admin first).
CREATE FUNCTION public.list_staff()
RETURNS TABLE (user_id uuid, email text, role public.app_role)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT r.user_id, COALESCE(p.email, '')::text, r.role
  FROM public.user_roles r LEFT JOIN public.profiles p ON p.id = r.user_id
  ORDER BY p.email, r.role
$$;
REVOKE EXECUTE ON FUNCTION public.list_staff() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.list_staff() TO service_role;

-- Gives the role now when the account exists (true), otherwise saves an invite for that email (false).
CREATE FUNCTION public.grant_role_by_email(p_email text, p_role public.app_role)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_user uuid; v_email text := lower(trim(p_email));
BEGIN
  SELECT id INTO v_user FROM public.profiles WHERE lower(email) = v_email ORDER BY created_at LIMIT 1;
  IF v_user IS NULL THEN
    INSERT INTO public.role_invites (email, role) VALUES (v_email, p_role) ON CONFLICT DO NOTHING;
    RETURN false;
  END IF;
  INSERT INTO public.user_roles (user_id, role) VALUES (v_user, p_role) ON CONFLICT (user_id, role) DO NOTHING;
  RETURN true;
END $$;
REVOKE EXECUTE ON FUNCTION public.grant_role_by_email(text, public.app_role) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.grant_role_by_email(text, public.app_role) TO service_role;