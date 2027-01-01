import {
  isUnderWay,
  refundQuote,
  type ApproveResult,
  type AskResult,
  type Refund,
  type RefundAction,
  type RefundOrder,
} from "@/lib/refund";
import type { AskRequest } from "@/lib/refund.server";

import { fake, klcc } from "./app";
import { makeBilled } from "./counter-data";

export const MANAGERS_PIN = "580316";
export const LATTE = "latte|shot:single|sugar:100";
export const PEACH = "peach|ice:less|sugar:70|topping:none";

/** Jia Hui's takeaway order: RM 75 with RM 5 off, paid for in cash. */
export function makeRefundOrder(over: Partial<RefundOrder> = {}): RefundOrder {
  const { placedAt, ...order } = makeBilled(
    { [LATTE]: 2, roll: 1, [PEACH]: 1 },
    {
      less: 5,
      mode: "takeaway",
      orderNo: "260615-0049",
      coupon: { title: null, amountOff: 5, source: "welcome" },
    },
  );
  return {
    ...order,
    id: "f1000000-0000-4000-8000-000000000049",
    branchId: klcc.id,
    tableNo: null,
    deliveryFee: 0,
    paidAt: placedAt,
    cashier: "Mei Lin",
    member: {
      name: "Jia Hui",
      avatar: "bear3",
      tier: { en: "Little Bear", zh: "小熊" },
      points: 190,
      multiplier: 1,
      earned: "awarded",
    },
    base: { method: "cash", paid: order.total * 100, refunded: 0, done: {} },
    isRefunded: false,
    refunds: [],
    ...over,
  };
}

const order = () => fake.refundOrder as RefundOrder;
let clock = 0;
/** Changes a refund at the server, and says what the page would be told. */
export function update(refund: Refund, over: Partial<Refund> = {}): Refund {
  const next = { ...refund, ...over, now: Date.now() + ++clock };
  const others = order().refunds.filter(({ id }) => id !== next.id);
  fake.refundOrder = { ...order(), refunds: [next, ...others] } satisfies RefundOrder;
  return next;
}

/** The money is back: now the points and the coupon follow, and there is a receipt. */
function complete(refund: Refund): Refund {
  const { base, member, orderNo, mode, tableNo, coupon } = order();
  const { full, amount, items, points, gross, fee, rounding, couponBack, method } = refund;
  const left = member && Math.max(member.points - points, 0);
  const done = { ...base!.done };
  for (const { key, qty } of items) done[key] = (done[key] ?? 0) + qty;
  fake.refundOrder = {
    ...order(),
    member: member && { ...member, points: left! },
    base: full ? null : { ...base!, refunded: base!.refunded + amount, done },
    isRefunded: full,
  } satisfies RefundOrder;
  const receipt = {
    branch: { name: { en: "KLCC", zh: "KLCC 店" }, address: { en: "Suria", zh: "阳光广场" } },
    ...{ orderNo, mode, tableNo, full, items, gross, fee, rounding, amount, points, couponBack },
    refundedAt: Date.now(),
    cashier: "Mei Lin",
    approvedBy: refund.approvedBy ?? "",
    method,
    coupon: refund.coupon,
    used: coupon,
  };
  fake.receipts.set(refund.id, {
    paper: { kind: "refund", refund: receipt },
    members: [],
    email: null,
    copied: { print: false, email: false },
  });
  return update(refund, {
    state: "completed",
    pointsLeft: left,
    endedBy: "Mei Lin",
    endedAt: Date.now(),
    receipt,
  });
}

/** Lets refunds be asked for, approved and finished the way the database does it. */
export function openRefunds(first: RefundOrder = makeRefundOrder(), { asker = "Mei Lin" } = {}) {
  fake.refundOrder = first;
  let wrong = 0;
  const known = (id: string) => order().refunds.find((one) => one.id === id)!;
  const ask = ({ items, reason, otherOrderNo, note, expected, requestId }: AskRequest) => {
    const open = order().refunds.find(({ state }) => isUnderWay(state));
    if (open) return { result: "open", refund: open } as const;
    const quote = refundQuote(order(), order().base!, items);
    if (!quote || quote.amount !== expected)
      return { result: "changed", amount: quote?.amount ?? 0 } as const;
    if (reason === "duplicate" && otherOrderNo !== "260615-0050")
      return { result: "no_other" } as const;
    const { items: lines, ...sums } = quote;
    return {
      result: "asked",
      refund: update({
        ...sums,
        id: requestId,
        orderId: order().id,
        branchId: order().branchId,
        state: "asked",
        method: order().base!.method,
        items: lines.map(({ line, qty }) => ({
          key: line.key,
          dishId: line.dishId,
          qty,
          price: line.unitPrice,
          name: line.name ?? null,
          options: line.options ?? null,
        })),
        reason,
        otherOrderNo: reason === "duplicate" ? otherOrderNo : null,
        note: note || null,
        pointsLeft: null,
        askedBy: asker,
        askedAt: Date.now(),
        approvedBy: null,
        approvedAt: null,
        endedBy: null,
        endedAt: null,
        silentUntil: null,
        reference: null,
        receipt: null,
        now: 0,
      }),
    } as const;
  };
  fake.askRefund.mockImplementation(async ({ data }: { data: AskRequest }): Promise<AskResult> =>
    ask(data),
  );
  type Approve = { data: { id: string; amount: number; pin: string } };
  fake.approveRefund.mockImplementation(async ({ data }: Approve): Promise<ApproveResult> => {
    const refund = known(data.id);
    if (refund.state !== "asked" || refund.amount !== data.amount)
      return { result: "changed", refund };
    if (wrong >= 5) return { result: "paused" };
    if (data.pin !== MANAGERS_PIN)
      return ++wrong < 5 ? { result: "wrong", left: 5 - wrong } : { result: "paused" };
    if (refund.askedBy === "Hana") return { result: "own" };
    return {
      result: "approved",
      refund: update(refund, {
        state: refund.method === "cash" ? "approved" : "sending",
        approvedBy: "Hana",
        approvedAt: Date.now(),
      }),
    };
  });
  type Act = { data: { id: string; action: RefundAction } };
  fake.actOnRefund.mockImplementation(async ({ data: { id, action } }: Act): Promise<Refund> => {
    const refund = known(id);
    const { state } = refund;
    if (action === "cancel" && ["asked", "approved", "failed"].includes(state))
      return update(refund, { state: "cancelled" });
    if (action === "returned" && state === "approved") return complete(refund);
    if (action === "again" && state === "failed") return update(refund, { state: "sending" });
    if (state !== "sending") return refund;
    if (action === "approve") return complete(refund);
    if (action === "decline") return update(refund, { state: "failed" });
    return update(refund, { silentUntil: Date.now() + 20_000 });
  });
  return { ask, complete };
}
