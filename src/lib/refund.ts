import type { UsedCoupon } from "./counter-pay";
import type { Text } from "./i18n";
import type { Mode, PaidWith } from "./menu";
import type { OrderLine } from "./pricing";
import type { RefundItem, RefundReceipt } from "./receipt";

// Giving money back for an order. A cashier asks for it, a manager approves that one refund with their PIN, and only
// when the money was returned do the points and the coupon follow. Amounts are in sen.

export const REFUND_REASONS = [
  "duplicate",
  "wrong_item",
  "quality",
  "sold_out",
  "changed_mind",
  "not_delivered",
  "other",
] as const;
export type RefundReason = (typeof REFUND_REASONS)[number];
export const MAX_REFUND_NOTE = 200;

/** How many of each line, by its key. */
export type RefundItems = Record<string, number>;

/**
 * asked: waits for a manager. approved: the cash has to be handed over. sending: the bank was asked to pay it back.
 * failed: the bank refused, and nothing was given back.
 */
export type RefundState = "asked" | "approved" | "sending" | "failed" | "completed" | "cancelled";
export const isUnderWay = (state: RefundState): boolean =>
  state !== "completed" && state !== "cancelled";

export type Refund = {
  id: string;
  orderId: string;
  branchId: string;
  state: RefundState;
  method: PaidWith;
  /** Everything that was left, so the coupon goes back too. */
  full: boolean;
  items: RefundItem[];
  reason: RefundReason;
  otherOrderNo: string | null;
  note: string | null;
  gross: number;
  coupon: number;
  fee: number;
  rounding: number;
  amount: number;
  /** How many points it takes back; once it is completed, how many it really took. */
  points: number;
  /** What the member had after that. */
  pointsLeft: number | null;
  couponBack: boolean;
  askedBy: string;
  askedAt: number;
  approvedBy: string | null;
  approvedAt: number | null;
  endedBy: string | null;
  endedAt: number | null;
  /** The bank did not answer; it is asked again then. */
  silentUntil: number | null;
  reference: string | null;
  receipt: RefundReceipt | null;
  /** The server's clock. */
  now: number;
};

/** What can still be given back of an order. */
export type Refundable = {
  method: PaidWith;
  paid: number;
  refunded: number;
  /** How many of each line were given back. */
  done: RefundItems;
};
/** An order, for giving money back. Its own amounts are whole Ringgit, as everywhere. */
export type RefundOrder = {
  id: string;
  branchId: string;
  orderNo: string;
  mode: Mode;
  tableNo: string | null;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  coupon: UsedCoupon | null;
  paidAt: number;
  /** Who took the money; null for what was paid for online. */
  cashier: string | null;
  member: {
    name: string | null;
    avatar: string;
    tier: Text;
    points: number;
    /** How many points they get for each Ringgit of this order. */
    multiplier: number;
    /** Whether they have the points of this order, get them when it is over, or get none. */
    earned: "awarded" | "pending" | "none";
  } | null;
  /** Null when it is not paid for, or nothing is left of it. */
  base: Refundable | null;
  /** Everything was given back. */
  isRefunded: boolean;
  /** The last one first. */
  refunds: Refund[];
};

export type Quote = {
  items: { line: OrderLine; qty: number }[];
  full: boolean;
  gross: number;
  /** What the items' share of the coupon is. */
  coupon: number;
  fee: number;
  rounding: number;
  amount: number;
  points: number;
  couponBack: boolean;
};
type Quoted = Pick<
  RefundOrder,
  "lines" | "subtotal" | "discount" | "deliveryFee" | "coupon" | "member"
>;

/** How many of a line are still there to give back. */
export const stillThere = ({ key, qty }: OrderLine, { done }: Refundable): number =>
  qty - (done[key] ?? 0);

/** a / b, rounded like the database does: whole numbers in and out, and a half goes up. */
const share = (a: number, b: number) => Math.floor((2 * a + b) / (2 * b));

/**
 * What a refund of these items comes to, or of everything that is left (null). Only for showing it: the database
 * works it out again (refund_quote) and refuses anything else. Null when there is nothing to give back.
 */
export function refundQuote(
  { lines, subtotal, discount, deliveryFee, coupon, member }: Quoted,
  base: Refundable,
  wanted: RefundItems | null,
): Quote | null {
  const items = lines.flatMap((line) => {
    const there = stillThere(line, base);
    const qty = wanted ? Math.min(wanted[line.key] ?? 0, there) : there;
    return qty > 0 ? [{ line, qty }] : [];
  });
  const left = base.paid - base.refunded;
  if ((wanted && items.length === 0) || left <= 0) return null;
  const full = lines.every(
    (line) => (items.find((item) => item.line === line)?.qty ?? 0) === stillThere(line, base),
  );
  const gross = items.reduce((sum, { line, qty }) => sum + qty * line.unitPrice * 100, 0);
  const off = subtotal > 0 ? share(gross * discount, subtotal) : 0;
  const net = gross - off;
  const fee = full ? deliveryFee * 100 : 0;
  // The last refund gives back whatever is left; before that, cash is rounded to 5 sen.
  const amount = full
    ? left
    : Math.min(base.method === "cash" ? Math.round(net / 5) * 5 : net, left - deliveryFee * 100);
  // The points that go with the money that stays, as if only that had been paid.
  const kept = Math.max((subtotal - discount) * 100 - base.refunded, 0);
  const pointsOf = (sen: number) =>
    Math.floor((sen * Math.round((member?.multiplier ?? 0) * 100)) / 10_000);
  return {
    items,
    full,
    gross,
    coupon: off,
    fee,
    rounding: amount - net - fee,
    amount,
    points:
      !member || member.earned === "none"
        ? 0
        : pointsOf(kept) - (full ? 0 : pointsOf(Math.max(kept - amount, 0))),
    couponBack: full && coupon !== null && member !== null,
  };
}

export type AskResult =
  | { result: "asked" | "open"; refund: Refund }
  | { result: "changed"; amount: number }
  | { result: "forbidden" | "gone" | "refunded" | "nothing" | "no_other" | "failed" };

/**
 * Why a PIN approved nothing: a wrong one, too many of them, whoever asked for it themselves ("own"), or the manager
 * whose own it has to be has none yet ("none").
 */
export type PinTrouble = { result: "wrong"; left: number } | { result: "paused" | "own" | "none" };
export type ApproveResult =
  | { result: "approved" | "changed"; refund: Refund }
  | PinTrouble
  | { result: "forbidden" | "failed" };

/** What can be done with a refund. The last four are what the demo's pretend bank answers. */
export const REFUND_ACTIONS = [
  "look",
  "cancel",
  "returned",
  "again",
  "approve",
  "decline",
  "lost_approve",
  "lost_decline",
] as const;
export type RefundAction = (typeof REFUND_ACTIONS)[number];
