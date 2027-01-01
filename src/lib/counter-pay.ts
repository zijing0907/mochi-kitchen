import type { CounterMethod, PaymentState } from "./counter";
import type { Text } from "./i18n";
import type { Mode, PaidWith } from "./menu";
import type { Coupon, OrderLine } from "./pricing";

// Bills and payments at the counter. An order's own amounts are whole Ringgit, as everywhere; what is paid,
// received and given back is in sen.

/** What a coupon is called on a bill or a receipt. */
export type UsedCoupon = Pick<Coupon, "title" | "amountOff" | "source">;
/** An order as a bill or a receipt lists it. */
export type BilledOrder = {
  id: string;
  orderNo: string;
  mode: Mode;
  placedAt: number;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  total: number;
  coupon: UsedCoupon | null;
};

/** One customer's own bill at a table, with all their rounds. */
export type CounterBill = {
  id: string;
  /** Its place at the table: "Bill 1". It stays the same until everybody there has paid. */
  no: number;
  /** Whose it is; null for a guest's. */
  member: { id: string; name: string | null } | null;
  hasCoupon: boolean;
  /** The first round first, without those that were cancelled. */
  orders: BilledOrder[];
  subtotal: number;
  discount: number;
  total: number;
  /** When its first round was placed. */
  since: number;
  paidAt: number | null;
  /** The payment that it was, or is being, paid with. */
  payment: { id: string; cashier: string; mine: boolean } | null;
};
export type OpenTable = { id: string; tableNo: string; bills: CounterBill[] };
/** The tables with a bill to be paid, and the time on the server's clock. */
export type OpenBills = { at: number; tables: OpenTable[] };

/**
 * The bills of the people who sit at a table now, the first one first: those that are unpaid, and those that were
 * paid while somebody there still had to. Whoever left before the others came is not among them.
 */
export function sitting<T extends Pick<CounterBill, "id" | "since" | "paidAt">>(
  bills: readonly T[],
): T[] {
  let now: T[] = [];
  let until = -Infinity;
  for (const bill of [...bills].sort((a, b) => a.since - b.since || a.id.localeCompare(b.id))) {
    if (bill.since > until) now = [];
    now.push(bill);
    until = Math.max(until, bill.paidAt ?? Infinity);
  }
  return now;
}

export const unpaid = (bills: readonly CounterBill[]): CounterBill[] =>
  bills.filter(({ paidAt }) => paidAt === null);
/** What bills come to together, in Ringgit. */
export const sumOf = (bills: readonly Pick<CounterBill, "total">[]): number =>
  bills.reduce((sum, { total }) => sum + total, 0);

export type BillChange = {
  bill: number;
  key: string;
  line: OrderLine | null;
  /** For what a coupon took off, or gives back. */
  coupon: UsedCoupon | null;
  /** Below zero for what is not on the bill any more. */
  amount: number;
};
/** What is different on these bills since they were looked at; null when they are still the same. */
export function billChanges(before: readonly CounterBill[], now: readonly CounterBill[]) {
  const rows: BillChange[] = [];
  let addedAt: number | null = null;
  for (const bill of now) {
    const old = before.find(({ id }) => id === bill.id)?.orders ?? [];
    const list = (orders: BilledOrder[], sign: 1 | -1) => {
      for (const { id, lines, discount, coupon } of orders) {
        for (const line of lines) {
          const amount = sign * line.qty * line.unitPrice;
          rows.push({ bill: bill.no, key: `${id}|${line.key}`, line, coupon: null, amount });
        }
        if (discount > 0)
          rows.push({ bill: bill.no, key: id, line: null, coupon, amount: -sign * discount });
      }
    };
    const added = bill.orders.filter(({ id }) => !old.some((one) => one.id === id));
    list(added, 1);
    list(
      old.filter(({ id }) => !bill.orders.some((one) => one.id === id)),
      -1,
    );
    addedAt = Math.max(addedAt ?? 0, ...added.map(({ placedAt }) => placedAt)) || null;
  }
  return rows.length > 0 ? { rows, addedAt } : null;
}

/** The most cash that is taken for one payment. */
export const MAX_CASH = 10_000_00;
/** What customers are likely to give: the next full 10, 50 and 100 above the amount. */
export function quickCash(amount: number): number[] {
  const next = (step: number) => (Math.floor(amount / step) + 1) * step;
  const found = [...new Set([next(10_00), next(50_00), next(100_00)])].sort((a, b) => a - b);
  while (found.length < 3) found.push(found.at(-1)! + 50_00);
  return found;
}

/** Everything a receipt says, as it was when the money was taken. */
export type Receipt = {
  branch: { name: Text; address: Text };
  /** Null for what was paid for online. */
  cashier: string | null;
  paidAt: number;
  /** Null when nobody wrote down how. */
  method: PaidWith | null;
  amount: number;
  received: number | null;
  change: number | null;
  bills: {
    tableNo: string | null;
    /** What a member got for it, and had after that if somebody was there to see it. */
    points: { earned: number; balance: number | null } | null;
    orders: BilledOrder[];
  }[];
};

/** A payment as the server knows it. Only the server says whether it succeeded. */
export type CounterPayment = {
  id: string;
  branchId: string;
  state: PaymentState;
  method: CounterMethod;
  amount: number;
  received: number | null;
  change: number | null;
  startedAt: number;
  /** When the terminal or the QR code stops waiting. */
  endsAt: number | null;
  settledAt: number | null;
  reference: string | null;
  cashier: string;
  /** The open order it is for, or the bills. */
  cartId: string | null;
  takeaway: { lines: OrderLine[]; subtotal: number; discount: number } | null;
  orderId: string | null;
  bills: string[];
  receipt: Receipt | null;
  /** The members' names, by order. */
  members: Record<string, string | null> | null;
  /** The server's clock. */
  now: number;
};

/** What somebody can do with a payment that is running. All but the first two are the demo's pretend answers. */
export const PAYMENT_ACTIONS = [
  "look",
  "cancel",
  "approve",
  "decline",
  "lost_approve",
  "lost_decline",
] as const;
export type PaymentAction = (typeof PAYMENT_ACTIONS)[number];

export type StartResult =
  | { result: "started"; payment: CounterPayment }
  /** Somebody else is taking the money, or has. */
  | { result: "busy"; paymentId: string; cashier: string }
  | { result: "unsold"; dishes: string[] }
  | { result: "changed"; amount: number }
  | {
      result:
        | "forbidden"
        | "invalid"
        | "gone"
        | "paid"
        | "sent"
        | "member"
        | "coupon"
        | "short"
        | "failed";
    };
