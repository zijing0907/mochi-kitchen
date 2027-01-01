import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  addMark,
  dropMarks,
  elsewhere,
  isToMake,
  openPresses,
  pagesOf,
  readyAt,
  settlesIn,
  ticketsAt,
  totalsOf,
  UNDO_MS,
  withMarks,
  withTaps,
  type KitchenLine,
  type KitchenOrder,
  type Notice,
  type Press,
  type Station,
  type Tap,
  type Ticket,
} from "@/lib/kitchen";

import { item, makeRoundTicket, makeTicket } from "./kitchen-data";
import { ago, startOver } from "./staff-data";

const NOW = new Date("2026-06-15T12:00:00+08:00").getTime();
beforeEach(() => {
  vi.useFakeTimers({ now: NOW });
  startOver();
  return () => vi.useRealTimers();
});

const seconds = (ago: number) => NOW - ago * 1_000;
const press = (station: Station, at: number, over: Partial<Press> = {}): Press => ({
  station,
  press: "p1",
  at,
  settled: false,
  ...over,
});
const numbers = (tickets: readonly Ticket[]) =>
  tickets.map(({ order }) => order.tableNo ?? order.pickupNo);
const only = (order: KitchenOrder, station: Station | null = null, now = NOW) => {
  const tickets = ticketsAt([order], station, now);
  expect(tickets.length).toBeLessThan(2);
  return tickets[0];
};
/** One of each station. */
const mixed = () => [item("latte", 2), item("bun"), item("curry")];

describe("which tickets there are", () => {
  it("has the oldest first, each round of a table for itself, and new ones at the end", () => {
    const orders = [
      makeTicket({ pickupNo: "P053", paidAt: ago(3) }),
      makeRoundTicket("A03", { paidAt: ago(20) }),
      makeRoundTicket("A07", { paidAt: ago(9), startedAt: ago(1) }),
      makeRoundTicket("A03", { paidAt: ago(1), round: 2 }),
    ];
    const tickets = ticketsAt(orders, null, NOW);
    expect(numbers(tickets)).toEqual(["A03", "A07", "P053", "A03"]);
    expect(tickets.map(({ started }) => started)).toEqual([false, true, false, false]);
    expect(tickets.every(isToMake)).toBe(true);
  });

  it("keeps the order of two that came at the same moment", () => {
    const [a, b] = ["260615-0009", "260615-0010"].map((orderNo) =>
      makeTicket({ orderNo, pickupNo: orderNo, paidAt: ago(3) }),
    );
    expect(numbers(ticketsAt([b!, a!], null, NOW))).toEqual([a!.orderNo, b!.orderNo]);
  });

  it("has a booked one from when its time comes, or from when somebody started on it", () => {
    const booked = { status: "scheduled", paidAt: ago(300), prepStartAt: ago(-10) };
    const order = makeTicket({ ...booked, collectAt: ago(-25) });
    expect(only(order)).toBeUndefined();
    expect(only(order, null, NOW + 10 * 60_000)).toMatchObject({ joinedAt: ago(-10) });
    const early = makeTicket({ ...booked, startedAt: ago(4), status: "preparing" });
    expect(only(early)).toMatchObject({ joinedAt: ago(4), started: true });
    // It goes behind what was there before its time came.
    const before = makeTicket({ pickupNo: "P060", paidAt: ago(2) });
    const after = ticketsAt([{ ...order, prepStartAt: ago(1) }, before], null, NOW);
    expect(numbers(after)).toEqual(["P060", "P051"]);
  });

  it("has none for what is over, or still to be paid for", () => {
    for (const status of ["awaiting_payment", "ready", "done", "cancelled", "rider_assigned"])
      expect(only(makeTicket({ status }))).toBeUndefined();
  });

  it("shows a station only what it makes, and says what the others make", () => {
    const order = makeRoundTicket("A07", { lines: mixed() });
    expect(only(order, "drinks")!.lines.map(({ dishId }) => dishId)).toEqual(["latte"]);
    expect(elsewhere(order, "drinks")).toEqual([
      { station: "bakery", qty: 1 },
      { station: "hot", qty: 1 },
    ]);
    expect(elsewhere(order, "hot")[0]).toEqual({ station: "drinks", qty: 2 });
    expect(elsewhere(order, null)).toEqual([]);
    expect(only(makeTicket(), "bakery")).toBeUndefined();
  });
});

describe("ready", () => {
  const made = (ready: Press[], over: Partial<KitchenOrder> = {}) =>
    makeTicket({ startedAt: ago(5), lines: mixed(), ready, ...over });
  const everywhere = (at: number, over: Partial<Press> = {}) =>
    (["drinks", "bakery", "hot"] as const).map((station) => press(station, at, over));

  it("can be taken back for five seconds, and the ticket is gone after that", () => {
    const order = made(everywhere(seconds(2)));
    expect(only(order)).toMatchObject({
      state: "undo",
      undo: { presses: ["p1"], until: seconds(2) + UNDO_MS },
    });
    expect(isToMake(only(order)!)).toBe(false);
    expect(only(order, null, seconds(2) + UNDO_MS - 1)?.state).toBe("undo");
    expect(only(order, null, seconds(2) + UNDO_MS)).toBeUndefined();
    expect(only(made(everywhere(seconds(2), { settled: true })))).toBeUndefined();
  });

  it("at one station leaves the others their part", () => {
    const order = made([press("drinks", seconds(2))]);
    expect(only(order, "drinks")?.state).toBe("undo");
    expect(only(order, "bakery")).toMatchObject({ state: "make", lines: [{ done: false }] });
    const whole = only(order)!;
    expect(whole.state).toBe("make");
    expect(whole.lines.map(({ done }) => done)).toEqual([true, false, false]);
    expect(only(order, "drinks", NOW + UNDO_MS)).toBeUndefined();
  });

  it("goes by the last tap where the stations were finished one by one", () => {
    const order = made([
      press("drinks", seconds(90), { press: "p0", settled: true }),
      press("bakery", seconds(4), { press: "p1" }),
      press("hot", seconds(1), { press: "p2" }),
    ]);
    expect(only(order)!.undo).toEqual({ presses: ["p1", "p2"], until: seconds(1) + UNDO_MS });
  });

  it("is on the list from then on, the one that waits longest first", () => {
    const [first, second] = [
      made(everywhere(seconds(300), { settled: true }), { status: "ready", pickupNo: "P052" }),
      made(everywhere(seconds(3)), { pickupNo: "P053" }),
    ];
    const byHand = made([], { status: "ready", readyAt: ago(9), pickupNo: "P054" });
    const orders = [second, first, byHand, made([press("drinks", seconds(60))])];
    const list = readyAt(orders, null);
    expect(list.map(({ order }) => order.pickupNo)).toEqual(["P054", "P052", "P053"]);
    expect(list.map(({ since }) => since)).toEqual([ago(9), seconds(300), seconds(3)]);
    expect(list.map(({ presses }) => presses)).toEqual([[], [], ["p1"]]);
    // A station has what it finished on its own list, also while the others are still busy.
    expect(readyAt(orders, "drinks")).toHaveLength(4);
    expect(readyAt(orders, "hot")).toHaveLength(3);
    expect(readyAt([made([], { status: "done" })], null)).toEqual([]);
  });

  it("knows when to ask again", () => {
    expect(settlesIn([], NOW)).toBeNull();
    expect(settlesIn(everywhere(seconds(9), { settled: true }), NOW)).toBeNull();
    const two = [press("hot", seconds(1)), press("drinks", seconds(3), { press: "p2" })];
    expect(settlesIn(two, NOW)).toBe(2_300);
    expect(settlesIn([press("hot", seconds(30))], NOW)).toBe(1_000);
    expect(openPresses([...two, press("bakery", NOW)])).toEqual(["p1", "p2"]);
  });
});

describe("cancelled", () => {
  const notice = (over: Partial<Notice> = {}): Notice => ({
    id: 1,
    station: "drinks",
    items: null,
    ...over,
  });

  it("stays where it was until somebody has seen it, at each station that had to make it", () => {
    const order = makeTicket({ status: "cancelled", lines: mixed(), notices: [notice()] });
    expect(only(order)).toMatchObject({ state: "cancelled", notices: [{ id: 1 }] });
    expect(isToMake(only(order)!)).toBe(false);
    expect(only(order, "drinks")?.state).toBe("cancelled");
    expect(only(order, "hot")).toBeUndefined();
  });

  it("shows single items next to what is left", () => {
    const items = [{ key: "bun", dishId: "bun", qty: 1 }];
    const order = makeTicket({ notices: [notice({ station: "bakery", items })] });
    expect(only(order)).toMatchObject({ state: "make", lines: [{}], notices: [{ items }] });
    expect(only(order, "drinks")!.notices).toEqual([]);
    // Nothing of it is made there any more, but that has to be seen as well.
    const last = only(order, "bakery")!;
    expect(last).toMatchObject({ state: "make", lines: [], notices: [{ items }] });
    expect(isToMake(last)).toBe(false);
  });
});

describe("the pages", () => {
  const tickets = (count: number) =>
    ticketsAt(
      Array.from({ length: count }, (_, at) =>
        makeTicket({ pickupNo: String(at + 1), paidAt: ago(count - at) }),
      ),
      null,
      NOW,
    );
  const layout = (count: number, ...long: number[]) =>
    pagesOf(tickets(count), ({ order }) => long.includes(Number(order.pickupNo))).map((page) =>
      page.map(({ ticket, column, row, long }) => {
        return `${ticket.order.pickupNo}:${column}${long ? "" : `.${row}`}`;
      }),
    );

  it("have eight slots, filled from left to right and then below", () => {
    expect(layout(0)).toEqual([]);
    expect(layout(9)).toEqual([
      ["1:1.1", "2:2.1", "3:3.1", "4:4.1", "5:1.2", "6:2.2", "7:3.2", "8:4.2"],
      ["9:1.1"],
    ]);
  });

  it("give a long one a whole column", () => {
    expect(layout(7, 1)).toEqual([["1:1", "2:2.1", "3:3.1", "4:4.1", "5:2.2", "6:3.2", "7:4.2"]]);
    expect(layout(7, 3)[0]).toEqual(["1:1.1", "2:2.1", "3:3", "4:4.1", "5:1.2", "6:2.2", "7:4.2"]);
  });

  it("keep a column free for a long one that comes later on the page", () => {
    expect(layout(7, 6)[0]).toEqual(["1:1.1", "2:2.1", "3:3.1", "4:1.2", "5:2.2", "6:4", "7:3.2"]);
    // It does not fit any more, so it begins the next page.
    expect(layout(8, 8)).toEqual([
      ["1:1.1", "2:2.1", "3:3.1", "4:4.1", "5:1.2", "6:2.2", "7:3.2"],
      ["8:1"],
    ]);
    expect(layout(5, 1, 2, 3, 4, 5)).toEqual([["1:1", "2:2", "3:3", "4:4"], ["5:1"]]);
  });

  it("never put two in one place, whichever are long", () => {
    for (let which = 0; which < 512; which++) {
      const long = Array.from({ length: 9 }, (_, at) => at + 1).filter(
        (n) => which & (1 << (n - 1)),
      );
      for (const page of layout(9, ...long)) {
        const places = page.flatMap((one) => {
          const [, place = ""] = one.split(":");
          return place.includes(".") ? [place] : [`${place}.1`, `${place}.2`];
        });
        expect(new Set(places).size).toBe(places.length);
        expect(places.every((place) => /^[1-4]\.[12]$/.test(place))).toBe(true);
      }
    }
  });
});

describe("everything there is to make", () => {
  const text = ({ dishId, choices }: KitchenLine) => ({
    name: dishId,
    options: Object.values(choices).join(", "),
  });
  const less = { sugar: "50" };

  it("puts the same together, and keeps apart what is wanted differently", () => {
    const orders = [
      makeRoundTicket("A01", { lines: [item("latte", 2, less), item("curry")] }),
      makeRoundTicket("A02", { lines: [item("latte", 1, less), item("latte", 4)] }),
      makeRoundTicket("A03", { lines: [item("latte", 1, less)], note: "No straw" }),
      makeTicket({ lines: [item("peach", 3)] }),
    ];
    const [drinks, bakery, hot] = totalsOf(ticketsAt(orders, null, NOW), null, text);
    expect(drinks).toEqual({
      station: "drinks",
      dishes: [
        {
          name: "latte",
          qty: 8,
          kinds: [
            { options: "", note: null, qty: 4 },
            { options: "50", note: null, qty: 3 },
            { options: "50", note: "No straw", qty: 1 },
          ],
        },
        { name: "peach", qty: 3, kinds: [{ options: "", note: null, qty: 3 }] },
      ],
    });
    expect(bakery).toEqual({ station: "bakery", dishes: [] });
    expect(hot!.dishes).toMatchObject([{ name: "curry", qty: 1 }]);
    const one = totalsOf(ticketsAt(orders, "hot", NOW), "hot", text);
    expect(one.map(({ station }) => station)).toEqual(["hot"]);
  });

  it("leaves out what is crossed off, ready or cancelled", () => {
    const orders = [
      makeRoundTicket("A01", {
        startedAt: ago(1),
        lines: [{ ...item("latte", 2), crossed: true }, item("curry"), item("bun")],
        ready: [press("hot", seconds(2))],
      }),
      makeTicket({ startedAt: ago(1), ready: [press("drinks", seconds(2))] }),
      makeTicket({ status: "cancelled", notices: [{ id: 1, station: "drinks", items: null }] }),
    ];
    const totals = totalsOf(ticketsAt(orders, null, NOW), null, text);
    expect(totals.map(({ dishes }) => dishes.map(({ name, qty }) => [name, qty]))).toEqual([
      [],
      [["bun", 1]],
      [],
    ]);
  });
});

describe("what was tapped here a moment ago", () => {
  const order = () => makeTicket({ lines: mixed() });
  type Did<One = Tap> = One extends Tap ? Omit<One, "orderId"> : never;
  const after = (one: KitchenOrder, ...taps: Did[]) =>
    withTaps(
      [one],
      taps.map((tap) => ({ ...tap, orderId: one.id }) as Tap),
    )[0]!;

  it("shows at once, on top of what the server said", () => {
    const one = order();
    const started = after(one, { did: "start", at: NOW });
    expect(started).toMatchObject({ status: "preparing", startedAt: NOW });
    const ready = after(
      one,
      { did: "start", at: NOW },
      { did: "ready", press: "p1", station: null, at: NOW },
    );
    expect(ready.ready).toHaveLength(3);
    expect(after(ready, { did: "undo", presses: ["p1"] }).ready).toEqual([]);
    const some = after(started, { did: "ready", press: "p1", station: "hot", at: NOW });
    expect(some.ready).toEqual([press("hot", NOW)]);
    const back = after({ ...ready, status: "ready" }, { did: "putBack", station: "hot" });
    expect(back.status).toBe("preparing");
    expect(back.ready.map(({ station }) => station)).toEqual(["drinks", "bakery"]);
    const notices = [1, 2].map((id): Notice => ({ id, station: "hot", items: null }));
    expect(after({ ...one, notices }, { did: "seen", ids: [1] }).notices).toEqual([notices[1]]);
    // Another order has nothing to do with it.
    expect(withTaps([one], [{ did: "start", orderId: "other", at: NOW }])).toEqual([one]);
  });

  it("never brings back what the server knows better", () => {
    const cancelled = makeTicket({ status: "cancelled" });
    expect(after(cancelled, { did: "start", at: NOW })).toEqual(cancelled);
    expect(after(cancelled, { did: "ready", press: "p1", station: null, at: NOW })).toEqual(
      cancelled,
    );
    const known = makeTicket({ startedAt: ago(3), ready: [press("drinks", seconds(1))] });
    expect(after(known, { did: "ready", press: "p1", station: null, at: NOW })).toEqual(known);
    const done = makeTicket({ status: "done", startedAt: ago(3) });
    expect(after(done, { did: "putBack", station: null }).status).toBe("done");
  });

  it("keeps the latest tap on an item until the server has it", () => {
    const one = order();
    const mark = (key: string, crossed: boolean, at: number) => ({
      orderId: one.id,
      key,
      crossed,
      at,
    });
    let marks = addMark([], mark("bun", true, 1));
    marks = addMark(marks, mark("curry", true, 2));
    marks = addMark(marks, mark("bun", false, 3));
    expect(marks).toEqual([mark("curry", true, 2), mark("bun", false, 3)]);
    const crossed = (orders: KitchenOrder[]) => orders[0]!.lines.map((line) => line.crossed);
    expect(crossed(withMarks([one], marks))).toEqual([false, false, true]);
    // The bun was tapped again while the first one was on its way.
    const sent = [mark("bun", true, 1), mark("curry", true, 2)];
    expect(dropMarks(marks, sent)).toEqual([mark("bun", false, 3)]);
  });
});
