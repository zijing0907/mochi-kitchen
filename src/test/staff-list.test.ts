import { describe, expect, it } from "vitest";

import type { OpenOrder, OrderDetails } from "@/lib/staff";
import {
  goesBy,
  listOrders,
  readListed,
  sortOf,
  sortsFor,
  toNumber,
  TYPED_MAX,
  type Listed,
} from "@/lib/staff-list";
import { watch } from "@/lib/staff-watch";

import { ago, asOpen, makeDelivery, makeOrder, makeRound, makeTable } from "./staff-data";

const watchAll = (open: OpenOrder[]) => watch(open, {}, true, Date.now());
const table = makeTable("A03");
const booked = { when: "scheduled", collectAt: ago(-300) } as const;
/** One of each, and not in the order in which they came in. */
const orders: Record<string, OrderDetails> = {
  overdue: makeRound(table, { orderNo: "261230-0047", since: ago(30), startedAt: ago(25) }),
  fresh: makeRound(table, { orderNo: "261230-0052", since: ago(1), round: 2 }),
  ready: makeOrder({
    orderNo: "261230-0048",
    pickupNo: "P052",
    since: ago(20),
    status: "ready",
    readyAt: ago(1),
  }),
  delivery: makeDelivery({ orderNo: "261230-0050", since: ago(6) }),
  later: makeOrder({ orderNo: "261230-0030", pickupNo: "P060", since: ago(90), ...booked }),
};
const list = (listed: Listed) => {
  const watched = watchAll(Object.values(orders).map(asOpen));
  const { rows, counts } = listOrders(watched, listed);
  const name = (id: string) => Object.keys(orders).find((key) => orders[key]!.id === id);
  return { rows: rows.map(({ order }) => name(order.id)), counts };
};

describe("what stands in the address", () => {
  it("is read as far as it is known, and names the rest too", () => {
    expect(readListed({ show: "pickup", state: "history", q: "p05", sort: "oldest" })).toEqual({
      show: "pickup",
      state: "history",
      q: "p05",
      sort: "oldest",
    });
    // The router would keep a word that is not named here.
    const nothing = readListed({ show: "express", state: 5, q: "  ", sort: "cheapest" });
    expect(Object.entries(nothing)).toEqual([
      ["show", undefined],
      ["state", undefined],
      ["q", undefined],
      ["sort", undefined],
    ]);
  });

  it("can be a number that somebody typed, and is never endless", () => {
    expect(readListed({ q: 47 }).q).toBe("47");
    expect(readListed({ q: "7".repeat(500) }).q).toHaveLength(TYPED_MAX);
    expect(readListed({ q: { $ne: null } }).q).toBeUndefined();
  });

  it("sorts by what is most pressing, but the history by time", () => {
    expect(sortOf({})).toBe("urgent");
    expect(sortOf({ state: "ready", sort: "oldest" })).toBe("oldest");
    expect(sortsFor("history")).toEqual(["newest", "oldest"]);
    expect(sortOf({ state: "history" })).toBe("newest");
    expect(sortOf({ state: "history", sort: "urgent" })).toBe("newest");
  });
});

describe("what somebody types", () => {
  it.each([
    ["a03", "A03"],
    ["table a03", "A03"],
    [" Pickup P052 ", "P052"],
    ["#0047", "0047"],
    ["order 261230-0047", "261230-0047"],
    // As typed on a Chinese keyboard.
    ["Ａ０３", "A03"],
    ["", null],
    ["   ", null],
    ["Table", null],
    // No order goes by any of these.
    ["奶茶", ""],
    ["%", ""],
    ["*,id.neq.1", "IDNEQ1"],
  ])("%j is the number %j", (typed, number) => {
    expect(toNumber(typed)).toBe(number);
  });

  const order = {
    mode: "pickup",
    orderNo: "261230-0047",
    pickupNo: "P052",
    tableNo: null,
  } as const;
  it.each([
    ["261230-0047", true],
    ["2612", true],
    ["0047", true],
    ["47", true],
    ["P052", true],
    ["52", true],
    // The day is the same for every order of a day, so its middle finds nothing.
    ["30", false],
    ["1230-0047", false],
    ["P053", false],
    ["", false],
  ])("%j finds an order: %s", (number, found) => {
    expect(goesBy(order, number)).toBe(found);
  });

  it("finds a table, and an order from before the numbers had a day", () => {
    const old = {
      mode: "dinein",
      orderNo: "12291234",
      pickupNo: null,
      tableNo: "TERRACE1",
    } as const;
    expect(goesBy(old, "RACE")).toBe(true);
    expect(goesBy(old, "1229")).toBe(true);
    expect(goesBy(old, "1234")).toBe(false);
  });

  it("finds what the counter sold by the number it is called by", () => {
    const sold = {
      mode: "takeaway",
      orderNo: "261230-0012",
      pickupNo: null,
      tableNo: null,
    } as const;
    for (const typed of ["T012", "T12", "T0012", "012", "12"])
      expect(goesBy(sold, typed)).toBe(true);
    expect(goesBy(sold, "T013")).toBe(false);
    // An online pickup of the same day has a number of its own.
    expect(goesBy(order, "T047")).toBe(false);
  });
});

describe("the tabs", () => {
  const counts = { active: 4, new: 2, preparing: 1, ready: 1, scheduled: 1 };

  it("have every open order under exactly one, and those to do now under Active too", () => {
    expect(list({})).toEqual({ rows: ["overdue", "delivery", "fresh", "ready"], counts });
    expect(list({ state: "new" })).toEqual({ rows: ["delivery", "fresh"], counts });
    expect(list({ state: "preparing" }).rows).toEqual(["overdue"]);
    expect(list({ state: "ready" }).rows).toEqual(["ready"]);
    expect(list({ state: "scheduled" }).rows).toEqual(["later"]);
    // What is over comes from the server.
    expect(list({ state: "history" })).toEqual({ rows: [], counts });
  });

  it("count what opening them would show, also with a type or a number chosen", () => {
    const pickups = list({ show: "pickup" });
    expect(pickups.rows).toEqual(["ready"]);
    expect(pickups.counts).toEqual({ active: 1, new: 0, preparing: 0, ready: 1, scheduled: 1 });
    const found = list({ q: "table a03", state: "new" });
    expect(found.rows).toEqual(["fresh"]);
    expect(found.counts).toEqual({ active: 2, new: 1, preparing: 1, ready: 0, scheduled: 0 });
    expect(list({ q: "奶茶" }).counts.active).toBe(0);
  });
});

it("sorts by when an order came in, if somebody wants that", () => {
  expect(list({ sort: "oldest" }).rows).toEqual(["overdue", "ready", "delivery", "fresh"]);
  expect(list({ sort: "newest" }).rows).toEqual(["fresh", "delivery", "ready", "overdue"]);
});

it("keeps two that came in at once in the same order every time", () => {
  const at = ago(5);
  const twins = ["261230-0061", "261230-0062"].map((orderNo) =>
    asOpen(makeOrder({ orderNo, since: at })),
  );
  const numbers = (sort: Listed["sort"], given: typeof twins) =>
    listOrders(watchAll(given), { sort }).rows.map(({ order }) => order.orderNo.slice(-2));
  for (const given of [twins, twins.slice().reverse()]) {
    expect(numbers("oldest", given)).toEqual(["61", "62"]);
    expect(numbers("newest", given)).toEqual(["62", "61"]);
  }
});
