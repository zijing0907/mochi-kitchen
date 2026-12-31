-- Café-owned tablets that a branch's team shares. A manager or admin approves a tablet for one branch
-- (staff_devices). The team then opens it with their own 6-digit PIN (staff_pins), one person at a time
-- (staff_device_sessions). The tablet holds one secret, which is only known here as a scramble, and never
-- anybody's own sign-in: a PIN opens the staff pages of that branch and nothing else, least of all the
-- person's account. Every rule is checked here, again for every request.

ALTER TABLE public.cafe_settings
  ADD COLUMN device_lock_minutes integer NOT NULL DEFAULT 5 CHECK (device_lock_minutes BETWEEN 1 AND 60),
  ADD COLUMN device_unused_days integer NOT NULL DEFAULT 30 CHECK (device_unused_days BETWEEN 1 AND 365);
COMMENT ON COLUMN public.cafe_settings.device_lock_minutes IS 'How long a shared tablet stays open while nobody touches it. Kitchen displays do not lock by themselves.';
COMMENT ON COLUMN public.cafe_settings.device_unused_days IS 'A shared tablet that was not used for this long must be approved again.';

-- ===== The tablets =====
CREATE TABLE public.staff_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id uuid NOT NULL REFERENCES public.branches(id),
  number integer NOT NULL,
  name text NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 40),
  kind text NOT NULL CHECK (kind IN ('counter', 'kitchen', 'tablet')),
  model text NOT NULL CHECK (model IN ('ipad', 'android', 'computer', 'phone', 'other')),
  secret_hash text NOT NULL UNIQUE CHECK (secret_hash ~ '^[0-9a-f]{64}$'),
  live_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL UNIQUE,
  authorised_by uuid NOT NULL,
  authorised_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_seen_at timestamptz,
  wrong_pins integer NOT NULL DEFAULT 0,
  paused_at timestamptz,
  password_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid,
  UNIQUE (branch_id, number)
);
CREATE UNIQUE INDEX staff_devices_name_key ON public.staff_devices (branch_id, lower(name)) WHERE revoked_at IS NULL;
COMMENT ON COLUMN public.staff_devices.number IS 'The how-manieth tablet of its branch: KLC-002.';
COMMENT ON COLUMN public.staff_devices.secret_hash IS 'SHA-256 of the secret in the tablet''s cookie. Approving a tablet again gives it a new one.';
COMMENT ON COLUMN public.staff_devices.live_key IS 'Names the topic where this tablet hears that something changed. It opens nothing.';
COMMENT ON COLUMN public.staff_devices.paused_at IS 'After too many wrong PINs, until somebody from the branch signs in with their password.';
COMMENT ON COLUMN public.staff_devices.password_at IS 'The last time somebody did.';
COMMENT ON COLUMN public.staff_devices.revoked_by IS 'Empty when nobody took the tablet back: it was not used for too long.';

-- Who is at a tablet. At most one of them is open there.
CREATE TABLE public.staff_device_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  device_id uuid NOT NULL REFERENCES public.staff_devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.staff_members(user_id) ON DELETE CASCADE,
  started_at timestamptz NOT NULL DEFAULT now(),
  active_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz
);
CREATE UNIQUE INDEX staff_device_sessions_open_key ON public.staff_device_sessions (device_id) WHERE ended_at IS NULL;
CREATE INDEX staff_device_sessions_device_id_idx ON public.staff_device_sessions (device_id, started_at DESC);
CREATE INDEX staff_device_sessions_user_id_idx ON public.staff_device_sessions (user_id) WHERE ended_at IS NULL;

-- ===== The PINs =====
-- A PIN says who somebody is, so no two people have the same one, wherever they work. The app's server
-- scrambles it with its own secret first (pinCode), so neither the PIN nor that secret is ever here, and
-- what arrives is hashed slowly with this café's salt. The same salt for everyone is what lets the index
-- below find a PIN and refuse it a second time.
CREATE TABLE public.staff_pins (
  user_id uuid PRIMARY KEY REFERENCES public.staff_members(user_id) ON DELETE CASCADE,
  pin_hash text NOT NULL UNIQUE,
  set_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.staff_pin_salt (id boolean PRIMARY KEY DEFAULT true CHECK (id), salt text NOT NULL);
INSERT INTO public.staff_pin_salt (salt) VALUES (extensions.gen_salt('bf', 10));

-- Somebody who has just proven with their password who they are, and may now choose a PIN at that tablet.
CREATE TABLE public.staff_pin_tickets (
  device_id uuid PRIMARY KEY REFERENCES public.staff_devices(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.staff_members(user_id) ON DELETE CASCADE,
  code uuid NOT NULL DEFAULT gen_random_uuid(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '10 minutes'
);

ALTER TABLE public.staff_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_device_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pin_salt ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_pin_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_devices, public.staff_device_sessions, public.staff_pins, public.staff_pin_salt, public.staff_pin_tickets
  FROM PUBLIC, anon, authenticated, service_role;
GRANT ALL ON public.staff_devices, public.staff_device_sessions, public.staff_pin_tickets TO service_role;
-- PINs are only for the functions below: not even the app's server can read what is kept of them.

-- The team's history also holds what happens at a tablet. Never a PIN, not even a wrong one.
ALTER TABLE public.staff_audit
  DROP CONSTRAINT staff_audit_action_check,
  ADD CONSTRAINT staff_audit_action_check CHECK (action IN (
    'invited', 'invite_renewed', 'invite_cancelled', 'invite_accepted', 'added', 'role_changed', 'activated', 'deactivated',
    'device_authorised', 'device_renamed', 'device_revoked', 'device_offline', 'device_online',
    'pin_created', 'pin_reset', 'pin_refused', 'pin_wrong', 'pin_paused',
    'signed_in', 'staff_switched', 'screen_locked', 'auto_locked', 'access_ended')),
  ADD COLUMN device_id uuid REFERENCES public.staff_devices(id);
CREATE INDEX staff_audit_device_id_idx ON public.staff_audit (device_id, at DESC, id DESC) WHERE device_id IS NOT NULL;
CREATE INDEX staff_audit_pin_refused_idx ON public.staff_audit (user_id, at) WHERE action = 'pin_refused';

CREATE FUNCTION public.note_device(p_device public.staff_devices, p_action text, p_actor uuid DEFAULT NULL, p_user_id uuid DEFAULT NULL,
  p_old jsonb DEFAULT NULL, p_new jsonb DEFAULT NULL, p_at timestamptz DEFAULT now())
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.staff_audit (at, actor_id, action, user_id, branch_id, device_id, old_values, new_values)
    VALUES (p_at, p_actor, p_action, p_user_id, p_device.branch_id, p_device.id, p_old, p_new)
$$;

-- ===== Live updates =====
-- A tablet has no sign-in, so like a guest it listens on a topic only it knows the name of. The signal
-- carries no data. A tablet that was taken back hears that, and nothing after it.
CREATE FUNCTION public.ring_device(p_live_key uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-device:' || p_live_key::text, true);
EXCEPTION WHEN OTHERS THEN
  -- Tablets also look again on a timer; a failed signal must never stop a change.
  RAISE WARNING 'ring_device failed: %', SQLERRM;
END $$;
CREATE FUNCTION public.ring_devices_at(p_branch_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  SELECT public.ring_device(d.live_key) FROM public.staff_devices d
    WHERE d.branch_id = p_branch_id AND d.revoked_at IS NULL AND d.expires_at > now()
$$;
CREATE POLICY "Shared tablets hear the topic named after their own code" ON realtime.messages
  FOR SELECT TO anon, authenticated
  USING (realtime.messages.extension = 'broadcast' AND (select realtime.topic()) ~ '^staff-device:[0-9a-f-]{36}$');

-- Whatever rings for a branch's orders rings on its tablets too.
CREATE FUNCTION public.ring_devices_for_order() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ring_devices_at(public.branch_of(NEW.branch_id, NEW.dining_session_id));
  RETURN NULL;
END $$;
CREATE TRIGGER orders_ring_devices_on_insert AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.ring_devices_for_order();
CREATE TRIGGER orders_ring_devices_on_status AFTER UPDATE OF status, started_at ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status OR OLD.started_at IS DISTINCT FROM NEW.started_at)
  EXECUTE FUNCTION public.ring_devices_for_order();

-- For the pages that show a branch's tablets.
CREATE FUNCTION public.ring_device_pages(p_branch_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM public.ring_devices_at(p_branch_id);
  PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders', true);
  PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders:' || p_branch_id::text, true);
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'ring_device_pages failed: %', SQLERRM;
END $$;

-- ===== Who may do what, at a tablet too =====
-- What someone is at a branch right now; null when they do not work there.
CREATE FUNCTION public.staff_role_at(p_user_id uuid, p_branch_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.has_role(p_user_id, 'admin') THEN 'admin' ELSE
    (SELECT a.role FROM public.staff_assignments a WHERE a.user_id = p_user_id AND a.branch_id = p_branch_id AND a.active) END
$$;

-- Whether a tablet locks by itself, and after how many minutes.
CREATE FUNCTION public.device_lock_minutes(p_kind text) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_kind <> 'kitchen' THEN COALESCE((SELECT device_lock_minutes FROM public.cafe_settings LIMIT 1), 5) END
$$;

-- Who is at a tablet now, and as what. Nobody once it is locked, taken back or was left alone too long, or
-- once that person does not work there any more. The page locks itself on time; the two minutes on top are
-- for a page that could not. A kitchen display never locks by itself, so it only ever shows the kitchen's view.
CREATE FUNCTION public.open_desk(p_desk uuid) RETURNS TABLE (device_id uuid, branch_id uuid, user_id uuid, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT d.id, d.branch_id, s.user_id, CASE WHEN d.kind = 'kitchen' THEN 'kitchen' ELSE r.role END
  FROM public.staff_device_sessions s
  JOIN public.staff_devices d ON d.id = s.device_id
  CROSS JOIN LATERAL (SELECT public.staff_role_at(s.user_id, d.branch_id) AS role, public.device_lock_minutes(d.kind) AS minutes) r
  WHERE s.id = p_desk AND s.ended_at IS NULL AND d.revoked_at IS NULL AND d.expires_at > now() AND r.role IS NOT NULL
    AND (r.minutes IS NULL OR s.active_at > now() - make_interval(mins => r.minutes + 2))
$$;

-- Like staff_can, for whoever may be at a shared tablet (p_desk): there it is only that tablet's branch, never the whole café.
CREATE FUNCTION public.staff_may(p_user_id uuid, p_permission text, p_branch_id uuid DEFAULT NULL, p_desk uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN p_desk IS NULL THEN public.staff_can(p_user_id, p_permission, p_branch_id)
    ELSE EXISTS (SELECT 1 FROM public.open_desk(p_desk) o
                 WHERE o.user_id = p_user_id AND o.branch_id = p_branch_id AND public.staff_role_can(o.role, p_permission)) END
$$;

-- Whether somebody at a shared tablet may change this person's place on the team, or give a new one this
-- role. There everybody does it as a manager does: at that branch, and only for its cashiers and kitchen staff.
CREATE FUNCTION public.desk_may_place(p_actor uuid, p_desk uuid, p_branch_id uuid, p_role text, p_user_id uuid DEFAULT NULL) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE(p_role IN ('cashier', 'kitchen'), false) AND public.staff_may(p_actor, 'team', p_branch_id, p_desk)
    AND (p_user_id IS NULL OR (NOT public.has_role(p_user_id, 'admin') AND EXISTS (SELECT 1 FROM public.staff_assignments a
      WHERE a.user_id = p_user_id AND a.branch_id = p_branch_id AND a.role IN ('cashier', 'kitchen'))))
$$;

-- As it was, and at a shared tablet only what may be done there.
DROP FUNCTION public.staff_move_order(uuid, uuid, text);
CREATE FUNCTION public.staff_move_order(p_actor uuid, p_order_id uuid, p_status text, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_order public.orders;
  v_branch uuid;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  v_branch := public.branch_of(v_order.branch_id, v_order.dining_session_id);
  IF p_status NOT IN ('preparing', 'ready', 'done')
     OR NOT (public.staff_may(p_actor, 'orders', v_branch, p_desk)
             OR (p_status <> 'done' AND public.staff_may(p_actor, 'kitchen', v_branch, p_desk))) THEN
    RETURN 'forbidden';
  END IF;
  UPDATE public.orders SET status = p_status, started_at = COALESCE(started_at, now()) WHERE id = p_order_id;
  RETURN 'moved';
END $$;

-- ===== Being at a tablet =====
-- Every function from here on that takes p_secret works for whichever tablet holds that secret, and holds
-- its row first: two requests from one tablet wait for each other, so tries cannot be made side by side.
-- (NO KEY: what else happens to the team in the meantime can still write to that tablet's history.)

-- Ends whoever is there, or only that session. Once, and it is written down.
CREATE FUNCTION public.close_desk(p_device public.staff_devices, p_action text, p_desk uuid DEFAULT NULL) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_user uuid;
BEGIN
  UPDATE public.staff_device_sessions SET ended_at = now()
    WHERE device_id = p_device.id AND ended_at IS NULL AND (p_desk IS NULL OR id = p_desk) RETURNING user_id INTO v_user;
  IF NOT FOUND THEN RETURN; END IF;
  PERFORM public.note_device(p_device, p_action, CASE WHEN p_action = 'screen_locked' THEN v_user END, v_user);
  PERFORM public.ring_device(p_device.live_key);
END $$;

-- Lets somebody in who was just recognised. Whoever was there before is out in the same step.
CREATE FUNCTION public.start_desk(p_device public.staff_devices, p_user_id uuid, p_method text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_before uuid;
  v_desk uuid;
BEGIN
  SELECT user_id INTO v_before FROM public.staff_device_sessions WHERE device_id = p_device.id ORDER BY started_at DESC LIMIT 1;
  UPDATE public.staff_device_sessions SET ended_at = now() WHERE device_id = p_device.id AND ended_at IS NULL;
  INSERT INTO public.staff_device_sessions (device_id, user_id, started_at, active_at)
    VALUES (p_device.id, p_user_id, clock_timestamp(), now()) RETURNING id INTO v_desk;
  UPDATE public.staff_devices SET wrong_pins = 0, paused_at = NULL, password_at = CASE p_method WHEN 'password' THEN now() ELSE password_at END
    WHERE id = p_device.id;
  PERFORM public.note_device(p_device, CASE WHEN v_before <> p_user_id THEN 'staff_switched' ELSE 'signed_in' END, p_user_id, p_user_id,
    CASE WHEN v_before <> p_user_id THEN jsonb_build_object('user_id', v_before) END, jsonb_build_object('method', p_method));
  PERFORM public.ring_device(p_device.live_key);
  RETURN v_desk;
END $$;

-- What a tablet is right now and who is at it; null for a browser that is no shared tablet. It asks when a
-- page opens, when it was rung and about once a minute, which is also how the café knows that it is online.
-- p_desk is who the page is for and p_idle for how many seconds nobody touched it; p_closed is the session
-- the page has locked, by itself when p_idle_lock.
CREATE FUNCTION public.check_device(p_secret text, p_desk uuid DEFAULT NULL, p_idle integer DEFAULT NULL, p_closed uuid DEFAULT NULL, p_idle_lock boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_desk record;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF v_device.revoked_at IS NOT NULL OR v_device.expires_at <= now() THEN
    RETURN jsonb_build_object('status', CASE WHEN v_device.revoked_by IS NULL THEN 'expired' ELSE 'revoked' END,
                              'name', v_device.name, 'branchId', v_device.branch_id);
  END IF;
  -- It missed three calls: it was switched off, asleep or without a connection.
  IF v_device.last_seen_at < now() - interval '3 minutes' THEN
    PERFORM public.note_device(v_device, 'device_offline', p_at => v_device.last_seen_at);
    PERFORM public.note_device(v_device, 'device_online');
  END IF;
  UPDATE public.staff_devices SET last_seen_at = now(),
      expires_at = now() + make_interval(days => COALESCE((SELECT device_unused_days FROM public.cafe_settings LIMIT 1), 30))
    WHERE id = v_device.id;

  IF p_closed IS NOT NULL THEN
    PERFORM public.close_desk(v_device, CASE WHEN p_idle_lock THEN 'auto_locked' ELSE 'screen_locked' END, p_closed);
  END IF;
  SELECT s.id, o.user_id, o.role INTO v_desk FROM public.staff_device_sessions s
    LEFT JOIN LATERAL public.open_desk(s.id) o ON true WHERE s.device_id = v_device.id AND s.ended_at IS NULL;
  IF v_desk.id IS NOT NULL AND v_desk.user_id IS NULL THEN
    -- Left alone too long, or they do not work there any more.
    PERFORM public.close_desk(v_device, CASE WHEN EXISTS (SELECT 1 FROM public.staff_device_sessions s
      WHERE s.id = v_desk.id AND public.staff_role_at(s.user_id, v_device.branch_id) IS NOT NULL) THEN 'auto_locked' ELSE 'access_ended' END);
  ELSIF v_desk.id = p_desk AND p_idle >= 0 THEN
    UPDATE public.staff_device_sessions SET active_at = GREATEST(active_at, now() - make_interval(secs => LEAST(p_idle, 86400))) WHERE id = p_desk;
  END IF;
  RETURN jsonb_build_object('status', 'active', 'id', v_device.id, 'name', v_device.name, 'branchId', v_device.branch_id, 'kind', v_device.kind,
    'topic', 'staff-device:' || v_device.live_key::text, 'lockMinutes', public.device_lock_minutes(v_device.kind), 'paused', v_device.paused_at IS NOT NULL,
    'desk', CASE WHEN v_desk.user_id IS NOT NULL THEN jsonb_build_object('id', v_desk.id, 'userId', v_desk.user_id, 'role', v_desk.role,
      'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = v_desk.user_id)) END);
END $$;

-- Who a request from a tablet is for, whether or not they are still there: staff_may decides that.
CREATE FUNCTION public.desk_person(p_secret text, p_desk uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT s.user_id FROM public.staff_device_sessions s JOIN public.staff_devices d ON d.id = s.device_id
    WHERE s.id = p_desk AND d.secret_hash = p_secret
$$;

-- What is kept of a PIN. It must arrive scrambled.
CREATE FUNCTION public.pin_hash(p_pin text) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF p_pin IS NULL OR p_pin !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'pin_not_scrambled'; END IF;
  RETURN (SELECT extensions.crypt(p_pin, s.salt) FROM public.staff_pin_salt s);
END $$;

-- Opens a tablet for whoever at its branch this PIN belongs to. {"result": "open"}, "wrong" with the tries
-- that are "left", "paused", or "gone" when the tablet may not be used any more. A PIN from elsewhere and
-- one from somebody who left are as wrong as any other. After 5 wrong ones in a row, or 20 in an hour, only
-- a password helps: somebody who knows one PIN could otherwise go on guessing others in between.
CREATE FUNCTION public.enter_pin(p_secret text, p_pin text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_user uuid;
  v_left integer;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret AND revoked_at IS NULL AND expires_at > now() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  IF v_device.paused_at IS NOT NULL THEN RETURN '{"result": "paused"}'; END IF;
  SELECT p.user_id INTO v_user FROM public.staff_pins p JOIN auth.users u ON u.id = p.user_id
    WHERE p.pin_hash = public.pin_hash(p_pin) AND public.staff_role_at(p.user_id, v_device.branch_id) IS NOT NULL
      AND (u.banned_until IS NULL OR u.banned_until < now());
  IF v_user IS NOT NULL THEN
    PERFORM public.start_desk(v_device, v_user, 'pin');
    RETURN '{"result": "open"}';
  END IF;
  PERFORM public.note_device(v_device, 'pin_wrong');
  v_left := LEAST(5 - (v_device.wrong_pins + 1), 20 - (SELECT count(*) FROM public.staff_audit a WHERE a.device_id = v_device.id
    AND a.action = 'pin_wrong' AND a.at > GREATEST(now() - interval '1 hour', v_device.password_at)));
  UPDATE public.staff_devices SET wrong_pins = wrong_pins + 1, paused_at = CASE WHEN v_left <= 0 THEN now() END WHERE id = v_device.id;
  IF v_left > 0 THEN RETURN jsonb_build_object('result', 'wrong', 'left', v_left); END IF;
  -- Whoever is still signed in in another window stays; only PINs are refused.
  PERFORM public.note_device(v_device, 'pin_paused');
  PERFORM public.ring_device(v_device.live_key);
  RETURN '{"result": "paused"}';
END $$;

-- The same for somebody the server has just recognised by their email and password. PINs work again after it.
-- "open", "denied" when they do not work at that branch, or "gone".
CREATE FUNCTION public.enter_password(p_secret text, p_user_id uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret AND revoked_at IS NULL AND expires_at > now() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN 'gone'; END IF;
  IF public.staff_role_at(p_user_id, v_device.branch_id) IS NULL THEN RETURN 'denied'; END IF;
  PERFORM public.start_desk(v_device, p_user_id, 'password');
  RETURN 'open';
END $$;

-- ===== Choosing a PIN =====
-- How often somebody was told in the last day that they cannot have a PIN. Each time could be a colleague's.
CREATE FUNCTION public.pin_refusals(p_user_id uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT count(*)::integer FROM public.staff_audit WHERE action = 'pin_refused' AND user_id = p_user_id AND at > now() - interval '1 day'
$$;

-- For somebody the server has just recognised by their email and password: ten minutes to choose a PIN at
-- this tablet. {"result": "ready"}, "denied" when they do not work there, "too_many", or "gone".
CREATE FUNCTION public.open_pin_ticket(p_secret text, p_user_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_role text;
  v_code uuid;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret AND revoked_at IS NULL AND expires_at > now() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN '{"result": "gone"}'; END IF;
  v_role := public.staff_role_at(p_user_id, v_device.branch_id);
  IF v_role IS NULL THEN RETURN '{"result": "denied"}'; END IF;
  IF public.pin_refusals(p_user_id) >= 20 THEN RETURN '{"result": "too_many"}'; END IF;
  INSERT INTO public.staff_pin_tickets AS t (device_id, user_id) VALUES (v_device.id, p_user_id)
    ON CONFLICT (device_id) DO UPDATE SET user_id = EXCLUDED.user_id, code = EXCLUDED.code, expires_at = EXCLUDED.expires_at
    RETURNING t.code INTO v_code;
  RETURN jsonb_build_object('result', 'ready', 'ticket', v_code, 'userId', p_user_id, 'role', v_role,
    'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = p_user_id),
    'hasPin', EXISTS (SELECT 1 FROM public.staff_pins p WHERE p.user_id = p_user_id));
END $$;

-- Whom a ticket is for, while it is good.
CREATE FUNCTION public.pin_ticket_person(p_secret text, p_ticket uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT t.user_id FROM public.staff_pin_tickets t JOIN public.staff_devices d ON d.id = t.device_id
    WHERE d.secret_hash = p_secret AND d.revoked_at IS NULL AND d.expires_at > now() AND t.code = p_ticket AND t.expires_at > now()
      AND public.staff_role_at(t.user_id, d.branch_id) IS NOT NULL
$$;

-- Asks for a PIN, and with p_save keeps it. "free", "saved", "refused" or "expired". Without a PIN the server
-- has refused it already, for being easy to guess: the answer is the same as for one that is taken, so it
-- never says which PINs there are. Saving it ends the old one, and wherever that one is still signed in.
CREATE FUNCTION public.choose_pin(p_secret text, p_ticket uuid, p_pin text DEFAULT NULL, p_save boolean DEFAULT false) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
  v_user uuid;
  v_hash text;
  v_had boolean;
BEGIN
  -- One PIN is chosen at a time, so two people cannot take the same one.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff_pins', 0));
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_secret FOR NO KEY UPDATE;
  v_user := public.pin_ticket_person(p_secret, p_ticket);
  IF v_user IS NULL THEN RETURN 'expired'; END IF;
  IF p_pin IS NOT NULL THEN v_hash := public.pin_hash(p_pin); END IF;
  IF v_hash IS NULL OR EXISTS (SELECT 1 FROM public.staff_pins WHERE pin_hash = v_hash) THEN
    PERFORM public.note_device(v_device, 'pin_refused', v_user, v_user);
    IF public.pin_refusals(v_user) < 20 THEN RETURN 'refused'; END IF;
    DELETE FROM public.staff_pin_tickets WHERE device_id = v_device.id;
    RETURN 'expired';
  END IF;
  IF NOT p_save THEN RETURN 'free'; END IF;
  v_had := EXISTS (SELECT 1 FROM public.staff_pins WHERE user_id = v_user);
  INSERT INTO public.staff_pins (user_id, pin_hash) VALUES (v_user, v_hash)
    ON CONFLICT (user_id) DO UPDATE SET pin_hash = EXCLUDED.pin_hash, set_at = now();
  DELETE FROM public.staff_pin_tickets WHERE user_id = v_user;
  PERFORM public.note_device(v_device, CASE WHEN v_had THEN 'pin_reset' ELSE 'pin_created' END, v_user, v_user);
  PERFORM public.close_desks_of(v_user, 'access_ended');
  RETURN 'saved';
END $$;

-- Ends someone's sessions at every tablet, or with p_lost only where they do not work any more.
CREATE FUNCTION public.close_desks_of(p_user_id uuid, p_action text, p_lost boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
BEGIN
  FOR v_device IN SELECT d.* FROM public.staff_devices d JOIN public.staff_device_sessions s ON s.device_id = d.id
      WHERE s.user_id = p_user_id AND s.ended_at IS NULL ORDER BY d.id LOOP
    IF NOT p_lost OR public.staff_role_at(p_user_id, v_device.branch_id) IS NULL THEN
      PERFORM public.close_desk(v_device, p_action);
    ELSE
      -- Still theirs, though perhaps as something else.
      PERFORM public.ring_device(v_device.live_key);
    END IF;
  END LOOP;
END $$;

-- A change to somebody's access counts at the tablets at once: they ask staff_may each time. This also
-- closes what is open there, and tells the branch's tablets to look again.
CREATE FUNCTION public.staff_access_at_devices() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_row jsonb := to_jsonb(CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END);
BEGIN
  PERFORM public.close_desks_of((v_row ->> 'user_id')::uuid, 'access_ended', true);
  PERFORM public.ring_devices_at((v_row ->> 'branch_id')::uuid);
  RETURN NULL;
END $$;
CREATE TRIGGER staff_assignments_devices AFTER INSERT OR UPDATE OR DELETE ON public.staff_assignments
  FOR EACH ROW EXECUTE FUNCTION public.staff_access_at_devices();
CREATE TRIGGER user_roles_devices AFTER INSERT OR DELETE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.staff_access_at_devices();

-- ===== Looking after the tablets =====
-- What nobody used for too long does not keep its name.
CREATE FUNCTION public.retire_unused_devices(p_branch_id uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.staff_devices SET revoked_at = expires_at WHERE branch_id = p_branch_id AND revoked_at IS NULL AND expires_at <= now()
$$;

-- Approves the browser p_actor is using as a shared tablet of a branch, for whoever looks after the team
-- there. p_secret is new each time; p_old_secret is the one it had, so a tablet that comes back to its branch
-- keeps its number and history. The same p_request_id again, because the answer got lost, is the same tablet.
-- {"result": "authorised"}, "forbidden", "name_taken", or "already" when it is approved as it is.
CREATE FUNCTION public.authorise_device(p_actor uuid, p_branch_id uuid, p_name text, p_kind text, p_model text, p_secret text, p_request_id uuid, p_old_secret text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_name text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  v_until timestamptz := now() + make_interval(days => COALESCE((SELECT device_unused_days FROM public.cafe_settings LIMIT 1), 30));
  v_device public.staff_devices;
BEGIN
  IF p_branch_id IS NULL OR NOT public.may_give_role(p_actor, 'cashier', p_branch_id) THEN RETURN '{"result": "forbidden"}'; END IF;
  -- One at a time for each branch, for the names and numbers.
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('staff_devices:' || p_branch_id::text, 0));
  SELECT * INTO v_device FROM public.staff_devices WHERE request_id = p_request_id FOR UPDATE;
  IF FOUND THEN
    IF v_device.authorised_by <> p_actor OR v_device.branch_id <> p_branch_id THEN RETURN '{"result": "forbidden"}'; END IF;
    IF v_device.last_seen_at IS NOT NULL OR v_device.revoked_at IS NOT NULL THEN RETURN '{"result": "already"}'; END IF;
    UPDATE public.staff_devices SET secret_hash = p_secret WHERE id = v_device.id;
    RETURN jsonb_build_object('result', 'authorised', 'id', v_device.id, 'name', v_device.name);
  END IF;
  PERFORM public.retire_unused_devices(p_branch_id);
  SELECT * INTO v_device FROM public.staff_devices WHERE secret_hash = p_old_secret FOR UPDATE;
  IF FOUND AND v_device.revoked_at IS NULL AND v_device.expires_at > now() THEN RETURN '{"result": "already"}'; END IF;
  IF EXISTS (SELECT 1 FROM public.staff_devices WHERE branch_id = p_branch_id AND revoked_at IS NULL AND lower(name) = lower(v_name)) THEN
    RETURN '{"result": "name_taken"}';
  END IF;
  IF v_device.branch_id = p_branch_id THEN
    UPDATE public.staff_devices SET name = v_name, kind = p_kind, model = p_model, secret_hash = p_secret, live_key = gen_random_uuid(),
        request_id = p_request_id, authorised_by = p_actor, authorised_at = now(), expires_at = v_until, last_seen_at = NULL,
        wrong_pins = 0, paused_at = NULL, password_at = NULL, revoked_at = NULL, revoked_by = NULL
      WHERE id = v_device.id RETURNING * INTO v_device;
  ELSE
    INSERT INTO public.staff_devices (branch_id, number, name, kind, model, secret_hash, request_id, authorised_by, expires_at)
      SELECT p_branch_id, COALESCE(max(d.number), 0) + 1, v_name, p_kind, p_model, p_secret, p_request_id, p_actor, v_until
      FROM public.staff_devices d WHERE d.branch_id = p_branch_id
      RETURNING * INTO v_device;
  END IF;
  PERFORM public.note_device(v_device, 'device_authorised', p_actor, NULL, NULL, jsonb_build_object('name', v_name, 'kind', p_kind));
  PERFORM public.ring_device_pages(p_branch_id);
  RETURN jsonb_build_object('result', 'authorised', 'id', v_device.id, 'name', v_device.name);
END $$;

-- Takes a tablet back. It works for nothing from this moment, whether or not it is online. "revoked",
-- "forbidden", "not_found", or "already" when it was not approved any more.
CREATE FUNCTION public.revoke_device(p_actor uuid, p_device_id uuid, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_device public.staff_devices;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE id = p_device_id FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF NOT public.staff_may(p_actor, 'team', v_device.branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  IF v_device.revoked_at IS NOT NULL OR v_device.expires_at <= now() THEN RETURN 'already'; END IF;
  UPDATE public.staff_device_sessions SET ended_at = now() WHERE device_id = v_device.id AND ended_at IS NULL;
  DELETE FROM public.staff_pin_tickets WHERE device_id = v_device.id;
  UPDATE public.staff_devices SET revoked_at = now(), revoked_by = p_actor WHERE id = v_device.id;
  PERFORM public.note_device(v_device, 'device_revoked', p_actor, NULL, jsonb_build_object('name', v_device.name));
  PERFORM public.ring_device(v_device.live_key);
  PERFORM public.ring_device_pages(v_device.branch_id);
  RETURN 'revoked';
END $$;

-- "saved", "name_taken", "forbidden" or "not_found".
CREATE FUNCTION public.rename_device(p_actor uuid, p_device_id uuid, p_name text, p_desk uuid DEFAULT NULL) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_name text := btrim(regexp_replace(p_name, '\s+', ' ', 'g'));
  v_device public.staff_devices;
BEGIN
  SELECT * INTO v_device FROM public.staff_devices WHERE id = p_device_id AND revoked_at IS NULL AND expires_at > now() FOR NO KEY UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF NOT public.staff_may(p_actor, 'team', v_device.branch_id, p_desk) THEN RETURN 'forbidden'; END IF;
  IF v_device.name = v_name THEN RETURN 'saved'; END IF;
  PERFORM public.retire_unused_devices(v_device.branch_id);
  UPDATE public.staff_devices SET name = v_name WHERE id = v_device.id;
  PERFORM public.note_device(v_device, 'device_renamed', p_actor, NULL, jsonb_build_object('name', v_device.name), jsonb_build_object('name', v_name));
  PERFORM public.ring_device_pages(v_device.branch_id);
  RETURN 'saved';
EXCEPTION WHEN unique_violation THEN
  RETURN 'name_taken';
END $$;

-- The tablets of a branch, or without one those of the whole café, for whoever looks after the team there;
-- null for anyone else.
CREATE FUNCTION public.staff_device_list(p_actor uuid, p_branch_id uuid DEFAULT NULL, p_desk uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT CASE WHEN public.staff_may(p_actor, 'team', p_branch_id, p_desk) THEN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'code', upper(left(regexp_replace(b.code, '[^a-z0-9]', '', 'gi'), 3)) || '-' || lpad(d.number::text, 3, '0'),
        'branchId', d.branch_id, 'name', d.name, 'kind', d.kind, 'model', d.model, 'lockMinutes', public.device_lock_minutes(d.kind),
        'authorisedBy', (SELECT m.name FROM public.staff_members m WHERE m.user_id = d.authorised_by), 'authorisedAt', d.authorised_at,
        'lastSeenAt', d.last_seen_at, 'endedAt', CASE WHEN d.revoked_at IS NOT NULL THEN d.revoked_at WHEN d.expires_at <= now() THEN d.expires_at END,
        'revokedBy', (SELECT m.name FROM public.staff_members m WHERE m.user_id = d.revoked_by), 'unused', d.revoked_by IS NULL
      ) ORDER BY b.sort_order, d.name, d.number)
    FROM public.staff_devices d JOIN public.branches b ON b.id = d.branch_id
    WHERE p_branch_id IS NULL OR d.branch_id = p_branch_id), '[]'::jsonb) END
$$;

-- What happened at a tablet, newest first, up to p_limit of it; null for whoever does not look after it.
CREATE FUNCTION public.staff_device_history(p_actor uuid, p_device_id uuid, p_desk uuid DEFAULT NULL, p_limit integer DEFAULT 50) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = '' AS $$
  SELECT COALESCE((SELECT jsonb_agg(jsonb_build_object('id', h.id, 'at', h.at, 'action', h.action,
      'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = COALESCE(h.user_id, h.actor_id)),
      'before', COALESCE(h.old_values ->> 'name', (SELECT m.name FROM public.staff_members m WHERE m.user_id = (h.old_values ->> 'user_id')::uuid)),
      'after', h.new_values ->> 'name', 'password', COALESCE(h.new_values ->> 'method' = 'password', false)) ORDER BY h.at DESC, h.id DESC)
    FROM (SELECT * FROM public.staff_audit a WHERE a.device_id = d.id ORDER BY a.at DESC, a.id DESC LIMIT LEAST(GREATEST(p_limit, 1), 200)) h), '[]'::jsonb)
  FROM public.staff_devices d WHERE d.id = p_device_id AND public.staff_may(p_actor, 'team', d.branch_id, p_desk)
$$;

-- ===== Only for the app's server =====
REVOKE EXECUTE ON FUNCTION
  public.note_device(public.staff_devices, text, uuid, uuid, jsonb, jsonb, timestamptz), public.ring_device(uuid), public.ring_devices_at(uuid),
  public.ring_devices_for_order(), public.ring_device_pages(uuid), public.staff_role_at(uuid, uuid), public.device_lock_minutes(text),
  public.open_desk(uuid), public.staff_may(uuid, text, uuid, uuid), public.staff_move_order(uuid, uuid, text, uuid),
  public.desk_may_place(uuid, uuid, uuid, text, uuid), public.close_desk(public.staff_devices, text, uuid), public.start_desk(public.staff_devices, uuid, text),
  public.check_device(text, uuid, integer, uuid, boolean), public.desk_person(text, uuid), public.pin_hash(text), public.enter_pin(text, text),
  public.enter_password(text, uuid), public.pin_refusals(uuid), public.open_pin_ticket(text, uuid), public.pin_ticket_person(text, uuid),
  public.choose_pin(text, uuid, text, boolean), public.close_desks_of(uuid, text, boolean), public.staff_access_at_devices(),
  public.retire_unused_devices(uuid), public.authorise_device(uuid, uuid, text, text, text, text, uuid, text),
  public.revoke_device(uuid, uuid, uuid), public.rename_device(uuid, uuid, text, uuid),
  public.staff_device_list(uuid, uuid, uuid), public.staff_device_history(uuid, uuid, uuid, integer)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.staff_may(uuid, text, uuid, uuid), public.desk_may_place(uuid, uuid, uuid, text, uuid), public.staff_move_order(uuid, uuid, text, uuid), public.check_device(text, uuid, integer, uuid, boolean),
  public.desk_person(text, uuid), public.enter_pin(text, text), public.enter_password(text, uuid), public.open_pin_ticket(text, uuid),
  public.pin_ticket_person(text, uuid), public.choose_pin(text, uuid, text, boolean),
  public.authorise_device(uuid, uuid, text, text, text, text, uuid, text), public.revoke_device(uuid, uuid, uuid),
  public.rename_device(uuid, uuid, text, uuid), public.staff_device_list(uuid, uuid, uuid), public.staff_device_history(uuid, uuid, uuid, integer)
  TO service_role;
