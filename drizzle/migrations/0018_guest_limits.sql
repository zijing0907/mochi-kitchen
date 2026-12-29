-- Limits for guests, who need no account: how often one phone, one table, one network or everyone
-- together may order, write to support, send photos or search for an address. Members are not limited.

-- Change a number, or switch a row off, and it counts from the next request on.
CREATE TABLE public.guest_limits (
  action text NOT NULL CHECK (action IN ('order', 'support', 'photo', 'address')),
  scope text NOT NULL CHECK (scope IN ('guest', 'table', 'network', 'everyone')),
  window_seconds integer NOT NULL CHECK (window_seconds BETWEEN 60 AND 86400),
  max_hits integer NOT NULL CHECK (max_hits > 0),
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (action, scope, window_seconds)
);
COMMENT ON TABLE public.guest_limits IS 'How many requests guests may make in a time. A network can be a whole café on one Wi-Fi or many phones of one mobile operator, so those numbers are generous.';
INSERT INTO public.guest_limits (action, scope, window_seconds, max_hits) VALUES
  ('order', 'guest', 600, 10), ('order', 'guest', 86400, 60),
  ('order', 'table', 1800, 30), ('order', 'network', 600, 60),
  ('support', 'guest', 600, 10), ('support', 'guest', 86400, 30), ('support', 'network', 3600, 60),
  ('photo', 'guest', 3600, 15), ('photo', 'guest', 86400, 40), ('photo', 'network', 3600, 90),
  ('photo', 'network', 86400, 300), ('photo', 'everyone', 86400, 1000),
  ('address', 'network', 60, 120), ('address', 'everyone', 60, 600);
-- Off: an emergency brake for a flood from everywhere. It would also hold back real guests; members can go on.
INSERT INTO public.guest_limits (action, scope, window_seconds, max_hits, enabled) VALUES
  ('order', 'everyone', 600, 200, false), ('support', 'everyone', 3600, 200, false);

-- The tally: no phone code and no network address, only scrambled ones, kept for a day at most. It is
-- not written to the database log, so it is fast, and starting over after a crash does no harm.
CREATE UNLOGGED TABLE public.guest_limit_hits (
  action text NOT NULL,
  scope text NOT NULL,
  window_seconds integer NOT NULL,
  subject text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (action, scope, window_seconds, subject, window_start)
);
CREATE INDEX guest_limit_hits_expiry_idx ON public.guest_limit_hits (expires_at);
COMMENT ON TABLE public.guest_limit_hits IS 'How often each scrambled phone, table or network was here in the current time window.';

REVOKE ALL ON public.guest_limits, public.guest_limit_hits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.guest_limits, public.guest_limit_hits TO service_role;
ALTER TABLE public.guest_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guest_limit_hits ENABLE ROW LEVEL SECURITY;

-- Takes one turn: 0 when the guest may go on, otherwise the seconds until they may try again. A
-- refused request takes no turn anywhere, so one busy phone cannot use up the café's Wi-Fi.
CREATE FUNCTION public.take_guest_turn(p_action text, p_guest uuid, p_network text, p_table text, p_request_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_rule public.guest_limits;
  v_table text := left(upper(btrim(p_table)), 16);
  v_subject text;
  v_start timestamptz;
  v_open_bill boolean := false;
  v_wait integer := 0;
BEGIN
  -- The same request again (a double tap, a retry) only gets its first answer back.
  IF p_request_id IS NOT NULL AND (
    (p_action = 'order' AND EXISTS (
      SELECT 1 FROM public.orders WHERE request_id = p_request_id AND user_id IS NULL AND guest_token = p_guest))
    OR (p_action = 'support' AND (
      EXISTS (SELECT 1 FROM public.support_tickets WHERE guest_token = p_guest AND request_id = p_request_id)
      OR EXISTS (SELECT 1 FROM public.support_feedback WHERE guest_token = p_guest AND request_id = p_request_id)
      OR EXISTS (SELECT 1 FROM public.support_tickets t JOIN public.support_messages m ON m.ticket_id = t.id
                 WHERE t.guest_token = p_guest AND m.request_id = p_request_id)))
  ) THEN
    RETURN 0;
  END IF;

  -- Another round on this guest's own open bill never depends on how busy the table or the Wi-Fi is.
  IF p_action = 'order' AND v_table IS NOT NULL THEN
    v_open_bill := EXISTS (
      SELECT 1 FROM public.dining_sessions
        WHERE user_id IS NULL AND guest_token = p_guest AND table_code = v_table
          AND status = 'open' AND payment_status = 'unpaid' AND access_expires_at > now());
  END IF;

  DELETE FROM public.guest_limit_hits WHERE ctid = ANY (ARRAY(
    SELECT ctid FROM public.guest_limit_hits WHERE expires_at < now() - interval '1 minute'
      ORDER BY expires_at LIMIT 200 FOR UPDATE SKIP LOCKED));

  BEGIN
    -- Always in this order, so two requests never wait for each other.
    FOR v_rule IN SELECT * FROM public.guest_limits WHERE action = p_action AND enabled
        ORDER BY array_position(ARRAY['guest', 'table', 'network', 'everyone'], scope), window_seconds DESC LOOP
      CONTINUE WHEN v_open_bill AND v_rule.scope <> 'guest';
      v_subject := CASE v_rule.scope
        WHEN 'guest' THEN encode(sha256(convert_to(p_guest::text, 'UTF8')), 'hex')
        WHEN 'table' THEN v_table
        WHEN 'network' THEN left(p_network, 64)
        ELSE 'all' END;
      CONTINUE WHEN v_subject IS NULL;
      v_start := to_timestamp(floor(extract(epoch FROM now()) / v_rule.window_seconds) * v_rule.window_seconds);
      INSERT INTO public.guest_limit_hits AS h (action, scope, window_seconds, subject, window_start, hits, expires_at)
        VALUES (p_action, v_rule.scope, v_rule.window_seconds, v_subject, v_start, 1,
                v_start + make_interval(secs => v_rule.window_seconds))
        ON CONFLICT (action, scope, window_seconds, subject, window_start)
          DO UPDATE SET hits = h.hits + 1 WHERE h.hits < v_rule.max_hits;
      IF NOT FOUND THEN
        v_wait := GREATEST(ceil(extract(epoch FROM v_start + make_interval(secs => v_rule.window_seconds) - now())), 1);
        -- Undoes the turns taken above in this block.
        RAISE EXCEPTION 'over_the_limit' USING ERRCODE = 'ML001';
      END IF;
    END LOOP;
  EXCEPTION WHEN SQLSTATE 'ML001' THEN NULL;
  END;
  RETURN v_wait;
END $$;
REVOKE EXECUTE ON FUNCTION public.take_guest_turn(text, uuid, text, text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.take_guest_turn(text, uuid, text, text, uuid) TO service_role;
