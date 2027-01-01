import { Link, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, type ComponentProps } from "react";

// An order's details open on top of whatever page this is. Which order it is stands in the address, so the
// page below keeps its filters and its place, and a tablet's back button closes them.

/** Opens an order's details. */
export function OrderLink({
  id,
  ...props
}: { id: string } & Omit<ComponentProps<"a">, "id" | "href" | "target">) {
  return <Link {...props} to="." search={(now) => ({ ...now, order: id })} data-order={id} />;
}

/** The order whose details are open, if any, and how to open and close them. */
export function useOpenDetails() {
  const { order: id } = useSearch({ from: "/_authenticated" });
  const navigate = useNavigate();
  const { history } = useRouter();
  // Going back once closes them. Going back again would leave the page.
  const closing = useRef(false);
  useEffect(() => {
    closing.current = false;
  }, [id]);
  const open = useCallback(
    (order: string) => void navigate({ to: ".", search: (now) => ({ ...now, order }) }),
    [navigate],
  );
  const close = useCallback(() => {
    if (!id || closing.current) return;
    closing.current = true;
    if (history.canGoBack()) history.back();
    // Opened straight from its address, so there is no page before it.
    else void navigate({ to: ".", search: ({ order: _, ...page }) => page, replace: true });
  }, [id, history, navigate]);
  return { id, open, close };
}

/** The way back from a page about one order: to where it was opened, or to the history with that order open. */
export function useBackToOrder(orderId: string): () => void {
  const navigate = useNavigate();
  const { history } = useRouter();
  return useCallback(() => {
    if (history.canGoBack()) history.back();
    else void navigate({ to: "/staff/orders", search: { state: "history", order: orderId } });
  }, [history, navigate, orderId]);
}
