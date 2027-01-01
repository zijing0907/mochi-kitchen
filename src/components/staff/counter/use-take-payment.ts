import { useNavigate } from "@tanstack/react-router";
import { useCallback } from "react";

import { useDesk } from "@/lib/staff-desk";

/**
 * Leads to the counter, to have these bills paid, or to choose among those of a table. Whoever looks at the
 * whole café is then at the branch where they are: nothing is sold for all of it.
 */
export function useTakePayment() {
  const navigate = useNavigate();
  const { branchId: here, chooseBranch } = useDesk();
  return useCallback(
    async (what: { bills: string[] } | { table: string }, branchId: string | null) => {
      if ("bills" in what) await navigate({ to: "/staff/cashier/pay", search: what });
      else await navigate({ to: "/staff/cashier/bills", search: what });
      // Not before: an order that is open closes with its branch, and would take the way back.
      if (here === null && branchId) chooseBranch(branchId);
    },
    [navigate, here, chooseBranch],
  );
}
