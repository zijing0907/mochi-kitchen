-- Doorbell: a data-free broadcast on private topics whenever an order is placed or its status changes.
-- Listeners reload their orders through the usual protected paths; no order data travels over Realtime.
--   staff-orders                      staff and admins
--   member-orders:<user id>           that member only
--   guest-orders:<sha256 of token>    the browser holding the guest's private code (the code itself never leaves the server paths)
CREATE FUNCTION public.guest_orders_topic(p_token uuid)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = '' AS $$
  SELECT 'guest-orders:' || pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(p_token::text, 'UTF8')), 'hex')
$$;
REVOKE EXECUTE ON FUNCTION public.guest_orders_topic(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.guest_orders_topic(uuid) TO service_role;

CREATE FUNCTION public.ring_order_listeners()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  BEGIN
    PERFORM realtime.send('{}'::jsonb, 'orders_changed', 'staff-orders', true);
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
REVOKE EXECUTE ON FUNCTION public.ring_order_listeners() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER orders_ring_on_insert AFTER INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.ring_order_listeners();
CREATE TRIGGER orders_ring_on_status AFTER UPDATE OF status ON public.orders
  FOR EACH ROW WHEN (OLD.status IS DISTINCT FROM NEW.status)
  EXECUTE FUNCTION public.ring_order_listeners();

-- Who may listen on which topic.
CREATE POLICY "Members hear their own orders, staff hear all" ON realtime.messages
  FOR SELECT TO authenticated
  USING (
    realtime.messages.extension = 'broadcast'
    AND (
      (select realtime.topic()) = 'member-orders:' || (select auth.uid())::text
      OR (
        (select realtime.topic()) = 'staff-orders'
        AND (
          (select public.has_role((select auth.uid()), 'staff'))
          OR (select public.has_role((select auth.uid()), 'admin'))
        )
      )
    )
  );
CREATE POLICY "Guests hear the topic named after their private code" ON realtime.messages
  FOR SELECT TO anon
  USING (
    realtime.messages.extension = 'broadcast'
    AND (select realtime.topic()) ~ '^guest-orders:[0-9a-f]{64}$'
  );