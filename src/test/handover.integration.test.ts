import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Cart } from "@/lib/cart";
import { advanceDeliveries } from "@/lib/delivery.server";
import type { Choice, HandoverOrder } from "@/lib/handover";
import {
  approveDecision,
  collectOrder,
  confirmReturn,
  decideFailure,
  findPickup,
  handToRider,
  noteCall,
  noteCustomer,
  readHandover,
  readHandoverOrder,
  replaceRider,
  undoStep,
  type Decision,
} from "@/lib/handover.server";
import { putBack, readBoard } from "@/lib/kitchen.server";
import { pricedRewardLines } from "@/lib/membership.server";
import { allDishes } from "@/lib/menu";
import { priceCart } from "@/lib/pricing";
import { askRefund, readRefundOrder } from "@/lib/refund.server";
import type { Actor } from "@/lib/staff";
import { readOpenOrders } from "@/lib/staff-live.server";
import { moveOrder } from "@/lib/staff-orders.server";

import { browser, db, must, newGuest, scrambled } from "./people";
import {
  closeCounters,
  couponRow,
  LATTE,
  member,
  openCounters,
  pointsOf,
  tabletAt,
  type Counters,
} from "./test-counter";

// Needs a throwaway database: HANDOVER_DB_TEST=1 bunx vitest run src/test/handover.integration.test.ts
// Undoing is over after five real seconds, so these tests wait side by side.
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000, maxConcurrency: 12 });
const enabled = process.env["HANDOVER_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const undoIsOver = () => new Promise((resolve) => setTimeout(resolve, 5_150));
const MINUTE = 60_000;
const ago = (minutes: number) => new Date(Date.now() - minutes * MINUTE).toISOString();
const tap = () => crypto.randomUUID() as string;

describe.skipIf(!enabled)("handing over pickups and deliveries", { concurrent: true }, () => {
  let all: Counters;
  let { here, there, admin, hana, meilin, jiawei, kitchen, elsewhere } = {} as Counters;
  const pin = { hana: "", meilin: "" };
  let tablet: Awaited<ReturnType<typeof tabletAt>>;
  beforeAll(async () => {
    all = await openCounters();
    ({ here, there, admin, hana, meilin, jiawei, kitchen, elsewhere } = all);
    tablet = await tabletAt(here, admin);
    pin.hana = await tablet.givePin(hana);
    pin.meilin = await tablet.givePin(meilin);
  });
  afterAll(() => closeCounters(all));

  const row = async (id: string) =>
    must(await db().from("orders").select("*").eq("id", id).single());
  const eventsOf = async (id: string) =>
    must(await db().from("order_events").select("*").eq("order_id", id).order("id"));
  const seen = async (id: string, by: Actor = meilin.id): Promise<HandoverOrder | undefined> =>
    (await readHandover(by, here))?.orders.find((one) => one.id === id);
  const one = async (id: string, by: Actor = meilin.id) =>
    (await readHandoverOrder(by, id))!.orders[0]!;
  /** An order whose rider came by themselves. Another test that looks at the same moment may be the one to notice. */
  const attended = (id: string) =>
    vi.waitFor(async () => {
      const order = (await seen(id))!;
      expect(order.rider).not.toBeNull();
      return { ...order, rider: order.rider! };
    });
  /** Today in Malaysia, or some days from it. */
  const day = (from = 0) =>
    new Date(Date.now() + 480 * MINUTE + from * 1440 * MINUTE).toISOString().slice(0, 10);

  let number = 100;
  /** A pickup that was paid for online and is ready, unless the test says otherwise. */
  const place = async (over: Record<string, unknown> = {}, cart: Cart = { [LATTE]: 2, bun: 1 }) => {
    const priced = priceCart(cart, allDishes)!;
    const guest = newGuest();
    const pickupNo = over["mode"] === "delivery" ? null : `P${++number}`;
    const made = must(
      await loose()
        .from("orders")
        .insert({
          guest_token: guest,
          mode: "pickup",
          pickup_when: "asap",
          order_no: `T-${crypto.randomUUID().slice(0, 8)}`,
          status: "ready",
          payment_status: "paid",
          payment_method: "tng",
          paid_at: ago(5),
          ready_at: ago(1),
          branch_id: here,
          ...(pickupNo && {
            pickup_no: pickupNo,
            pickup_date: day(),
          }),
          customer_name: "Marcus",
          customer_phone: "+60129998877",
          lines: pricedRewardLines(priced.lines),
          subtotal: priced.subtotal,
          total: priced.subtotal,
          ...over,
        })
        .select("id, total")
        .single(),
    ) as { id: string; total: number };
    return { ...made, guest, number: pickupNo?.slice(1) ?? "" };
  };
  /** A delivery that the kitchen finished. RM 5 of what was paid is for bringing it. */
  const placeDelivery = async (over: Record<string, unknown> = {}) => {
    const { subtotal } = priceCart({ [LATTE]: 2, bun: 1 }, allDishes)!;
    const made = await place({
      mode: "delivery",
      delivery_simulated: true,
      delivery_fee: 5,
      total: subtotal + 5,
      delivery_address: { label: "home", line: "Jalan Ampang" },
      delivery_lat: 3.15,
      delivery_lng: 101.7,
      prep_minutes: 5,
      travel_minutes: 10,
      paid_at: new Date().toISOString(),
      ready_at: new Date().toISOString(),
      eta_to: new Date(Date.now() + 40 * MINUTE).toISOString(),
      ...over,
    });
    /** What the demo's own button does: the next thing that the rider, or whoever, would do. */
    const step = async (demo: "late" | "unreached" | null = null) =>
      advanceDeliveries({
        userId: (over["user_id"] as string | undefined) ?? null,
        guestToken: over["user_id"] ? null : made.guest,
        advance: made.id,
        demo,
      });
    return { ...made, step };
  };
  /** One whose rider is at the branch. */
  const withRider = async (over?: Record<string, unknown>) => {
    const made = await placeDelivery(over);
    await made.step();
    await made.step();
    const order = (await seen(made.id))!;
    return { ...made, rider: order.rider! };
  };
  /** One that a rider brought to the customer's, where nobody opened. */
  const undelivered = async (over?: Record<string, unknown>) => {
    const made = await withRider(over);
    await made.step();
    await made.step();
    await made.step("unreached");
    const order = (await seen(made.id))!;
    return { ...made, failure: order.failure! };
  };
  const collect = (id: string, by: Actor = meilin.id, scan: string | null = null) =>
    collectOrder(by, { orderId: id, scan, requestId: tap() });
  const find = (
    what: { number?: string; orderId?: string; requestId?: string },
    by: Actor = meilin.id,
    branch = here,
  ) =>
    findPickup(by, branch, {
      number: what.number ?? null,
      orderId: what.orderId ?? null,
      requestId: what.requestId ?? tap(),
    });
  const hand = (
    id: string,
    assignmentId: string,
    by: Actor = meilin.id,
    { here: isHere = false, requestId = tap() } = {},
  ) => handToRider(by, { orderId: id, assignmentId, requestId, here: isHere });
  const decide = (
    failure: { id: string; refundSen: number },
    choice: Choice,
    by: Actor = hana.id,
    over: Partial<Decision> = {},
  ) =>
    decideFailure(by, {
      failureId: failure.id,
      choice,
      reason: choice === "closed" ? "no_answer" : null,
      note: "",
      expected: failure.refundSen,
      approval: null,
      pin: null,
      requestId: tap(),
      ...over,
    });
  const phoned = (
    failureId: string,
    what: "answered" | "no_answer" | "called_back",
    by: Actor = meilin.id,
    note = "",
  ) => noteCustomer(by, { failureId, what, note, requestId: tap() });
  const newsOf = async (of: { guest: string } | { user: string }) =>
    must(
      await (
        "user" in of
          ? db().from("notifications").select("event_type, payload").eq("user_id", of.user)
          : db()
              .from("notifications")
              .select("event_type, payload")
              .eq("guest_token_hash", scrambled(of.guest))
      ).order("created_at"),
    );
  const eventTypes = async (of: { guest: string } | { user: string }) =>
    (await newsOf(of)).map(({ event_type }) => event_type);

  describe("the board", () => {
    it("has every pickup and delivery that is not over, for whoever works at the desk there", async () => {
      const [ready, later, bringing, unpaid, sold, done, far] = await Promise.all([
        place(),
        place({
          status: "scheduled",
          pickup_when: "scheduled",
          collect_at: new Date(Date.now() + 90 * MINUTE).toISOString(),
          ready_at: null,
        }),
        placeDelivery(),
        place({ status: "awaiting_payment", payment_status: "pending", paid_at: null }),
        place({ mode: "takeaway", pickup_no: null, pickup_date: null }),
        place({ status: "done" }),
        place({ branch_id: there }),
      ]);
      const board = (await readHandover(meilin.id, here))!;
      const ids = board.orders.map(({ id }) => id);
      for (const { id } of [ready, later, bringing]) expect(ids).toContain(id);
      for (const { id } of [unpaid, sold, done, far]) expect(ids).not.toContain(id);
      expect(board.limits).toEqual({ warn: 15, late: 30 });
      expect(board.holdMinutes).toBe(60);
      expect(board.orders.find(({ id }) => id === bringing.id)).toMatchObject({
        name: "Marcus",
        street: "Jalan Ampang",
        fee: 5,
        rider: null,
        step: null,
        failure: null,
      });
      expect(board.orders.find(({ id }) => id === later.id)!.lines.map(({ made }) => made)).toEqual(
        [false, false],
      );
      const text = JSON.stringify(board);
      for (const secret of ["guest", "user_id", "delivery_lat"]) expect(text).not.toContain(secret);
      for (const person of [hana, admin])
        expect((await seen(ready.id, person.id))?.id).toBe(ready.id);
      for (const person of [kitchen, elsewhere])
        expect(await readHandover(person.id, here)).toBeNull();
      // Only an admin sees all branches at once.
      expect(await readHandover(hana.id, null)).toBeNull();
      const everywhere = (await readHandover(admin.id, null))!.orders.map(({ id }) => id);
      for (const { id } of [ready, far]) expect(everywhere).toContain(id);
      for (const person of [kitchen, elsewhere])
        expect(await readHandoverOrder(person.id, ready.id)).toBeNull();
    });
  });

  describe("finding a pickup", () => {
    it("goes by the number among today's at this branch, or by the code", async () => {
      const mine = await place();
      const yesterday = await place({ pickup_date: day(-1) });
      const far = await place({ branch_id: there });
      expect(await find({ number: mine.number })).toEqual({
        result: "found",
        number: `P${mine.number}`,
        orderId: mine.id,
      });
      // Yesterday's has the same kind of number, and only its own code leads to it.
      expect(await find({ number: yesterday.number })).toEqual({ result: "none" });
      expect(await find({ orderId: yesterday.id })).toMatchObject({ result: "found" });
      expect(await find({ number: far.number })).toEqual({ result: "none" });
      expect(await find({ orderId: far.id })).toEqual({
        result: "elsewhere",
        number: `P${far.number}`,
        branchId: there,
      });
      expect(await find({ number: "999" })).toEqual({ result: "none" });
      expect(await find({ orderId: tap() })).toEqual({ result: "none" });
      for (const person of [kitchen, elsewhere])
        expect(await find({ number: mine.number }, person.id)).toEqual({ result: "forbidden" });
    });

    it("says what became of one that is over, and finds no delivery or unpaid order", async () => {
      const [gone, cancelled, unpaid, bringing] = await Promise.all([
        place(),
        place({ status: "cancelled", payment_status: "refunded", refunded_sen: 2400 }),
        place({ status: "awaiting_payment", payment_status: "pending" }),
        placeDelivery(),
      ]);
      expect(await moveOrder(jiawei.id, gone.id, "done")).toBe("moved");
      for (const what of [{ number: gone.number }, { orderId: gone.id }])
        expect(await find(what)).toMatchObject({ result: "collected", by: "Jia Wei" });
      expect(await find({ number: cancelled.number })).toMatchObject({ result: "cancelled" });
      for (const { id } of [unpaid, bringing])
        expect(await find({ orderId: id })).toEqual({ result: "none" });
    });
  });

  describe("collecting", () => {
    it("counts at once for everybody, and only after five seconds for the customer", async () => {
      const who = await member({ points: 0 });
      const made = await place({
        guest_token: null,
        user_id: who.id,
        points_earned: 24,
        points_status: "pending",
      });
      const scan = tap();
      expect(await find({ orderId: made.id, requestId: scan })).toMatchObject({ result: "found" });
      // Finding it does not hand it over.
      expect((await seen(made.id))!.step).toBeNull();
      const requestId = tap();
      const first = await collectOrder(meilin.id, { orderId: made.id, scan, requestId });
      expect(first).toMatchObject({ result: "done", step: { kind: "collected", mine: true } });
      expect(await collectOrder(meilin.id, { orderId: made.id, scan, requestId })).toEqual(first);
      expect((await row(made.id)).status).toBe("ready");
      expect((await seen(made.id, jiawei.id))!.step).toMatchObject({ by: "Mei Lin", mine: false });
      const open = (await readOpenOrders(meilin.id, here))!.orders.map(({ id }) => id);
      expect(open).not.toContain(made.id);
      expect((await readBoard(kitchen.id, here))!.orders.some(({ id }) => id === made.id)).toBe(
        false,
      );
      expect(await pointsOf(who.id)).toBe(0);
      expect(await eventTypes({ user: who.id })).not.toContain("pickup_done");
      // Nobody hands it over a second time, in whichever way.
      expect(await collect(made.id, jiawei.id)).toMatchObject({ result: "already", by: "Mei Lin" });
      expect(await find({ orderId: made.id }, jiawei.id)).toMatchObject({
        result: "collected",
        by: "Mei Lin",
      });
      expect(await moveOrder(jiawei.id, made.id, "done")).toBe("changed");
      expect(await putBack(kitchen.id, { orderId: made.id, station: null })).toBe("changed");

      await undoIsOver();
      await vi.waitFor(async () => {
        await readHandover(jiawei.id, here);
        expect((await row(made.id)).status).toBe("done");
      });
      const after = await row(made.id);
      expect(after.points_status).toBe("awarded");
      expect(await pointsOf(who.id)).toBe(24);
      expect((await eventTypes({ user: who.id })).filter((e) => e === "pickup_done")).toHaveLength(
        1,
      );
      expect(await undoStep(meilin.id, requestId)).toBe("too_late");
      const collected = (await eventsOf(made.id)).filter(({ kind }) => kind === "collected");
      expect(collected).toMatchObject([
        {
          actor_id: meilin.id,
          actor_name: "Mei Lin",
          actor_role: "cashier",
          from_status: "ready",
          to_status: "done",
          details: { checked: "qr" },
        },
      ]);
    });

    it("can be undone, by whoever did it, and the order is there again", async () => {
      const made = await place();
      const answer = await collect(made.id);
      if (answer.result !== "done") throw new Error(answer.result);
      expect(await undoStep(jiawei.id, answer.step.id)).toBe("forbidden");
      expect(await undoStep(meilin.id, answer.step.id)).toBe("undone");
      expect(await undoStep(meilin.id, answer.step.id)).toBe("undone");
      expect((await seen(made.id))!.step).toBeNull();
      await undoIsOver();
      expect((await seen(made.id))!.status).toBe("ready");
      expect(await eventTypes({ guest: made.guest })).not.toContain("pickup_done");
      // A name that was asked for is no code that was read, whatever the page says.
      await collectOrder(meilin.id, { orderId: made.id, scan: tap(), requestId: tap() });
      const step = must(
        await db()
          .from("handover_steps")
          .select("details")
          .eq("order_id", made.id)
          .eq("state", "waiting")
          .single(),
      );
      expect(step.details).toEqual({ checked: "name" });
    });

    it("happens once, whoever is first", async () => {
      const made = await place();
      const answers = await Promise.all(
        [meilin, jiawei, hana, meilin, jiawei].map(({ id }) => collect(made.id, id)),
      );
      expect(answers.filter(({ result }) => result === "done")).toHaveLength(1);
      expect(answers.filter(({ result }) => result === "already")).toHaveLength(4);
    });

    it("needs all of it to be ready and paid for, and somebody at the desk of that branch", async () => {
      const making = await place({ status: "preparing", ready_at: null });
      const back = await place({ payment_status: "refunded" });
      const far = await place({ branch_id: there });
      expect(await collect(making.id)).toEqual({ result: "not_ready" });
      expect(await moveOrder(meilin.id, making.id, "done")).toBe("changed");
      expect(await collect(back.id)).toEqual({ result: "closed" });
      for (const person of [kitchen, elsewhere])
        expect(await collect((await place()).id, person.id)).toEqual({ result: "forbidden" });
      expect(await collect(far.id)).toEqual({ result: "forbidden" });
      const bringing = await placeDelivery();
      expect(await collect(bringing.id)).toEqual({ result: "not_ready" });
      expect(await moveOrder(meilin.id, bringing.id, "done")).toBe("changed");
    });

    it("writes down who called a customer that did not come, and never ends the order by itself", async () => {
      const made = await place({ ready_at: ago(300), paid_at: ago(320) });
      const requestId = tap();
      expect(await noteCall(meilin.id, { orderId: made.id, requestId })).toBe("noted");
      expect(await noteCall(meilin.id, { orderId: made.id, requestId })).toBe("noted");
      expect(await noteCall(jiawei.id, { orderId: made.id, requestId: tap() })).toBe("noted");
      expect(await noteCall(elsewhere.id, { orderId: made.id, requestId: tap() })).toBe(
        "forbidden",
      );
      const order = (await seen(made.id))!;
      expect(order.status).toBe("ready");
      expect(order.payment).toBe("paid");
      expect(order.events.map(({ kind, by }) => [kind, by])).toEqual([
        ["called", "Mei Lin"],
        ["called", "Jia Wei"],
      ]);
    });

    it("says on which tablet it was", async () => {
      const at = await tablet.enter(pin.meilin);
      const made = await place();
      expect(await collect(made.id, at)).toMatchObject({ result: "done", step: { by: "Mei Lin" } });
      const again = await collect(made.id, jiawei.id);
      expect(again).toMatchObject({ result: "already", by: "Mei Lin" });
      expect("device" in again && again.device).toMatch(/^Test /);
    });
  });

  describe("riders", () => {
    it("come by themselves, and wait for the kitchen and for staff", async () => {
      const made = await placeDelivery({ status: "confirmed", ready_at: null, paid_at: ago(4) });
      // Found a minute after it was paid for, and due when the kitchen should be finished.
      const { rider } = await attended(made.id);
      expect(rider).toMatchObject({
        name: (await row(made.id)).rider_name,
        arrivedAt: null,
        dueAt: rider.assignedAt + 5 * MINUTE,
      });
      expect(await hand(made.id, rider.id, meilin.id, { here: true })).toEqual({
        result: "not_ready",
      });
      const early = await placeDelivery({ status: "confirmed", ready_at: null, paid_at: ago(30) });
      const first = (await attended(early.id)).rider;
      expect(first.arrivedAt).toBe(first.dueAt);
      expect(await hand(early.id, first.id)).toEqual({ result: "not_ready" });
      // However long that takes, nobody but staff gives it to them.
      const late = await placeDelivery({ paid_at: ago(200), ready_at: ago(190) });
      expect(await attended(late.id)).toMatchObject({
        status: "ready",
        rider: { arrivedAt: expect.any(Number), handedAt: null },
      });
    });

    it("get it from staff once they are there, and it cannot be given twice", async () => {
      const made = await placeDelivery();
      expect(await hand(made.id, tap())).toEqual({ result: "replaced" });
      await made.step();
      const rider = (await seen(made.id))!.rider!;
      expect(rider.arrivedAt).toBeNull();
      expect(await hand(made.id, rider.id)).toEqual({ result: "not_here" });
      const requestId = tap();
      const first = await hand(made.id, rider.id, meilin.id, { here: true, requestId });
      expect(first).toMatchObject({ result: "done", step: { kind: "handed", rider: rider.name } });
      expect(await hand(made.id, rider.id, meilin.id, { requestId })).toEqual(first);
      expect(await hand(made.id, rider.id, jiawei.id)).toMatchObject({
        result: "already",
        by: "Mei Lin",
        rider: rider.name,
      });
      const open = (await readOpenOrders(meilin.id, here))!.orders.map(({ id }) => id);
      expect(open).not.toContain(made.id);
      expect((await row(made.id)).status).toBe("ready");
      // Nothing goes on before it counts.
      await made.step();
      expect((await row(made.id)).status).toBe("ready");

      await undoIsOver();
      await vi.waitFor(async () => {
        const order = (await seen(made.id))!;
        expect(order.status).toBe("picked_up");
        expect(order.events.map(({ kind }) => kind)).toEqual(["rider_found", "handed"]);
        expect(order.rider!.doorAt! - order.rider!.handedAt!).toBe(10.5 * MINUTE);
      });
      await made.step();
      await made.step();
      await made.step();
      expect((await row(made.id)).status).toBe("done");
      expect(await seen(made.id)).toBeUndefined();
      expect((await one(made.id)).events.at(-1)).toMatchObject({ kind: "delivered" });
      expect(await eventTypes({ guest: made.guest })).toEqual(
        expect.arrayContaining(["delivery_arrived", "delivery_done"]),
      );
    });

    it("can be undone", async () => {
      const made = await withRider();
      const answer = await hand(made.id, made.rider.id);
      if (answer.result !== "done") throw new Error(answer.result);
      expect(await undoStep(meilin.id, answer.step.id)).toBe("undone");
      await undoIsOver();
      const order = (await seen(made.id))!;
      expect([order.status, order.rider!.id]).toEqual(["ready", made.rider.id]);
    });

    it("are replaced when they do not match, and the one before may not take it any more", async () => {
      const made = await withRider();
      const request = {
        orderId: made.id,
        assignmentId: made.rider.id,
        requestId: tap(),
        reason: "mismatch",
      } as const;
      expect(await replaceRider(elsewhere.id, request)).toEqual({ result: "forbidden" });
      expect(await replaceRider(meilin.id, request)).toEqual({ result: "done" });
      expect(await replaceRider(meilin.id, request)).toEqual({ result: "done" });
      expect((await seen(made.id))!.rider).toBeNull();
      expect((await row(made.id)).rider_name).toBeNull();
      expect(await hand(made.id, made.rider.id)).toEqual({ result: "replaced" });
      await made.step();
      const next = (await seen(made.id))!.rider!;
      expect(next.id).not.toBe(made.rider.id);
      expect(next.plate).not.toBe(made.rider.plate);
      expect(await hand(made.id, made.rider.id, meilin.id, { here: true })).toEqual({
        result: "replaced",
      });
      // The page that still shows the first one does not send the second one away.
      expect(await replaceRider(jiawei.id, { ...request, requestId: tap() })).toEqual({
        result: "replaced",
      });
    });

    it("are replaced for being late only after they kept the order waiting for a quarter of an hour", async () => {
      const late = (id: string, assignmentId: string) =>
        replaceRider(meilin.id, { orderId: id, assignmentId, requestId: tap(), reason: "late" });
      // Found 39 minutes ago, and not there yet.
      const made = await placeDelivery({ paid_at: ago(40), prep_minutes: 60, ready_at: ago(14) });
      const { rider } = await attended(made.id);
      expect(await late(made.id, rider.id)).toEqual({ result: "too_early" });
      must(
        await db()
          .from("orders")
          .update({ ready_at: ago(16) })
          .eq("id", made.id)
          .select("id"),
      );
      expect(await late(made.id, rider.id)).toEqual({ result: "done" });
      const there = await withRider({ ready_at: ago(16) });
      expect(await late(there.id, there.rider.id)).toEqual({ result: "too_early" });
      const gone = await placeDelivery();
      await gone.step();
      await gone.step("late");
      const slow = (await seen(gone.id))!.rider!;
      expect(slow.dueAt!).toBeGreaterThan(Date.now() + 40 * MINUTE);
    });
  });

  describe("what did not arrive", () => {
    it("needs somebody at once, and the rider goes on when the customer answers", async () => {
      const made = await undelivered();
      expect(made.failure).toMatchObject({
        riderCalls: 2,
        customer: "unknown",
        rider: "waiting",
        decision: null,
        options: ["hold", "refund", "closed"],
      });
      expect((await row(made.id)).status).toBe("arrived");
      expect(await eventTypes({ guest: made.guest })).toContain("delivery_unreached");
      // No rider and no demo button goes on by itself from here.
      await made.step();
      expect((await row(made.id)).status).toBe("arrived");

      expect(await phoned(made.failure.id, "answered", kitchen.id)).toEqual({
        result: "forbidden",
      });
      const answer = await phoned(made.failure.id, "answered");
      if (answer.result !== "done" || !answer.step) throw new Error(answer.result);
      expect(answer.step).toMatchObject({ kind: "retry", answered: true });
      expect(answer.step.eta! - answer.step.at).toBeGreaterThan(4.9 * MINUTE);
      expect(await undoStep(meilin.id, answer.step.id)).toBe("undone");
      expect((await seen(made.id))!.failure!.customer).toBe("unknown");

      const again = await phoned(made.failure.id, "answered");
      if (again.result !== "done" || !again.step) throw new Error(again.result);
      // That counts as decided for everybody else.
      expect(await decide(made.failure, "hold")).toMatchObject({
        result: "decided",
        by: "Mei Lin",
        role: "cashier",
        choice: "retry",
      });
      expect(await eventTypes({ guest: made.guest })).not.toContain("delivery_retry");
      await undoIsOver();
      await vi.waitFor(async () => expect((await seen(made.id))!.status).toBe("on_the_way"));
      const order = (await seen(made.id))!;
      expect(order.failure).toMatchObject({ ended: true, decision: "retry", customer: "answered" });
      expect(order.rider!.doorAt).toBe(again.step.eta);
      expect(await eventTypes({ guest: made.guest })).toContain("delivery_retry");
      await made.step();
      await made.step();
      expect((await row(made.id)).status).toBe("done");
      // They hear that the rider is there once more.
      const news = await eventTypes({ guest: made.guest });
      expect(news.filter((e) => e === "delivery_arrived")).toHaveLength(1);
      expect(news).toContain("delivery_done");
    });

    it("waits for a manager when nobody answers, and keeps what the customer says later", async () => {
      const made = await undelivered();
      expect(await phoned(made.failure.id, "called_back")).toEqual({ result: "changed" });
      expect(await phoned(made.failure.id, "no_answer")).toEqual({ result: "done" });
      expect(await phoned(made.failure.id, "no_answer")).toEqual({ result: "changed" });
      let failure = (await seen(made.id))!.failure!;
      expect(failure).toMatchObject({
        customer: "no_answer",
        staffCalls: 1,
        askedName: "Hana",
        rider: "returning",
        options: ["hold", "refund", "closed"],
      });
      expect(Math.abs(failure.backAt - Date.now() - 10 * MINUTE)).toBeLessThan(5_000);
      for (const choice of ["retry", "remake"] as const)
        expect(await decide(failure, choice)).toEqual({ result: "changed" });
      expect(await phoned(made.failure.id, "called_back", jiawei.id, "Tower B lobby")).toEqual({
        result: "done",
      });
      failure = (await seen(made.id))!.failure!;
      expect(failure).toMatchObject({
        customer: "called_back",
        note: "Tower B lobby",
        options: ["retry", "hold", "remake", "refund"],
      });
      expect(await decide(failure, "closed")).toEqual({ result: "changed" });
      const events = (await seen(made.id))!.events.slice(-3);
      expect(events.map(({ kind, by }) => [kind, by])).toEqual([
        ["failed", null],
        ["no_answer", "Mei Lin"],
        ["called_back", "Jia Wei"],
      ]);
    });

    it("forgets where its customer waits once they delete their account", async () => {
      const who = await member({ points: 0 });
      const made = await undelivered({ user_id: who.id, guest_token: null });
      await phoned(made.failure.id, "no_answer");
      await phoned(made.failure.id, "called_back", meilin.id, "Tower B lobby");
      expect(await decide(made.failure, "refund", hana.id, { pin: pin.hana })).toEqual({
        result: "done",
      });
      expect((await one(made.id)).failure!.note).toBe("Tower B lobby");
      expect(must(await db().rpc("erase_member", { p_user_id: who.id }))).toBe("erased");
      expect((await one(made.id)).failure!).toMatchObject({ note: null, decision: "refund" });
    });

    it("is decided by managers only, or with their PIN at the cashier's", async () => {
      const at = await tablet.enter(pin.meilin);
      const made = await undelivered();
      expect(await decide(made.failure, "hold", meilin.id)).toEqual({ result: "forbidden" });
      expect(await decide(made.failure, "hold", at)).toEqual({ result: "forbidden" });
      expect(await decide(made.failure, "hold", elsewhere.id)).toEqual({ result: "forbidden" });
      expect(await decide(made.failure, "hold", at, { approval: tap() })).toEqual({
        result: "expired",
      });
      const approve = (code: string, by: Actor = at) =>
        approveDecision(by, { failureId: made.failure.id, pin: code });
      expect(await approve(pin.meilin)).toEqual({ result: "wrong", left: 4 });
      const yes = await approve(pin.hana);
      if (yes.result !== "approved") throw new Error(yes.result);
      expect(yes).toMatchObject({ name: "Hana", role: "manager" });
      // It is for whoever asked for it, at that tablet, and for that order.
      expect(await decide(made.failure, "hold", jiawei.id, { approval: yes.approval })).toEqual({
        result: "expired",
      });
      const other = await undelivered();
      expect(await decide(other.failure, "hold", at, { approval: yes.approval })).toEqual({
        result: "expired",
      });
      const answer = await decide(made.failure, "hold", at, { approval: yes.approval });
      expect(answer).toMatchObject({
        result: "done",
        step: { kind: "hold", by: "Mei Lin", decidedName: "Hana", mine: true },
      });
      if (answer.result !== "done") return;
      expect(await undoStep(at, answer.step!.id)).toBe("undone");
      expect(await decide(made.failure, "hold", at, { approval: yes.approval })).toEqual({
        result: "expired",
      });
    });

    it("is kept for the customer from when it is back, and collected once", async () => {
      const made = await undelivered({ travel_minutes: 0 });
      await phoned(made.failure.id, "no_answer");
      expect(await confirmReturn(meilin.id, { failureId: made.failure.id, requestId: tap() })).toBe(
        "changed",
      );
      const answer = await decide(made.failure, "hold");
      expect(answer).toMatchObject({ result: "done", step: { kind: "hold" } });
      await undoIsOver();
      await vi.waitFor(async () =>
        expect((await seen(made.id))!.failure!).toMatchObject({ decision: "hold", rider: "back" }),
      );
      // Nobody tells them to come before staff have it in their hands.
      expect(await eventTypes({ guest: made.guest })).not.toContain("delivery_held");
      expect(await collect(made.id)).toEqual({ result: "not_ready" });
      const requestId = tap();
      for (const _ of [1, 2])
        expect(await confirmReturn(meilin.id, { failureId: made.failure.id, requestId })).toBe(
          "done",
        );
      const { failure } = (await seen(made.id))!;
      expect(failure!.holdUntil! - failure!.returnedAt!).toBe(60 * MINUTE);
      expect(failure!.options).toEqual([]);
      expect((await newsOf({ guest: made.guest })).at(-1)).toMatchObject({
        event_type: "delivery_held",
        payload: { time: expect.stringMatching(/^\d\d:\d\d$/) },
      });
      expect(await find({ orderId: made.id })).toMatchObject({ result: "found" });
      expect(await collect(made.id)).toMatchObject({ result: "done" });
      await undoIsOver();
      await vi.waitFor(async () => {
        await readHandover(meilin.id, here);
        expect((await row(made.id)).status).toBe("done");
      });
      const news = await eventTypes({ guest: made.guest });
      expect(news).toContain("pickup_done");
      expect(news).not.toContain("delivery_done");
    });

    it("is made again without being paid for, counted or rewarded twice", async () => {
      const who = await member({ points: 0 });
      const made = await undelivered({
        guest_token: null,
        user_id: who.id,
        coupon_id: who.rm5,
        discount: 5,
        total: 24,
        points_earned: 19,
        points_status: "pending",
      });
      const before = await row(made.id);
      await phoned(made.failure.id, "no_answer");
      await phoned(made.failure.id, "called_back");
      const requestId = tap();
      expect(await decide(made.failure, "remake", hana.id, { requestId })).toEqual({
        result: "done",
      });
      expect(await decide(made.failure, "remake", hana.id, { requestId })).toEqual({
        result: "done",
      });
      const after = await row(made.id);
      expect(after).toMatchObject({
        status: "confirmed",
        started_at: null,
        ready_at: null,
        rider_name: null,
        payment_status: "paid",
        total: before.total,
        coupon_id: before.coupon_id,
        points_earned: 19,
        points_status: "pending",
      });
      const tickets = (await readBoard(kitchen.id, here))!.orders.filter(
        ({ id }) => id === made.id,
      );
      expect(tickets).toMatchObject([{ again: true, startedAt: null, ready: [] }]);
      expect(tickets[0]!.paidAt).toBe(Date.parse(after.remade_at!));
      expect(must(await db().from("order_payments").select("id").eq("order_id", made.id))).toEqual(
        [],
      );
      expect(await eventTypes({ user: who.id })).toContain("delivery_remade");
      const cancelled = await db().rpc("cancel_delivery_order", {
        p_order_id: made.id,
        p_user_id: who.id,
        p_guest_token: null as unknown as string,
        p_reason: "changed_mind",
      });
      expect(cancelled.data).toBe("too_late");
      // Another rider brings it, and everybody hears of it as they did the first time.
      for (let i = 0; i < 9 && (await row(made.id)).status !== "done"; i++) await made.step();
      expect((await row(made.id)).status).toBe("done");
      expect(await pointsOf(who.id)).toBe(19);
      const riders = must(
        await db()
          .from("rider_assignments")
          .select("rider_plate, end_reason")
          .eq("order_id", made.id),
      );
      expect(new Set(riders.map(({ rider_plate }) => rider_plate)).size).toBe(2);
      expect(riders.map(({ end_reason }) => end_reason).sort()).toEqual(["over", "remade"]);
      const news = await eventTypes({ user: who.id });
      for (const event of ["delivery_ready", "delivery_arrived", "delivery_done"])
        expect(news.filter((one) => one === event)).toHaveLength(1);
    });

    it("is paid back without the delivery, with the manager's own PIN", async () => {
      const who = await member({ points: 0 });
      must(
        await db()
          .from("coupons")
          .update({ used_at: new Date().toISOString() })
          .eq("id", who.rm5)
          .select("id"),
      );
      const made = await undelivered({
        guest_token: null,
        user_id: who.id,
        coupon_id: who.rm5,
        discount: 5,
        total: 24,
        points_earned: 19,
        points_status: "pending",
      });
      expect(made.failure.refundSen).toBe(19_00);
      const refund = (over: Partial<Decision> = {}) =>
        decide(made.failure, "refund", hana.id, over);
      expect(await refund({ pin: pin.hana, expected: 24_00 })).toEqual({
        result: "changed",
        amount: 19_00,
      });
      expect(await refund({ pin: pin.meilin })).toMatchObject({ result: "wrong" });
      expect(await refund()).toEqual({ result: "expired" });
      expect((await row(made.id)).status).toBe("arrived");
      // Nobody gives it back another way in the meantime.
      expect((await readRefundOrder(hana.id, made.id))!.base).toBeNull();
      const requestId = tap();
      const [one1, two] = await Promise.all([
        refund({ pin: pin.hana, requestId }),
        refund({ pin: pin.hana, requestId }),
      ]);
      expect([one1, two]).toEqual([{ result: "done" }, { result: "done" }]);
      const after = await row(made.id);
      expect(after).toMatchObject({
        status: "delivery_failed",
        payment_status: "paid",
        refunded_sen: 19_00,
        points_status: "cancelled",
      });
      expect(await pointsOf(who.id)).toBe(0);
      expect((await couponRow(who.rm5)).used_at).toBeNull();
      const refunds = must(await db().from("order_refunds").select("*").eq("order_id", made.id));
      expect(refunds).toMatchObject([
        {
          state: "completed",
          reason: "not_delivered",
          method: "tng",
          amount_sen: 19_00,
          fee_sen: 0,
          approved_by: hana.id,
          failure_id: made.failure.id,
        },
      ]);
      const news = await eventTypes({ user: who.id });
      expect(news).toContain("refund_done");
      expect(news).not.toContain("delivery_failed");
      // The delivery that was kept is not paid back later either.
      expect((await readRefundOrder(hana.id, made.id))!.base).toBeNull();
      const over = await one(made.id);
      expect(over.failure).toMatchObject({
        ended: true,
        decision: "refund",
        decidedBy: "Hana",
        refund: { amount: 19_00, by: "Hana" },
      });
      expect(over.lines.map(({ qty }) => qty)).toEqual([2, 1]);
      expect(await seen(made.id)).toBeUndefined();
    });

    it("is closed without a refund only with a reason, which the customer is told", async () => {
      const made = await undelivered();
      expect(await decide(made.failure, "closed", hana.id, { reason: null })).toEqual({
        result: "changed",
      });
      expect(await decide(made.failure, "closed", hana.id, { reason: "other" })).toEqual({
        result: "changed",
      });
      expect(await decide(made.failure, "closed", hana.id)).toEqual({ result: "done" });
      expect(await row(made.id)).toMatchObject({
        status: "delivery_failed",
        payment_status: "paid",
        refunded_sen: 0,
      });
      expect((await newsOf({ guest: made.guest })).at(-1)).toMatchObject({
        event_type: "delivery_closed",
        payload: { reason: { en: "nobody could reach you" } },
      });
      // A manager can still change their mind about the money.
      const { base } = (await readRefundOrder(hana.id, made.id))!;
      expect(base).toMatchObject({ refunded: 0 });
      const asked = await askRefund(meilin.id, here, {
        requestId: tap(),
        orderId: made.id,
        items: null,
        reason: "not_delivered",
        otherOrderNo: "",
        note: "",
        expected: made.total * 100,
      });
      expect(asked.result).toBe("asked");
    });

    it("is decided once, and everybody else hears who was first", async () => {
      const made = await undelivered();
      await phoned(made.failure.id, "no_answer");
      const answers = await Promise.all([
        decide(made.failure, "hold", hana.id),
        decide(made.failure, "closed", admin.id),
        decide(made.failure, "refund", hana.id, { pin: pin.hana }),
        decide(made.failure, "closed", hana.id),
      ]);
      const won = answers.filter(({ result }) => result === "done");
      expect(won).toHaveLength(1);
      const lost = answers.filter(({ result }) => result === "decided");
      expect(lost).toHaveLength(3);
      for (const answer of lost)
        expect(answer).toMatchObject({
          by: expect.stringMatching(/^(Hana|Ada)$/),
          role: expect.stringMatching(/^(manager|admin)$/),
          choice: expect.any(String),
          at: expect.any(Number),
        });
      const refunds = must(await db().from("order_refunds").select("id").eq("order_id", made.id));
      expect(refunds.length).toBeLessThanOrEqual(1);
    });
  });

  it("is out of reach for everybody who does not go through the café's server", async () => {
    const made = await place();
    for (const client of [browser(), meilin.client, hana.client]) {
      const open = client as unknown as SupabaseClient;
      for (const table of [
        "riders",
        "rider_assignments",
        "delivery_failures",
        "handover_steps",
        "order_events",
        "manager_approvals",
      ])
        expect((await open.from(table).select("*").limit(1)).error).not.toBeNull();
      for (const [name, args] of [
        ["handover_board", { p_actor: meilin.id, p_branch_id: here }],
        ["handover_order", { p_actor: meilin.id, p_order_id: made.id }],
        ["settle_handover", {}],
        ["advance_delivery", { p_order_id: made.id }],
        [
          "collect_order",
          { p_actor: meilin.id, p_order_id: made.id, p_scan: null, p_request_id: tap() },
        ],
        [
          "manager_pin",
          { p_actor: hana.id, p_branch_id: here, p_pin: "x", p_own: true, p_desk: null },
        ],
      ] as const)
        expect((await open.rpc(name, args)).error?.code).toBe("42501");
    }
    // Not even the server takes these steps one by one.
    const server = loose();
    for (const [name, args] of [
      [
        "manager_pin",
        { p_actor: hana.id, p_branch_id: here, p_pin: "x", p_own: true, p_desk: null },
      ],
      ["settle_handover", {}],
    ] as const)
      expect((await server.rpc(name, args)).error?.code).toBe("42501");
    expect((await server.from("manager_approvals").select("id").limit(1)).error).not.toBeNull();
    expect(
      (await server.from("order_events").delete().eq("order_id", made.id)).error,
    ).not.toBeNull();
  });
});
