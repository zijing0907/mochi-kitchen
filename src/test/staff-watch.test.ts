import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Press } from "@/lib/kitchen";
import {
  canCancelItems,
  compareRoles,
  nextStep,
  PERMISSIONS,
  roleCan,
  roleMay,
  type OrderDetails,
  type StaffRole,
} from "@/lib/staff";
import {
  countTables,
  isShown,
  needsSomebody,
  paceOf,
  READY_LIMITS,
  readShown,
  readyNews,
  readyPart,
  type Stage,
  stateOf,
  summarise,
  timingOf,
  USUAL_LIMITS,
  watch,
  type Watched,
  watchTable,
} from "@/lib/staff-watch";

import {
  ago,
  asOpen,
  makeDelivery,
  makeOrder,
  makeRound,
  makeTable,
  makeTakeaway,
  sits,
} from "./staff-data";

const table = makeTable("A01");
const paceFor = (order: OrderDetails, atDesk = true) =>
  paceOf(asOpen(order), USUAL_LIMITS, atDesk, Date.now());
const watchAll = (orders: readonly OrderDetails[], atDesk = true): Watched[] =>
  watch(orders.map(asOpen), {}, atDesk, Date.now());

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00+08:00") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("how an order is doing", () => {
  const since = (minutes: number) => ({ placedAt: ago(minutes), since: ago(minutes) });
  /** Somebody started on it only a minute ago, which changes nothing about how long it is there. */
  const made = (minutes: number) => ({
    ...since(minutes),
    status: "preparing" as const,
    startedAt: ago(1),
  });
  const ready = (minutes: number) => ({
    ...since(60),
    status: "ready" as const,
    startedAt: ago(50),
    readyAt: ago(minutes),
  });
  const booked = (collectIn: number, over: Partial<OrderDetails> = {}) =>
    makeOrder({ ...since(600), when: "scheduled", collectAt: ago(-collectIn), ...over });
  const making = { status: "preparing", startedAt: ago(1) } as const;

  it.each<[string, () => OrderDetails, Stage, number, Watched["pace"]["tone"]]>([
    ["a round just ordered", () => makeRound(table, since(7)), "waiting", 7, "calm"],
    ["one that waits", () => makeRound(table, since(8)), "waiting", 8, "warn"],
    ["one nobody started on", () => makeRound(table, since(15)), "waiting", 15, "urgent"],
    ["a paid pickup", () => makeOrder(since(7)), "waiting", 7, "calm"],
    ["a delivery nobody started on", () => makeDelivery(since(19)), "waiting", 19, "urgent"],

    ["a round being made", () => makeRound(table, made(7)), "preparing", 7, "calm"],
    ["one that takes long", () => makeRound(table, made(14)), "preparing", 14, "warn"],
    ["one that is late now", () => makeRound(table, made(15)), "overdue", 0, "urgent"],
    ["a delivery that is late", () => makeDelivery(made(18)), "overdue", 3, "urgent"],
    // Collected as soon as it is made: what the customer was told is only about when.
    ["a pickup", () => makeOrder({ ...made(5), collectAt: ago(3) }), "preparing", 5, "calm"],

    ["a round to bring to the table", () => makeRound(table, ready(4)), "ready", 4, "calm"],
    ["one getting cold", () => makeRound(table, ready(5)), "unserved", 5, "warn"],
    ["a delivery for the rider", () => makeDelivery(ready(9)), "ready", 9, "calm"],
    ["one no rider took", () => makeDelivery(ready(15)), "undispatched", 15, "warn"],
    ["one without a rider for long", () => makeDelivery(ready(30)), "undispatched", 30, "urgent"],
    [
      "a pickup nobody came for",
      () => makeOrder({ ...ready(15), collectAt: ago(20) }),
      "uncollected",
      15,
      "warn",
    ],
    ["one to call about", () => makeOrder(ready(30)), "uncollected", 30, "urgent"],
    // What customers are told is only about when it is ready, unless they booked a time.
    [
      "one made early",
      () => makeOrder({ ...ready(16), collectAt: ago(1) }),
      "uncollected",
      16,
      "warn",
    ],
    ["a booked one made early", () => booked(-14, ready(50)), "ready", 50, "calm"],
    ["one they are late for", () => booked(-15, ready(50)), "uncollected", 15, "warn"],
    ["takeaway nobody comes for", () => makeTakeaway(ready(50)), "uncollected", 50, "warn"],

    // It comes to the kitchen 15 minutes before its time.
    ["a booked order", () => booked(16), "later", 0, "calm"],
    ["one to start on now", () => booked(15), "due", 0, "calm"],
    ["one that waits already", () => booked(7), "due", 8, "warn"],
    ["one whose time has come", () => booked(0), "due", 0, "urgent"],
    ["one that is late", () => booked(-3), "due", 3, "urgent"],
    // Booked at the last moment, it is late at that time all the same.
    ["one booked a minute ago", () => booked(5, since(1)), "due", 10, "warn"],
    ["one being made", () => booked(5, making), "preparing", 10, "warn"],
    ["one being made too late", () => booked(-2, making), "overdue", 2, "urgent"],
    ["one that somebody started on early", () => booked(90, making), "preparing", 0, "calm"],
  ])("%s", (_, order, stage, minutes, tone) => {
    expect(paceFor(order())).toMatchObject({ stage, minutes, tone });
  });

  it("goes by the limits of its own branch", () => {
    const limits = { warn: 3, late: 6 };
    const at = (minutes: number) => timingOf(ago(minutes), limits, Date.now());
    expect(at(2)).toEqual({ minutes: 2, late: null, tone: "calm" });
    expect(at(3)).toEqual({ minutes: 3, late: null, tone: "warn" });
    expect(at(6)).toEqual({ minutes: 6, late: 0, tone: "urgent" });
    expect(at(9)).toEqual({ minutes: 9, late: 3, tone: "urgent" });
    const [here, there] = [makeRound(table, since(6)), makeRound(table, since(6))];
    there.branchId = "elsewhere";
    const soon = booked(10);
    const watched = watch(
      [here, there, soon].map(asOpen),
      { [here.branchId!]: limits },
      true,
      Date.now(),
    );
    const pace = (order: OrderDetails) => watched.find((one) => one.order.id === order.id)!.pace;
    expect(pace(here).tone).toBe("urgent");
    expect(pace(there).tone).toBe("calm");
    // A quicker kitchen gets a booked order later.
    expect(pace(soon)).toMatchObject({ stage: "later", startAt: ago(-4) });
  });

  it("has a limit for each way of being ready", () => {
    const late = (order: (minutes: number) => OrderDetails, limit: number) => {
      expect(paceFor(order(limit - 1)).tone).toBe("calm");
      expect(paceFor(order(limit)).tone).toBe("warn");
    };
    late((minutes) => makeRound(table, ready(minutes)), READY_LIMITS.unserved);
    late((minutes) => makeDelivery(ready(minutes)), READY_LIMITS.undispatched);
    late((minutes) => makeOrder({ ...ready(minutes), collectAt: null }), READY_LIMITS.uncollected);
  });

  it("leaves what is ready to the desk", () => {
    for (const order of [
      makeRound(table, ready(40)),
      makeOrder(ready(40)),
      makeDelivery(ready(40)),
    ]) {
      expect(paceFor(order, true).tone).not.toBe("calm");
      expect(paceFor(order, false)).toMatchObject({ stage: "ready", tone: "calm" });
    }
  });

  it("waits for customers and riders as long as the café says", () => {
    const limits = { ...USUAL_LIMITS, handover: { warn: 4, late: 9 } };
    const tone = (order: OrderDetails) => paceOf(asOpen(order), limits, true, Date.now()).tone;
    for (const make of [makeOrder, makeDelivery])
      expect([3, 4, 8, 9].map((minutes) => tone(make(ready(minutes))))).toEqual([
        "calm",
        "warn",
        "warn",
        "urgent",
      ]);
    expect(tone(makeTakeaway(ready(14)))).toBe("calm");
  });

  it("does not count a clock that is ahead as time gone by", () => {
    expect(paceFor(makeRound(table, since(-3)))).toMatchObject({ stage: "waiting", minutes: 0 });
  });
});

describe("the list of orders", () => {
  it("starts with what is late, then what can be done now, and ends with what is for later", () => {
    const orders = {
      later: makeOrder({ when: "scheduled", collectAt: ago(-300) }),
      collected: makeOrder({ status: "ready", readyAt: ago(2) }),
      made: makeRound(table, { since: ago(3), startedAt: ago(1) }),
      serve: makeRound(table, { status: "ready", readyAt: ago(1) }),
      fresh: makeRound(table, { since: ago(1) }),
      older: makeDelivery({ since: ago(4) }),
      due: makeOrder({ when: "scheduled", collectAt: ago(-13), since: ago(300) }),
      overdue: makeRound(table, { since: ago(28), startedAt: ago(20) }),
      waiting: makeRound(table, { since: ago(19) }),
      slow: makeRound(table, { since: ago(12), startedAt: ago(5) }),
    };
    const names = new Map(Object.entries(orders).map(([name, { id }]) => [id, name]));
    const listed = watchAll(Object.values(orders)).map(({ order }) => names.get(order.id));
    expect(listed).toEqual([
      // Late since 13 minutes, and since 4.
      "overdue",
      "waiting",
      "slow",
      "older",
      "due",
      "fresh",
      "serve",
      "made",
      "collected",
      "later",
    ]);
  });

  it("stays the same for the same orders, whatever order they come in", () => {
    const same = Array.from({ length: 6 }, () => makeRound(table));
    const ids = (orders: readonly OrderDetails[]) => watchAll(orders).map(({ order }) => order.id);
    expect(ids([...same].reverse())).toEqual(ids(same));
  });
});

describe("the four numbers", () => {
  it("count every open order once", () => {
    const orders = [
      makeRound(table),
      makeRound(table, { startedAt: ago(1) }),
      makeRound(table, { status: "ready", readyAt: ago(1) }),
      makeOrder(),
      makeOrder({ status: "preparing", startedAt: ago(1) }),
      makeOrder({ status: "ready", readyAt: ago(1) }),
      makeDelivery(),
      makeDelivery({ status: "preparing", startedAt: ago(1) }),
      makeDelivery({ status: "ready", readyAt: ago(1) }),
    ];
    const watched = watchAll(orders);
    const { new: fresh, preparing, ready } = summarise(watched);
    expect([fresh.count, preparing.count, ready.count]).toEqual([3, 3, 3]);
    // What the bell counts is what the card counts.
    expect(fresh.count).toBe(orders.filter(({ isNew }) => isNew).length);
    expect(ready).toEqual({ count: 3, collect: 1, dinein: 1 });
    expect(watched.filter((one) => stateOf(one) === "new").every(({ order }) => order.isNew)).toBe(
      true,
    );
  });

  it("say how many somebody comes to the counter for", () => {
    const ready = { status: "ready", readyAt: ago(1) } as const;
    const orders = [
      makeTakeaway(ready),
      makeTakeaway(),
      makeOrder(ready),
      makeRound(table, ready),
      makeDelivery(ready),
    ];
    expect(summarise(watchAll(orders)).ready).toEqual({ count: 4, collect: 2, dinein: 1 });
  });

  it("say how long the oldest new order waits, and keep those for later apart", () => {
    const later = makeOrder({ when: "scheduled", collectAt: ago(-300), since: ago(600) });
    expect(summarise(watchAll([later])).new).toEqual({
      count: 0,
      oldest: null,
      late: false,
      later: 1,
    });
    const orders = [
      later,
      makeRound(table, { since: ago(3) }),
      makeRound(table, { since: ago(8) }),
    ];
    const summary = () => summarise(watchAll(orders)).new;
    expect(summary()).toEqual({ count: 2, oldest: 8, late: false, later: 1 });
    orders.push(makeDelivery({ since: ago(15) }));
    expect(summary()).toEqual({ count: 3, oldest: 15, late: true, later: 1 });
  });

  it("have a booked order among the new ones from the minute it is to be started on", () => {
    const booked = (collectAt: number) => makeOrder({ when: "scheduled", collectAt });
    const [early, due, started] = [
      booked(ago(-USUAL_LIMITS.late - 1)),
      booked(ago(-USUAL_LIMITS.late)),
      makeOrder({
        when: "scheduled",
        collectAt: ago(-300),
        status: "preparing",
        startedAt: ago(1),
      }),
    ].map((order) => watchAll([order])[0]!);
    expect([early!, due!, started!].map(stateOf)).toEqual(["scheduled", "new", "preparing"]);
    // Without a state a page shows all there is to do now.
    expect([early!, due!, started!].map((one) => isShown(one, {}))).toEqual([false, true, true]);
    expect(isShown(early!, { state: "scheduled" })).toBe(true);
    expect(isShown(early!, { state: "scheduled", show: "delivery" })).toBe(false);
  });

  it("say how many of those being made are overdue", () => {
    const orders = [12, 21, 45].map((minutes) =>
      makeRound(table, { since: ago(minutes), startedAt: ago(1) }),
    );
    expect(summarise(watchAll(orders)).preparing).toEqual({ count: 3, overdue: 2 });
  });

  it("are zero for an empty branch", () => {
    expect(summarise([])).toEqual({
      new: { count: 0, oldest: null, late: false, later: 0 },
      preparing: { count: 0, overdue: 0 },
      ready: { count: 0, collect: 0, dinein: 0 },
    });
  });
});

describe("a table", () => {
  const stateFor = (sitting: ReturnType<typeof makeTable>, orders: OrderDetails[] = []) =>
    watchTable(sitting, watchAll(orders)).state;

  it("is free, or in use while a bill there is not paid", () => {
    const here = makeTable("A02");
    expect(stateFor(here)).toBe("free");
    // Everything was served long ago, and nothing says that they paid.
    sits(here, [makeRound(here, { status: "done", completedAt: ago(600) })]);
    expect(stateFor(here)).toBe("inUse");
  });

  it("is in use until what was paid for is served", () => {
    const here = makeTable("A02");
    const round = makeRound(here, { startedAt: ago(2) });
    expect(stateFor(here, [round])).toBe("inUse");
    expect(stateFor(makeTable("A03"), [round])).toBe("free");
  });

  it("needs attention when something there does", () => {
    const here = makeTable("A02");
    const rounds = [makeRound(here, { startedAt: ago(2) }), makeRound(here, { since: ago(9) })];
    const state = watchTable(here, watchAll(sits(here, rounds) as OrderDetails[]));
    expect(state.state).toBe("attention");
    expect(state.rounds[0]?.pace).toMatchObject({ stage: "waiting", minutes: 9 });
  });

  it("is not one to give away while it is off, but still in use by whoever sits there", () => {
    const off = makeTable("A02", { active: false });
    expect(stateFor(off)).toBe("off");
    sits(off, [makeRound(off, { status: "done" })]);
    expect(stateFor(off)).toBe("inUse");
  });

  it("counts once, however many customers sit there", () => {
    const [shared, quiet, busy, off] = ["A01", "A02", "A03", "A04"].map((no) => makeTable(no));
    off!.active = false;
    const rounds = [0, 1, 2].flatMap(() => sits(shared!, [makeRound(shared!), makeRound(shared!)]));
    rounds.push(...sits(busy!, [makeRound(busy!, { since: ago(9) })]));
    const watched = watchAll(rounds as OrderDetails[]);
    const tables = [shared!, quiet!, busy!, off!].map((one) => watchTable(one, watched));
    expect(countTables(tables)).toEqual({ used: 2, free: 1, total: 3 });
    expect(countTables([])).toEqual({ used: 0, free: 0, total: 0 });
  });
});

/** A tap on Ready at a station, which counts unless it is said to be open. */
const pressed = (station: Press["station"], press = station as string, open = false): Press => ({
  station,
  press,
  at: 1,
  settled: !open,
});

describe("what the kitchen has finished", () => {
  const news = (...orders: OrderDetails[]) =>
    readyNews(orders.map(asOpen)).map(({ order, stations }) => [
      order.tableNo ?? order.mode,
      stations,
    ]);
  const round = (over: Partial<OrderDetails>) => makeRound(table, { startedAt: 1, ...over });

  it("is told for each station of a table, once it cannot be taken back", () => {
    const [drinks, bakery] = [pressed("drinks"), pressed("bakery", "b", true)];
    expect(news(round({ left: ["hot"], stations: [drinks, bakery] }))).toEqual([
      ["A01", ["drinks"]],
    ]);
    // The last station makes the round ready, and is told like the others.
    expect(news(round({ status: "ready", stations: [drinks, pressed("hot")] }))).toEqual([
      ["A01", ["drinks"]],
      ["A01", ["hot"]],
    ]);
  });

  it("is told once where one tap was for all of a round", () => {
    const all = [pressed("drinks", "p"), pressed("hot", "p")];
    expect(news(round({ status: "ready", stations: all }))).toEqual([["A01", null]]);
    const rest = [pressed("drinks"), pressed("bakery", "p"), pressed("hot", "p")];
    expect(news(round({ status: "ready", stations: rest }))).toEqual([
      ["A01", ["drinks"]],
      ["A01", ["bakery", "hot"]],
    ]);
  });

  it("is told of any other order only when all of it is ready", () => {
    const stations = [pressed("drinks")];
    const part: Partial<OrderDetails> = { startedAt: 1, status: "preparing", stations };
    const whole: Partial<OrderDetails> = { startedAt: 1, status: "ready", readyAt: 5, stations };
    expect(news(makeOrder(part), makeDelivery(part), makeTakeaway(part))).toEqual([]);
    expect(news(makeOrder(whole), makeDelivery(whole), makeTakeaway(whole))).toEqual([
      ["pickup", null],
      ["delivery", null],
      ["takeaway", null],
    ]);
  });

  it("is told again when it was put back and is ready once more", () => {
    const first = makeOrder({ status: "ready", readyAt: 5 });
    const [one, two] = [first, { ...first, readyAt: 9 }].map((order) => readyNews([asOpen(order)]));
    expect(one![0]!.id).not.toBe(two![0]!.id);
  });

  it("stands on the card of a table while the others are still busy", () => {
    const part = (order: OrderDetails) => readyPart(asOpen(order));
    const stations = [pressed("drinks"), pressed("bakery", "b", true)];
    expect(part(round({ left: ["hot"], stations }))).toEqual(["drinks"]);
    expect(part(round({ left: [], stations }))).toEqual([]);
    expect(part(makeOrder({ status: "preparing", left: ["hot"], stations }))).toEqual([]);
  });
});

it("lets items be taken off a round while it is being made and not paid for", () => {
  const can = (order: OrderDetails) => canCancelItems(asOpen(order));
  const round = (over: Partial<OrderDetails> = {}) => makeRound(table, { startedAt: 1, ...over });
  expect(can(round())).toBe(true);
  expect(can(makeRound(table))).toBe(true);
  expect(can(round({ left: [] }))).toBe(false);
  expect(can(round({ status: "ready" }))).toBe(false);
  expect(can(round({ desk: { ...round().desk!, billPaid: true } }))).toBe(false);
  expect(canCancelItems({ ...asOpen(round()), desk: null })).toBe(false);
  expect(can(makeOrder({ status: "preparing" }))).toBe(false);
});

describe("what staff do next", () => {
  const steps = (role: StaffRole, order: OrderDetails) =>
    nextStep(order, (permission) => roleCan(role, permission));

  it.each([
    ["a new round", makeRound(table), "preparing", "preparing"],
    ["a new pickup", makeOrder(), "preparing", "preparing"],
    ["a new delivery", makeDelivery(), "preparing", "preparing"],
    ["one being made", makeRound(table, { startedAt: 1 }), "ready", "ready"],
    // For a few seconds that can still be taken back.
    [
      "one just marked ready",
      makeRound(table, { startedAt: 1, left: [], stations: [pressed("drinks", "p", true)] }),
      "undo",
      "undo",
    ],
    [
      "one that will be ready in a moment",
      makeRound(table, { startedAt: 1, left: [], stations: [pressed("drinks")] }),
      null,
      null,
    ],
    // One station's part does not stop the others.
    [
      "one that a station has finished",
      makeRound(table, { startedAt: 1, left: ["hot"], stations: [pressed("drinks", "p", true)] }),
      "ready",
      "ready",
    ],
    ["a round that is ready", makeRound(table, { status: "ready" }), "done", null],
    ["a pickup that is ready", makeOrder({ status: "ready" }), "done", null],
    // A rider takes it on, which staff have no step for.
    ["a delivery that is ready", makeDelivery({ status: "ready" }), null, null],
    ["a finished one", makeRound(table, { status: "done" }), null, null],
    ["a cancelled one", makeOrder({ status: "cancelled" }), null, null],
  ] as const)("with %s", (_, order, desk, kitchen) => {
    for (const role of ["cashier", "manager", "admin"] as const)
      expect(steps(role, order)).toBe(desk);
    expect(steps("kitchen", order)).toBe(kitchen);
  });
});

describe("what the team page says about a role", () => {
  it.each([
    [null, []],
    ["kitchen", ["kitchen"]],
    // Whoever takes orders at the desk may start them there as well.
    ["cashier", ["orders", "kitchen", "payments", "tables", "support"]],
    ["manager", PERMISSIONS],
    ["admin", PERMISSIONS],
  ] as const)("%s", (role, may) => {
    expect(PERMISSIONS.filter((permission) => roleMay(role, permission))).toEqual(may);
  });

  it("is compared with another role, permission by permission", () => {
    const differ = (now: StaffRole | null, then: StaffRole | null) =>
      compareRoles(now, then).flatMap((one) => (one.now === one.then ? [] : [one.permission]));
    expect(compareRoles("cashier", null).map((one) => one.permission)).toEqual(PERMISSIONS);
    expect(differ("cashier", "kitchen")).toEqual(["orders", "payments", "tables", "support"]);
    expect(differ("cashier", "manager")).toEqual(["refunds", "reports", "team"]);
    expect(differ("manager", "admin")).toEqual([]);
    expect(differ(null, "kitchen")).toEqual(["kitchen"]);
  });
});

it("reads only what it knows from the address", () => {
  expect(readShown({ show: "pickup", state: "ready", order: "x" })).toEqual({
    show: "pickup",
    state: "ready",
  });
  expect(readShown({ show: "express", state: 5 })).toEqual({});
});

it("needs somebody only for what is not calm", () => {
  const [late, calm] = watchAll([makeRound(table, { since: ago(9) }), makeRound(table)]);
  expect([late!, calm!].map(needsSomebody)).toEqual([true, false]);
});
