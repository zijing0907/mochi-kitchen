import { useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useState } from "react";

import { useNow } from "@/hooks/use-now";

import { asksAgainIn, placeOf, type HandoverBoard, type Placed, type Step } from "./handover";
import { getHandover, getHandoverOrder } from "./handover.functions";
import { isSilent, useOnline } from "./load";
import { deskKey, useBranchData, useDesk } from "./staff-desk";

/** How often waiting times are worked out again, and how often while something can still be undone. */
const TICK_MS = 5_000;
const UNDO_TICK_MS = 500;
/** While the server does not answer. */
const RETRY_MS = 5_000;

type Query = UseQueryResult<HandoverBoard | null>;
const WHAT = "handover";
const everyMs = (board: HandoverBoard | null | undefined, silent: boolean) =>
  silent ? RETRY_MS : board ? asksAgainIn(board) : false;

/** What the server said, and what time it is there: a tablet's clock can be wrong. */
function useBoard({ data, dataUpdatedAt }: Query) {
  const undoable = data?.orders.some(({ step }) => step !== null) ?? false;
  const here = useNow(undoable ? UNDO_TICK_MS : TICK_MS);
  const now = data ? Math.max(here ?? 0, dataUpdatedAt) + (data.at - dataUpdatedAt) : null;
  return { board: data ?? null, now };
}

/** The branch's pickups and deliveries that are not over: one answer for their own page and whatever tells of them. */
export function useHandover() {
  const { can } = useDesk();
  const load = useServerFn(getHandover);
  const query = useBranchData(WHAT, can("orders"), (branchId) => load({ data: { branchId } }), {
    everyMs,
  });
  const { board, now } = useBoard(query);
  const placed = useMemo<Placed[] | null>(
    () =>
      board && now !== null
        ? board.orders.flatMap((order) => placeOf(order, board.limits, now) ?? [])
        : null,
    [board, now],
  );
  return { query, board, now, placed };
}

/** One of them by itself, also once it is over. null asks for none. */
export function useHandoverOrder(orderId: string | null) {
  const { can } = useDesk();
  const load = useServerFn(getHandoverOrder);
  const query = useBranchData(
    `${WHAT} ${orderId}`,
    can("orders") && orderId !== null,
    () => load({ data: { orderId: orderId! } }),
    { everyMs },
  );
  return { query, ...useBoard(query) };
}

/** Shows right away what the server answered: what was just done and can still be undone, or null once it was. */
export function useShowStep() {
  const client = useQueryClient();
  const { user } = useDesk();
  return useCallback(
    (orderId: string, step: Step | null) => {
      const boards = client.getQueryCache().findAll({
        queryKey: deskKey(user.id),
        predicate: ({ queryKey }) => String(queryKey.at(-1)).startsWith(WHAT),
      });
      for (const { queryKey, state } of boards) {
        client.setQueryData<HandoverBoard | null>(
          queryKey,
          (board) =>
            board && {
              ...board,
              orders: board.orders.map((order) =>
                order.id === orderId ? { ...order, step } : order,
              ),
            },
          // It is as old as before, which is what the time at the server is worked out from.
          { updatedAt: state.dataUpdatedAt },
        );
      }
    },
    [client, user.id],
  );
}

/**
 * Since when there is no connection, or null. It is only back once the server has answered again, so that nobody
 * hands over what somebody else did in the meantime.
 */
export function useLostSince(query: Query): number | null {
  const { data, dataUpdatedAt } = query;
  const online = useOnline();
  const away = data != null && (!online || isSilent(query));
  const [lostAt, setLostAt] = useState<number | null>(null);
  useEffect(() => {
    if (away) setLostAt((before) => before ?? Date.now());
    else setLostAt((before) => (before !== null && dataUpdatedAt > before ? null : before));
  }, [away, dataUpdatedAt]);
  return lostAt === null || !data ? null : lostAt + (data.at - dataUpdatedAt);
}
