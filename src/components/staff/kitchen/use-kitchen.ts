import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { useNow } from "@/hooks/use-now";
import { useI18n, type Key } from "@/lib/i18n";
import {
  addMark,
  dropMarks,
  settlesIn,
  withMarks,
  withTaps,
  type AtStation,
  type KitchenBoard,
  type KitchenOrder,
  type KitchenResult,
  type Mark,
  type Tap,
} from "@/lib/kitchen";
import {
  crossOffItems,
  getKitchenBoard,
  markKitchenReady,
  putBackInKitchen,
  seeKitchenNotices,
  undoKitchenReady,
} from "@/lib/kitchen.functions";
import { inTime, isSilent, useOnline } from "@/lib/load";
import { calledNo } from "@/lib/order-types";
import type { MoveResult } from "@/lib/staff";
import { updateOrderStatus } from "@/lib/staff.functions";
import { useBranchData, useDesk } from "@/lib/staff-desk";

/** It also asks while everything comes by itself, which is how it finds out that the connection is gone. */
const POLL_MS = 15_000;
const RETRY_MS = 5_000;
/** Cooks are waiting, so it gives up sooner than other pages. */
const ANSWER_MS = 8_000;
/** A few taps on items in a row go to the server together. */
const GATHER_MS = 400;

/** `askedAt` says which taps the answer cannot know yet. */
type Loaded = { board: KitchenBoard; askedAt: number };
/** `answeredAt`: when the server had it; null until then. */
type Sent = { tap: Tap; answeredAt: number | null };
const isNews = ({ answeredAt }: Sent, askedAt: number) =>
  answeredAt === null || answeredAt >= askedAt;

const nextLook = ({ at, orders }: KitchenBoard): number =>
  Math.min(
    POLL_MS,
    settlesIn(
      orders.flatMap(({ ready }) => ready),
      at,
    ) ?? POLL_MS,
  );

const MARKS_KEY = "mochi-kitchen-marks";
/** Items crossed off here that the server has not heard of, so that nothing is lost when the page is opened again. */
function keptMarks(branchId: string): Mark[] {
  try {
    const kept = JSON.parse(window.localStorage.getItem(MARKS_KEY) ?? "null") as {
      branchId: string;
      marks: Mark[];
    } | null;
    return kept?.branchId === branchId ? kept.marks : [];
  } catch {
    return [];
  }
}
function keepMarks(branchId: string, marks: readonly Mark[]): void {
  if (marks.length > 0) window.localStorage.setItem(MARKS_KEY, JSON.stringify({ branchId, marks }));
  else window.localStorage.removeItem(MARKS_KEY);
}

const TROUBLE: Record<Exclude<KitchenResult, "done">, Key> = {
  too_late: "kitchenTooLate",
  changed: "kitchenChanged",
  not_found: "kitchenChanged",
  forbidden: "kitchenNotAllowed",
  failed: "kitchenFailed",
  offline: "kitchenFailed",
};
const STARTED: Record<MoveResult, KitchenResult> = {
  moved: "done",
  changed: "changed",
  forbidden: "forbidden",
  not_found: "not_found",
  failed: "failed",
};

export type Kitchen = ReturnType<typeof useKitchen>;

/** One branch's kitchen: what the server says, with what was tapped here a moment ago on top of it. */
export function useKitchen(branchId: string) {
  const { t, tn } = useI18n();
  const { can, live, recheck } = useDesk();
  const load = useServerFn(getKitchenBoard);
  const query = useBranchData<Loaded>(
    "kitchen",
    can("kitchen"),
    async () => {
      const askedAt = performance.now();
      const board = await inTime(load({ data: { branchId } }), ANSWER_MS);
      return board && { board, askedAt };
    },
    {
      always: true,
      everyMs: (loaded, silent) => (silent ? RETRY_MS : loaded ? nextLook(loaded.board) : POLL_MS),
    },
  );
  const { data, dataUpdatedAt, refetch } = query;
  const connected = useOnline() && !isSilent(query);
  const wasLive = useRef(live);
  useEffect(() => {
    // The live connection may notice first that there is none any more.
    if (wasLive.current && !live) void refetch();
    wasLive.current = live;
  }, [live, refetch]);

  // The server's clock counts, not the tablet's.
  const ahead = data ? data.board.at - dataUpdatedAt : 0;
  const aheadNow = useRef(ahead);
  aheadNow.current = ahead;

  // ----- Taps that change an order -----
  const [sent, setSent] = useState<readonly Sent[]>([]);
  const askedAt = data?.askedAt ?? 0;
  const latest = useRef(askedAt);
  latest.current = askedAt;
  /** For each order the last thing that was sent, and whether it worked. The next one waits for it. */
  const queues = useRef(new Map<string, Promise<boolean>>());

  const act = useCallback(
    (tap: Tap, send: () => Promise<KitchenResult>) => {
      const { orderId } = tap;
      const own: Sent = { tap, answeredAt: null };
      setSent((all) => [...all.filter((one) => isNews(one, latest.current)), own]);
      const before = queues.current.get(orderId) ?? Promise.resolve(true);
      const mine = before.then(async (worked) => {
        const result = worked
          ? await inTime(send(), ANSWER_MS).catch((reason: unknown): KitchenResult => {
              console.error("The kitchen display got no answer", reason);
              return "offline";
            })
          : null;
        const done = result === "done";
        setSent((all) =>
          done
            ? all.map((one) => (one === own ? { tap, answeredAt: performance.now() } : one))
            : all.filter((one) => one !== own),
        );
        const read = refetch();
        if (!result || result === "done") return done;
        if (result === "forbidden") recheck();
        const { data: now, isError } = await read;
        // Without a connection the page says so itself.
        if (!isError) {
          const order = now?.board.orders.find(({ id }) => id === orderId);
          toast.error(
            result === "changed" && order?.status === "cancelled"
              ? tn("kitchenCancelledFirst", calledNo(order))
              : t(TROUBLE[result]),
          );
        }
        return false;
      });
      queues.current.set(orderId, mine);
      void mine.finally(() => {
        if (queues.current.get(orderId) === mine) queues.current.delete(orderId);
      });
    },
    [refetch, recheck, t, tn],
  );

  const update = useServerFn(updateOrderStatus);
  const ready = useServerFn(markKitchenReady);
  const undo = useServerFn(undoKitchenReady);
  const back = useServerFn(putBackInKitchen);
  const see = useServerFn(seeKitchenNotices);
  const cross = useServerFn(crossOffItems);

  // ----- Items that are crossed off -----
  const [marks, setMarks] = useState<readonly Mark[]>(() => keptMarks(branchId));
  const change = useCallback(
    (to: (marks: readonly Mark[]) => Mark[]) => {
      // Another window of this device may have added some.
      const next = to(keptMarks(branchId));
      keepMarks(branchId, next);
      setMarks(next);
    },
    [branchId],
  );
  const sending = useRef(false);
  useEffect(() => {
    if (marks.length === 0 || !connected || sending.current) return;
    const timer = window.setTimeout(async () => {
      sending.current = true;
      try {
        const result = await inTime(cross({ data: { branchId, marks: [...marks] } }), ANSWER_MS);
        // They stay on top until the page has read what became of them, so nothing flickers.
        if (result !== "failed" && !(await refetch()).isError)
          change((all) => dropMarks(all, marks));
      } catch (reason) {
        console.error("Items could not be crossed off", reason);
        void refetch();
      } finally {
        sending.current = false;
      }
    }, GATHER_MS);
    return () => window.clearTimeout(timer);
    // Each answer of the server is also a chance to send what is still here.
  }, [marks, connected, dataUpdatedAt, branchId, cross, refetch, change]);

  const orders = useMemo<KitchenOrder[] | null>(() => {
    if (!data) return null;
    const taps = sent.filter((one) => isNews(one, askedAt)).map(({ tap }) => tap);
    return withMarks(withTaps(data.board.orders, taps), marks);
  }, [data, sent, askedAt, marks]);

  const counting = orders?.some(({ ready }) => ready.some(({ settled }) => !settled)) ?? false;
  const here = useNow(counting ? 250 : 1_000);
  const now = data ? Math.max(here ?? 0, dataUpdatedAt) + ahead : null;

  const taps = useMemo(() => {
    const serverNow = () => Math.round(Date.now() + aheadNow.current);
    return {
      start: ({ id }: KitchenOrder) =>
        act({ did: "start", orderId: id, at: serverNow() }, async () => {
          const result = await update({ data: { id, status: "preparing" } });
          return STARTED[result];
        }),
      ready: ({ id: orderId }: KitchenOrder, station: AtStation) => {
        const press = window.crypto.randomUUID();
        act({ did: "ready", orderId, station, press, at: serverNow() }, () =>
          ready({ data: { orderId, station, press } }),
        );
      },
      undo: ({ id: orderId }: KitchenOrder, presses: readonly string[]) =>
        act({ did: "undo", orderId, presses }, async () => {
          const results: KitchenResult[] = [];
          for (const press of presses) results.push(await undo({ data: { orderId, press } }));
          return results.find((result) => result !== "done") ?? "done";
        }),
      putBack: ({ id: orderId }: KitchenOrder, station: AtStation) =>
        act({ did: "putBack", orderId, station }, () => back({ data: { orderId, station } })),
      gotIt: ({ id: orderId }: KitchenOrder, ids: number[]) =>
        act({ did: "seen", orderId, ids }, () => see({ data: { branchId, ids } })),
      cross: ({ id: orderId }: KitchenOrder, key: string, crossed: boolean) =>
        change((all) => addMark(all, { orderId, key, crossed, at: serverNow() })),
    };
  }, [act, update, ready, undo, back, see, change, branchId]);

  return {
    query,
    orders,
    limits: data?.board.limits ?? null,
    now,
    connected,
    /** When the server last answered. */
    since: data?.board.at ?? null,
    taps,
  };
}
