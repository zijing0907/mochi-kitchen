import { useLocation, useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import type { OnlineMode } from "./menu";
import { useStore } from "./store";

/**
 * The one way into the menu, shared by the Menu tab, the home page and `OrderModeSheet`, so they
 * always agree on how this visit is ordering.
 */
export function useOrderStart(): {
  /** Picks pick-up or delivery and goes on with it: the store or address it still needs, then the menu. */
  startOrder: (mode: OnlineMode, options?: { replace?: boolean }) => void;
  /** What tapping Menu does. With nothing picked yet the customer is asked, and stays where they are. */
  openMenu: (options?: { replace?: boolean }) => void;
} {
  const {
    dining,
    leaveTable,
    orderMode,
    chooseMode,
    setAskingMode,
    branch,
    branchPending,
    deliveryTo,
  } = useStore();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  const nextPage = useCallback(
    (mode: OnlineMode) => {
      // Pick-up starts at the branch list, unless this phone already remembers a branch.
      if (mode === "pickup") return branch || branchPending ? "/menu" : "/stores";
      // Delivery starts at the address, unless this phone already has one chosen.
      return deliveryTo ? "/menu" : "/delivery-address";
    },
    [branch, branchPending, deliveryTo],
  );

  const startOrder = useCallback(
    (mode: OnlineMode, { replace = false }: { replace?: boolean } = {}) => {
      // Ordering for delivery or pick-up ends dining in on this phone; the table's orders and bill stay.
      if (dining) leaveTable();
      chooseMode(mode);
      const to = nextPage(mode);
      if (to === "/menu") void navigate({ to, search: { mode }, replace });
      else void navigate({ to, replace });
    },
    [dining, leaveTable, chooseMode, nextPage, navigate],
  );

  const openMenu = useCallback(
    ({ replace = false }: { replace?: boolean } = {}) => {
      if (dining) {
        void navigate({ to: "/menu", replace });
        return;
      }
      // Already on the store or address page with nothing chosen there: going on would do nothing, so
      // the customer is asked again and can change their mind.
      const stuck = orderMode !== null && pathname !== "/menu" && nextPage(orderMode) === pathname;
      if (orderMode && !stuck) startOrder(orderMode, { replace });
      else setAskingMode(true);
    },
    [dining, orderMode, pathname, nextPage, startOrder, setAskingMode, navigate],
  );

  return { startOrder, openMenu };
}
