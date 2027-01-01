import { defaultChoices, lineKey, parseLineKey, unitPrice, type Choices } from "./cart";
import { DELIVERY_STEPS } from "./delivery";
import type { Text } from "./i18n";
import type { Dish } from "./menu";
import { isBilled, type Order } from "./order-types";
import { MYT, mytDayStart } from "./pickup";
import type { OrderLine } from "./pricing";

export const HISTORY_TABS = ["ongoing", "completed", "cancelled"] as const;
export type HistoryTab = (typeof HISTORY_TABS)[number];
export const HISTORY_MODES = ["all", "dinein", "takeaway", "pickup", "delivery"] as const;
export type HistoryMode = (typeof HISTORY_MODES)[number];
export const HISTORY_RANGES = ["all", "today", "7d", "30d", "90d"] as const;
export type HistoryRange = (typeof HISTORY_RANGES)[number];
export const HISTORY_PAGE_SIZE = 20;

export type HistoryFilter = {
  tab: HistoryTab;
  mode: HistoryMode;
  range: HistoryRange;
  query: string;
};

/** One customer's own visit at a table: their rounds only, never the whole table's. */
export type Visit = {
  id: string;
  paid: boolean;
  paidAt: number | null;
  startedAt: number;
  review: { food: number; experience: number; comment: string | null } | null;
};

/**
 * One entry in the history: a single order, or every round of one personal dining visit
 * (oldest round first). Rounds are grouped by the visit, never by the table number.
 */
export type OrderGroup = { key: string; at: number; visit: Visit | null; orders: Order[] };
export type HistoryPage = { groups: OrderGroup[]; more: boolean };

export type PaymentEntry = {
  orderId: string;
  method: string;
  outcome: string;
  /** In sen. */
  amount: number;
  reference: string | null;
  at: number;
  demo: boolean;
};
export type PointsEntry = { orderId: string; type: string; points: number; at: number };
export type CouponNote = {
  orderId: string;
  title: Text | null;
  /** True when the coupon went back to the member after a cancellation or refund. */
  restored: boolean;
};
export type OrderDetail = {
  group: OrderGroup;
  payments: PaymentEntry[];
  points: PointsEntry[];
  coupons: CouponNote[];
};

/** Where a date range starts, in Malaysia time; null for "all". */
export function rangeStart(range: HistoryRange, now: number): number | null {
  const day = 24 * 60 * 60_000;
  if (range === "today") return mytDayStart(now);
  if (range === "7d") return mytDayStart(now) - 6 * day;
  if (range === "30d") return mytDayStart(now) - 29 * day;
  if (range === "90d") return mytDayStart(now) - 89 * day;
  return null;
}

const CLOSED: readonly string[] = ["done", "cancelled", "delivery_failed"];
const STOPPED: readonly string[] = ["cancelled", "delivery_failed"];

/**
 * Which tab an entry belongs to; the database sorts entries the same way before paging. A dining
 * visit stays ongoing until it is paid at the counter, however long ago the table was left.
 */
export function groupTab(group: OrderGroup): HistoryTab {
  if (group.orders.every((o) => STOPPED.includes(o.status))) return "cancelled";
  if (group.orders.some((o) => !CLOSED.includes(o.status))) return "ongoing";
  if (group.visit && !group.visit.paid) return "ongoing";
  return "completed";
}

/** The orders of an entry that count; cancelled rounds of a visit are left out. */
export const countedOrders = ({ orders }: OrderGroup): Order[] =>
  orders.length > 1 ? orders.filter(isBilled) : orders;

/** What an entry adds up to. */
export function groupTotals(group: OrderGroup): {
  subtotal: number;
  discount: number;
  deliveryFee: number;
  total: number;
  items: number;
} {
  const totals = { subtotal: 0, discount: 0, deliveryFee: 0, total: 0, items: 0 };
  for (const order of countedOrders(group)) {
    totals.subtotal += order.subtotal;
    totals.discount += order.discount;
    totals.deliveryFee += order.deliveryFee;
    totals.total += order.total;
    totals.items += order.lines.reduce((sum, line) => sum + line.qty, 0);
  }
  return totals;
}

/** How much of what was paid for an entry has been given back. */
export function refundOf(group: OrderGroup): "none" | "some" | "all" {
  const orders = countedOrders(group);
  if (orders.length > 0 && orders.every((o) => o.payment === "refunded")) return "all";
  return orders.some((o) => o.refundedSen > 0) ? "some" : "none";
}

/** The Malaysia-time month of an instant, e.g. "2026-12". */
export function monthKey(at: number): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: MYT,
    year: "numeric",
    month: "2-digit",
  }).formatToParts(at);
  const year = parts.find((p) => p.type === "year")?.value ?? "";
  const month = parts.find((p) => p.type === "month")?.value ?? "";
  return `${year}-${month}`;
}

/** Entries under their month, keeping the order they came in (newest first). */
export function byMonth(groups: readonly OrderGroup[]): { month: string; groups: OrderGroup[] }[] {
  const months: { month: string; groups: OrderGroup[] }[] = [];
  for (const group of groups) {
    const month = monthKey(group.at);
    const last = months[months.length - 1];
    if (last && last.month === month) last.groups.push(group);
    else months.push({ month, groups: [group] });
  }
  return months;
}

/**
 * Whether an entry has a receipt, and of which kind. Only money that was actually taken gets one:
 * a paid or refunded order, or a dining visit paid at the counter. Unpaid never does.
 */
export function receiptKind(group: OrderGroup): "paid" | "refunded" | null {
  if (group.visit) {
    if (!group.visit.paid) return null;
    return refundOf(group) === "all" ? "refunded" : "paid";
  }
  const order = group.orders[0];
  if (!order) return null;
  if (order.payment === "paid") return "paid";
  if (order.payment === "refunded") return "refunded";
  return null;
}

/** Ids of the dishes whose English or Chinese name contains the search text. */
export function matchingDishIds(query: string, dishes: readonly Dish[]): string[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  return dishes
    .filter((d) => d.name.en.toLowerCase().includes(text) || d.name.zh.includes(text))
    .map((d) => d.id);
}

export type ReorderItem = {
  /** The line as it was ordered. */
  line: OrderLine;
  /** Today's price for one serving; the cart always uses this, never the old price. */
  priceNow: number;
};
export type ReorderCheck = {
  /** Still on the menu exactly as ordered. */
  ready: ReorderItem[];
  /** The dish is still sold but one of its chosen options is not: `standardKey` is the dish with today's standard options, offered only if the customer agrees. */
  optionGone: (ReorderItem & { standardKey: string; standardChoices: Choices })[];
  /** The dish is no longer on the menu. */
  dishGone: OrderLine[];
  /** Not sold at the branch that would make this order. */
  soldOut: OrderLine[];
};

/**
 * Checks an earlier order against today's menu before anything is put in the cart. Nothing is
 * swapped or dropped quietly: each line lands in exactly one list, and the customer decides.
 */
export function checkReorder(
  lines: readonly OrderLine[],
  dishes: readonly Dish[],
  soldOut: readonly string[],
): ReorderCheck {
  const check: ReorderCheck = { ready: [], optionGone: [], dishGone: [], soldOut: [] };
  for (const line of lines) {
    const { dishId, choices } = parseLineKey(line.key);
    const dish = dishes.find((d) => d.id === dishId);
    if (!dish) {
      check.dishGone.push(line);
      continue;
    }
    if (soldOut.includes(dishId)) {
      check.soldOut.push(line);
      continue;
    }
    const groups = dish.options ?? [];
    const intact =
      Object.keys(choices).length === groups.length &&
      groups.every((g) => g.choices.some((c) => c.id === choices[g.id])) &&
      lineKey(dishId, choices) === line.key;
    if (intact) {
      check.ready.push({ line, priceNow: unitPrice(dish, choices) });
      continue;
    }
    // Keep every option that still exists; only the missing ones fall back to the standard choice.
    const standardChoices: Choices = defaultChoices(dish);
    for (const group of groups) {
      const chosen = choices[group.id];
      if (chosen && group.choices.some((c) => c.id === chosen)) standardChoices[group.id] = chosen;
    }
    check.optionGone.push({
      line,
      priceNow: unitPrice(dish, standardChoices),
      standardKey: lineKey(dishId, standardChoices),
      standardChoices,
    });
  }
  return check;
}

/** The cart lines a reorder would add: every ready line, plus the option-changed ones the customer accepted. */
export function reorderLines(
  check: ReorderCheck,
  accepted: readonly string[],
): { key: string; qty: number }[] {
  return [
    ...check.ready.map((item) => ({ key: item.line.key, qty: item.line.qty })),
    ...check.optionGone
      .filter((item) => accepted.includes(item.line.key))
      .map((item) => ({ key: item.standardKey, qty: item.line.qty })),
  ];
}

/** Every line of an entry, the same dish and options from different rounds added together. */
export function mergeLines(orders: readonly Order[]): OrderLine[] {
  const merged = new Map<string, OrderLine>();
  for (const order of orders) {
    if (order.status === "cancelled") continue;
    for (const line of order.lines) {
      const had = merged.get(line.key);
      merged.set(line.key, had ? { ...had, qty: had.qty + line.qty } : line);
    }
  }
  return [...merged.values()];
}

/** How far an order has got, as "step n of total"; null when it is not on its way (unpaid, cancelled, failed). */
export function progressOf(
  order: Pick<Order, "mode" | "status" | "when">,
): { step: number; total: number } | null {
  const steps: readonly string[] =
    order.mode === "delivery"
      ? DELIVERY_STEPS
      : order.mode === "pickup" || order.mode === "takeaway"
        ? [order.when === "scheduled" ? "scheduled" : "confirmed", "preparing", "ready", "done"]
        : ["preparing", "ready", "done"];
  const at = steps.indexOf(order.status);
  return at < 0 ? null : { step: at + 1, total: steps.length };
}
