import { useServerFn } from "@tanstack/react-start";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import {
  dishOf,
  newOrder,
  readSavedOrder,
  totalsOf,
  withFreeCoupons,
  type CounterInfo,
  type CounterMember,
  type CounterOrder,
  type CouponTrouble,
  type OpenPayment,
  type Totals,
} from "./counter";
import { findMember, getCounter } from "./counter.functions";
import { useI18n } from "./i18n";
import { useLoad, type Load } from "./load";
import type { Coupon } from "./pricing";
import { useBranchData, useDesk } from "./staff-desk";

/** The order that is open at this counter, with everything it needs to be sold. */
export type Till = {
  branchId: string;
  order: CounterOrder;
  /** What it comes to, with its coupon if that can be used. */
  totals: Totals;
  /** Whom it is for; null for nobody, or while they are not loaded yet. */
  member: CounterMember | null;
  coupon: Coupon | null;
  /** Why the coupon that was chosen takes nothing off. */
  trouble: CouponTrouble | null;
  /** The member or their coupon is not known yet, so nobody can say what it comes to. */
  waiting: boolean;
  /** The lines that are not sold here any more. */
  soldOut: string[];
  info: CounterInfo | null;
  load: Load;
  /** The payment that is running for this order, or that it was just paid with. */
  paying: OpenPayment | null;
  /** Nothing about an order can change while it is being paid for. */
  change: (next: Partial<CounterOrder>) => void;
  /** Whether that is so now, and says it. */
  isLocked: () => boolean;
  /** null takes them out again, with their coupon. */
  setMember: (member: CounterMember | null) => void;
  /** Puts another order in its place: an empty one, unless one is given. */
  start: (order?: CounterOrder) => void;
};
const TillContext = createContext<Till | null>(null);

export function useTill(): Till {
  const till = useContext(TillContext);
  if (!till) throw new Error("useTill must be used inside TillProvider");
  return till;
}

const KEY = "mochi-till";
/** What is taken back, sold out or left unpaid says so by itself; this is for what only time changes. */
const LOOK_AGAIN_MS = 60_000;

/**
 * Keeps the open order in this browser until it is sent, paid for or put on hold: on a shared tablet for
 * whoever works there next, otherwise for this person only. Members are kept as their id alone.
 */
export function TillProvider({ branchId, children }: { branchId: string; children: ReactNode }) {
  const { t } = useI18n();
  const { user, device, can } = useDesk();
  const key = [KEY, branchId, device ? "tablet" : user.id].join("-");
  const [order, setOrder] = useState<CounterOrder | null>(null);
  // Read before anything is drawn, so nothing jumps.
  useLayoutEffect(() => {
    setOrder(readSavedOrder(window.localStorage.getItem(key)) ?? newOrder());
    // Another window of the same counter has the same order.
    const follow = (event: StorageEvent) => {
      if (event.key === key) setOrder(readSavedOrder(event.newValue) ?? newOrder());
    };
    window.addEventListener("storage", follow);
    return () => window.removeEventListener("storage", follow);
  }, [key]);
  useEffect(() => {
    if (order) window.localStorage.setItem(key, JSON.stringify(order));
  }, [key, order]);
  const loadCounter = useServerFn(getCounter);
  const counter = useBranchData(
    "counter",
    can("orders"),
    () => loadCounter({ data: { branchId } }),
    { everyMs: LOOK_AGAIN_MS },
  );
  const load = useLoad(counter);
  const info = counter.data ?? null;

  const start = useCallback((next?: CounterOrder) => setOrder(next ?? newOrder()), []);
  const paying = info?.payments.find(({ cartId }) => cartId === order?.id) ?? null;
  const lock = paying && (paying.state === "paid" ? "orderIsPaid" : "orderBeingPaid");
  const isLocked = useCallback(() => {
    if (lock) toast(t(lock), { id: "locked" });
    return lock !== null;
  }, [lock, t]);
  const change = useCallback(
    (next: Partial<CounterOrder>) => {
      if (!isLocked()) setOrder((now) => now && { ...now, ...next });
    },
    [isLocked],
  );

  const memberId = order?.memberId ?? null;
  const loadMember = useServerFn(findMember);
  const found = useBranchData(`member ${memberId}`, memberId !== null && can("orders"), () =>
    loadMember({ data: { branchId, search: { id: memberId! } } }),
  );
  // Whoever was just looked up is known already.
  const [known, setKnown] = useState<CounterMember | null>(null);
  const whose =
    memberId === null ? null : (found.data?.[0] ?? (known?.id === memberId ? known : null));
  const payingId = paying?.id ?? null;
  const member = useMemo(() => whose && withFreeCoupons(whose, payingId), [whose, payingId]);
  const setMember = useCallback(
    (next: CounterMember | null) => {
      setKnown(next);
      change({ memberId: next?.id ?? null, couponId: null });
    },
    [change],
  );
  const erased = found.data?.length === 0;
  useEffect(() => {
    if (!erased) return;
    setMember(null);
    toast(t("memberGoneNow"));
  }, [erased, setMember, t]);

  const till = useMemo<Till | null>(() => {
    if (!order) return null;
    const { couponId, lines, mode } = order;
    const coupon = member?.coupons.find(({ id }) => id === couponId) ?? null;
    const totals = totalsOf(lines, mode, coupon);
    // The coupons that come with a member are the ones they still have.
    const over: CouponTrouble | null = couponId && member && !coupon ? { why: "over" } : null;
    return {
      branchId,
      order,
      totals,
      member,
      coupon,
      trouble: over ?? totals.trouble,
      waiting: order.memberId !== null && member === null,
      soldOut: Object.keys(lines).filter((line) =>
        info?.unsold.includes(dishOf(line).dish?.id ?? ""),
      ),
      info,
      load,
      paying,
      change,
      isLocked,
      setMember,
      start,
    };
  }, [branchId, order, member, info, load, paying, change, isLocked, setMember, start]);
  if (!till) return null;
  return <TillContext.Provider value={till}>{children}</TillContext.Provider>;
}

/** The last state of the order in which its coupon counted, to tell what has changed since. */
export function useBefore({ coupon, totals, order }: Till) {
  const before = useRef<{ coupon: Coupon; totals: Totals; orderId: string } | null>(null);
  useEffect(() => {
    if (coupon && totals.discount > 0) before.current = { coupon, totals, orderId: order.id };
  }, [coupon, totals, order.id]);
  return () => (before.current?.orderId === order.id ? before.current : null);
}
