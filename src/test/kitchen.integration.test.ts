import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Cart } from "@/lib/cart";
import type { CounterOrder } from "@/lib/counter";
import { startPayment } from "@/lib/counter-pay.server";
import { holdOrder } from "@/lib/counter.server";
import { advanceDeliveries } from "@/lib/delivery.server";
import { handToRider, readHandover } from "@/lib/handover.server";
import { STATIONS, type AtStation, type KitchenOrder, type Station } from "@/lib/kitchen";
import {
  cancelItems,
  checkOwnPin,
  crossOff,
  enterKitchen,
  markReady,
  putBack,
  readBoard,
  saveLimits,
  seeNotices,
  undoReady,
} from "@/lib/kitchen.server";
import { allDishes, categories } from "@/lib/menu";
import { cancelPickupOrder, expireUnpaid } from "@/lib/orders.server";
import { priceCart } from "@/lib/pricing";
import { pricedRewardLines } from "@/lib/membership.server";
import { approveRefund, askRefund, doRefund, readRefundOrder } from "@/lib/refund.server";
import { refundQuote, type RefundItems } from "@/lib/refund";
import type { Actor } from "@/lib/staff";
import { goesBy, toNumber } from "@/lib/staff-list";
import { readOpenOrders, readOrder, readPastOrders, readTables } from "@/lib/staff-live.server";
import { moveOrder } from "@/lib/staff-orders.server";

import { atWork, browser, db, must, newGuest, scrambled, type Person } from "./people";
import {
  addTable,
  closeCounters,
  couponRow,
  FREE,
  LATTE,
  member,
  openCounters,
  order,
  sendTo,
  tabletAt,
  type Counters,
} from "./test-counter";
import { pickup } from "./test-orders";

// Needs a throwaway database: KITCHEN_DB_TEST=1 bunx vitest run src/test/kitchen.integration.test.ts
// Taking "Ready" back is over after five real seconds, so these tests wait side by side.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000, maxConcurrency: 12 });
const enabled = process.env["KITCHEN_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const undoIsOver = () => new Promise((resolve) => setTimeout(resolve, 5_150));
const MINUTE = 60_000;

/** Something from every station: two lattes, a bun and a curry. */
const MIXED = { [LATTE]: 2, bun: 1, curry: 1 };
const DRINK = { [LATTE]: 1 };

describe.skipIf(!enabled)("the kitchen display", { concurrent: true }, () => {
  let all: Counters;
  let { here, there, admin, hana, meilin, kitchen, elsewhere } = {} as Counters;
  let [cook, aisha] = [] as unknown as Person[];
  const pin = { admin: "", hana: "", meilin: "", kitchen: "" };
  beforeAll(async () => {
    all = await openCounters();
    ({ here, there, admin, hana, meilin, kitchen, elsewhere } = all);
    [cook, aisha] = await Promise.all([
      atWork("kitchen", there, "Bo"),
      atWork("manager", there, "Aisha"),
    ]);
    const tablet = await tabletAt(here, admin);
    pin.admin = await tablet.givePin(admin);
    pin.hana = await tablet.givePin(hana);
    pin.meilin = await tablet.givePin(meilin);
    pin.kitchen = await tablet.givePin(kitchen);
  });
  afterAll(() => closeCounters(all));

  const board = async (by: Actor = kitchen.id, branch = here) => readBoard(by, branch);
  const seen = async (id: string, by: Actor = kitchen.id, branch = here) =>
    (await board(by, branch))?.orders.find((one) => one.id === id);
  const row = async (id: string) =>
    must(await db().from("orders").select("*").eq("id", id).single());
  const linesOf = (cart: Cart) => {
    const priced = priceCart(cart, allDishes)!;
    return {
      subtotal: priced.subtotal,
      lines: pricedRewardLines(priced.lines),
    };
  };
  /** An order that was paid for online or at the counter, as the café gets it. */
  const place = async (over: Record<string, unknown> = {}, cart: Cart = MIXED) => {
    const { lines, subtotal } = linesOf(cart);
    return (
      must(
        await loose()
          .from("orders")
          .insert({
            guest_token: newGuest(),
            mode: "pickup",
            pickup_when: "asap",
            order_no: `T-${crypto.randomUUID().slice(0, 8)}`,
            status: "confirmed",
            payment_status: "paid",
            payment_method: "tng",
            paid_at: new Date().toISOString(),
            branch_id: here,
            customer_name: "Mrs Private",
            customer_phone: "+60129998877",
            remarks: "Serve drinks first",
            lines,
            subtotal,
            total: subtotal,
            ...over,
          })
          .select("id")
          .single(),
      ) as { id: string }
    ).id;
  };
  const start = (id: string, by: Actor = kitchen.id) => moveOrder(by, id, "preparing");
  const placeStarted = async (over?: Record<string, unknown>, cart?: Cart) => {
    const id = await place(over, cart);
    expect(await start(id)).toBe("moved");
    return id;
  };
  const press = async (id: string, station: AtStation = null, by: Actor = kitchen.id) => {
    const tap = crypto.randomUUID();
    return { tap, answer: await markReady(by, { orderId: id, station, press: tap }) };
  };
  /** The order once nothing of it can be taken back. Whoever asks while another page's visit settles it hears a moment later. */
  const settled = async (id: string) =>
    vi.waitFor(async () => {
      const one = (await seen(id))!;
      expect(one.ready.every((ready) => ready.settled)).toBe(true);
      return one;
    }, 5_000);
  const finish = async (id: string, station: AtStation = null) => {
    const { answer } = await press(id, station);
    expect(answer).toBe("done");
    await undoIsOver();
    return settled(id);
  };
  const stationsOf = (one: KitchenOrder | undefined) =>
    one?.ready.map(({ station }) => station).sort();
  const noticesOf = async (
    guest: { guest_token: string | null; user_id: string | null },
    orderId: string,
  ) =>
    must(
      await (
        guest.user_id
          ? db().from("notifications").select("event_type, payload").eq("user_id", guest.user_id)
          : db()
              .from("notifications")
              .select("event_type, payload")
              .eq("guest_token_hash", scrambled(guest.guest_token!))
      ).like("dedupe_key", `order:${orderId}:%`),
    ).map(({ event_type }) => event_type);
  /** A round that the counter sent to the kitchen, on a table and bill of its own. */
  const round = async (
    cart: Cart = MIXED,
    over: Partial<CounterOrder> = {},
    to?: { billId: string },
    expected = linesOf(cart).subtotal,
  ) => {
    const table = to ? null : await addTable(here);
    const what = order(cart, { mode: "dinein", ...over });
    const billId = await sendTo(meilin.id, here, what, to ?? { tableId: table!.id }, expected);
    const { id } = must(await db().from("orders").select("id").eq("request_id", what.id).single());
    return { id, billId, table, what };
  };
  const pay = async (what: { bills: string[] } | { order: CounterOrder }, total: number) => {
    const answer = await startPayment(meilin.id, here, {
      requestId: crypto.randomUUID(),
      method: "cash",
      expected: total * 100,
      received: total * 100,
      what,
    });
    if (answer.result !== "started") throw new Error(answer.result);
    return answer.payment.receipt!.bills[0]!.orders.map(({ id }) => id);
  };

  describe("the board", () => {
    it("has everything to make, each dish at its station, and nothing about money or people", async () => {
      const { id, table } = await round(MIXED, { note: "Serve drinks first" });
      const pickedUp = await place();
      const brought = await place({ mode: "delivery", remarks: "Blue gate, call first" });
      const orders = (await board())!.orders;
      const [one, two, three] = [id, pickedUp, brought].map((known) =>
        orders.find((o) => o.id === known)!,
      );
      expect(one).toMatchObject({
        mode: "dinein",
        status: "preparing",
        round: 1,
        note: "Serve drinks first",
        startedAt: null,
        readyAt: null,
        collectAt: null,
        ready: [],
        notices: [],
      });
      expect(one!.tableNo).toBe(table!.table_no);
      expect(
        one!.lines.map(({ key, station, qty, crossed }) => [key, station, qty, crossed]),
      ).toEqual([
        [LATTE, "drinks", 2, false],
        ["bun", "bakery", 1, false],
        ["curry", "hot", 1, false],
      ]);
      expect(two).toMatchObject({ mode: "pickup", note: "Serve drinks first", round: null });
      // What a delivery says is for the rider.
      expect(three).toMatchObject({ mode: "delivery", note: null });
      const text = JSON.stringify(orders);
      for (const secret of ["Private", "+6012", "Blue gate", "rice", "total", "guest", "user"])
        expect(text).not.toContain(secret);
    });

    it("is for the kitchen of that branch only", async () => {
      const id = await place();
      for (const one of [kitchen, hana, admin]) expect((await seen(id, one.id))?.id).toBe(id);
      for (const one of [meilin, elsewhere, cook!, aisha!]) expect(await board(one.id)).toBeNull();
      expect((await board(cook!.id, there))?.orders.some((one) => one.id === id)).toBe(false);
    });

    it("makes a dish that nobody gave a station at Hot food", async () => {
      const { lines } = linesOf(DRINK);
      const id = await place({
        lines: [{ ...lines[0]!, key: "new-dish", dishId: "new-dish" }],
      });
      expect((await seen(id))!.lines).toMatchObject([{ key: "new-dish", station: "hot" }]);
    });

    it("gets a booked pickup as long before its time as an order may take", async () => {
      const paid_at = new Date(Date.now() - 60 * MINUTE).toISOString();
      const collectAt = Date.now() + 10 * MINUTE;
      const booked = { pickup_when: "scheduled", status: "scheduled", paid_at };
      const id = await place({ ...booked, collect_at: new Date(collectAt).toISOString() });
      expect(await seen(id)).toMatchObject({
        collectAt,
        paidAt: Date.parse(paid_at),
        prepStartAt: collectAt - 15 * MINUTE,
        startedAt: null,
      });
      // One that is picked up as soon as it is made has no time to go by.
      const asap = await place({ collect_at: new Date(collectAt).toISOString(), paid_at });
      expect(await seen(asap)).toMatchObject({
        collectAt: null,
        prepStartAt: Date.parse(paid_at),
      });
    });

    it("gets a new ticket for each round, and none for paying or for what is on hold", async () => {
      const first = await round(DRINK);
      expect(await start(first.id)).toBe("moved");
      const second = await round({ bun: 1 }, {}, { billId: first.billId });
      expect(second.id).not.toBe(first.id);
      expect((await seen(first.id))!.lines.map(({ key }) => key)).toEqual([LATTE]);
      expect(await seen(second.id)).toMatchObject({ round: 2, startedAt: null });

      const before = (await board())!.orders;
      const total = linesOf(DRINK).subtotal + linesOf({ bun: 1 }).subtotal;
      await pay({ bills: [first.billId] }, total);
      const held = order(MIXED, { note: "Hold this one" });
      expect(
        await holdOrder(meilin.id, here, { requestId: crypto.randomUUID(), order: held }),
      ).toMatchObject({
        result: "held",
      });
      const after = (await board())!.orders;
      for (const { id } of [first, second]) {
        const [then, now] = [before, after].map((list) => list.filter((one) => one.id === id));
        expect(now).toEqual(then);
      }
      expect(JSON.stringify(after)).not.toContain("Hold this one");
    });

    it("gets a takeaway once it is paid for, once", async () => {
      const what = order(MIXED);
      const { subtotal } = linesOf(MIXED);
      const [id] = await pay({ order: what }, subtotal);
      const mine = (await board())!.orders.filter((one) => one.id === id);
      expect(mine).toMatchObject([{ mode: "takeaway", status: "confirmed", startedAt: null }]);
    });
  });

  describe("starting", () => {
    it("works once, and keeps the time from before", async () => {
      const id = await place({ paid_at: new Date(Date.now() - 9 * MINUTE).toISOString() });
      const before = (await seen(id))!;
      expect(await Promise.all([start(id), start(id), start(id)])).toEqual(Array(3).fill("moved"));
      const after = (await seen(id))!;
      expect(after).toMatchObject({ status: "preparing", prepStartAt: before.prepStartAt });
      expect(after.startedAt).toBeGreaterThan(before.prepStartAt);
      expect(await start(id)).toBe("moved");
      expect((await seen(id))!.startedAt).toBe(after.startedAt);
    });

    it("and cancelling: whichever comes first counts, and the other hears of it", async () => {
      const guest = newGuest();
      const cancelIt = (orderId: string) =>
        cancelPickupOrder({ orderId, userId: null, guestToken: guest, reason: "changed_mind" });
      const [begun, gone] = await Promise.all([
        placeStarted({ guest_token: guest }),
        place({ guest_token: guest }),
      ]);
      expect(await cancelIt(begun)).toMatchObject({ ok: false, error: "too_late" });
      expect(await cancelIt(gone)).toMatchObject({ ok: true });
      expect(await start(gone)).toBe("changed");
    });

    it("and cancelling at the same moment: only one of them happens", async () => {
      const outcomes = await Promise.all(
        Array.from({ length: 12 }, async (_, at) => {
          const guest = newGuest();
          const id = await place({ guest_token: guest });
          const cancel = () =>
            cancelPickupOrder({
              orderId: id,
              userId: null,
              guestToken: guest,
              reason: "changed_mind",
            });
          const [started, cancelled] = await (at % 2 === 0
            ? Promise.all([start(id), cancel()])
            : Promise.all([cancel(), start(id)]).then(([b, a]) => [a, b] as const));
          const { status, payment_status } = await row(id);
          return { started, cancelled, status, payment_status };
        }),
      );
      for (const { started, cancelled, status, payment_status } of outcomes) {
        if (started === "moved") {
          expect(cancelled).toMatchObject({ ok: false, error: "too_late" });
          expect([status, payment_status]).toEqual(["preparing", "paid"]);
        } else {
          expect(started).toBe("changed");
          expect(cancelled).toMatchObject({ ok: true });
          expect([status, payment_status]).toEqual(["cancelled", "refunded"]);
        }
      }
    });
  });

  describe("ready", () => {
    it("can be taken back for five seconds, and nobody hears of it", async () => {
      const id = await placeStarted();
      await crossOff(kitchen.id, here, [
        { orderId: id, key: "bun", crossed: true, at: Date.now() },
      ]);
      const before = (await seen(id))!;
      const { tap, answer } = await press(id);
      expect(answer).toBe("done");
      const during = (await seen(id))!;
      expect(during).toMatchObject({ status: "preparing", readyAt: null });
      expect(stationsOf(during)).toEqual([...STATIONS].sort());
      expect(during.ready.every((one) => one.press === tap && !one.settled)).toBe(true);
      expect(new Set(during.ready.map(({ at }) => at)).size).toBe(1);
      expect(await undoReady(meilin.id, { orderId: id, press: tap })).toBe("done");
      expect(await seen(id)).toEqual(before);
      // The same tap arriving late once more changes nothing either.
      expect(await undoReady(kitchen.id, { orderId: id, press: tap })).toBe("done");
      await undoIsOver();
      expect((await seen(id))!.status).toBe("preparing");
      expect(await noticesOf(await row(id), id)).toEqual([]);
    });

    it("counts after that, from when it was tapped, and tells the customer once", async () => {
      const id = await placeStarted();
      const { tap } = await press(id);
      const { at } = (await seen(id))!.ready[0]!;
      expect(await noticesOf(await row(id), id)).toEqual([]);
      await undoIsOver();
      // Everybody who looks at the same time.
      await Promise.all([board(), board(hana.id), readOpenOrders(hana.id, here), board()]);
      await settled(id);
      const { status, ready_at, ...owner } = await row(id);
      expect([status, Date.parse(ready_at!)]).toEqual(["ready", at]);
      expect(await noticesOf(owner, id)).toEqual(["pickup_ready"]);
      expect(await undoReady(kitchen.id, { orderId: id, press: tap })).toBe("too_late");
      expect((await seen(id))!.status).toBe("ready");
    });

    it("is one tap, however often it arrives and whoever else taps", async () => {
      const id = await placeStarted();
      const tap = { orderId: id, station: null, press: crypto.randomUUID() };
      const same = await Promise.all([1, 2, 3].map(() => markReady(kitchen.id, tap)));
      expect(same).toEqual(["done", "done", "done"]);
      expect((await press(id, null, hana.id)).answer).toBe("changed");
      expect((await press(id, "bakery", hana.id)).answer).toBe("changed");
      const ready = (await seen(id))!.ready;
      expect(ready).toHaveLength(3);
      expect(ready.every(({ press }) => press === tap.press)).toBe(true);
    });

    it("at a station is only for that station; the order waits for the last one", async () => {
      const id = await placeStarted({ mode: "takeaway" });
      expect((await press(id, "drinks")).answer).toBe("done");
      const bakery = await press(id, "bakery");
      expect(await undoReady(kitchen.id, { orderId: id, press: bakery.tap })).toBe("done");
      expect(stationsOf(await seen(id))).toEqual(["drinks"]);
      await undoIsOver();
      const one = await settled(id);
      expect(one).toMatchObject({ status: "preparing", ready: [{ settled: true }] });
      // All stations: whatever is not ready yet.
      const rest = await press(id);
      expect(rest.answer).toBe("done");
      const two = (await seen(id))!;
      expect(two.status).toBe("preparing");
      const at = two.ready.find(({ press }) => press === rest.tap)!.at;
      expect(at).toBeGreaterThan(one.ready[0]!.at);
      await undoIsOver();
      expect(await settled(id)).toMatchObject({ status: "ready", readyAt: at });
    });

    it("needs somebody to have started, and an order that is still being made", async () => {
      const fresh = await round();
      expect((await press(fresh.id)).answer).toBe("changed");
      expect((await press(await place())).answer).toBe("changed");
      const over = await place({ status: "done" });
      const gone = await place({ status: "cancelled" });
      for (const id of [over, gone]) expect((await press(id)).answer).toBe("changed");
      const id = await placeStarted({}, DRINK);
      // Nothing of it is made there.
      expect((await press(id, "hot")).answer).toBe("changed");
      expect((await press(crypto.randomUUID())).answer).toBe("not_found");
    });

    it("is for whoever works with the orders there", async () => {
      const id = await placeStarted();
      const { tap, answer } = await press(id, "drinks", meilin.id);
      expect(answer).toBe("done");
      for (const { id: other } of [cook!, elsewhere, aisha!]) {
        expect((await press(id, "hot", other)).answer).toBe("forbidden");
        expect(await undoReady(other, { orderId: id, press: tap })).toBe("forbidden");
        expect(await putBack(other, { orderId: id, station: "drinks" })).toBe("forbidden");
        expect(
          await crossOff(other, here, [{ orderId: id, key: "bun", crossed: true, at: 1 }]),
        ).toBe("forbidden");
        expect(await seeNotices(other, here, [1])).toBe("forbidden");
      }
      expect(stationsOf(await seen(id))).toEqual(["drinks"]);
    });

    it("is the same on the orders page, and the overview hears of each station", async () => {
      const { id } = await round();
      expect(await start(id, meilin.id)).toBe("moved");
      expect(await moveOrder(meilin.id, id, "ready")).toBe("moved");
      expect(await moveOrder(meilin.id, id, "ready")).toBe("moved");
      const at = async () =>
        (await readOpenOrders(meilin.id, here))!.orders.find((one) => one.id === id)!;
      const during = await at();
      expect(during).toMatchObject({ status: "preparing", readyAt: null });
      expect(during.stations).toHaveLength(3);
      expect(new Set(during.stations.map(({ press }) => press)).size).toBe(1);
      await undoIsOver();
      const after = await vi.waitFor(async () => {
        const now = await at();
        expect(now.status).toBe("ready");
        return now;
      }, 5_000);
      expect(after.readyAt).toBe(during.stations[0]!.at);
      expect(after.stations.every(({ settled }) => settled)).toBe(true);
      expect(await moveOrder(meilin.id, id, "ready")).toBe("moved");
      expect(await noticesOf(await row(id), id)).toEqual(["dinein_ready"]);
    });

    it("says which dishes of an order are finished, once that is certain and until all are", async () => {
      const { id } = await round();
      expect(await start(id)).toBe("moved");
      const at = async () =>
        (await readOpenOrders(meilin.id, here))!.orders.find((one) => one.id === id)!;
      expect((await press(id, "drinks")).answer).toBe("done");
      expect(await at()).toMatchObject({ made: [], left: ["bakery", "hot"] });
      await undoIsOver();
      await vi.waitFor(async () => expect((await at()).made).toEqual([LATTE]), 5_000);
      expect(await readOrder(meilin.id, here, id)).toMatchObject({ made: [LATTE] });
      expect(await putBack(kitchen.id, { orderId: id, station: "drinks" })).toBe("done");
      expect((await at()).made).toEqual([]);
      await finish(id);
      expect(await at()).toMatchObject({ status: "ready", made: [], left: [] });
    });

    it("counts when only the customer looks, or somebody opens its details", async () => {
      const guest = newGuest();
      const [one, two] = await Promise.all([
        placeStarted({ guest_token: guest }),
        placeStarted({ mode: "takeaway" }),
      ]);
      await Promise.all([press(one), press(two)]);
      await undoIsOver();
      await vi.waitFor(async () => {
        await expireUnpaid({ userId: null, guestToken: guest });
        expect((await row(one)).status).toBe("ready");
      }, 5_000);
      await vi.waitFor(
        async () => expect(await readOrder(hana.id, here, two)).toMatchObject({ status: "ready" }),
        5_000,
      );
    });

    it("tells members about a takeaway and everybody about a delivery", async () => {
      const jiaHui = await member();
      const mine = { user_id: jiaHui.id, guest_token: null };
      // A number like real ones, of a day that no order was placed on.
      const day = String(100_000 + Math.floor(Math.random() * 90_000));
      const [takeaway, nobody, brought] = await Promise.all([
        placeStarted({ ...mine, mode: "takeaway", order_no: `${day}-0012` }),
        placeStarted({ mode: "takeaway" }),
        placeStarted({ mode: "delivery" }),
      ]);
      await Promise.all([takeaway, nobody, brought].map((id) => press(id)));
      await undoIsOver();
      await Promise.all([takeaway, nobody, brought].map(settled));
      expect(await noticesOf(await row(takeaway), takeaway)).toEqual(["takeaway_ready"]);
      const { payload } = must(
        await db()
          .from("notifications")
          .select("payload")
          .eq("dedupe_key", `order:${takeaway}:takeaway_ready`)
          .single(),
      );
      expect(payload).toMatchObject({ number: "T012", mode: "takeaway" });
      // It was called out at the counter.
      expect(await noticesOf(await row(nobody), nobody)).toEqual([]);
      expect(await noticesOf(await row(brought), brought)).toEqual(["delivery_ready"]);
    });
  });

  describe("putting back", () => {
    it("makes a ready order again, and it can become ready and be told once more", async () => {
      const id = await placeStarted();
      expect((await finish(id)).status).toBe("ready");
      expect(await noticesOf(await row(id), id)).toEqual(["pickup_ready"]);
      const back = await Promise.all([
        putBack(kitchen.id, { orderId: id, station: null }),
        putBack(hana.id, { orderId: id, station: null }),
      ]);
      expect(back.sort()).toEqual(["changed", "done"]);
      expect(await seen(id)).toMatchObject({ status: "preparing", readyAt: null, ready: [] });
      expect(await noticesOf(await row(id), id)).toEqual([]);
      expect((await finish(id)).status).toBe("ready");
      expect(await noticesOf(await row(id), id)).toEqual(["pickup_ready"]);
    });

    it("of one station leaves what the others have made", async () => {
      const id = await placeStarted();
      await finish(id);
      expect(await putBack(kitchen.id, { orderId: id, station: "bakery" })).toBe("done");
      const back = (await seen(id))!;
      expect(back.status).toBe("preparing");
      expect(stationsOf(back)).toEqual(["drinks", "hot"]);
      // Also one that is still being made elsewhere, and one that got there without the display.
      expect(await putBack(kitchen.id, { orderId: id, station: "hot" })).toBe("done");
      expect(await putBack(kitchen.id, { orderId: id, station: null })).toBe("changed");
      const other = await place({ status: "ready", ready_at: new Date().toISOString() });
      expect(await putBack(kitchen.id, { orderId: other, station: "drinks" })).toBe("done");
      expect(stationsOf(await seen(other))).toEqual(["bakery", "hot"]);
      expect((await finish(other)).status).toBe("ready");
    });

    it("is too late for what left or was cancelled, and for anything else that goes back", async () => {
      for (const [mode, status] of [
        ["pickup", "done"],
        ["pickup", "cancelled"],
        ["delivery", "rider_assigned"],
        ["delivery", "on_the_way"],
        ["pickup", "preparing"],
        ["pickup", "confirmed"],
      ]) {
        const id = await place({ mode, status });
        expect(await putBack(kitchen.id, { orderId: id, station: null })).toBe("changed");
        expect((await row(id)).status).toBe(status);
      }
      const id = await place({ status: "ready" });
      expect(await moveOrder(hana.id, id, "preparing")).toBe("changed");
      const direct = await db().from("orders").update({ status: "preparing" }).eq("id", id);
      expect(direct.error?.message).toContain("status_backwards");
    });
  });

  it("finds a takeaway that is over by the number it is called by, the way the page does", async () => {
    const day = String(Math.floor(100_000 + Math.random() * 900_000));
    const of = (mode: string, number: string) =>
      place({ mode, status: "done", order_no: `${day}-${number}` });
    const mine = await Promise.all([
      of("takeaway", "0012"),
      of("takeaway", "0013"),
      of("pickup", "0120"),
    ]);
    const [twelve, other, pickup] = mine;
    const look = async (number: string | null) => {
      const wanted = { show: null, number, oldestFirst: false, limit: 200 };
      const { orders } = (await readPastOrders(meilin.id, here, wanted))!;
      return orders.filter(({ id }) => mine.includes(id));
    };
    const all = await look(null);
    expect(all).toHaveLength(3);
    for (const [typed, found] of [
      ["T012", [twelve]],
      ["T12", [twelve]],
      ["t0012", [twelve]],
      ["T013", [other]],
      ["12", [twelve, pickup]],
      ["T120", []],
      [`${day}-0012`, [twelve]],
    ] as const) {
      const number = toNumber(typed)!;
      expect((await look(number)).map(({ id }) => id).sort(), typed).toEqual([...found].sort());
      const shown = all.filter((one) => goesBy(one, number));
      expect(shown.map(({ id }) => id).sort(), typed).toEqual([...found].sort());
    }
  });

  it("crosses items off by the latest tap, whenever it arrives", async () => {
    const [id, other, over] = await Promise.all([
      place(),
      place({ branch_id: there }),
      place({ status: "done" }),
    ]);
    const now = Date.now();
    const mark = (key: string, crossed: boolean, at: number, orderId = id) => ({
      orderId,
      key,
      crossed,
      at,
    });
    const crossed = async () =>
      (await seen(id))!.lines.filter((line) => line.crossed).map(({ key }) => key);
    expect(
      await crossOff(kitchen.id, here, [
        mark("bun", true, now - 5_000),
        mark("curry", true, now - 5_000),
        mark("curry", false, now - 4_000),
        mark("not-in-it", true, now),
        mark("bun", true, now, other),
        mark("bun", true, now, over),
      ]),
    ).toBe("done");
    expect(await crossed()).toEqual(["bun"]);
    // From a display that was offline: before the last tap, and after it.
    await crossOff(hana.id, here, [mark("bun", false, now - 6_000)]);
    expect(await crossed()).toEqual(["bun"]);
    await crossOff(hana.id, here, [mark("bun", false, now - 1_000), mark(LATTE, true, now)]);
    expect(await crossed()).toEqual([LATTE]);
    // A clock that is ahead does not win for ever.
    await crossOff(hana.id, here, [mark(LATTE, false, now + 60 * MINUTE)]);
    await crossOff(hana.id, here, [mark(LATTE, true, Date.now() + 1_000)]);
    expect(await crossed()).toEqual([LATTE]);
    expect(
      must(await db().from("kitchen_marks").select("order_id").in("order_id", [other, over])),
    ).toEqual([]);
    // What is ready is finished.
    expect(await start(id)).toBe("moved");
    await press(id, "drinks");
    await crossOff(kitchen.id, here, [mark(LATTE, false, Date.now())]);
    expect(await crossed()).toEqual([LATTE]);
  });

  describe("cancelling", () => {
    it("before anybody started pays everything back, and the kitchen says that it saw it", async () => {
      const jiaHui = await member();
      const placed = must(await pickup({ member: jiaHui.id }, here));
      const by = { p_order_id: placed.id, p_user_id: jiaHui.id, p_guest_token: null as never };
      must(await db().rpc("pay_pickup_order", { ...by, p_method: "tng", p_succeed: true }));
      const booked = must(await pickup({ member: jiaHui.id }, here));
      must(
        await db().rpc("pay_pickup_order", {
          ...by,
          p_order_id: booked.id,
          p_method: "tng",
          p_succeed: true,
        }),
      );
      // Its time has come; the other one is for tomorrow.
      const soon = new Date(Date.now() + 5 * MINUTE).toISOString();
      const { lines, subtotal } = linesOf(MIXED);
      must(
        await loose()
          .from("orders")
          .update({ collect_at: soon, lines, subtotal, coupon_id: jiaHui.rm5 })
          .eq("id", placed.id)
          .select("id"),
      );
      must(
        await db()
          .from("coupons")
          .update({ used_at: new Date().toISOString() })
          .eq("id", jiaHui.rm5)
          .select("id"),
      );
      const cancel = (orderId: string) =>
        cancelPickupOrder({
          orderId,
          userId: jiaHui.id,
          guestToken: null,
          reason: "changed_mind",
        });
      expect(await cancel(placed.id)).toMatchObject({ ok: true, order: { payment: "refunded" } });
      expect(await cancel(booked.id)).toMatchObject({ ok: true });
      expect(await couponRow(jiaHui.rm5)).toEqual(FREE);
      expect(await seen(booked.id)).toBeUndefined();

      const gone = (await seen(placed.id))!;
      expect(gone.status).toBe("cancelled");
      expect(gone.notices.map(({ station, items }) => [station, items]).sort()).toEqual([
        ["bakery", null],
        ["drinks", null],
        ["hot", null],
      ]);
      // Each station says so for itself, and another branch for nothing.
      const [first, ...rest] = gone.notices.map(({ id }) => id);
      expect(await seeNotices(cook!.id, there, [first!])).toBe("done");
      expect((await seen(placed.id))!.notices).toHaveLength(3);
      expect(await seeNotices(kitchen.id, here, [first!])).toBe("done");
      expect((await seen(placed.id))!.notices.map(({ id }) => id)).toEqual(rest);
      await seeNotices(kitchen.id, here, rest);
      expect(await seen(placed.id)).toBeUndefined();
    });

    const refund = async (orderId: string, items: RefundItems | null) => {
      const what = (await readRefundOrder(meilin.id, orderId))!;
      const wanted = await askRefund(meilin.id, here, {
        requestId: crypto.randomUUID(),
        orderId,
        items,
        reason: "wrong_item",
        otherOrderNo: "",
        note: "",
        expected: refundQuote(what, what.base!, items)!.amount,
      });
      if (wanted.result !== "asked") throw new Error(wanted.result);
      const { id, amount } = wanted.refund;
      expect(await approveRefund(meilin.id, { id, amount, pin: pin.hana })).toMatchObject({
        result: "approved",
      });
      await doRefund(meilin.id, id, "returned");
    };

    it("after that is a refund that a manager approves, of some items or of all", async () => {
      const { subtotal } = linesOf(MIXED);
      const [id] = (await pay({ order: order(MIXED) }, subtotal)) as [string];
      expect(await start(id)).toBe("moved");
      await refund(id, { [LATTE]: 1 });
      const less = (await seen(id))!;
      expect(less.lines.map(({ key, qty }) => [key, qty])).toEqual([
        [LATTE, 1],
        ["bun", 1],
        ["curry", 1],
      ]);
      expect(less.notices).toMatchObject([
        { station: "drinks", items: [{ key: LATTE, qty: 1, dishId: "latte" }] },
      ]);
      expect(JSON.stringify(less)).not.toContain("price");
      // Drinks are finished, and only their maker is not told of the rest.
      await finish(id, "drinks");
      await press(id, "bakery");
      await refund(id, null);
      const gone = (await seen(id))!;
      expect(gone.status).toBe("cancelled");
      expect(gone.notices.map(({ station, items }) => [station, items === null])).toEqual(
        expect.arrayContaining([
          ["drinks", false],
          ["bakery", true],
          ["hot", true],
        ]),
      );
      expect(gone.notices).toHaveLength(3);
      expect(stationsOf(gone)).toEqual(["drinks"]);
    });

    it("the last thing an order waited for makes the rest of it ready", async () => {
      const { subtotal } = linesOf(MIXED);
      const [id] = (await pay({ order: order(MIXED) }, subtotal)) as [string];
      expect(await start(id)).toBe("moved");
      await Promise.all([press(id, "drinks"), press(id, "bakery")]);
      await undoIsOver();
      const at = (await settled(id)).ready.map((one) => one.at);
      await refund(id, { curry: 1 });
      const ready = (await seen(id))!;
      expect(ready).toMatchObject({ status: "ready", readyAt: Math.max(...at) });
      expect(ready.notices).toMatchObject([{ station: "hot", items: [{ key: "curry" }] }]);
    });
  });

  describe("taking items off a round that is not paid", () => {
    const take = (
      orderId: string,
      items: Record<string, number> | null,
      over: { by?: Actor; pin?: string; requestId?: string } = {},
    ) =>
      cancelItems(over.by ?? meilin.id, here, {
        orderId,
        items,
        requestId: over.requestId ?? crypto.randomUUID(),
        pin: over.pin ?? pin.hana,
      });

    it("changes the bill, the points and the kitchen, with a manager's PIN", async () => {
      const jiaHui = await member();
      const { subtotal } = linesOf(MIXED);
      const { id, billId } = await round(
        MIXED,
        { memberId: jiaHui.id, couponId: jiaHui.rm5 },
        undefined,
        subtotal - 5,
      );
      const requestId = crypto.randomUUID();
      const wanted = { [LATTE]: 1, curry: 1 };
      const left = linesOf({ [LATTE]: 1, bun: 1 }).subtotal;
      expect(await take(id, wanted, { requestId })).toEqual({ result: "cancelled" });
      // Arriving twice, it is still once.
      expect(await take(id, wanted, { requestId })).toEqual({ result: "cancelled" });
      const coupon = must(
        await db().from("coupons").select("min_spend").eq("id", jiaHui.rm5).single(),
      );
      const fits = left >= coupon.min_spend;
      const after = await row(id);
      expect(after).toMatchObject({
        status: "preparing",
        subtotal: left,
        discount: fits ? 5 : 0,
        total: fits ? left - 5 : left,
        points_status: "pending",
        points_earned: Math.floor((fits ? left - 5 : left) * Number(after.points_multiplier)),
        coupon_id: fits ? jiaHui.rm5 : null,
      });
      if (!fits) expect(await couponRow(jiaHui.rm5)).toEqual(FREE);
      const ticket = (await seen(id))!;
      expect(ticket.lines.map(({ key, qty }) => [key, qty])).toEqual([
        [LATTE, 1],
        ["bun", 1],
      ]);
      expect(
        ticket.notices.map(({ station, items }) => [station, items!.map(({ qty }) => qty)]),
      ).toEqual(
        expect.arrayContaining([
          ["drinks", [1]],
          ["hot", [1]],
        ]),
      );
      const [note] = must(
        await db()
          .from("staff_audit")
          .select("actor_id, user_id, branch_id, new_values")
          .eq("action", "items_cancelled")
          .eq("new_values->>order", id),
      );
      expect(note).toMatchObject({ actor_id: meilin.id, user_id: hana.id, branch_id: here });

      // All of the rest: nothing is left to pay, and the coupon is free again.
      expect(await take(id, null)).toEqual({ result: "cancelled" });
      expect(await row(id)).toMatchObject({
        status: "cancelled",
        points_status: "cancelled",
      });
      expect(await couponRow(jiaHui.rm5)).toEqual(FREE);
      const { coupon_id } = must(
        await db().from("dining_sessions").select("coupon_id").eq("id", billId).single(),
      );
      expect(coupon_id).toBeNull();
      expect((await readTables(meilin.id, here))!.flatMap(({ bills }) => bills)).not.toContainEqual(
        expect.objectContaining({ id: billId }),
      );
      expect((await seen(id))!.status).toBe("cancelled");
      // And the coupon can be used for the next one.
      const next = await round(
        MIXED,
        { memberId: jiaHui.id, couponId: jiaHui.rm5 },
        { billId },
        subtotal - 5,
      );
      expect(await row(next.id)).toMatchObject({ discount: 5 });
    });

    it("refuses a wrong PIN, one without that right, and what is not there", async () => {
      const { id } = await round();
      expect(await take(id, null, { pin: pin.meilin })).toMatchObject({ result: "wrong" });
      expect(await take(id, null, { pin: pin.kitchen, by: hana.id })).toEqual({
        result: "wrong",
        left: 4,
      });
      expect(await take(id, { curry: 2 }, { by: hana.id })).toEqual({ result: "changed" });
      expect(await take(id, { nothing: 1 }, { by: hana.id })).toEqual({ result: "changed" });
      expect(await take(id, null, { by: kitchen.id })).toEqual({ result: "forbidden" });
      expect(await take(id, null, { by: elsewhere.id })).toEqual({ result: "forbidden" });
      expect(await take(await place(), null, { by: hana.id })).toEqual({ result: "gone" });
      expect((await row(id)).status).toBe("preparing");
      // Their own is enough here: no money leaves the till.
      expect(await take(id, null, { by: hana.id })).toEqual({ result: "cancelled" });
      expect(await take(id, null, { by: hana.id })).toEqual({ result: "changed" });
    });

    it("leaves what the kitchen has finished, and a bill that is paid", async () => {
      const made = await round();
      expect(await start(made.id)).toBe("moved");
      await press(made.id, "drinks");
      expect(await take(made.id, { [LATTE]: 1 }, { by: hana.id })).toEqual({ result: "made" });
      expect(await take(made.id, null, { by: hana.id })).toEqual({ result: "made" });
      expect(await take(made.id, { curry: 1 }, { by: hana.id })).toEqual({ result: "cancelled" });
      const total = linesOf({ [LATTE]: 2, bun: 1 }).subtotal;
      await pay({ bills: [made.billId] }, total);
      expect(await take(made.id, { bun: 1 }, { by: hana.id })).toEqual({ result: "paid" });
    });
  });

  it("lets managers and admins change the time limits, for every page at once", async () => {
    const limits = async (by: Actor = meilin.id, branch = there) =>
      (await readOpenOrders(by, branch))!.limits[branch];
    // How long something waits for its customer or rider is the same in the whole café.
    const { handover } = (await limits(elsewhere.id))!;
    expect(await limits(elsewhere.id)).toEqual({ warn: 8, late: 15, handover });
    for (const { id } of [elsewhere, cook!, hana, meilin])
      expect(await saveLimits(id, there, { warn: 5, late: 10 })).toBe("forbidden");
    const collectAt = Date.now() + 5 * MINUTE;
    const id = await place({
      branch_id: there,
      pickup_when: "scheduled",
      status: "scheduled",
      collect_at: new Date(collectAt).toISOString(),
    });
    expect(await saveLimits(aisha!.id, there, { warn: 5, late: 10 })).toBe("saved");
    expect(await limits(elsewhere.id)).toEqual({ warn: 5, late: 10, handover });
    const kitchenBoard = (await board(cook!.id, there))!;
    expect(kitchenBoard.limits).toEqual({ warn: 5, late: 10 });
    expect(kitchenBoard.orders.find((one) => one.id === id)?.prepStartAt).toBe(
      collectAt - 10 * MINUTE,
    );
    expect((await readOpenOrders(admin.id, null))!.limits).toMatchObject({
      [here]: { warn: 8, late: 15 },
      [there]: { warn: 5, late: 10 },
    });
    for (const [warn, late] of [
      [0, 10],
      [10, 10],
      [5, 121],
    ] as const)
      expect(await saveLimits(admin.id, there, { warn, late })).toBe("failed");
    expect(await saveLimits(admin.id, there, { warn: 8, late: 15 })).toBe("saved");
    const notes = must(
      await db()
        .from("staff_audit")
        .select("actor_id, old_values, new_values")
        .eq("action", "limits_changed")
        .eq("branch_id", there)
        .order("id"),
    );
    expect(notes).toEqual([
      { actor_id: aisha!.id, old_values: { warn: 8, late: 15 }, new_values: { warn: 5, late: 10 } },
      { actor_id: admin.id, old_values: { warn: 5, late: 10 }, new_values: { warn: 8, late: 15 } },
    ]);
  });

  describe("a shared tablet on the display", () => {
    it("does not lock, is only the kitchen's, and opens with a PIN", async () => {
      const tablet = await tabletAt(here, admin);
      const at = await tablet.enter(pin.hana);
      const before = await tablet.state();
      expect(before).toMatchObject({
        desk: { kitchen: false, me: { places: [{ role: "manager" }] } },
      });
      expect(before.lockMinutes).not.toBeNull();
      expect(await enterKitchen(at)).toBe(true);
      expect(await enterKitchen(at)).toBe(true);
      expect(await tablet.state()).toMatchObject({
        lockMinutes: null,
        desk: { id: at.desk, kitchen: true, me: { places: [{ role: "kitchen" }] } },
      });
      // Nobody touches it for hours.
      must(await loose().from("staff_device_sessions").select("id").eq("id", at.desk));
      const id = await place();
      expect((await seen(id, at))?.id).toBe(id);
      expect(await start(id, at)).toBe("moved");
      expect(await saveLimits(at, here, { warn: 1, late: 2 })).toBe("forbidden");
      expect(await readTables(at, here)).toBeNull();
      expect(await readRefundOrder(at, id)).toBeNull();

      const next = await tablet.enter(pin.meilin);
      expect(await tablet.state()).toMatchObject({
        desk: { id: next.desk, kitchen: false, me: { places: [{ role: "cashier" }] } },
      });
      expect((await tablet.state()).lockMinutes).toBe(before.lockMinutes);
      expect(await board(at)).toBeNull();
      expect(await enterKitchen(at)).toBe(false);
      // A cashier has no work there.
      expect(await enterKitchen(next)).toBe(false);
      expect((await tablet.state()).desk?.kitchen).toBe(false);
    });
  });

  it("lets somebody out of the display in their own browser with their own PIN only", async () => {
    const own = await atWork("kitchen", here, "Nur");
    expect(await checkOwnPin(own.id, pin.hana)).toEqual({ result: "none" });
    const tablet = await tabletAt(here, admin);
    const code = await tablet.givePin(own);
    expect(await checkOwnPin(own.id, code)).toEqual({ result: "open" });
    for (const left of [4, 3, 2, 1])
      expect(await checkOwnPin(own.id, pin.hana)).toEqual({ result: "wrong", left });
    expect(await checkOwnPin(own.id, pin.hana)).toEqual({ result: "paused" });
    expect(await checkOwnPin(own.id, code)).toEqual({ result: "paused" });
    expect(await checkOwnPin(hana.id, pin.hana)).toEqual({ result: "open" });
  });

  it("makes a demo delivery wait for the kitchen, and its rider for somebody at the desk", async () => {
    const guest = newGuest();
    const long = new Date(Date.now() - 60 * MINUTE).toISOString();
    const id = await place({
      guest_token: guest,
      mode: "delivery",
      delivery_simulated: true,
      travel_minutes: 10,
      paid_at: long,
    });
    const passes = async (status?: string) => {
      must(
        await loose().from("orders").update({ status_changed_at: long }).eq("id", id).select("id"),
      );
      await advanceDeliveries({ userId: null, guestToken: guest, advance: null });
      const now = (await row(id)).status;
      if (status) expect(now).toBe(status);
      return now;
    };
    await passes("confirmed");
    expect(await start(id)).toBe("moved");
    await passes("preparing");
    expect((await finish(id)).status).toBe("ready");
    await passes("ready");
    const { rider } = (await readHandover(meilin.id, here))!.orders.find((one) => one.id === id)!;
    expect(rider?.arrivedAt).toEqual(expect.any(Number));
    const given = await handToRider(meilin.id, {
      orderId: id,
      assignmentId: rider!.id,
      here: false,
      requestId: crypto.randomUUID(),
    });
    expect(given.result).toBe("done");
    // From then on it is the rider's, also while that can still be undone.
    expect(await seen(id)).toBeUndefined();
    expect(await putBack(kitchen.id, { orderId: id, station: null })).toBe("changed");
    await undoIsOver();
    expect(["picked_up", "on_the_way", "arrived", "done"]).toContain(await passes());
  });

  it("is out of reach for everybody who does not go through the café's server", async () => {
    const id = await place();
    for (const client of [browser(), kitchen.client, meilin.client]) {
      const open = client as unknown as SupabaseClient;
      for (const table of ["kitchen_stations", "kitchen_marks", "kitchen_notices", "dish_stations"])
        expect((await open.from(table).select("*").limit(1)).error).not.toBeNull();
      for (const [name, args] of [
        ["kitchen_board", { p_actor: kitchen.id, p_branch_id: here }],
        [
          "kitchen_ready",
          { p_actor: kitchen.id, p_order_id: id, p_station: null, p_press_id: crypto.randomUUID() },
        ],
        ["kitchen_put_back", { p_actor: kitchen.id, p_order_id: id, p_station: null }],
        ["settle_kitchen", {}],
        ["set_branch_limits", { p_actor: hana.id, p_branch_id: here, p_warn: 1, p_late: 2 }],
        ["check_own_pin", { p_actor: hana.id, p_pin: "x" }],
      ] as const)
        expect((await open.rpc(name, args)).error?.code).toBe("42501");
    }
  });

  it("knows a station for every dish of the menu", async () => {
    const known = must(await db().from("dish_stations").select("dish_id, station"));
    expect(known.map(({ dish_id }) => dish_id).sort()).toEqual(
      allDishes.map(({ id }) => id).sort(),
    );
    const at: Record<string, Station> = {
      coffee: "drinks",
      tea: "drinks",
      bakery: "bakery",
      cake: "bakery",
      snack: "bakery",
      rice: "hot",
    };
    for (const { id: category, dishes } of categories)
      for (const { id } of dishes)
        expect(known.find(({ dish_id }) => dish_id === id)?.station).toBe(at[category]);
  });
});
