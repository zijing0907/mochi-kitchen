import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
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
  LIMITS,
  needsSomebody,
  paceOf,
  readShown,
  type Stage,
  stateOf,
  summarise,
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

/** What the branch usually takes for an order. */
const PREP = 20;
const table = makeTable("A01");
const paceFor = (order: OrderDetails, atDesk = true) =>
  paceOf(asOpen(order), PREP, atDesk, Date.now());
const watchAll = (orders: readonly OrderDetails[], atDesk = true): Watched[] =>
  watch(orders.map(asOpen), () => PREP, atDesk, Date.now());

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-06-15T12:00:00+08:00") });
});
afterEach(() => {
  vi.useRealTimers();
});

describe("how an order is doing", () => {
  const since = (minutes: number) => ({ placedAt: ago(minutes), since: ago(minutes) });
  const made = (minutes: number) => ({
    ...since(minutes + 1),
    status: "preparing" as const,
    startedAt: ago(minutes),
  });
  const ready = (minutes: number) => ({
    ...since(60),
    status: "ready" as const,
    startedAt: ago(50),
    readyAt: ago(minutes),
  });
  const booked = (collectIn: number, over: Partial<OrderDetails> = {}) =>
    makeOrder({ ...since(600), when: "scheduled", collectAt: ago(-collectIn), ...over });

  it.each<[string, () => OrderDetails, Stage, number, Watched["pace"]["tone"]]>([
    ["a round just ordered", () => makeRound(table, since(4)), "waiting", 4, "calm"],
    ["one nobody started on", () => makeRound(table, since(5)), "waiting", 5, "urgent"],
    ["a paid pickup", () => makeOrder(since(4)), "waiting", 4, "calm"],
    ["a delivery nobody started on", () => makeDelivery(since(9)), "waiting", 9, "urgent"],

    ["a round being made", () => makeRound(table, made(20)), "preparing", 20, "calm"],
    // Its own time counts, when that was settled with the order.
    ["one a minute late", () => makeRound(table, made(21)), "overdue", 1, "urgent"],
    ["a delivery with its own time", () => makeDelivery(made(16)), "overdue", 1, "urgent"],
    // A customer who collects was told a time, so the usual one does not matter.
    [
      "a pickup that is due later",
      () => makeOrder({ ...made(40), collectAt: ago(-5) }),
      "preparing",
      40,
      "calm",
    ],
    [
      "a pickup that should be there",
      () => makeOrder({ ...made(5), collectAt: ago(3) }),
      "overdue",
      3,
      "urgent",
    ],

    ["a round to bring to the table", () => makeRound(table, ready(4)), "ready", 4, "calm"],
    ["one getting cold", () => makeRound(table, ready(5)), "unserved", 5, "warn"],
    ["a delivery for the rider", () => makeDelivery(ready(9)), "ready", 9, "calm"],
    ["one no rider took", () => makeDelivery(ready(10)), "undispatched", 10, "warn"],
    [
      "a pickup nobody came for",
      () => makeOrder({ ...ready(15), collectAt: ago(20) }),
      "uncollected",
      15,
      "warn",
    ],
    // Ready long before the time they were told, so nobody is late.
    [
      "a pickup made early",
      () => makeOrder({ ...ready(30), collectAt: ago(14) }),
      "ready",
      30,
      "calm",
    ],

    // It is collected in 30 minutes and takes 20, so there are 10 left.
    ["a booked order", () => booked(30), "later", 0, "calm"],
    ["one to start on now", () => booked(20), "due", 0, "warn"],
    ["one that should have been started", () => booked(15), "due", 5, "urgent"],
    // Booked at the last moment: the time before that is nobody's fault.
    ["one booked a minute ago", () => booked(10, since(1)), "due", 1, "warn"],
  ])("%s", (_, order, stage, minutes, tone) => {
    expect(paceFor(order())).toMatchObject({ stage, minutes, tone });
  });

  it("goes by the limits in one place", () => {
    const late = (order: (minutes: number) => OrderDetails, limit: number) => {
      expect(paceFor(order(limit - 1)).tone).toBe("calm");
      expect(paceFor(order(limit)).tone).not.toBe("calm");
    };
    late((minutes) => makeRound(table, since(minutes)), LIMITS.waiting);
    late((minutes) => makeRound(table, made(PREP + minutes)), LIMITS.overdue);
    late((minutes) => makeRound(table, ready(minutes)), LIMITS.unserved);
    late((minutes) => makeDelivery(ready(minutes)), LIMITS.undispatched);
    late((minutes) => makeOrder({ ...ready(minutes), collectAt: null }), LIMITS.uncollected);
  });

  it("leaves what is ready to the desk", () => {
    for (const order of [
      makeRound(table, ready(40)),
      makeOrder({ ...ready(40), collectAt: ago(40) }),
      makeDelivery(ready(40)),
    ]) {
      expect(paceFor(order, true).tone).toBe("warn");
      expect(paceFor(order, false)).toMatchObject({ stage: "ready", tone: "calm" });
    }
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
      made: makeRound(table, { startedAt: ago(3) }),
      serve: makeRound(table, { status: "ready", readyAt: ago(1) }),
      fresh: makeRound(table, { since: ago(1) }),
      older: makeDelivery({ since: ago(4) }),
      due: makeOrder({ when: "scheduled", collectAt: ago(-19), since: ago(300) }),
      overdue: makeRound(table, { startedAt: ago(28) }),
      waiting: makeRound(table, { since: ago(9) }),
    };
    const names = new Map(Object.entries(orders).map(([name, { id }]) => [id, name]));
    const listed = watchAll(Object.values(orders)).map(({ order }) => names.get(order.id));
    expect(listed).toEqual([
      // Late since 7 minutes, and since 4.
      "overdue",
      "waiting",
      "due",
      "older",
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
    expect(summarise(watchAll(orders)).new).toEqual({ count: 2, oldest: 8, late: true, later: 1 });
  });

  it("have a booked order among the new ones from the minute it is to be started on", () => {
    const booked = (collectAt: number) => makeOrder({ when: "scheduled", collectAt });
    const [early, due, started] = [
      booked(ago(-PREP - 1)),
      booked(ago(-PREP)),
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
    const orders = [12, 21, 45].map((minutes) => makeRound(table, { startedAt: ago(minutes) }));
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

describe("what staff do next", () => {
  const steps = (role: StaffRole, order: OrderDetails) =>
    nextStep(order, (permission) => roleCan(role, permission));

  it.each([
    ["a new round", makeRound(table), "preparing", "preparing"],
    ["a new pickup", makeOrder(), "preparing", "preparing"],
    ["a new delivery", makeDelivery(), "preparing", "preparing"],
    ["one being made", makeRound(table, { startedAt: 1 }), "ready", "ready"],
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
