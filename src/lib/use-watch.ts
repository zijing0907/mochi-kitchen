import { useServerFn } from "@tanstack/react-start";
import { useCallback, useMemo } from "react";

import { useNow } from "@/hooks/use-now";

import type { OpenOrder } from "./staff";
import { getStaffTables } from "./staff.functions";
import { useBranchData, useDesk, useOpenOrders } from "./staff-desk";
import { paceOf, watch, watchTable, type Watched, type WatchedTable } from "./staff-watch";
import { useStore } from "./store";

/** How often waiting times are worked out again. That asks nothing of the server. */
const TICK_MS = 5_000;

/** The branch's open orders and how each is doing right now, most pressing first. */
export function useWatch() {
  const { can } = useDesk();
  const { branches } = useStore();
  const query = useOpenOrders();
  const { data, dataUpdatedAt } = query;
  const here = useNow(TICK_MS);
  // A tablet's clock can be wrong, and would show wrong waiting times. The server's is not.
  const now = data ? Math.max(here ?? 0, dataUpdatedAt) + (data.at - dataUpdatedAt) : null;
  const atDesk = can("orders");
  const prepAt = useCallback(
    (branchId: string | null) => branches.find(({ id }) => id === branchId)?.prepMinutes,
    [branches],
  );
  const watched = useMemo<Watched[] | null>(
    () => (data && now !== null ? watch(data.orders, prepAt, atDesk, now) : null),
    [data, prepAt, atDesk, now],
  );
  /** The same for one order that was loaded by itself. */
  const look = useCallback(
    (order: OpenOrder, at: number): Watched => ({
      order,
      pace: paceOf(order, prepAt(order.branchId), atDesk, at),
    }),
    [prepAt, atDesk],
  );
  return { query, watched, now, look };
}

/** The branch's tables and how each is doing; null while that is not known, or not for this role. */
export function useTables(watched: readonly Watched[] | null) {
  const { can } = useDesk();
  const load = useServerFn(getStaffTables);
  const query = useBranchData("tables", can("tables"), (branchId) => load({ data: { branchId } }));
  const { data } = query;
  const tables = useMemo<WatchedTable[] | null>(
    () => (data && watched ? data.map((table) => watchTable(table, watched)) : null),
    [data, watched],
  );
  return { query, tables };
}
