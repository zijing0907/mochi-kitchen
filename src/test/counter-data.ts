import { checkHeld, type CounterMember, type HeldOrder, type MemberCoupon } from "@/lib/counter";
import type {
  BilledOrder,
  CounterBill,
  CounterPayment,
  OpenTable,
  Receipt,
  UsedCoupon,
} from "@/lib/counter-pay";
import { allDishes } from "@/lib/menu";
import { priceCart } from "@/lib/pricing";
import type { ReceiptInfo } from "@/lib/receipt";

import { ago, KLCC, nextId } from "./staff-data";

/** What the counter works with, for tests; each one sets only what it is about. */

export const makeCoupon = (over: Partial<MemberCoupon> = {}): MemberCoupon => ({
  id: "c0000000-0000-4000-8000-000000000005",
  amountOff: 5,
  minSpend: 30,
  usedAt: null,
  kind: "fixed",
  title: null,
  expiresAt: null,
  voidedAt: null,
  percentOff: null,
  maxDiscount: null,
  modes: null,
  cats: null,
  source: "welcome",
  heldFor: null,
  ...over,
});
export const WELCOME_5 = makeCoupon();
export const WELCOME_10 = makeCoupon({
  id: "c0000000-0000-4000-8000-000000000010",
  amountOff: 10,
  minSpend: 60,
});

export const JIA_HUI: CounterMember = {
  id: "e0000000-0000-4000-8000-000000000001",
  name: "Jia Hui",
  phone: "012 ••• 4821",
  code: "MLK-K7P3-W82N",
  avatar: "bear3",
  tier: { code: "little", name: { en: "Little Bear", zh: "小熊" }, multiplier: 1 },
  points: 120,
  coupons: [WELCOME_5, WELCOME_10],
};

/** An order on hold: a latte and a toast for whoever is waiting outside. */
export const makeHeld = (
  number: string,
  { unsold = [], ...over }: Partial<HeldOrder> & { unsold?: string[] } = {},
): HeldOrder => {
  const lines = over.lines ?? [
    { key: "latte|shot:single|sugar:100", qty: 1, price: 22 },
    { key: "toast", qty: 1, price: 18 },
  ];
  const mode = over.mode ?? "takeaway";
  return {
    id: `d0000000-0000-4000-8000-0000000000${number.slice(1)}`,
    number,
    mode,
    tableNo: null,
    onBill: false,
    name: null,
    member: null,
    lines,
    note: "",
    total: lines.reduce((sum, { qty, price }) => sum + qty * price, 0),
    heldAt: ago(5),
    heldBy: "Mei Lin",
    check: checkHeld({ mode, lines }, unsold, null, false),
    ended: null,
    ...over,
  };
};

/** A round on a bill, with the menu's own prices. `less` is what a coupon took off. */
export const makeBilled = (
  cart: Record<string, number>,
  { less = 0, ...over }: Partial<BilledOrder> & { less?: number; coupon?: UsedCoupon } = {},
): BilledOrder => {
  const { lines, subtotal } = priceCart(cart, allDishes) ?? { lines: [], subtotal: 0 };
  const id = nextId();
  return {
    id,
    orderNo: `260615-${id.slice(-4)}`,
    mode: "dinein",
    placedAt: ago(20),
    lines,
    subtotal,
    discount: less,
    total: subtotal - less,
    coupon: null,
    ...over,
  };
};
/** One customer's bill. It is a guest's, and nobody has paid it. */
export const makeCounterBill = (
  no: number,
  orders: BilledOrder[],
  over: Partial<CounterBill> = {},
): CounterBill => {
  const sum = (of: "subtotal" | "discount" | "total") =>
    orders.reduce((all, order) => all + order[of], 0);
  return {
    id: nextId(),
    no,
    member: null,
    hasCoupon: sum("discount") > 0,
    orders,
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    total: sum("total"),
    since: orders[0]!.placedAt,
    paidAt: null,
    payment: null,
    ...over,
  };
};
export const makeOpenTable = (tableNo: string, bills: CounterBill[]): OpenTable => ({
  id: nextId(),
  tableNo,
  bills,
});

/** What somebody paid for in cash at KLCC, and nothing was given back of it. Without a member it is a guest's. */
export const makeReceipt = (
  bills: { orders: BilledOrder[]; tableNo?: string; points?: number }[],
  { member, ...over }: Partial<Receipt> & { member?: string } = {},
): ReceiptInfo => {
  const amount = bills.flatMap(({ orders }) => orders).reduce((sum, { total }) => sum + total, 0);
  const paid: Receipt = {
    branch: {
      name: { en: "Mochi's KLCC", zh: "麻薯 KLCC 店" },
      address: { en: "Suria", zh: "阳光" },
    },
    cashier: "Mei Lin",
    paidAt: Date.now(),
    method: "cash",
    amount: amount * 100,
    received: amount * 100,
    change: 0,
    bills: bills.map(({ orders, tableNo = null, points }) => ({
      orders,
      tableNo,
      points: points ? { earned: points, balance: 120 + points } : null,
    })),
    ...over,
  };
  return {
    paper: { kind: "paid", paid },
    members: member
      ? [
          {
            name: member,
            avatar: "bear3",
            tier: { en: "Little Bear", zh: "小熊" },
            points: paid.bills[0]!.points,
          },
        ]
      : [],
    email: member ? "j•••@example.com" : null,
    copied: { print: false, email: false },
  };
};

let looked = 0;
/** A payment as the server tells about it: a card that nobody has held to the terminal yet. */
export const makePayment = (over: Partial<CounterPayment> = {}): CounterPayment => ({
  id: nextId(),
  branchId: KLCC,
  state: "waiting",
  method: "card",
  amount: 2800,
  received: null,
  change: null,
  startedAt: Date.now(),
  endsAt: Date.now() + 180_000,
  settledAt: null,
  reference: null,
  cashier: "Mei Lin",
  cartId: null,
  takeaway: null,
  orderId: null,
  bills: [],
  receipt: null,
  members: null,
  // Every answer is a little newer than the one before.
  now: Date.now() + ++looked,
  ...over,
});
