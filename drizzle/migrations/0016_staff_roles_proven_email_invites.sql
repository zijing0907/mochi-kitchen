-- Staff and admin roles: only for someone who proved the address is theirs, only while the
-- invitation lasts, and only when an admin asks for it. All of it is checked here, in the database.

ALTER TABLE public.cafe_settings
  ADD COLUMN staff_invite_days integer NOT NULL DEFAULT 7 CHECK (staff_invite_days BETWEEN 1 AND 30);
COMMENT ON COLUMN public.cafe_settings.staff_invite_days IS 'How many days a staff invitation can be used.';

-- Invitations that are already waiting last a week from now.
ALTER TABLE public.role_invites
  ADD COLUMN expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  ADD COLUMN invited_by uuid;
COMMENT ON COLUMN public.role_invites.invited_by IS 'The admin who invited them; empty when the owner added the row by hand.';
-- Row security already hides these addresses; browsers have no business with this table at all.
REVOKE ALL ON public.role_invites FROM PUBLIC, anon, authenticated;
ALTER TABLE public.user_roles ADD COLUMN granted_by uuid;
COMMENT ON COLUMN public.user_roles.granted_by IS 'The admin who gave the role; empty when it was given by hand.';

-- The address this person proved is theirs, or null. The sign-in service marks an address as
-- confirmed when "Confirm email" is switched off too, and members can edit their own details, so
-- neither is proof. Only the sign-in service writes identity_data, after the emailed link was
-- opened or Google vouched for the address.
CREATE FUNCTION public.proven_email(p_user_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT pg_catalog.lower(u.email)
  FROM auth.users u
  WHERE u.id = p_user_id AND u.email_confirmed_at IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM auth.identities i
      WHERE i.user_id = u.id
        AND i.identity_data ->> 'email_verified' = 'true'
        AND pg_catalog.lower(i.identity_data ->> 'email') = pg_catalog.lower(u.email)
    )
$$;

-- Gives this person the roles waiting for their proven address. Each invitation is used once.
CREATE FUNCTION public.claim_role_invites(p_user_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_email text := public.proven_email(p_user_id);
  v_count integer;
BEGIN
  IF v_email IS NULL THEN RETURN 0; END IF;
  WITH used AS (
    DELETE FROM public.role_invites
      WHERE lower(btrim(email)) = v_email AND expires_at > now()
      RETURNING role, invited_by
  )
  INSERT INTO public.user_roles (user_id, role, granted_by)
    SELECT p_user_id, role, invited_by FROM used
    ON CONFLICT (user_id, role) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- An admin gives someone a role: at once when a member has proven that address ('granted', or
-- 'already'), otherwise as an invitation ('invited'). Inviting again starts the days over.
CREATE FUNCTION public.invite_staff(p_actor uuid, p_email text, p_role public.app_role) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_email text := lower(btrim(p_email));
  v_user uuid;
BEGIN
  -- Held until the end, so an admin who is being removed cannot slip one more invitation in.
  PERFORM 1 FROM public.user_roles WHERE user_id = p_actor AND role = 'admin' FOR SHARE;
  IF NOT FOUND THEN RETURN 'forbidden'; END IF;
  SELECT u.id INTO v_user FROM auth.users u JOIN public.profiles p ON p.id = u.id AND p.erased_at IS NULL
    WHERE u.email = v_email AND public.proven_email(u.id) = v_email
    ORDER BY u.created_at LIMIT 1;
  -- The profile first, then invitations: the same order as signing in and deleting an account.
  PERFORM 1 FROM public.profiles WHERE id = v_user FOR KEY SHARE;
  -- Old invitations hold an address nobody needs any more.
  DELETE FROM public.role_invites WHERE expires_at < now() - interval '30 days';
  IF v_user IS NOT NULL THEN
    DELETE FROM public.role_invites WHERE lower(btrim(email)) = v_email AND role = p_role;
    INSERT INTO public.user_roles (user_id, role, granted_by) VALUES (v_user, p_role, p_actor)
      ON CONFLICT (user_id, role) DO NOTHING;
    RETURN CASE WHEN FOUND THEN 'granted' ELSE 'already' END;
  END IF;

  INSERT INTO public.role_invites (email, role, invited_by, expires_at)
    VALUES (v_email, p_role, p_actor,
            now() + make_interval(days => COALESCE((SELECT staff_invite_days FROM public.cafe_settings LIMIT 1), 7)))
    ON CONFLICT (email, role) DO UPDATE
      SET invited_by = EXCLUDED.invited_by, expires_at = EXCLUDED.expires_at, created_at = now();
  RETURN 'invited';
END $$;

CREATE FUNCTION public.cancel_role_invite(p_actor uuid, p_email text, p_role public.app_role) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT public.has_role(p_actor, 'admin') THEN RETURN 'forbidden'; END IF;
  DELETE FROM public.role_invites WHERE lower(btrim(email)) = lower(btrim(p_email)) AND role = p_role;
  RETURN CASE WHEN FOUND THEN 'cancelled' ELSE 'not_found' END;
END $$;

-- An admin takes a role away, but never their own admin role, so the café always keeps an admin.
CREATE FUNCTION public.remove_staff_role(p_actor uuid, p_user_id uuid, p_role public.app_role) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  -- One removal at a time: two admins cannot remove each other in the same moment.
  PERFORM 1 FROM public.user_roles WHERE role = 'admin' ORDER BY id FOR UPDATE;
  IF NOT public.has_role(p_actor, 'admin') THEN RETURN 'forbidden'; END IF;
  IF p_actor = p_user_id AND p_role = 'admin' THEN RETURN 'own_admin'; END IF;
  DELETE FROM public.user_roles WHERE user_id = p_user_id AND role = p_role;
  RETURN CASE WHEN FOUND THEN 'removed' ELSE 'not_found' END;
END $$;

-- Whoever stops being an admin also stops inviting: what they sent and nobody used yet is cancelled.
CREATE FUNCTION public.cancel_invites_of_former_admin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  DELETE FROM public.role_invites WHERE invited_by = OLD.user_id;
  RETURN NULL;
END $$;
CREATE TRIGGER user_roles_former_admin AFTER DELETE ON public.user_roles
  FOR EACH ROW WHEN (OLD.role = 'admin') EXECUTE FUNCTION public.cancel_invites_of_former_admin();

-- The invitations an admin sees; nobody else gets a list at all.
CREATE FUNCTION public.list_role_invites(p_actor uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.has_role(p_actor, 'admin') THEN COALESCE(
    (SELECT jsonb_agg(jsonb_build_object('email', i.email, 'role', i.role, 'expires_at', i.expires_at)
                      ORDER BY i.expires_at DESC, i.email, i.role)
     FROM public.role_invites i), '[]'::jsonb) END
$$;

-- It trusted the address in a profile, which nobody had to prove, and let anyone with server access act.
DROP FUNCTION public.grant_role_by_email(text, public.app_role);

REVOKE EXECUTE ON FUNCTION
  public.proven_email(uuid), public.claim_role_invites(uuid),
  public.invite_staff(uuid, text, public.app_role), public.cancel_role_invite(uuid, text, public.app_role),
  public.remove_staff_role(uuid, uuid, public.app_role), public.cancel_invites_of_former_admin(),
  public.list_role_invites(uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.proven_email(uuid), public.claim_role_invites(uuid),
  public.invite_staff(uuid, text, public.app_role), public.cancel_role_invite(uuid, text, public.app_role),
  public.remove_staff_role(uuid, uuid, public.app_role), public.list_role_invites(uuid)
  TO service_role;
