import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  asksAgainIn,
  handoverNews,
  listHandover,
  needsManager,
  placeOf,
  progressOf,
  readHandoverSearch,
  riderDelay,
  RIDERS_MS,
  undoLeft,
  type HandoverBoard,
  type HandoverOrder,
} from "@/lib/handover";

import { makeFailed, makeHandover, makeRider, makeStep } from "./handover-data";
import { ago, startOver } from "./staff-data";

const LIMITS = { warn: 15, late: 30 };
const placed = (order: HandoverOrder, limits = LIMITS) => placeOf(order, limits, Date.now());
const delivery = (over: Partial<HandoverOrder> = {}) => makeHandover({ mode: "delivery", ...over });
const cooking = { status: "preparing", readyAt: null } as const;
const list = (orders: readonly HandoverOrder[], listed: Parameters<typeof listHandover>[1] = {}) =>
  listHandover(orders, listed, LIMITS, Date.now());
const numbers = ({ groups }: ReturnType<typeof list>) =>
  groups.map(({ group, rows }) => [
    group,
    ...rows.map(({ order }) => order.pickupNo ?? `#${order.orderNo.slice(-4)}`),
  ]);

beforeEach(() => {
  startOver();
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00+08:00") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("where an order stands", () => {
  const scheduled = { status: "scheduled", collectAt: ago(-60), prepStartAt: ago(-45) } as const;
  it.each([
    ["one for later", () => makeHandover(scheduled), "scheduled", "for"],
    [
      "one for later, once the kitchen should begin",
      () => makeHandover({ ...scheduled, collectAt: ago(-14), prepStartAt: ago(1) }),
      "kitchen",
      "for",
    ],
    ["one nobody has begun", () => makeHandover({ status: "confirmed" }), "kitchen", "notStarted"],
    ["one being made", () => makeHandover(cooking), "kitchen", "ordered"],
    ["one that is ready", () => makeHandover(), "ready", "waiting"],
    [
      "one that is ready before its time",
      () => makeHandover({ readyAt: ago(20), collectAt: ago(-5) }),
      "ready",
      "for",
    ],
    [
      "a delivery with its rider here",
      () => delivery({ status: "rider_assigned", rider: makeRider({ arrivedAt: ago(1) }) }),
      "ready",
      "waiting",
    ],
    [
      "a delivery on its way",
      () => delivery({ status: "on_the_way", rider: makeRider({ doorAt: ago(-9) }) }),
      "out",
      "about",
    ],
    ["a delivery at the door", () => delivery({ status: "arrived" }), "out", "atDoor"],
    ["one nobody was at home for", () => makeFailed(), "attention", "failed"],
    [
      "one nobody answered for",
      () => makeFailed({ customer: "no_answer" }),
      "attention",
      "askManager",
    ],
    [
      "one its rider tries again",
      () => makeFailed({}, { step: makeStep("retry", { eta: ago(-6) }) }),
      "out",
      "about",
    ],
    [
      "one that comes back",
      () => makeFailed({ decision: "hold", rider: "returning", options: [] }),
      "out",
      "back",
    ],
    [
      "one that came back, which somebody has to confirm",
      () => makeFailed({ decision: "hold", rider: "back", options: [] }),
      "attention",
      "isBack",
    ],
    [
      "one kept for its customer",
      () => makeFailed({ decision: "hold", returnedAt: ago(5), holdUntil: ago(-55), options: [] }),
      "ready",
      "until",
    ],
    [
      "one nobody came for in time",
      () => makeFailed({ decision: "hold", returnedAt: ago(61), holdUntil: ago(1) }),
      "attention",
      "askManager",
    ],
    [
      "one that is made again",
      () => makeFailed({ ended: true, decision: "remake" }, { ...cooking, remadeAt: ago(1) }),
      "kitchen",
      "ordered",
    ],
  ] as const)("%s", (_, make, group, kind) => {
    expect(placed(make())).toMatchObject({ group, sign: { kind } });
  });

  it.each([
    ["was collected", () => makeHandover({ status: "done" })],
    ["was cancelled", () => makeHandover({ status: "cancelled" })],
    ["could not be delivered, and is over", () => delivery({ status: "delivery_failed" })],
    [
      "is being collected, which can be undone",
      () => makeHandover({ step: makeStep("collected") }),
    ],
    [
      "is given to its rider, which can be undone",
      () => delivery({ rider: makeRider(), step: makeStep("handed") }),
    ],
  ] as const)("nowhere once it %s", (_, make) => {
    expect(placed(make())).toBeNull();
  });
});

describe("how long an order waits for its customer", () => {
  const waiting = (over: Partial<HandoverOrder>) => {
    const one = placed(makeHandover(over))!;
    return [one.sign, one.tone];
  };

  it.each([
    [14, "calm"],
    [15, "warn"],
    [29, "warn"],
    [30, "urgent"],
  ] as const)("is counted from when it was ready: %i min are %s", (minutes, tone) => {
    expect(waiting({ readyAt: ago(minutes) })).toEqual([{ kind: "waiting", minutes }, tone]);
  });

  it("begins at the time it was booked for, or later when the kitchen was", () => {
    expect(waiting({ readyAt: ago(40), collectAt: ago(16) })).toEqual([
      { kind: "waiting", minutes: 16 },
      "warn",
    ]);
    expect(waiting({ readyAt: ago(3), collectAt: ago(40) })).toEqual([
      { kind: "waiting", minutes: 3 },
      "calm",
    ]);
    expect(waiting({ readyAt: ago(40), collectAt: ago(0) })).toEqual([
      { kind: "waiting", minutes: 0 },
      "calm",
    ]);
  });

  it("turns yellow and red when the café says", () => {
    const tone = (minutes: number) =>
      placed(makeHandover({ readyAt: ago(minutes) }), { warn: 4, late: 9 })!.tone;
    expect([3, 4, 8, 9].map(tone)).toEqual(["calm", "warn", "warn", "urgent"]);
  });
});

describe("the list", () => {
  const busy = () => [
    makeHandover({ pickupNo: "P001", ...cooking, prepStartAt: ago(4) }),
    makeHandover({ pickupNo: "P002", readyAt: ago(3), name: "Aina Yusof" }),
    makeHandover({ pickupNo: "P003", readyAt: ago(18), name: "Marcus Lee" }),
    makeHandover({
      pickupNo: "P004",
      status: "scheduled",
      collectAt: ago(-90),
      prepStartAt: ago(-75),
      name: "林美",
    }),
    delivery({ orderNo: "260615-0043", status: "on_the_way", name: "Daniel" }),
    makeFailed({}, { orderNo: "260615-0044" }),
    makeHandover({ pickupNo: "P005", ...cooking, prepStartAt: ago(9) }),
    makeHandover({ pickupNo: "P006", status: "done" }),
  ];

  it("has its groups in the order of what presses most, and whoever waits longest first", () => {
    expect(numbers(list(busy()))).toEqual([
      ["attention", "#0044"],
      ["ready", "P003", "P002"],
      ["kitchen", "P005", "P001"],
      ["out", "#0043"],
      ["scheduled", "P004"],
    ]);
  });

  it("counts what each tab shows, and leaves out groups without anything", () => {
    const all = list(busy());
    expect(all.counts).toEqual({ all: 7, pickup: 5, delivery: 2 });
    const deliveries = list(busy(), { show: "delivery" });
    expect(deliveries.counts).toEqual(all.counts);
    expect(numbers(deliveries)).toEqual([
      ["attention", "#0044"],
      ["out", "#0043"],
    ]);
  });

  it.each([
    ["a pickup number", "P003", ["P003"]],
    ["a pickup number in small letters", "p003", ["P003"]],
    ["the end of an order number", "0043", ["#0043"]],
    ["a whole order number", "260615-0043", ["#0043"]],
    ["a part of a name", "aina", ["P002"]],
    ["a name with spaces around it", "  MARCUS l ", ["P003", "P005", "P001"]],
    ["a Chinese name", "林", ["P004"]],
    ["nothing", "   ", ["#0044", "P003", "P002", "P005", "P001", "#0043", "P004"]],
    ["somebody who ordered nothing", "zoe", []],
  ])("is searched by %s", (_, q, found) => {
    const result = list(busy(), { q });
    expect(numbers(result).flatMap(([, ...rows]) => rows)).toEqual(found);
    expect(result.counts.all).toBe(found.length);
  });

  it("reads its address, and ignores what makes no sense there", () => {
    const at = "00000000-0000-4000-8000-000000000001";
    expect(readHandoverSearch({ show: "pickup", q: 43, at })).toEqual({
      show: "pickup",
      q: "43",
      at,
    });
    expect(readHandoverSearch({ show: "drone", q: " ", at: "P003" })).toEqual({
      show: undefined,
      q: undefined,
      at: undefined,
    });
    expect(readHandoverSearch({ q: "x".repeat(500) }).q!.length).toBeLessThan(100);
  });

  it("says how much of an order the kitchen has finished, in dishes", () => {
    const line = (key: string, qty: number, made: boolean) => ({
      key,
      dishId: key,
      qty,
      choices: {},
      made,
    });
    expect(progressOf({ lines: [line("latte", 2, true), line("curry", 1, false)] })).toEqual({
      made: 2,
      all: 3,
    });
  });
});

describe("a rider who does not come", () => {
  const waits = (over: Partial<HandoverOrder>) =>
    riderDelay(
      delivery({ rider: makeRider({ assignedAt: ago(50) }), ...over }),
      LIMITS,
      Date.now(),
    );

  it("is late 15 minutes after the food was ready, and very late after 30", () => {
    expect([14, 15, 29, 30].map((minutes) => waits({ readyAt: ago(minutes) }))).toEqual([
      "calm",
      "warn",
      "warn",
      "urgent",
    ]);
  });

  it("is not late before the food is ready, once they are here, or when they were only just asked", () => {
    expect(waits({ ...cooking })).toBe("calm");
    expect(waits({ readyAt: ago(40), rider: makeRider({ arrivedAt: ago(1) }) })).toBe("calm");
    expect(waits({ readyAt: ago(40), rider: makeRider({ assignedAt: ago(5) }) })).toBe("calm");
    expect(waits({ readyAt: ago(40), rider: null })).toBe("calm");
  });
});

describe("one that did not arrive", () => {
  it("needs a manager once nobody answered or nobody came for it, until one decided", () => {
    expect(needsManager(makeHandover())).toBe(false);
    expect(needsManager(makeFailed())).toBe(false);
    expect(needsManager(makeFailed({ customer: "no_answer" }))).toBe(true);
    expect(needsManager(makeFailed({ customer: "called_back" }))).toBe(true);
    expect(needsManager(makeFailed({ customer: "no_answer" }, { step: makeStep("retry") }))).toBe(
      false,
    );
    expect(needsManager(makeFailed({ customer: "no_answer", decision: "hold", options: [] }))).toBe(
      false,
    );
    expect(needsManager(makeFailed({ decision: "hold", options: ["refund", "closed"] }))).toBe(
      true,
    );
    expect(needsManager(makeFailed({ customer: "no_answer", ended: true }))).toBe(false);
  });

  it("is news each time something else has to be done about it", () => {
    const order = makeFailed();
    const news = (failure: Partial<HandoverOrder["failure"] & object>) => {
      const one = placed({ ...order, failure: { ...order.failure!, ...failure } });
      return handoverNews(one ? [one] : []);
    };
    const kinds = [
      news({}),
      news({ customer: "no_answer" }),
      news({ decision: "hold", rider: "back", options: [] }),
      news({ decision: "hold", returnedAt: ago(70), holdUntil: ago(10) }),
    ];
    expect(kinds.map((told) => told.map(({ kind }) => kind))).toEqual([
      ["failed"],
      ["askManager"],
      ["isBack"],
      ["askManager"],
    ]);
    const ids = kinds.flatMap((told) => told.map(({ id }) => id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(news({ decision: "hold", rider: "returning", options: [] })).toEqual([]);
    expect(handoverNews([placed(makeHandover({ readyAt: ago(40) }))!])).toEqual([]);
  });
});

describe("what was just done", () => {
  it("can be undone for five seconds", () => {
    const now = Date.now();
    expect(undoLeft({ at: now }, now)).toBe(5_000);
    expect(undoLeft({ at: now - 4_999 }, now)).toBe(1);
    expect(undoLeft({ at: now - 5_000 }, now)).toBe(0);
    expect(undoLeft({ at: now - 60_000 }, now)).toBe(0);
  });

  it("is asked about again when that is over, and riders now and then", () => {
    const asks = (...orders: HandoverOrder[]) =>
      asksAgainIn({ at: Date.now(), limits: LIMITS, holdMinutes: 60, orders } as HandoverBoard);
    expect(asks()).toBe(false);
    expect(asks(makeHandover())).toBe(false);
    expect(asks(delivery())).toBe(RIDERS_MS);
    const step = makeStep("collected", { at: Date.now() - 2_000 });
    expect(asks(makeHandover({ step }), delivery())).toBe(3_300);
    // Never so often that it troubles the server.
    expect(asks(makeHandover({ step: { ...step, at: ago(10) } }))).toBe(1_000);
  });
});
