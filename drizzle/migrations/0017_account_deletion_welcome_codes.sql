-- Deleting an account: the personal details go for good, the café keeps its sales records without
-- them, and the welcome gift does not start over. Signing in also uses invitations the safe way.

-- Until now erasing kept the sign-in, so someone who came back afterwards is an ordinary member again.
UPDATE public.profiles SET erased_at = NULL
  WHERE erased_at IS NOT NULL
    AND (display_name IS NOT NULL OR full_name IS NOT NULL OR email IS NOT NULL OR phone IS NOT NULL OR date_of_birth IS NOT NULL);
ALTER TABLE public.profiles ADD CONSTRAINT profiles_erased_is_empty CHECK (
  erased_at IS NULL
  OR (display_name IS NULL AND full_name IS NULL AND email IS NULL AND phone IS NULL AND date_of_birth IS NULL));
COMMENT ON COLUMN public.profiles.erased_at IS 'When this account was deleted. It stays empty, and nothing can be added to it any more.';

-- One welcome gift for each mailbox. The code is made on the server from the address and a secret the
-- database does not have, so it cannot be turned back into the address.
CREATE TABLE public.welcome_codes (
  code text PRIMARY KEY CHECK (code ~ '^[0-9a-f]{64}$'),
  user_id uuid,
  expires_on date,
  CONSTRAINT welcome_codes_member_or_expiry CHECK ((user_id IS NULL) = (expires_on IS NOT NULL))
);
CREATE INDEX welcome_codes_user_idx ON public.welcome_codes (user_id) WHERE user_id IS NOT NULL;
CREATE INDEX welcome_codes_expiry_idx ON public.welcome_codes (expires_on) WHERE expires_on IS NOT NULL;
COMMENT ON TABLE public.welcome_codes IS 'Mailboxes that had the welcome gift, as scrambled codes. Once the account is deleted the code has no owner and runs out within 12 months.';

-- What is still to be removed outside the database after an account was deleted: photo files and the sign-in.
CREATE TABLE public.account_erasures (
  user_id uuid PRIMARY KEY,
  files text[] NOT NULL DEFAULT '{}',
  sign_in_done boolean NOT NULL DEFAULT false,
  tries integer NOT NULL DEFAULT 0,
  next_try_at timestamptz NOT NULL DEFAULT now() + interval '5 minutes',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_erasures_due_idx ON public.account_erasures (next_try_at);
COMMENT ON TABLE public.account_erasures IS 'Deleted accounts whose photo files or sign-in could not be removed yet. Empty when all is done.';

REVOKE ALL ON public.welcome_codes, public.account_erasures FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.welcome_codes, public.account_erasures TO service_role;
ALTER TABLE public.welcome_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_erasures ENABLE ROW LEVEL SECURITY;

-- A sign-in that is still open on another phone cannot add anything to a deleted account. Reading the
-- profile waits for a deletion that is on its way, and a deletion waits for a row that is being added.
CREATE FUNCTION public.refuse_erased_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = NEW.user_id AND erased_at IS NULL FOR KEY SHARE;
  IF NOT FOUND AND EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.user_id AND erased_at IS NOT NULL) THEN
    RAISE EXCEPTION 'account_erased';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER orders_owner_not_erased BEFORE INSERT ON public.orders
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER orders_comment_not_erased BEFORE UPDATE OF review_comment ON public.orders
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL AND NEW.review_comment IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER dining_sessions_owner_not_erased BEFORE INSERT ON public.dining_sessions
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER dining_sessions_comment_not_erased BEFORE UPDATE OF review_comment ON public.dining_sessions
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL AND NEW.review_comment IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER support_tickets_owner_not_erased BEFORE INSERT ON public.support_tickets
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER support_feedback_owner_not_erased BEFORE INSERT ON public.support_feedback
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER support_attachments_owner_not_erased BEFORE INSERT ON public.support_attachments
  FOR EACH ROW WHEN (NEW.user_id IS NOT NULL) EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER delivery_addresses_owner_not_erased BEFORE INSERT ON public.delivery_addresses
  FOR EACH ROW EXECUTE FUNCTION public.refuse_erased_owner();
CREATE TRIGGER user_roles_owner_not_erased BEFORE INSERT ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.refuse_erased_owner();

-- A deleted account gets no more vouchers, tiers or notices. The rest is as it was.
ALTER FUNCTION public.evaluate_membership(uuid) RENAME TO evaluate_active_member;
CREATE FUNCTION public.evaluate_membership(p_user_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM 1 FROM public.profiles WHERE id = p_user_id AND erased_at IS NULL FOR UPDATE;
  IF FOUND THEN PERFORM public.evaluate_active_member(p_user_id); END IF;
END $$;

-- ===== Every sign-in =====
-- Keeps a mailbox's code without its owner. The month hides the day the account was deleted.
CREATE FUNCTION public.release_welcome_code(p_welcome_code text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  INSERT INTO public.welcome_codes (code, expires_on)
    SELECT p_welcome_code, date_trunc('month', now() + interval '12 months')::date
    WHERE p_welcome_code IS NOT NULL
    ON CONFLICT (code) DO NOTHING
$$;

-- Returns 'member', or 'erased' when this account was deleted: then nothing is filled in again.
DROP FUNCTION public.ensure_member(uuid, text, text);
CREATE FUNCTION public.ensure_member(p_user_id uuid, p_email text, p_name text, p_welcome_code text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_email text := nullif(lower(btrim(p_email)), '');
  v_name text := COALESCE(nullif(btrim(p_name), ''), split_part(v_email, '@', 1));
  v_bonus integer;
  v_erased boolean;
  v_new_mailbox integer := 1;
BEGIN
  SELECT erased_at IS NOT NULL INTO v_erased FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF v_erased THEN
    -- The sign-in should be gone; it is removed now, and coming back is not a second welcome.
    INSERT INTO public.account_erasures (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
    PERFORM public.release_welcome_code(p_welcome_code);
    RETURN 'erased';
  END IF;

  INSERT INTO public.profiles AS p (id, display_name, email) VALUES (p_user_id, v_name, v_email)
  ON CONFLICT (id) DO UPDATE SET
    email = COALESCE(EXCLUDED.email, p.email),
    display_name = COALESCE(p.display_name, EXCLUDED.display_name),
    created_at = CASE WHEN p.created_at = 'epoch' THEN now() ELSE p.created_at END;

  IF p_welcome_code IS NOT NULL THEN
    DELETE FROM public.welcome_codes WHERE expires_on <= current_date;
    INSERT INTO public.welcome_codes (code, user_id) VALUES (p_welcome_code, p_user_id) ON CONFLICT (code) DO NOTHING;
    GET DIAGNOSTICS v_new_mailbox = ROW_COUNT;
    -- Someone who came back: the code belongs to an account again.
    UPDATE public.welcome_codes SET user_id = p_user_id, expires_on = NULL WHERE code = p_welcome_code AND user_id IS NULL;
  END IF;
  IF v_new_mailbox = 1 THEN
    -- Claimed in one step, so two sign-ins at once cannot both hand out the welcome gift.
    UPDATE public.profiles SET welcome_rewarded_at = now() WHERE id = p_user_id AND welcome_rewarded_at IS NULL;
    IF FOUND THEN
      IF NOT EXISTS (SELECT 1 FROM public.coupons WHERE user_id = p_user_id AND source = 'welcome') THEN
        INSERT INTO public.coupons (user_id, amount_off, min_spend, source)
          VALUES (p_user_id, 5, 30, 'welcome'), (p_user_id, 10, 60, 'welcome');
      END IF;
      SELECT welcome_bonus_points INTO v_bonus FROM public.membership_settings;
      PERFORM public.grant_points(p_user_id, COALESCE(v_bonus, 0), 'bonus', 'welcome', NULL);
    END IF;
  END IF;

  PERFORM public.claim_role_invites(p_user_id);
  RETURN 'member';
END $$;

-- ===== Deleting an account =====
-- 'erased', or why not: an unpaid bill, an order waiting for payment or on its way, or the only admin.
DROP FUNCTION public.erase_member(uuid);
CREATE FUNCTION public.erase_member(p_user_id uuid, p_welcome_code text DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  v_p public.profiles;
  v_files text[];
BEGIN
  -- An admin's deletion waits its turn with the removal of other admins, so one always stays.
  IF public.has_role(p_user_id, 'admin') THEN
    PERFORM 1 FROM public.user_roles WHERE role = 'admin' ORDER BY id FOR UPDATE;
  END IF;
  -- Online orders whose time to pay has run out do not hold anyone back.
  PERFORM public.expire_unpaid_orders(p_user_id, NULL);
  SELECT * INTO v_p FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF v_p.erased_at IS NOT NULL THEN
    INSERT INTO public.account_erasures (user_id) VALUES (p_user_id) ON CONFLICT (user_id) DO NOTHING;
    RETURN 'erased';
  END IF;

  IF EXISTS (SELECT 1 FROM public.dining_sessions s
             JOIN public.orders o ON o.dining_session_id = s.id AND o.status <> 'cancelled'
             WHERE s.user_id = p_user_id AND s.payment_status = 'unpaid') THEN
    RETURN 'unpaid_bill';
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders WHERE user_id = p_user_id AND status = 'awaiting_payment') THEN
    RETURN 'unpaid_order';
  END IF;
  IF EXISTS (SELECT 1 FROM public.orders WHERE user_id = p_user_id
             AND status NOT IN ('done', 'cancelled', 'delivery_failed')) THEN
    RETURN 'order_in_progress';
  END IF;
  IF public.has_role(p_user_id, 'admin')
     AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE role = 'admin' AND user_id <> p_user_id) THEN
    RETURN 'last_admin';
  END IF;

  -- First, so that nothing below still counts for a member and brings a new tier or voucher.
  UPDATE public.profiles SET display_name = NULL, full_name = NULL, email = NULL, phone = NULL, date_of_birth = NULL,
      avatar_key = 'bear1', points = 0, member_code = public.new_member_code(),
      tier_code = 'little', tier_expires_at = NULL, erased_at = now()
    WHERE id = p_user_id;

  -- Private photos: nobody can open them from here on; the files themselves are removed next.
  SELECT COALESCE(array_agg(object_path), '{}') INTO v_files FROM public.support_attachments WHERE user_id = p_user_id;
  INSERT INTO public.account_erasures (user_id, files) VALUES (p_user_id, v_files)
    ON CONFLICT (user_id) DO UPDATE SET files = EXCLUDED.files, sign_in_done = false;
  DELETE FROM public.support_attachments WHERE user_id = p_user_id;
  DELETE FROM public.support_tickets WHERE user_id = p_user_id;
  DELETE FROM public.support_feedback WHERE user_id = p_user_id;
  DELETE FROM public.delivery_addresses WHERE user_id = p_user_id;
  DELETE FROM public.user_roles WHERE user_id = p_user_id;
  DELETE FROM public.role_invites WHERE lower(btrim(email)) IN (lower(v_p.email), public.proven_email(p_user_id));

  UPDATE public.coupons SET voided_at = now() WHERE user_id = p_user_id AND used_at IS NULL AND voided_at IS NULL;
  IF v_p.points > 0 THEN
    INSERT INTO public.points_ledger (user_id, entry_type, points, reason) VALUES (p_user_id, 'adjustment', -v_p.points, 'erased');
  END IF;
  UPDATE public.points_ledger SET remaining = 0 WHERE user_id = p_user_id AND remaining > 0;

  -- The sales records stay: what was bought, when, where and for how much, but not by whom.
  UPDATE public.orders SET customer_name = NULL, customer_phone = NULL, remarks = NULL, delivery_address = NULL,
      delivery_lat = NULL, delivery_lng = NULL, review_comment = NULL
    WHERE user_id = p_user_id;
  UPDATE public.dining_sessions SET review_comment = NULL, status = 'closed' WHERE user_id = p_user_id;

  PERFORM public.release_welcome_code(p_welcome_code);
  UPDATE public.welcome_codes SET user_id = NULL, expires_on = date_trunc('month', now() + interval '12 months')::date
    WHERE user_id = p_user_id;
  -- Last, so nothing above leaves a notice behind.
  DELETE FROM public.notifications WHERE user_id = p_user_id;
  DELETE FROM public.announcement_reads WHERE user_id = p_user_id;
  RETURN 'erased';
END $$;

-- What is left to remove, for one account at once or for those whose turn it is. Each is handed out
-- to one server at a time, and tried again later and later, at least once a day.
CREATE FUNCTION public.take_erasure_work(p_user_id uuid DEFAULT NULL, p_limit integer DEFAULT 5)
RETURNS SETOF public.account_erasures LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.account_erasures e
    SET tries = e.tries + 1,
        next_try_at = now() + LEAST(interval '5 minutes' * power(2, LEAST(e.tries, 10)), interval '1 day')
    WHERE e.user_id IN (
      SELECT d.user_id FROM public.account_erasures d
        WHERE CASE WHEN p_user_id IS NULL THEN d.next_try_at <= now() ELSE d.user_id = p_user_id END
        ORDER BY d.next_try_at LIMIT LEAST(GREATEST(p_limit, 1), 20)
        FOR UPDATE SKIP LOCKED)
    RETURNING e.*
$$;

CREATE FUNCTION public.finish_erasure(p_user_id uuid, p_files_done boolean, p_sign_in_done boolean)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = '' AS $$
  UPDATE public.account_erasures
    SET files = CASE WHEN p_files_done THEN '{}' ELSE files END, sign_in_done = sign_in_done OR p_sign_in_done
    WHERE user_id = p_user_id;
  DELETE FROM public.account_erasures WHERE user_id = p_user_id AND files = '{}' AND sign_in_done;
$$;

REVOKE EXECUTE ON FUNCTION public.evaluate_active_member(uuid) FROM service_role;
REVOKE EXECUTE ON FUNCTION
  public.refuse_erased_owner(), public.evaluate_membership(uuid), public.evaluate_active_member(uuid),
  public.ensure_member(uuid, text, text, text), public.release_welcome_code(text), public.erase_member(uuid, text),
  public.take_erasure_work(uuid, integer), public.finish_erasure(uuid, boolean, boolean)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  public.evaluate_membership(uuid), public.ensure_member(uuid, text, text, text), public.erase_member(uuid, text),
  public.take_erasure_work(uuid, integer), public.finish_erasure(uuid, boolean, boolean)
  TO service_role;
