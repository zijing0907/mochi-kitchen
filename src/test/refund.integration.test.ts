import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CounterMethod, CounterOrder } from "@/lib/counter";
import { startPayment } from "@/lib/counter-pay.server";
import { readReceipt } from "@/lib/receipt.server";
import { refundQuote, type RefundItems, type RefundOrder } from "@/lib/refund";
import {
  approveRefund,
  askRefund,
  doRefund,
  readRefundOrder,
  type AskRequest,
} from "@/lib/refund.server";
import type { Actor } from "@/lib/staff";

import { db, must, newGuest } from "./people";
import {
  addTable,
  closeCounters,
  couponRow,
  FREE,
  LATTE,
  member,
  openCounters,
  order,
  pointsOf,
  sendTo,
  tabletAt,
  type Counters,
} from "./test-counter";
import { delivery, dineIn, PLACES, pickup } from "./test-orders";

// Needs a throwaway database: COUNTER_DB_TEST=1 bunx vitest run src/test/refund.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["COUNTER_DB_TEST"] === "1";

/** A bun, a tin of cookies and two toasts: RM 75. */
const RM_75 = { bun: 1, cookies: 1, toast: 2 };
/** Two rolls, a peach tea with nothing in it and a toast for 19: what the design refunds one of. */
const PEACH = "peach|ice:less|sugar:70|topping:none";

describe.skipIf(!enabled)("refunds", () => {
  let all: Counters;
  let { here, there, admin, hana, meilin, jiawei, kitchen, elsewhere } = {} as Counters;
  const pin: Record<"admin" | "hana" | "meilin" | "aisha", string> = {
    admin: "",
    hana: "",
    meilin: "",
    aisha: "",
  };
  beforeAll(async () => {
    all = await openCounters();
    ({ here, there, admin, hana, meilin, jiawei, kitchen, elsewhere } = all);
    const { atWork } = await import("./people");
    const aisha = await atWork("manager", there, "Aisha");
    const [one, other] = await Promise.all([tabletAt(here, admin), tabletAt(there, admin)]);
    pin.admin = await one.givePin(admin);
    pin.hana = await one.givePin(hana);
    pin.meilin = await one.givePin(meilin);
    pin.aisha = await other.givePin(aisha);
  });
  afterAll(() => closeCounters(all));

  const pay = async (
    what: { bills: string[] } | { order: CounterOrder },
    expected: number,
    method: CounterMethod = "cash",
  ) => {
    const answer = await startPayment(meilin.id, here, {
      requestId: crypto.randomUUID(),
      method,
      expected: expected * 100,
      received: method === "cash" ? expected * 100 : null,
      what,
    });
    if (answer.result !== "started") throw new Error(answer.result);
    if (method === "cash") return answer.payment;
    const { lookAtPayment } = await import("@/lib/counter-pay.server");
    return (await lookAtPayment(meilin.id, answer.payment.id, "approve"))!;
  };
  /** A takeaway order that was paid for; gives back the order's id. */
  const sold = async (
    lines: CounterOrder["lines"],
    total: number,
    over: Partial<CounterOrder> = {},
    method: CounterMethod = "cash",
  ) => (await pay({ order: order(lines, over) }, total, method)).receipt!.bills[0]!.orders[0]!.id;
  const read = async (id: string, by: Actor = meilin.id): Promise<RefundOrder> =>
    (await readRefundOrder(by, id))!;
  const quote = (what: RefundOrder, items: RefundItems | null) =>
    refundQuote(what, what.base!, items)!;
  /** What the page would ask for, with what it works out itself. */
  const ask = async (
    id: string,
    items: RefundItems | null = null,
    over: Partial<AskRequest> = {},
    { by = meilin.id, at = here }: { by?: Actor; at?: string } = {},
  ) => {
    const what = await readRefundOrder(meilin.id, id);
    return askRefund(by, at, {
      requestId: crypto.randomUUID(),
      orderId: id,
      items,
      reason: "wrong_item",
      otherOrderNo: "",
      note: "",
      expected: what?.base ? (refundQuote(what, what.base, items)?.amount ?? 0) : 0,
      ...over,
    });
  };
  const asked = async (...what: Parameters<typeof ask>) => {
    const answer = await ask(...what);
    if (answer.result !== "asked") throw new Error(answer.result);
    return answer.refund;
  };
  const approve = async (
    { id, amount }: { id: string; amount: number },
    code = pin.hana,
    by: Actor = meilin.id,
  ) => approveRefund(by, { id, amount, pin: code });
  const act = async (id: string, action: Parameters<typeof doRefund>[2], by: Actor = meilin.id) =>
    (await doRefund(by, id, action))!;
  /** All the way: asked, approved, and the cash is back. */
  const refund = async (id: string, items: RefundItems | null = null) => {
    const wanted = await asked(id, items);
    expect(await approve(wanted)).toMatchObject({ result: "approved" });
    return act(wanted.id, wanted.method === "cash" ? "returned" : "approve");
  };
  const row = async (id: string) =>
    must(await db().from("orders").select("*").eq("id", id).single());

  describe("in cash", () => {
    it("gives RM 70 and all 70 points back, and the coupon with its own last day", async () => {
      const jiaHui = await member({ points: 120 });
      const { expires_at } = must(
        await db().from("coupons").select("expires_at").eq("id", jiaHui.rm5).single(),
      );
      const id = await sold(RM_75, 70, { memberId: jiaHui.id, couponId: jiaHui.rm5 });
      expect(await pointsOf(jiaHui.id)).toBe(190);
      const wanted = await asked(id);
      expect(wanted).toMatchObject({
        state: "asked",
        method: "cash",
        full: true,
        gross: 7500,
        coupon: 500,
        rounding: 0,
        amount: 7000,
        points: 70,
        couponBack: true,
        askedBy: "Mei Lin",
        approvedBy: null,
      });
      expect(await approve(wanted)).toMatchObject({
        result: "approved",
        refund: { state: "approved", approvedBy: "Hana" },
      });
      // Not before the cash is back, however often the page asks how it is going.
      expect(await act(wanted.id, "look")).toMatchObject({ state: "approved", endedAt: null });
      expect(await pointsOf(jiaHui.id)).toBe(190);
      expect(await couponRow(jiaHui.rm5)).not.toEqual(FREE);
      expect(await row(id)).toMatchObject({ payment_status: "paid", refunded_sen: 0 });

      const done = await act(wanted.id, "returned");
      expect(done).toMatchObject({ state: "completed", points: 70, pointsLeft: 120 });
      expect(done.reference).toMatch(/^DEMO-REFUND-/);
      expect(await pointsOf(jiaHui.id)).toBe(120);
      expect(await couponRow(jiaHui.rm5)).toEqual(FREE);
      const { data: after } = await db()
        .from("coupons")
        .select("expires_at")
        .eq("id", jiaHui.rm5)
        .single();
      expect(after!.expires_at).toBe(expires_at);
      // Nobody goes on making it.
      expect(await row(id)).toMatchObject({
        payment_status: "refunded",
        refunded_sen: 7000,
        status: "cancelled",
      });
      expect(await read(id)).toMatchObject({ base: null, isRefunded: true });
      expect((await ask(id)).result).toBe("refunded");

      const info = (await readReceipt(meilin.id, { refundId: wanted.id }))!;
      expect(info).toMatchObject({
        paper: {
          kind: "refund",
          refund: {
            cashier: "Mei Lin",
            approvedBy: "Hana",
            method: "cash",
            gross: 7500,
            coupon: 500,
            amount: 7000,
            points: 70,
            couponBack: true,
            used: { amountOff: 5, source: "welcome" },
          },
        },
        members: [{ name: "Jia Hui" }],
      });
      const { data: audit } = await db()
        .from("staff_audit")
        .select("action, actor_id, new_values")
        .eq("branch_id", here)
        .contains("new_values", { refund: wanted.id })
        .order("at");
      expect(audit!.map(({ action, actor_id }) => [action, actor_id])).toEqual([
        ["refund_asked", meilin.id],
        ["refund_approved", hana.id],
        ["refund_completed", meilin.id],
      ]);
      expect(audit!.at(-1)!.new_values).toMatchObject({
        amount_sen: 7000,
        reason: "wrong_item",
        requester: meilin.id,
        approver: hana.id,
      });
    });

    it("gives RM 17.75 back for one of RM 19: its share of the coupon, rounded to 5 sen", async () => {
      const jiaHui = await member({ points: 120 });
      const lines = { [LATTE]: 2, roll: 1, [PEACH]: 1 };
      const id = await sold(lines, 70, { memberId: jiaHui.id, couponId: jiaHui.rm5 });
      expect(await refund(id, { [PEACH]: 1 })).toMatchObject({
        state: "completed",
        full: false,
        gross: 1900,
        coupon: 127,
        rounding: 2,
        amount: 1775,
        points: 18,
        pointsLeft: 172,
        couponBack: false,
      });
      expect(await couponRow(jiaHui.rm5)).not.toEqual(FREE);
      expect(await row(id)).toMatchObject({
        payment_status: "paid",
        refunded_sen: 1775,
        status: "confirmed",
      });
      // What is left counts towards the member's level: RM 52.25.
      const { data: counted } = await db().rpc("member_qualifying_spend", {
        p_user_id: jiaHui.id,
        p_from: new Date(Date.now() - 60_000).toISOString(),
        p_to: new Date(Date.now() + 60_000).toISOString(),
      });
      expect(counted).toBe(52);
    });

    it("gives whatever is left with the last one, and never more than was paid", async () => {
      const jiaHui = await member({ points: 0 });
      const lines = { [LATTE]: 2, roll: 1, [PEACH]: 1 };
      const id = await sold(lines, 70, { memberId: jiaHui.id, couponId: jiaHui.rm5 });
      const parts: RefundItems[] = [{ [PEACH]: 1 }, { [LATTE]: 1 }, { roll: 1 }, { [LATTE]: 1 }];
      let sum = 0;
      let points = 0;
      for (const [at, items] of parts.entries()) {
        const done = await refund(id, items);
        sum += done.amount;
        points += done.points;
        expect(done.full).toBe(at === 3);
        expect(done.couponBack).toBe(at === 3);
        expect(done.amount % 5).toBe(0);
      }
      expect([sum, points]).toEqual([7000, 70]);
      expect(await pointsOf(jiaHui.id)).toBe(0);
      expect(await couponRow(jiaHui.rm5)).toEqual(FREE);
      expect((await row(id)).payment_status).toBe("refunded");
      expect((await read(id)).refunds.map(({ amount }) => amount)).toHaveLength(4);
    });

    it("stops at what is left, also when rounding up adds up", async () => {
      // One Ringgit for thirty of them: 3.33 sen each, which is 5 sen in cash.
      const id = await sold({ roll: 1 }, 12);
      const [line] = (await row(id)).lines as Record<string, unknown>[];
      const change = { lines: [{ ...line, qty: 30, unitPrice: 1 }] as never, subtotal: 30 };
      must(
        await db()
          .from("orders")
          .update({ ...change, discount: 29, total: 1 })
          .eq("id", id)
          .select(),
      );
      const amounts: number[] = [];
      for (const qty of [1, 1, 1, 13, 13]) amounts.push((await refund(id, { roll: qty })).amount);
      expect(amounts).toEqual([5, 5, 5, 45, 40]);
      expect((await row(id)).refunded_sen).toBe(100);
      expect((await ask(id)).result).toBe("nothing");
    });

    it("never takes more points than the member has left", async () => {
      const jiaHui = await member({ points: 0 });
      const id = await sold(RM_75, 75, { memberId: jiaHui.id });
      must(await db().from("profiles").update({ points: 10 }).eq("id", jiaHui.id).select());
      expect(await refund(id)).toMatchObject({ points: 10, pointsLeft: 0 });
      expect(await pointsOf(jiaHui.id)).toBe(0);
    });

    it("works out the same as the page does, whatever is chosen", async () => {
      const jiaHui = await member();
      must(await db().from("profiles").update({ points: 500 }).eq("id", jiaHui.id).select());
      const lines = { [LATTE]: 3, roll: 2, bun: 1, toast: 2 };
      const id = await sold(lines, 131, { memberId: jiaHui.id, couponId: jiaHui.rm10 });
      const choices: (RefundItems | null)[] = [
        { [LATTE]: 1 },
        { [LATTE]: 2, roll: 1 },
        { bun: 1, toast: 1 },
        { [LATTE]: 3, roll: 2, bun: 1, toast: 2 },
        null,
      ];
      for (const items of choices) {
        const seen = quote(await read(id), items);
        const { items: rows, ...known } = await asked(id, items);
        expect(known).toMatchObject({
          full: seen.full,
          gross: seen.gross,
          coupon: seen.coupon,
          fee: seen.fee,
          rounding: seen.rounding,
          amount: seen.amount,
          points: seen.points,
          couponBack: seen.couponBack,
        });
        expect(rows.map(({ key, qty }) => [key, qty])).toEqual(
          seen.items.map(({ line, qty }) => [line.key, qty]),
        );
        await act(known.id, "cancel");
      }
    });
  });

  describe("who approves it", () => {
    it("takes the PIN of a manager there or an admin, and nobody else's", async () => {
      const wanted = await asked(await sold(RM_75, 75));
      // A cashier's own, and that of another branch's manager: both are simply wrong.
      expect(await approve(wanted, pin.meilin)).toEqual({ result: "wrong", left: 4 });
      expect(await approve(wanted, pin.aisha)).toEqual({ result: "wrong", left: 3 });
      // Only for the amount that they saw.
      expect(await approve({ ...wanted, amount: 7000 })).toMatchObject({ result: "changed" });
      expect(await approve(wanted, pin.admin)).toMatchObject({
        result: "approved",
        refund: { approvedBy: "Ada" },
      });
      // Another one needs another approval, and this one cannot be approved twice.
      expect(await approve(wanted)).toMatchObject({
        result: "changed",
        refund: { state: "approved" },
      });
      await act(wanted.id, "cancel");
    });

    it("never lets managers approve what they asked for themselves", async () => {
      const wanted = await asked(await sold(RM_75, 75), null, {}, { by: hana.id });
      expect(wanted.askedBy).toBe("Hana");
      expect(await approve(wanted, pin.hana, hana.id)).toEqual({ result: "own" });
      expect(await approve(wanted, pin.hana, meilin.id)).toEqual({ result: "own" });
      expect(await approve(wanted, pin.admin, hana.id)).toMatchObject({ result: "approved" });
      await act(wanted.id, "cancel");
    });

    it("takes no PIN any more after five wrong ones, and leaves the cashier signed in", async () => {
      const desk = await tabletAt(here, admin);
      const own = await desk.givePin(jiawei);
      const worker = await desk.enter(own);
      const wanted = await asked(await sold(RM_75, 75), null, {}, { by: worker });
      for (const left of [4, 3, 2, 1])
        expect(await approve(wanted, "000000", worker)).toEqual({ result: "wrong", left });
      expect(await approve(wanted, "000000", worker)).toEqual({ result: "paused" });
      expect(await approve(wanted, pin.hana, worker)).toEqual({ result: "paused" });
      const now = await desk.state();
      expect([now.paused, now.desk?.userId]).toEqual([true, jiawei.id]);
      expect(await act(wanted.id, "look")).toMatchObject({ state: "asked" });
      // Another tablet still can.
      expect(await approve(wanted, pin.hana, hana.id)).toMatchObject({ result: "approved" });
      await act(wanted.id, "cancel");
    });

    it("counts wrong ones in somebody's own browser too", async () => {
      const { atWork } = await import("./people");
      const farah = await atWork("cashier", here, "Farah");
      const wanted = await asked(await sold(RM_75, 75), null, {}, { by: farah.id });
      for (const left of [4, 3, 2, 1])
        expect(await approve(wanted, "000000", farah.id)).toEqual({ result: "wrong", left });
      expect(await approve(wanted, "000000", farah.id)).toEqual({ result: "paused" });
      expect(await approve(wanted, pin.hana, farah.id)).toEqual({ result: "paused" });
    });

    it("keeps whoever is at the tablet there, and one approval is for one refund", async () => {
      const desk = await tabletAt(here, admin);
      const worker = await desk.enter(await desk.givePin(jiawei));
      const [one, two] = [await sold(RM_75, 75), await sold({ roll: 1 }, 12)];
      const first = await asked(one, null, {}, { by: worker });
      expect(await approve(first, pin.hana, worker)).toMatchObject({ result: "approved" });
      expect((await desk.state()).desk?.userId).toBe(jiawei.id);
      const second = await asked(two, null, {}, { by: worker });
      expect(second.state).toBe("asked");
      // Nor for any other amount than the one the manager was shown.
      const other = { id: second.id, amount: second.amount - 100 };
      expect(await approve(other, pin.hana, worker)).toMatchObject({
        result: "changed",
        refund: { state: "asked", approvedBy: null },
      });
      expect(await act(second.id, "returned", worker)).toMatchObject({ state: "asked" });
      expect(await act(first.id, "returned", worker)).toMatchObject({
        state: "completed",
        endedBy: "Jia Wei",
      });
    });
  });

  describe("by card", () => {
    it("tries again after the bank refused, with the approval it has", async () => {
      const id = await sold(RM_75, 75, {}, "card");
      const wanted = await asked(id, { toast: 1 });
      // A bank pays back to the sen.
      expect(wanted).toMatchObject({ method: "card", amount: 1800, rounding: 0 });
      expect(await approve(wanted)).toMatchObject({ refund: { state: "sending" } });
      // Nobody can hand over cash for it, or stop what the bank is doing.
      expect(await act(wanted.id, "returned")).toMatchObject({ state: "sending" });
      expect(await act(wanted.id, "cancel")).toMatchObject({ state: "sending" });
      expect(await act(wanted.id, "decline")).toMatchObject({ state: "failed" });
      expect((await row(id)).refunded_sen).toBe(0);
      expect(await act(wanted.id, "again")).toMatchObject({ state: "sending", approvedBy: "Hana" });
      expect(await act(wanted.id, "approve")).toMatchObject({ state: "completed" });
      // Whoever still sees the old page cannot do it once more.
      expect(await act(wanted.id, "approve")).toMatchObject({ state: "completed", amount: 1800 });
      expect((await row(id)).refunded_sen).toBe(1800);
    });

    it("waits for the answer when the bank says nothing", async () => {
      const id = await sold(RM_75, 75, {}, "duitnow");
      const wanted = await asked(id);
      await approve(wanted);
      const silent = await act(wanted.id, "lost_approve");
      expect(silent.state).toBe("sending");
      expect(silent.silentUntil! - silent.now).toBeGreaterThan(15_000);
      expect(await act(wanted.id, "decline")).toMatchObject({ state: "sending" });
      expect((await ask(id)).result).toBe("open");
      await new Promise((done) => setTimeout(done, 20_500));
      expect(await act(wanted.id, "look")).toMatchObject({ state: "completed", amount: 7500 });
    });

    it("can be cancelled when it failed, and asked for again", async () => {
      const id = await sold({ roll: 1 }, 12, {}, "card");
      const wanted = await asked(id);
      await approve(wanted);
      await act(wanted.id, "decline");
      expect(await act(wanted.id, "cancel")).toMatchObject({ state: "cancelled" });
      expect(await act(wanted.id, "again")).toMatchObject({ state: "cancelled" });
      expect(await row(id)).toMatchObject({ payment_status: "paid", refunded_sen: 0 });
      expect((await refund(id)).amount).toBe(1200);
    });
  });

  describe("what can be asked for", () => {
    it("is one refund at a time, once for the same request, and only what the page showed", async () => {
      const id = await sold(RM_75, 75);
      expect(await ask(id, null, { expected: 7000 })).toEqual({ result: "changed", amount: 7500 });
      const requestId = crypto.randomUUID();
      const [one, two] = await Promise.all([
        ask(id, null, { requestId }),
        ask(id, null, { requestId }),
      ]);
      expect([one.result, two.result]).toEqual(["asked", "asked"]);
      expect(await ask(id, { bun: 1 })).toMatchObject({
        result: "open",
        refund: { amount: 7500, askedBy: "Mei Lin" },
      });
      // Of several who ask at the same moment, one gets it.
      const other = await sold(RM_75, 75);
      const results = await Promise.all([1, 2, 3].map(() => ask(other)));
      expect(results.map(({ result }) => result).sort()).toEqual(["asked", "open", "open"]);
      const rows = must(await db().from("order_refunds").select("id").eq("order_id", other));
      expect(rows).toHaveLength(1);
    });

    it("is nothing that was not ordered, or was given back already", async () => {
      const id = await sold(RM_75, 75);
      for (const items of [{ bun: 2 }, { roll: 1 }, { bun: -1 }, {}])
        expect((await ask(id, items, { expected: 1500 })).result).toBe("nothing");
      await refund(id, { bun: 1 });
      expect((await ask(id, { bun: 1 }, { expected: 1500 })).result).toBe("nothing");
      expect((await ask(id, { toast: 1 })).result).toBe("asked");
    });

    it("says which other order it was, and only one of this branch", async () => {
      const [id, other] = [await sold({ roll: 1 }, 12), await sold({ roll: 1 }, 12)];
      const { order_no } = await row(other);
      const { order_no: own } = await row(id);
      const why = (otherOrderNo: string) => ask(id, null, { reason: "duplicate", otherOrderNo });
      expect((await why("")).result).toBe("no_other");
      expect((await why("000000-0000")).result).toBe("no_other");
      expect((await why(own)).result).toBe("no_other");
      expect(await why(` #${order_no} `)).toMatchObject({
        result: "asked",
        refund: { reason: "duplicate", otherOrderNo: order_no },
      });
    });

    it("is not an unpaid order, or one of another branch", async () => {
      const { id: tableId } = await addTable(here);
      const bill = await sendTo(meilin.id, here, order({ roll: 1 }), { tableId }, 12);
      const { id } = must(
        await db().from("orders").select("id").eq("dining_session_id", bill).single(),
      );
      expect((await read(id)).base).toBeNull();
      expect((await ask(id, null, { expected: 1200 })).result).toBe("nothing");
      expect((await ask(id, null, {}, { by: elsewhere.id, at: there })).result).toBe("gone");
      expect((await ask(id, null, {}, { by: elsewhere.id })).result).toBe("forbidden");
      expect((await ask(id, null, {}, { by: kitchen.id })).result).toBe("forbidden");
      expect(await readRefundOrder(kitchen.id, id)).toBeNull();
      expect(await readRefundOrder(elsewhere.id, id)).toBeNull();
      expect(await readRefundOrder(admin.id, id)).not.toBeNull();
    });

    it("is not done by whoever lost their role in the meantime", async () => {
      const { atWork } = await import("./people");
      const farah = await atWork("cashier", here, "Farah");
      const wanted = await asked(await sold(RM_75, 75), null, {}, { by: farah.id });
      must(
        await db()
          .from("staff_assignments")
          .update({ active: false })
          .eq("user_id", farah.id)
          .select(),
      );
      expect(await approve(wanted, pin.hana, farah.id)).toEqual({ result: "forbidden" });
      expect(await doRefund(farah.id, wanted.id, "cancel")).toBeNull();
      expect(await act(wanted.id, "look")).toMatchObject({ state: "asked" });
    });
  });

  describe("other orders", () => {
    it("gives one round of a paid bill back, and leaves the others", async () => {
      const { id: tableId, code } = await addTable(here);
      const guest = newGuest();
      const bill = must(await dineIn({ guest }, undefined, { table: code, price: 24 }));
      const second = must(await dineIn({ guest }, undefined, { table: code, price: 30 }));
      expect(second.dining_session_id).toBe(bill.dining_session_id);
      expect(tableId).toBeTruthy();
      await pay({ bills: [bill.dining_session_id!] }, 54);
      const seen = await read(bill.id);
      expect(seen).toMatchObject({
        mode: "dinein",
        cashier: "Mei Lin",
        member: null,
        base: { method: "cash", paid: 2400, refunded: 0 },
      });
      expect(await refund(bill.id)).toMatchObject({ amount: 2400, points: 0, couponBack: false });
      expect((await read(bill.id)).isRefunded).toBe(true);
      expect((await read(second.id)).base).toMatchObject({ paid: 3000, refunded: 0 });
    });

    it("gives the delivery fee back with the last item, to how it was paid", async () => {
      const jiaHui = await member();
      const place = PLACES.counter;
      const placed = must(await delivery({ member: jiaHui.id }, place));
      must(
        await db().rpc("pay_delivery_order", {
          p_order_id: placed.id,
          p_user_id: jiaHui.id,
          p_guest_token: null as unknown as string,
          p_method: "fpx",
          p_succeed: true,
        }),
      );
      const at = placed.branch_id!;
      // It went to whichever branch is near, so an admin gives it back.
      const seen = (await readRefundOrder(admin.id, placed.id))!;
      const fee = placed.delivery_fee;
      expect(seen.base).toMatchObject({ method: "fpx", paid: placed.total * 100 });
      expect(seen.member).toMatchObject({ earned: "pending" });
      const wanted = await askRefund(admin.id, at, {
        requestId: crypto.randomUUID(),
        orderId: placed.id,
        items: null,
        reason: "not_delivered",
        otherOrderNo: "",
        note: "The rider could not find it.",
        expected: placed.total * 100,
      });
      if (wanted.result !== "asked") throw new Error(wanted.result);
      expect(wanted.refund).toMatchObject({ fee: fee * 100, amount: placed.total * 100 });
      expect(wanted.refund.points).toBe(placed.points_earned);
      expect(await pointsOf(jiaHui.id)).toBe(jiaHui.points);
    });

    it("gives a customer who cancels it themselves nothing twice", async () => {
      const jiaHui = await member();
      const placed = must(await pickup({ member: jiaHui.id }, here));
      const by = {
        p_order_id: placed.id,
        p_user_id: jiaHui.id,
        p_guest_token: null as unknown as string,
      };
      must(await db().rpc("pay_pickup_order", { ...by, p_method: "tng", p_succeed: true }));
      const cancel = () => db().rpc("cancel_pickup_order", { ...by, p_reason: "changed_mind" });
      const wanted = await asked(placed.id);
      expect(await approve(wanted)).toMatchObject({ refund: { state: "sending" } });
      // The bank is paying it back already.
      expect((await cancel()).error?.message).toContain("refund_by_staff");
      await act(wanted.id, "decline");
      // It refused, so the customer can still do it, and then the staff cannot.
      expect((await cancel()).data).toBe("cancelled");
      expect(await act(wanted.id, "again")).toMatchObject({ state: "cancelled" });
      expect((await ask(placed.id)).result).toBe("refunded");
      const payments = must(
        await db().from("order_payments").select("outcome").eq("order_id", placed.id),
      );
      expect(payments.filter(({ outcome }) => outcome === "refunded")).toHaveLength(1);
    });
  });
});
