import { describe, expect, it } from "vitest";

import { allDishes, type Dish } from "@/lib/menu";
import {
  byMonth,
  checkReorder,
  groupTab,
  groupTotals,
  matchingDishIds,
  mergeLines,
  monthKey,
  progressOf,
  rangeStart,
  receiptKind,
  refundOf,
  reorderLines,
  type OrderGroup,
  type Visit,
} from "@/lib/order-history";
import type { Order } from "@/lib/order-types";
import type { OrderLine } from "@/lib/pricing";

import { makeOrder } from "./order-fixture";

const visit = (over: Partial<Visit> = {}): Visit => ({
  id: "s1",
  paid: false,
  paidAt: null,
  startedAt: 1,
  review: null,
  ...over,
});
const group = (orders: Order[], v: Visit | null = null, at = 1): OrderGroup => ({
  key: v?.id ?? orders[0]?.id ?? "g",
  at,
  visit: v,
  orders,
});
const online = (over: Partial<Order>): Order =>
  makeOrder({ mode: "pickup", tableNo: null, sessionId: null, payment: "paid", ...over });

describe("which tab an entry belongs to", () => {
  it("keeps an unpaid online order and one being made under Ongoing", () => {
    expect(groupTab(group([online({ status: "awaiting_payment", payment: "pending" })]))).toBe(
      "ongoing",
    );
    expect(groupTab(group([online({ status: "scheduled" })]))).toBe("ongoing");
    expect(groupTab(group([online({ mode: "delivery", status: "on_the_way" })]))).toBe("ongoing");
  });

  it("puts a collected or delivered order under Completed", () => {
    expect(groupTab(group([online({ status: "done" })]))).toBe("completed");
  });

  it("puts cancelled orders and failed deliveries under Cancelled", () => {
    expect(groupTab(group([online({ status: "cancelled", payment: "refunded" })]))).toBe(
      "cancelled",
    );
    expect(groupTab(group([online({ mode: "delivery", status: "delivery_failed" })]))).toBe(
      "cancelled",
    );
  });

  it("keeps a served dining visit under Ongoing until it is paid at the counter", () => {
    const served = [makeOrder({ status: "done" }), makeOrder({ id: "o2", status: "done" })];
    expect(groupTab(group(served, visit({ paid: false })))).toBe("ongoing");
    expect(groupTab(group(served, visit({ paid: true })))).toBe("completed");
  });
});

describe("what an entry adds up to", () => {
  it("adds every round of a visit and leaves a cancelled round out", () => {
    const rounds = [
      makeOrder({ subtotal: 20, total: 15, discount: 5, lines: [line("latte", 2, 10)] }),
      makeOrder({ id: "o2", subtotal: 9, total: 9, lines: [line("bun", 1, 9)] }),
      makeOrder({ id: "o3", status: "cancelled", subtotal: 50, total: 50 }),
    ];
    expect(groupTotals(group(rounds, visit()))).toEqual({
      subtotal: 29,
      discount: 5,
      deliveryFee: 0,
      total: 24,
      items: 3,
    });
  });

  it("keeps a round that was paid for and then refunded", () => {
    const rounds = [
      makeOrder({ subtotal: 20, total: 20 }),
      makeOrder({ id: "o2", status: "cancelled", payment: "refunded", subtotal: 9, total: 9 }),
    ];
    expect(groupTotals(group(rounds, visit({ paid: true }))).total).toBe(29);
  });

  it("adds the same line from different rounds together", () => {
    const rounds = [
      makeOrder({ lines: [line("latte", 1, 10)] }),
      makeOrder({ id: "o2", lines: [line("latte", 2, 10), line("bun", 1, 9)] }),
    ];
    expect(mergeLines(rounds).map((l) => [l.key, l.qty])).toEqual([
      ["latte", 3],
      ["bun", 1],
    ]);
  });
});

describe("months and date ranges use Malaysia time", () => {
  it("counts 31 Dec 16:30 UTC as January in Malaysia", () => {
    expect(monthKey(Date.UTC(2026, 11, 31, 16, 30))).toBe("2027-01");
    expect(monthKey(Date.UTC(2026, 11, 31, 15, 30))).toBe("2026-12");
  });

  it("groups entries by month, newest first as given", () => {
    const dec = group([online({ id: "a" })], null, Date.UTC(2026, 11, 20));
    const dec2 = group([online({ id: "b" })], null, Date.UTC(2026, 11, 2));
    const nov = group([online({ id: "c" })], null, Date.UTC(2026, 10, 28));
    expect(byMonth([dec, dec2, nov]).map((m) => [m.month, m.groups.length])).toEqual([
      ["2026-12", 2],
      ["2026-11", 1],
    ]);
  });

  it("starts Today at Malaysia midnight and Last 7 days six days before it", () => {
    const now = Date.UTC(2026, 11, 25, 20, 0); // 04:00 on 26 Dec in Malaysia
    const midnight = Date.UTC(2026, 11, 25, 16, 0);
    expect(rangeStart("today", now)).toBe(midnight);
    expect(rangeStart("7d", now)).toBe(midnight - 6 * 86_400_000);
    expect(rangeStart("all", now)).toBeNull();
  });
});

describe("receipts", () => {
  it("gives no receipt for an unpaid or expired online order", () => {
    expect(
      receiptKind(group([online({ status: "awaiting_payment", payment: "pending" })])),
    ).toBeNull();
    expect(receiptKind(group([online({ status: "cancelled", payment: "void" })]))).toBeNull();
  });

  it("gives a paid receipt for a paid order and a refunded one after a refund", () => {
    expect(receiptKind(group([online({ status: "done", payment: "paid" })]))).toBe("paid");
    expect(receiptKind(group([online({ status: "cancelled", payment: "refunded" })]))).toBe(
      "refunded",
    );
  });

  it("gives a dining visit a receipt only once it is paid at the counter", () => {
    const served = [makeOrder({ status: "done" })];
    expect(receiptKind(group(served, visit({ paid: false })))).toBeNull();
    expect(receiptKind(group(served, visit({ paid: true })))).toBe("paid");
  });

  it("makes it a refunded one only when all of a visit was given back", () => {
    const back = { payment: "refunded", refundedSen: 2_000 } as const;
    const all = [
      makeOrder({ status: "done", ...back }),
      makeOrder({ status: "cancelled", ...back }),
    ];
    const paid = visit({ paid: true });
    expect(receiptKind(group(all, paid))).toBe("refunded");
    expect(receiptKind(group([...all, makeOrder({ status: "done" })], paid))).toBe("paid");
  });
});

describe("how much was given back", () => {
  const back = { payment: "refunded", refundedSen: 2_000 } as const;
  it.each([
    ["none", [online({})]],
    ["some", [online({ refundedSen: 1_775 })]],
    ["all", [online(back)]],
    ["some", [makeOrder({}), makeOrder(back)]],
    // Nobody paid for a round that was cancelled before the bill was.
    ["all", [makeOrder({ status: "cancelled" }), makeOrder({ status: "cancelled", ...back })]],
    ["none", [makeOrder({}), makeOrder({ status: "cancelled" })]],
  ] as const)("is %s", (much, orders) => {
    expect(refundOf(group([...orders]))).toBe(much);
  });
});

describe("progress", () => {
  it("counts the steps of each order type and none for an unpaid or cancelled order", () => {
    expect(progressOf({ mode: "pickup", status: "preparing", when: "asap" })).toEqual({
      step: 2,
      total: 4,
    });
    expect(progressOf({ mode: "delivery", status: "on_the_way", when: "asap" })).toEqual({
      step: 6,
      total: 8,
    });
    expect(progressOf({ mode: "takeaway", status: "confirmed", when: "asap" })).toEqual({
      step: 1,
      total: 4,
    });
    expect(progressOf({ mode: "dinein", status: "ready", when: "asap" })).toEqual({
      step: 2,
      total: 3,
    });
    expect(progressOf({ mode: "pickup", status: "awaiting_payment", when: "asap" })).toBeNull();
    expect(progressOf({ mode: "pickup", status: "cancelled", when: "asap" })).toBeNull();
  });
});

function line(key: string, qty: number, unitPrice: number): OrderLine {
  const [dishId = "", ...parts] = key.split("|");
  const choices = Object.fromEntries(parts.map((p) => p.split(":") as [string, string]));
  return { key, dishId, choices, qty, unitPrice };
}

const SIZE = {
  id: "size",
  name: { en: "Size", zh: "杯型" },
  choices: [
    { id: "regular", name: { en: "Regular", zh: "中杯" }, extra: 0 },
    { id: "large", name: { en: "Large", zh: "大杯" }, extra: 2 },
  ],
};
const menu: Dish[] = [
  {
    id: "latte",
    name: { en: "Latte", zh: "拿铁" },
    desc: { en: "", zh: "" },
    price: 12,
    image: "",
    options: [SIZE],
  },
  { id: "bun", name: { en: "Butter bun", zh: "奶油包" }, desc: { en: "", zh: "" }, price: 9, image: "" },
];

describe("ordering again", () => {
  it("adds a line that is still on the menu, at today's price", () => {
    const check = checkReorder([line("latte|size:large", 2, 11)], menu, []);
    expect(check.ready).toHaveLength(1);
    expect(check.ready[0]?.priceNow).toBe(14);
    expect(reorderLines(check, [])).toEqual([{ key: "latte|size:large", qty: 2 }]);
  });

  it("never adds a dish that left the menu", () => {
    const check = checkReorder([line("mooncake", 1, 20)], menu, []);
    expect(check.dishGone).toHaveLength(1);
    expect(reorderLines(check, [])).toEqual([]);
  });

  it("never adds a dish the chosen store does not sell", () => {
    const check = checkReorder([line("bun", 1, 9), line("latte|size:regular", 1, 12)], menu, [
      "bun",
    ]);
    expect(check.soldOut.map((l) => l.key)).toEqual(["bun"]);
    expect(reorderLines(check, [])).toEqual([{ key: "latte|size:regular", qty: 1 }]);
  });

  it("holds back a line whose option is gone until the customer accepts the standard one", () => {
    const check = checkReorder([line("latte|size:venti", 3, 15)], menu, []);
    expect(check.ready).toHaveLength(0);
    expect(check.optionGone[0]?.standardKey).toBe("latte|size:regular");
    // Not accepted: nothing is swapped in quietly.
    expect(reorderLines(check, [])).toEqual([]);
    // Accepted by the customer: the standard option, same quantity.
    expect(reorderLines(check, ["latte|size:venti"])).toEqual([
      { key: "latte|size:regular", qty: 3 },
    ]);
  });

  it("holds back a line saved before the dish had options", () => {
    const check = checkReorder([line("latte", 1, 12)], menu, []);
    expect(check.optionGone).toHaveLength(1);
    expect(reorderLines(check, [])).toEqual([]);
  });

  it("finds dishes by English or Chinese name for the search", () => {
    expect(matchingDishIds("LATT", menu)).toEqual(["latte"]);
    expect(matchingDishIds("奶油", menu)).toEqual(["bun"]);
    expect(matchingDishIds("  ", menu)).toEqual([]);
    expect(matchingDishIds("latte", allDishes).length).toBeGreaterThan(0);
  });
});
