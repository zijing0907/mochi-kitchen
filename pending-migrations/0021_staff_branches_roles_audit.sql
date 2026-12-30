-- Staff work at branches, with one role at each. Admins run the whole café and stay in user_roles.
-- A 'staff' row there is from before this change: it still opens the staff pages, but shows nothing
-- until an admin gives that person a branch. Every rule is checked here, in the database, in the same
-- step as the change, and every change is written down in staff_audit.

-- ===== Who works where =====
CREATE TABLE public.staff_members (
  user_id uuid PRIMARY KEY,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.staff_members IS 'Everyone who is or was on the team. Kept apart from their customer profile, which is theirs to change.';
COMMENT ON COLUMN public.staff_members.version IS 'Goes up with every change to their access, so a page that shows an older state cannot overwrite a newer one.';

CREATE TABLE public.staff_assignments (
  user_id uuid NOT NULL REFERENCES public.staff_members(user_id) ON DELETE CASCADE,
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  role text NOT NULL CHECK (role IN ('cashier', 'kitchen', 'manager')),
  active boolean NOT NULL DEFAULT true,
  granted_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, branch_id)
);
CREATE INDEX staff_assignments_branch_id_idx ON public.staff_assignments (branch_id);

CREATE TABLE public.staff_audit (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  action text NOT NULL CHECK (action IN ('invited', 'invite_renewed', 'invite_cancelled', 'invite_accepted',
                                         'added', 'role_changed', 'activated', 'deactivated')),
  user_id uuid,
  email text,
  branch_id uuid REFERENCES public.branches(id),
  old_values jsonb,
  new_values jsonb
);
COMMENT ON COLUMN public.staff_audit.actor_id IS 'Who did it; empty when it followed from another change.';
COMMENT ON COLUMN public.staff_audit.email IS 'Only for an invitation, which has no account yet. Emptied when that account is deleted.';
COMMENT ON COLUMN public.staff_audit.branch_id IS 'Empty when it was about the whole café.';

ALTER TABLE public.staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_members, public.staff_assignments, public.staff_audit FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON public.staff_members, public.staff_assignments TO service_role;
-- The app's server can read the history, but never write or change it itself.
GRANT SELECT ON public.staff_audit TO service_role;

CREATE TRIGGER staff_members_owner_not_erased BEFORE INSERT ON public.staff_members
  FOR EACH ROW EXECUTE FUNCTION public.refuse_erased_owner();

-- An invitation is now for one branch, or as an admin for the whole café. One for each address and branch.
-- Where the same address was typed in two ways, the invitation that lasts longest stays.
DELETE FROM public.role_invites a USING public.role_invites b
  WHERE lower(btrim(a.email)) = lower(btrim(b.email)) AND a.role = b.role AND (a.expires_at, a.email) < (b.expires_at, b.email);
ALTER TABLE public.role_invites
  DROP CONSTRAINT role_invites_pkey,
  ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD COLUMN name text CHECK (char_length(btrim(name)) BETWEEN 1 AND 80),
  ADD COLUMN branch_id uuid REFERENCES public.branches(id),
  ADD COLUMN branch_role text CHECK (branch_role IN ('cashier', 'kitchen', 'manager')),
  ADD CONSTRAINT role_invites_branch_check
    CHECK ((branch_id IS NULL) = (branch_role IS NULL) AND (branch_id IS NULL OR role = 'staff'));
CREATE UNIQUE INDEX role_invites_address_key ON public.role_invites
  (lower(btrim(email)), role, COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- A table stands at one branch. Its code is what the QR link carries: one of a kind in the whole café, so
-- every printed link keeps working. Its number is what people see, so each branch can have an A01.
ALTER TABLE public.cafe_tables
  ADD COLUMN branch_id uuid REFERENCES public.branches(id),
  ADD COLUMN table_no text CONSTRAINT cafe_tables_table_no_check CHECK (table_no ~ '^[A-Z0-9-]{1,8}$');
UPDATE public.cafe_tables SET table_no = code;
UPDATE public.cafe_tables SET branch_id = (SELECT id FROM public.branches WHERE code = 'klcc')
  WHERE code IN ('A01', 'A02', 'A03', 'A04', 'A05', 'A06', 'A07', 'A08', 'A09', 'A10');
ALTER TABLE public.cafe_tables
  ALTER COLUMN table_no SET NOT NULL,
  ADD CONSTRAINT cafe_tables_branch_table_no_key UNIQUE (branch_id, table_no);
COMMENT ON COLUMN public.cafe_tables.code IS 'In the QR link, /menu?table=<code>. Finds the table and its bills; never change it.';
COMMENT ON COLUMN public.cafe_tables.table_no IS 'The number people see. Only for showing: another branch may use the same one.';
COMMENT ON COLUMN public.cafe_tables.branch_id IS 'Where this table stands. While it is empty, only admins see what is ordered there. Its orders go with it, so do not move a table that was used: switch it off and add a new one.';

-- As it was, and a round at a table keeps the number people saw there.
CREATE OR REPLACE FUNCTION public.orders_snapshot_before_insert() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF NEW.dining_session_id IS NOT NULL THEN
    SELECT t.table_no INTO NEW.table_no FROM public.dining_sessions s JOIN public.cafe_tables t ON t.id = s.table_id
      WHERE s.id = NEW.dining_session_id;
  END IF;
  IF NEW.branch_id IS NOT NULL AND NEW.branch_snapshot IS NULL THEN
    SELECT jsonb_build_object('name_en', b.name_en, 'name_zh', b.name_zh,
                              'address_en', b.address_en, 'address_zh', b.address_zh)
      INTO NEW.branch_snapshot FROM public.branches b WHERE b.id = NEW.branch_id;
  END IF;
  IF NEW.status = 'awaiting_payment' AND NEW.mode IN ('pickup', 'delivery') THEN
    NEW.payment_expires_at := COALESCE(NEW.created_at, now()) + make_interval(mins =>
      COALESCE((SELECT unpaid_online_expiry_minutes FROM public.cafe_settings LIMIT 1), 30));
  ELSE
    NEW.payment_expires_at := NULL;
  END IF;
  RETURN NEW;
END $$;

-- ===== What a role allows =====
-- The same list as ROLE_PERMISSIONS in src/lib/staff.ts; a test compares the two.
CREATE FUNCTION public.staff_role_can(p_role text, p_permission text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT COALESCE(p_permission = ANY (CASE p_role
    WHEN 'kitchen' THEN ARRAY['kitchen']
    WHEN 'cashier' THEN ARRAY['orders', 'payments', 'tables', 'support']
    WHEN 'manager' THEN ARRAY['orders', 'kitchen', 'payments', 'tables', 'support', 'refunds', 'reports', 'team']
    WHEN 'admin' THEN ARRAY['orders', 'kitchen', 'payments', 'tables', 'support', 'refunds', 'reports', 'team']
  END), false)
$$;

-- Whether this person may do this at this branch right now. Without a branch, only an admin may.
CREATE FUNCTION public.staff_can(p_user_id uuid, p_permission text, p_branch_id uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT (public.has_role(p_user_id, 'admin') AND public.staff_role_can('admin', p_permission))
    OR EXISTS (SELECT 1 FROM public.staff_assignments a
               WHERE a.user_id = p_user_id AND a.branch_id = p_branch_id AND a.active
                 AND public.staff_role_can(a.role, p_permission))
$$;

-- What the signed-in person may open. A browser may ask this, but only about itself.
CREATE FUNCTION public.my_staff_access() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT jsonb_build_object(
    'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = me.id),
    'admin', public.has_role(me.id, 'admin'),
    'staff', public.has_role(me.id, 'staff'),
    'places', COALESCE(
      (SELECT jsonb_agg(jsonb_build_object('branchId', a.branch_id, 'role', a.role) ORDER BY b.sort_order, b.id)
       FROM public.staff_assignments a JOIN public.branches b ON b.id = a.branch_id
       WHERE a.user_id = me.id AND a.active), '[]'::jsonb))
  FROM (SELECT auth.uid() AS id) me
$$;

-- Whether this person may give or take away this role at this branch. What allows it stays held until
-- the end of the step, so someone who is being removed cannot slip one more change in.
CREATE FUNCTION public.may_give_role(p_actor uuid, p_role text, p_branch_id uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_role IS NULL OR p_role NOT IN ('cashier', 'kitchen', 'manager', 'admin')
     OR (p_role = 'admin') <> (p_branch_id IS NULL) THEN
    RETURN false;
  END IF;
  PERFORM 1 FROM public.user_roles WHERE user_id = p_actor AND role = 'admin' FOR SHARE;
  IF FOUND THEN RETURN true; END IF;
  IF p_role NOT IN ('cashier', 'kitchen') THEN RETURN false; END IF;
  PERFORM 1 FROM public.staff_assignments
    WHERE user_id = p_actor AND branch_id = p_branch_id AND active AND public.staff_role_can(role, 'team')
    FOR SHARE;
  RETURN FOUND;
END $$;

-- ===== Changing who works where =====
CREATE FUNCTION public.note_staff_change(p_actor uuid, p_action text, p_user_id uuid, p_email text, p_branch_id uuid, p_old jsonb, p_new jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.staff_audit (actor_id, action, user_id, email, branch_id, old_values, new_values)
    VALUES (p_actor, p_action, p_user_id, p_email, p_branch_id, p_old, p_new)
$$;

-- Someone's place on the team. Without a name, their own is only where it starts.
CREATE FUNCTION public.join_team(p_user_id uuid, p_name text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.staff_members (user_id, name)
    VALUES (p_user_id, left(COALESCE(nullif(btrim(p_name), ''),
      (SELECT COALESCE(nullif(btrim(p.display_name), ''), nullif(split_part(COALESCE(p.email, u.email), '@', 1), ''))
       FROM auth.users u LEFT JOIN public.profiles p ON p.id = u.id WHERE u.id = p_user_id), 'Staff'), 80))
    ON CONFLICT (user_id) DO NOTHING
$$;

-- Puts someone to work: at one branch, or as an admin everywhere. Whoever calls this has checked that it is allowed.
CREATE FUNCTION public.place_staff(p_user_id uuid, p_name text, p_role text, p_branch_id uuid, p_by uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.join_team(p_user_id, p_name);
  -- Always the person first and then where they work, so two changes at once wait for each other.
  PERFORM 1 FROM public.staff_members WHERE user_id = p_user_id FOR UPDATE;
  IF p_role = 'admin' THEN
    INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (p_user_id, 'admin', p_by)
      ON CONFLICT (user_id, role) DO NOTHING;
    -- An admin is everywhere already. Left behind, these would come back unnoticed when they stop being one.
    DELETE FROM public.staff_assignments WHERE user_id = p_user_id;
    DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = 'staff';
  ELSE
    INSERT INTO public.staff_assignments AS a (user_id, branch_id, role, granted_by)
      VALUES (p_user_id, p_branch_id, p_role, p_by)
      ON CONFLICT (user_id, branch_id) DO UPDATE
        SET role = EXCLUDED.role, active = true, granted_by = EXCLUDED.granted_by, updated_at = now();
    DELETE FROM public.user_roles WHERE user_id = p_user_id;
  END IF;
END $$;

-- Invitations by someone who may no longer send them are cancelled.
CREATE FUNCTION public.drop_invites_of(p_inviter uuid, p_branch_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  WITH gone AS (
    DELETE FROM public.role_invites
      WHERE invited_by = p_inviter AND (p_branch_id IS NULL OR branch_id = p_branch_id) RETURNING *
  )
  INSERT INTO public.staff_audit (action, email, branch_id, old_values)
    SELECT 'invite_cancelled', lower(btrim(email)), branch_id, jsonb_build_object('role', COALESCE(branch_role, role::text)) FROM gone
$$;
CREATE OR REPLACE FUNCTION public.cancel_invites_of_former_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.drop_invites_of(OLD.user_id, NULL);
  RETURN NULL;
END $$;

-- After any change to someone's access: details that are open elsewhere are out of date, and their own
-- pages and the branch's are told to look again. The signal carries no data.
CREATE FUNCTION public.staff_access_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_row jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
  v_user uuid := (v_row ->> 'user_id')::uuid;
  v_branch uuid := (v_row ->> 'branch_id')::uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN PERFORM public.join_team(v_user); END IF;
  UPDATE public.staff_members SET version = version + 1, updated_at = now() WHERE user_id = v_user;
  IF v_branch IS NOT NULL AND TG_OP <> 'INSERT' AND NOT public.staff_can(v_user, 'team', v_branch) THEN
    PERFORM public.drop_invites_of(v_user, v_branch);
  END IF;
  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || v_user::text, true);
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders', true);
    IF v_branch IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders:' || v_branch::text, true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Pages also look again on a timer; a failed signal must never stop a change.
    RAISE WARNING 'staff_access_changed failed: %', SQLERRM;
  END;
  RETURN NULL;
END $$;
CREATE TRIGGER staff_assignments_changed AFTER INSERT OR UPDATE OR DELETE ON public.staff_assignments
  FOR EACH ROW EXECUTE FUNCTION public.staff_access_changed();
CREATE TRIGGER user_roles_changed AFTER INSERT OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.staff_access_changed();

-- Invites someone, or puts them to work at once when a member has proven that address. The answer is
-- 'invited', 'granted', or why not: 'forbidden', 'already' or 'inactive' at this branch, 'duplicate'
-- while an invitation is still open (unless p_again), and 'ask_admin' when a manager's invitation
-- would touch more than their one branch: only admins let someone work at several.
DROP FUNCTION public.invite_staff(uuid, text, public.app_role);
CREATE FUNCTION public.invite_staff(p_actor uuid, p_name text, p_email text, p_role text, p_branch_id uuid DEFAULT NULL, p_again boolean DEFAULT false)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_role public.app_role := CASE WHEN p_role = 'admin' THEN 'admin' ELSE 'staff' END;
  v_user uuid;
  v_active boolean;
  v_old public.role_invites;
  v_until timestamptz := now() + make_interval(days => COALESCE((SELECT staff_invite_days FROM public.cafe_settings LIMIT 1), 7));
BEGIN
  IF NOT public.may_give_role(p_actor, p_role, p_branch_id) THEN RETURN 'forbidden'; END IF;
  -- One at a time for each address, so two managers cannot both be the only one who invited them.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('invite_staff:' || v_email, 0));
  SELECT u.id INTO v_user FROM auth.users u JOIN public.profiles p ON p.id = u.id AND p.erased_at IS NULL
    WHERE u.email = v_email AND public.proven_email(u.id) = v_email
    ORDER BY u.created_at LIMIT 1;
  -- The profile first, then invitations: the same order as signing in and deleting an account.
  PERFORM 1 FROM public.profiles WHERE id = v_user FOR KEY SHARE;
  -- Old invitations hold an address nobody needs any more.
  DELETE FROM public.role_invites WHERE expires_at < now() - interval '30 days';

  SELECT a.active INTO v_active FROM public.staff_assignments a WHERE a.user_id = v_user AND a.branch_id = p_branch_id;
  IF FOUND THEN RETURN CASE WHEN v_active THEN 'already' ELSE 'inactive' END; END IF;
  IF NOT public.has_role(p_actor, 'admin') THEN
    IF public.has_role(v_user, 'admin')
       OR EXISTS (SELECT 1 FROM public.staff_assignments a
                  WHERE a.user_id = v_user AND a.active AND a.branch_id <> p_branch_id)
       OR EXISTS (SELECT 1 FROM public.role_invites i
                  WHERE lower(btrim(i.email)) = v_email AND i.expires_at > now()
                    AND (i.branch_id IS DISTINCT FROM p_branch_id OR i.branch_role = 'manager')) THEN
      RETURN 'ask_admin';
    END IF;
  -- Someone on the team becomes an admin in their own details, where the change is asked about once more.
  ELSIF public.has_role(v_user, 'admin')
     OR (p_role = 'admin' AND EXISTS (SELECT 1 FROM public.staff_assignments a WHERE a.user_id = v_user AND a.active)) THEN
    RETURN 'already';
  END IF;

  SELECT * INTO v_old FROM public.role_invites i
    WHERE lower(btrim(i.email)) = v_email AND i.role = v_role AND i.branch_id IS NOT DISTINCT FROM p_branch_id FOR UPDATE;
  IF v_old.expires_at > now() AND NOT p_again THEN RETURN 'duplicate'; END IF;
  DELETE FROM public.role_invites WHERE id = v_old.id;

  IF v_user IS NOT NULL THEN
    PERFORM public.place_staff(v_user, p_name, p_role, p_branch_id, p_actor);
    PERFORM public.note_staff_change(p_actor, 'added', v_user, NULL, p_branch_id, NULL, jsonb_build_object('role', p_role, 'active', true));
    RETURN 'granted';
  END IF;
  INSERT INTO public.role_invites (email, name, role, branch_id, branch_role, invited_by, expires_at)
    VALUES (v_email, btrim(p_name), v_role, p_branch_id, CASE WHEN p_role <> 'admin' THEN p_role END, p_actor, v_until);
  PERFORM public.note_staff_change(p_actor, CASE WHEN v_old.id IS NULL THEN 'invited' ELSE 'invite_renewed' END, NULL, v_email, p_branch_id,
    CASE WHEN v_old.id IS NOT NULL THEN jsonb_build_object('role', COALESCE(v_old.branch_role, v_old.role::text), 'expires_at', v_old.expires_at) END,
    jsonb_build_object('role', p_role, 'expires_at', v_until));
  RETURN 'invited';
END $$;

-- 'cancelled', 'forbidden', or 'not_found' when it was used or cancelled in the meantime.
DROP FUNCTION public.cancel_role_invite(uuid, text, public.app_role);
CREATE FUNCTION public.cancel_staff_invite(p_actor uuid, p_invite_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_invite public.role_invites;
BEGIN
  SELECT * INTO v_invite FROM public.role_invites WHERE id = p_invite_id;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF NOT public.may_give_role(p_actor, COALESCE(v_invite.branch_role, 'admin'), v_invite.branch_id) THEN RETURN 'forbidden'; END IF;
  DELETE FROM public.role_invites WHERE id = p_invite_id;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  PERFORM public.note_staff_change(p_actor, 'invite_cancelled', NULL, lower(btrim(v_invite.email)), v_invite.branch_id,
    jsonb_build_object('role', COALESCE(v_invite.branch_role, v_invite.role::text)), NULL);
  RETURN 'cancelled';
END $$;

-- Gives this person what waits for their proven address. Each invitation is used once.
CREATE OR REPLACE FUNCTION public.claim_role_invites(p_user_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_email text := public.proven_email(p_user_id);
  v_invites public.role_invites[];
  v_invite public.role_invites;
  v_works_here boolean;
BEGIN
  IF v_email IS NULL THEN RETURN 0; END IF;
  WITH used AS (
    DELETE FROM public.role_invites WHERE lower(btrim(email)) = v_email AND expires_at > now() RETURNING *
  )
  -- As an admin first: that covers every branch.
  SELECT array_agg(u ORDER BY u.role, u.created_at) INTO v_invites FROM used u;
  FOREACH v_invite IN ARRAY COALESCE(v_invites, '{}') LOOP
    SELECT EXISTS (SELECT 1 FROM public.staff_assignments a
                   WHERE a.user_id = p_user_id AND (v_invite.branch_id IS NULL OR a.branch_id = v_invite.branch_id)) INTO v_works_here;
    IF v_invite.role = 'admin' THEN
      PERFORM public.place_staff(p_user_id, v_invite.name, 'admin', NULL, v_invite.invited_by);
    ELSIF public.has_role(p_user_id, 'admin') OR v_works_here THEN
      -- What an admin or manager decided about them since then stays as it is.
      CONTINUE;
    ELSIF v_invite.branch_id IS NULL THEN
      INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (p_user_id, 'staff', v_invite.invited_by)
        ON CONFLICT (user_id, role) DO NOTHING;
    ELSE
      PERFORM public.place_staff(p_user_id, v_invite.name, v_invite.branch_role, v_invite.branch_id, v_invite.invited_by);
    END IF;
    PERFORM public.note_staff_change(p_user_id, 'invite_accepted', p_user_id, NULL, v_invite.branch_id, NULL,
      jsonb_build_object('role', COALESCE(v_invite.branch_role, v_invite.role::text), 'active', true));
  END LOOP;
  RETURN COALESCE(cardinality(v_invites), 0);
END $$;

-- Changes what someone on the team may do at one branch. Without a branch it is the whole café: as an
-- admin, or with p_active false nowhere any more. p_version is what the page showed. The answer is
-- 'saved', or why not: 'own', 'forbidden', 'not_found', 'changed' when somebody else was first, and
-- 'ask_admin' when a manager would let someone work at a second branch.
DROP FUNCTION public.remove_staff_role(uuid, uuid, public.app_role);
CREATE FUNCTION public.set_staff_access(p_actor uuid, p_user_id uuid, p_version integer, p_role text, p_active boolean, p_branch_id uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_version integer;
  v_was_admin boolean;
  v_old public.staff_assignments;
  v_before jsonb;
BEGIN
  IF p_actor = p_user_id THEN RETURN 'own'; END IF;
  -- One change at a time: two admins cannot remove each other in the same moment, so one always stays.
  PERFORM 1 FROM public.user_roles WHERE role = 'admin' ORDER BY id FOR UPDATE;
  IF NOT public.may_give_role(p_actor, p_role, p_branch_id) THEN RETURN 'forbidden'; END IF;
  PERFORM 1 FROM public.profiles WHERE id = p_user_id FOR KEY SHARE;
  SELECT version INTO v_version FROM public.staff_members WHERE user_id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;

  v_was_admin := public.has_role(p_user_id, 'admin');
  SELECT * INTO v_old FROM public.staff_assignments WHERE user_id = p_user_id AND branch_id = p_branch_id;
  IF NOT public.has_role(p_actor, 'admin') THEN
    -- A manager looks after the cashiers and kitchen staff who are at their branch already.
    IF v_was_admin OR v_old.role IS NULL OR NOT public.may_give_role(p_actor, v_old.role, p_branch_id) THEN
      RETURN 'forbidden';
    END IF;
    IF p_active AND NOT v_old.active AND EXISTS (SELECT 1 FROM public.staff_assignments
        WHERE user_id = p_user_id AND active AND branch_id <> p_branch_id) THEN
      RETURN 'ask_admin';
    END IF;
  END IF;
  IF v_version <> p_version THEN RETURN 'changed'; END IF;

  IF p_branch_id IS NULL THEN
    IF p_active AND v_was_admin THEN RETURN 'saved'; END IF;
    v_before := jsonb_build_object(
      'role', CASE WHEN v_was_admin THEN 'admin' WHEN public.has_role(p_user_id, 'staff') THEN 'staff' END,
      'branches', (SELECT COALESCE(jsonb_agg(jsonb_build_object('branch_id', a.branch_id, 'role', a.role)), '[]')
                   FROM public.staff_assignments a WHERE a.user_id = p_user_id AND a.active));
    IF p_active THEN
      PERFORM public.place_staff(p_user_id, NULL, 'admin', NULL, p_actor);
      PERFORM public.note_staff_change(p_actor, 'role_changed', p_user_id, NULL, NULL, v_before, '{"role": "admin", "active": true}');
      RETURN 'saved';
    END IF;
    IF v_before = '{"role": null, "branches": []}' THEN RETURN 'not_found'; END IF;
    DELETE FROM public.user_roles WHERE user_id = p_user_id;
    UPDATE public.staff_assignments SET active = false, updated_at = now() WHERE user_id = p_user_id AND active;
    PERFORM public.note_staff_change(p_actor, 'deactivated', p_user_id, NULL, NULL, v_before, '{"active": false}');
    RETURN 'saved';
  END IF;

  IF v_old.role IS NOT NULL THEN
    IF v_old.role = p_role AND v_old.active = p_active AND NOT v_was_admin THEN RETURN 'saved'; END IF;
    v_before := jsonb_build_object('role', v_old.role, 'active', v_old.active);
  ELSIF NOT p_active THEN
    RETURN 'not_found';
  END IF;
  IF v_was_admin THEN v_before := '{"role": "admin", "active": true}'; END IF;
  IF p_active THEN
    PERFORM public.place_staff(p_user_id, NULL, p_role, p_branch_id, p_actor);
  ELSE
    UPDATE public.staff_assignments SET role = p_role, active = false, updated_at = now()
      WHERE user_id = p_user_id AND branch_id = p_branch_id;
  END IF;
  PERFORM public.note_staff_change(p_actor,
    CASE WHEN v_before IS NULL THEN 'added'
         WHEN (v_before ->> 'active')::boolean = p_active THEN 'role_changed'
         WHEN p_active THEN 'activated' ELSE 'deactivated' END,
    p_user_id, NULL, p_branch_id, v_before, jsonb_build_object('role', p_role, 'active', p_active));
  RETURN 'saved';
END $$;

-- The team at a branch with its invitations, or null for anyone who may not see it. Without a branch:
-- everyone, for an admin. A manager is not told where else someone works.
DROP FUNCTION public.list_role_invites(uuid);
DROP FUNCTION public.list_staff();
CREATE FUNCTION public.staff_team(p_actor uuid, p_branch_id uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.staff_can(p_actor, 'team', p_branch_id) THEN jsonb_build_object(
    'members', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'userId', m.user_id, 'name', m.name, 'email', COALESCE(p.email, u.email, ''), 'version', m.version,
          'admin', public.has_role(m.user_id, 'admin'), 'staff', public.has_role(m.user_id, 'staff'),
          'places', COALESCE((
            SELECT jsonb_agg(jsonb_build_object('branchId', a.branch_id, 'role', a.role, 'active', a.active) ORDER BY b.sort_order, b.id)
            FROM public.staff_assignments a JOIN public.branches b ON b.id = a.branch_id
            WHERE a.user_id = m.user_id AND (a.branch_id = p_branch_id OR public.has_role(p_actor, 'admin'))), '[]'::jsonb)
        ) ORDER BY lower(m.name), m.user_id)
      FROM public.staff_members m
      LEFT JOIN public.profiles p ON p.id = m.user_id
      LEFT JOIN auth.users u ON u.id = m.user_id
      WHERE p_branch_id IS NULL
        OR EXISTS (SELECT 1 FROM public.staff_assignments a WHERE a.user_id = m.user_id AND a.branch_id = p_branch_id)
    ), '[]'::jsonb),
    'invites', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'email', i.email, 'branchId', i.branch_id,
          'role', COALESCE(i.branch_role, i.role::text), 'expiresAt', i.expires_at) ORDER BY i.expires_at DESC, i.email, i.id)
      FROM public.role_invites i WHERE p_branch_id IS NULL OR i.branch_id = p_branch_id
    ), '[]'::jsonb)) END
$$;

-- Deleting an account takes the person off the team. The history keeps what happened, without their address.
CREATE FUNCTION public.forget_staff_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.staff_members WHERE user_id = NEW.id;
  UPDATE public.staff_audit SET email = NULL WHERE email IN (lower(btrim(OLD.email)), public.proven_email(NEW.id));
  RETURN NULL;
END $$;
CREATE TRIGGER profiles_forget_staff AFTER UPDATE OF erased_at ON public.profiles
  FOR EACH ROW WHEN (OLD.erased_at IS NULL AND NEW.erased_at IS NOT NULL) EXECUTE FUNCTION public.forget_staff_member();

-- ===== Orders and enquiries, by branch =====
-- Where an order or enquiry belongs: its own branch, or the one its table stands in.
CREATE FUNCTION public.branch_of(p_branch_id uuid, p_dining_session_id uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(p_branch_id, (
    SELECT t.branch_id FROM public.dining_sessions s JOIN public.cafe_tables t ON t.id = s.table_id
    WHERE s.id = p_dining_session_id))
$$;

-- What a branch does not sell (branch_menu_overrides) goes into no order of that branch: one rule for
-- tables, pick-up, delivery and whatever comes later.
CREATE FUNCTION public.refuse_unsold_dishes() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(NEW.lines) AS l
    JOIN public.branch_menu_overrides o ON o.dish_id = l ->> 'dishId'
    WHERE o.branch_id = public.branch_of(NEW.branch_id, NEW.dining_session_id) AND NOT o.available
  ) THEN
    RAISE EXCEPTION 'item_unavailable';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_sold_at_branch BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.refuse_unsold_dishes();

-- A round at a table is 'preparing' from the start, which does not say whether anybody has noticed it.
-- Until somebody there starts on it, started_at is empty and the staff pages show it as new. The statuses
-- and their rules stay as they are. Every order from before this change counts as started.
ALTER TABLE public.orders ADD COLUMN started_at timestamptz DEFAULT now();
ALTER TABLE public.orders ALTER COLUMN started_at DROP DEFAULT;
COMMENT ON COLUMN public.orders.started_at IS 'When staff first took this order on. For orders from before the column: when it was added.';

-- The newest orders at a branch, for someone who works there with orders; without a branch every order,
-- for an admin. The kitchen gets what there is to prepare. Nothing for anyone else. A round at a table
-- comes with the branch its table is at, because its number alone does not say that.
CREATE FUNCTION public.staff_orders(p_actor uuid, p_branch_id uuid DEFAULT NULL, p_limit integer DEFAULT 60) RETURNS SETOF public.orders
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_desk boolean := public.staff_can(p_actor, 'orders', p_branch_id);
  v_kitchen boolean := public.staff_can(p_actor, 'kitchen', p_branch_id);
  v_order public.orders;
BEGIN
  FOR v_order IN
    SELECT o.* FROM public.orders o
    WHERE o.status <> 'awaiting_payment'
      AND (v_desk OR (v_kitchen AND o.status IN ('scheduled', 'confirmed', 'preparing', 'ready')))
      AND (p_branch_id IS NULL OR o.branch_id = p_branch_id
        OR (o.branch_id IS NULL AND o.dining_session_id IN (
              SELECT s.id FROM public.dining_sessions s JOIN public.cafe_tables t ON t.id = s.table_id
              WHERE t.branch_id = p_branch_id)))
    ORDER BY o.created_at DESC, o.id LIMIT LEAST(GREATEST(p_limit, 1), 200)
  LOOP
    v_order.branch_id := public.branch_of(v_order.branch_id, v_order.dining_session_id);
    RETURN NEXT v_order;
  END LOOP;
END $$;

-- Moves an order along: 'moved', 'forbidden' or 'not_found'. The kitchen prepares; handing an order
-- over is for those who manage orders. orders_status_rules still decides which steps there are. A round
-- at a table is 'preparing' already: starting on it only notes when, and a second tap changes nothing.
CREATE FUNCTION public.staff_move_order(p_actor uuid, p_order_id uuid, p_status text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_branch uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF p_status NOT IN ('preparing', 'ready', 'done')
     OR NOT (public.staff_can(p_actor, 'orders', v_branch)
             OR (p_status <> 'done' AND public.staff_can(p_actor, 'kitchen', v_branch))) THEN
    RETURN 'forbidden';
  END IF;
  UPDATE public.orders SET status = p_status, started_at = COALESCE(started_at, now()) WHERE id = p_order_id;
  RETURN 'moved';
END $$;

-- Staff no longer read the orders table themselves: the server above gives them their branch's orders,
-- and the kitchen's without money or contact details.
DROP POLICY "Members read their own orders, staff read all" ON public.orders;
CREATE POLICY "Members read their own orders" ON public.orders
  FOR SELECT TO authenticated USING (user_id = (select auth.uid()));

-- Live updates: 'staff-orders' is every order, for admins; 'staff-orders:<branch id>' one branch's.
-- They also ring when somebody starts on a round at a table, so it stops being new on every device there.
CREATE OR REPLACE TRIGGER orders_ring_on_status AFTER UPDATE OF status, started_at ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.started_at IS DISTINCT FROM NEW.started_at)
  EXECUTE FUNCTION public.ring_order_listeners();
CREATE OR REPLACE FUNCTION public.ring_order_listeners()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_branch uuid;
BEGIN
  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders', true);
    v_branch := public.branch_of(NEW.branch_id, NEW.dining_session_id);
    IF v_branch IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders:' || v_branch::text, true);
    END IF;
    IF NEW.user_id IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'member-orders:' || NEW.user_id::text, true);
    ELSIF NEW.guest_token IS NOT NULL THEN
      PERFORM realtime.send('{}'::jsonb, 'orders_changed', public.guest_orders_topic(NEW.guest_token), true);
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- A failed signal must never stop an order; listeners fall back to checking on a timer.
    RAISE WARNING 'ring_order_listeners failed: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

CREATE FUNCTION public.may_hear_staff(p_topic text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT p_topic LIKE 'staff-orders%' AND (public.has_role(auth.uid(), 'admin') OR EXISTS (
    SELECT 1 FROM public.staff_assignments a
    WHERE a.user_id = auth.uid() AND a.active AND p_topic = 'staff-orders:' || a.branch_id::text))
$$;
DROP POLICY "Members hear their own orders, staff hear all" ON realtime.messages;
CREATE POLICY "Members hear their own orders, staff their branches" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (
      (select realtime.topic()) = 'member-orders:' || (select auth.uid())::text
      OR (select public.may_hear_staff(realtime.topic()))
    )
  );

-- The single entry point for a team member's reply or status change (no screen uses it yet). As before,
-- except that it is for those who help customers at the enquiry's own branch.
CREATE OR REPLACE FUNCTION public.support_staff_update(p_ticket uuid,p_staff uuid,p_body text DEFAULT NULL,p_status text DEFAULT NULL,p_request_id uuid DEFAULT gen_random_uuid()) RETURNS text LANGUAGE plpgsql SET search_path='' AS $$
DECLARE t public.support_tickets; v_msg uuid; v_event uuid; v_body text:=nullif(btrim(coalesce(p_body,'')),''); v_to text; v_name text;
BEGIN
 IF p_status IS NOT NULL AND p_status NOT IN ('in_review','awaiting_customer','resolved','closed') THEN RAISE EXCEPTION 'Invalid status'; END IF;
 SELECT * INTO t FROM public.support_tickets WHERE id=p_ticket FOR UPDATE;
 IF p_staff IS NULL OR NOT public.staff_can(p_staff,'support',public.branch_of(t.branch_id,t.dining_session_id)) THEN RAISE EXCEPTION 'Staff only'; END IF;
 IF t.id IS NULL THEN RETURN 'not_found'; END IF;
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

-- ===== Everyone who already has a role =====
DO $$ BEGIN PERFORM public.join_team(r.user_id) FROM (SELECT DISTINCT user_id FROM public.user_roles) r; END $$;

REVOKE EXECUTE ON FUNCTION
  public.staff_role_can(text, text), public.staff_can(uuid, text, uuid), public.my_staff_access(),
  public.may_give_role(uuid, text, uuid), public.note_staff_change(uuid, text, uuid, text, uuid, jsonb, jsonb),
  public.join_team(uuid, text), public.place_staff(uuid, text, text, uuid, uuid), public.drop_invites_of(uuid, uuid),
  public.staff_access_changed(), public.invite_staff(uuid, text, text, text, uuid, boolean),
  public.cancel_staff_invite(uuid, uuid), public.set_staff_access(uuid, uuid, integer, text, boolean, uuid),
  public.staff_team(uuid, uuid), public.forget_staff_member(), public.branch_of(uuid, uuid), public.refuse_unsold_dishes(),
  public.staff_orders(uuid, uuid, integer), public.staff_move_order(uuid, uuid, text), public.may_hear_staff(text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.staff_role_can(text, text), public.staff_can(uuid, text, uuid), public.place_staff(uuid, text, text, uuid, uuid),
  public.invite_staff(uuid, text, text, text, uuid, boolean), public.cancel_staff_invite(uuid, uuid),
  public.set_staff_access(uuid, uuid, integer, text, boolean, uuid), public.staff_team(uuid, uuid),
  public.branch_of(uuid, uuid), public.staff_orders(uuid, uuid, integer), public.staff_move_order(uuid, uuid, text)
  TO service_role;
GRANT EXECUTE ON FUNCTION public.my_staff_access(), public.may_hear_staff(text) TO authenticated, service_role;
