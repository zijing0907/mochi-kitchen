import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CounterMethod, CounterOrder } from "@/lib/counter";
import { sumOf, unpaid, type PaymentAction, type StartResult } from "@/lib/counter-pay";
import { lookAtPayment, readOpenBills, startPayment } from "@/lib/counter-pay.server";
import { readCounter, sendRound } from "@/lib/counter.server";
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
  ordersOf,
  pointsOf,
  sendTo,
  type Counters,
} from "./test-counter";
import { dineIn } from "./test-orders";

// Needs a throwaway database: COUNTER_DB_TEST=1 bunx vitest run src/test/counter-pay.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["COUNTER_DB_TEST"] === "1";

/** A bun, a tin of cookies and two toasts: RM 75. */
const RM_75 = { bun: 1, cookies: 1, toast: 2 };

describe.skipIf(!enabled)("payments at the counter", () => {
  let all: Counters;
  let { here, there, admin, meilin, jiawei, kitchen, elsewhere } = {} as Counters;
  beforeAll(async () => {
    all = await openCounters();
    ({ here, there, admin, meilin, jiawei, kitchen, elsewhere } = all);
  });
  afterAll(() => closeCounters(all));

  type What = { bills: string[] } | { order: CounterOrder };
  /** Amounts in Ringgit, as people say them. */
  const pay = (
    what: What,
    method: CounterMethod,
    expected: number,
    over: { received?: number; requestId?: string; by?: Actor; at?: string } = {},
  ) =>
    startPayment(over.by ?? meilin.id, over.at ?? here, {
      requestId: over.requestId ?? crypto.randomUUID(),
      method,
      expected: Math.round(expected * 100),
      received: method === "cash" ? Math.round((over.received ?? expected) * 100) : null,
      what,
    });
  const started = (answer: StartResult) => {
    if (answer.result !== "started") throw new Error(answer.result);
    return answer.payment;
  };
  const look = async (id: string, action: PaymentAction = "look", by: Actor = meilin.id) =>
    (await lookAtPayment(by, id, action))!;
  const billAt = async (
    lines: CounterOrder["lines"],
    expected: number,
    over: Partial<CounterOrder> = {},
  ) => {
    const { id, table_no } = await addTable(here);
    const bill = await sendTo(meilin.id, here, order(lines, over), { tableId: id }, expected);
    return { bill, tableId: id, tableNo: table_no };
  };
  /** A second customer at the same table, who orders with a phone. */
  const guestAt = async (tableId: string, price: number) => {
    const { code } = must(await db().from("cafe_tables").select("code").eq("id", tableId).single());
    const guest = newGuest();
    const row = must(await dineIn({ guest }, undefined, { table: code, price }));
    return { guest, code, bill: row.dining_session_id! };
  };
  const billRow = async (id: string) =>
    must(
      await db()
        .from("dining_sessions")
        .select("payment_status, status, paying_id")
        .eq("id", id)
        .single(),
    );
  const OPEN = { payment_status: "unpaid", status: "open", paying_id: null };

  describe("cash", () => {
    it("pays one of two bills at a table and leaves the other open", async () => {
      const { bill, tableId, tableNo } = await billAt({ [LATTE]: 1, roll: 1 }, 34);
      const other = await guestAt(tableId, 24);
      const seen = (await readOpenBills(meilin.id, here))!.tables.find(({ id }) => id === tableId)!;
      expect(seen.tableNo).toBe(tableNo);
      expect(seen.bills.map(({ no, total }) => [no, total])).toEqual([
        [1, 34],
        [2, 24],
      ]);
      expect(sumOf(seen.bills)).toBe(58);

      const payment = started(await pay({ bills: [bill] }, "cash", 34, { received: 50 }));
      expect(payment).toMatchObject({
        state: "paid",
        amount: 3400,
        received: 5000,
        change: 1600,
        bills: [bill],
        cashier: "Mei Lin",
      });
      const after = (await readOpenBills(jiawei.id, here))!.tables.find(
        ({ id }) => id === tableId,
      )!;
      expect(after.bills.map(({ no, paidAt }) => [no, paidAt !== null])).toEqual([
        [1, true],
        [2, false],
      ]);
      expect(after.bills[0]!.payment).toMatchObject({ id: payment.id, mine: false });
      expect(sumOf(unpaid(after.bills))).toBe(24);
      expect(await billRow(bill)).toEqual({
        payment_status: "paid",
        status: "closed",
        paying_id: null,
      });
      expect(await billRow(other.bill)).toMatchObject(OPEN);
      // Whoever is still there can order more.
      expect((await dineIn({ guest: other.guest }, undefined, { table: other.code })).error).toBe(
        null,
      );
    });

    it("sells a takeaway: RM 75 less a RM 5 coupon, RM 30 change and 70 points", async () => {
      const jiahui = await member({ points: 120 });
      const o = order(RM_75, { memberId: jiahui.id, couponId: jiahui.rm5, note: "No bag" });
      const payment = started(await pay({ order: o }, "cash", 70, { received: 100 }));
      expect(payment).toMatchObject({ state: "paid", amount: 7000, change: 3000, bills: [] });
      expect(await pointsOf(jiahui.id)).toBe(190);
      expect(await couponRow(jiahui.rm5)).toEqual({ used_at: expect.any(String), held_for: null });
      const rows = await ordersOf(o.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        id: payment.orderId,
        mode: "takeaway",
        status: "confirmed",
        payment_status: "paid",
        payment_method: "cash",
        subtotal: 75,
        discount: 5,
        total: 70,
        points_earned: 70,
        points_status: "awarded",
        remarks: "No bag",
        taken_by: meilin.id,
      });
      expect(payment.receipt).toMatchObject({
        cashier: "Mei Lin",
        method: "cash",
        amount: 7000,
        received: 10000,
        change: 3000,
        bills: [
          {
            tableNo: null,
            points: { earned: 70, balance: 190 },
            orders: [{ orderNo: rows[0]!.order_no, total: 70, coupon: { amountOff: 5 } }],
          },
        ],
      });
      // No name of a customer in what is kept for good.
      expect(JSON.stringify(payment.receipt)).not.toContain("Jia Hui");
      expect(payment.members).toEqual({ [payment.orderId!]: "Jia Hui" });
    });

    it("takes the money once for one tap, however often that arrives", async () => {
      const jiahui = await member();
      const o = order(RM_75, { memberId: jiahui.id });
      const requestId = crypto.randomUUID();
      const answers = await Promise.all(
        [1, 2, 3].map(() => pay({ order: o }, "cash", 75, { requestId })),
      );
      expect(new Set(answers.map((answer) => started(answer).id)).size).toBe(1);
      expect(await ordersOf(o.id)).toHaveLength(1);
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 75);
      // Another tap for an order that is paid only finds the payment.
      expect(await pay({ order: o }, "cash", 75)).toMatchObject({
        result: "busy",
        paymentId: started(answers[0]!).id,
      });
      const { id } = await addTable(here);
      expect(await sendRound(meilin.id, here, o, { tableId: id }, 7500)).toMatchObject({
        result: "other",
      });
    });

    it("lets only one of two cashiers close a bill", async () => {
      const jiahui = await member();
      const { bill } = await billAt({ curry: 1 }, 28, { memberId: jiahui.id });
      const answers = await Promise.all([
        pay({ bills: [bill] }, "cash", 28),
        pay({ bills: [bill] }, "cash", 28, { by: jiawei.id }),
      ]);
      expect(answers.map(({ result }) => result).sort()).toEqual(["paid", "started"]);
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 28);
    });

    it("takes nothing when it is not enough", async () => {
      const { bill } = await billAt({ curry: 1 }, 28);
      expect(await pay({ bills: [bill] }, "cash", 28, { received: 27.95 })).toEqual({
        result: "short",
      });
      expect(await billRow(bill)).toMatchObject(OPEN);
    });
  });

  it("pays several bills together, each with its own points", async () => {
    const [jiahui, other] = await Promise.all([member(), member()]);
    const { bill, tableId, tableNo } = await billAt({ curry: 2 }, 51, {
      memberId: jiahui.id,
      couponId: jiahui.rm5,
    });
    const code = must(await db().from("cafe_tables").select("code").eq("id", tableId).single());
    const theirs = must(
      await dineIn({ member: other.id }, undefined, { table: code.code, price: 20 }),
    );
    const guest = await guestAt(tableId, 9);
    const bills = [bill, theirs.dining_session_id!, guest.bill];
    const payment = started(await pay({ bills }, "cash", 80, { received: 100 }));
    expect(payment).toMatchObject({ amount: 8000, change: 2000, bills: [...bills].sort() });
    expect(payment.receipt!.bills).toMatchObject([
      { tableNo, points: { earned: 51 }, orders: [{ total: 51 }] },
      { tableNo, points: { earned: 20 }, orders: [{ total: 20 }] },
      { tableNo, points: null, orders: [{ total: 9 }] },
    ]);
    expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 51);
    expect(await pointsOf(other.id)).toBe(other.points + 20);
    expect(await couponRow(jiahui.rm5)).toEqual({ used_at: expect.any(String), held_for: null });
    expect((await readOpenBills(meilin.id, here))!.tables.some(({ id }) => id === tableId)).toBe(
      false,
    );
  });

  it("asks again when a bill is not what the cashier saw", async () => {
    const { bill } = await billAt({ curry: 1 }, 28);
    await sendTo(jiawei.id, here, order({ toast: 1 }), { billId: bill }, 18);
    for (const method of ["cash", "card", "duitnow"] as const) {
      expect(await pay({ bills: [bill] }, method, 28)).toEqual({ result: "changed", amount: 4600 });
    }
    expect(await billRow(bill)).toMatchObject(OPEN);
    expect(started(await pay({ bills: [bill] }, "cash", 46)).amount).toBe(4600);
  });

  it("charges nothing for a round that was cancelled", async () => {
    const { bill } = await billAt({ curry: 1 }, 28);
    await sendTo(meilin.id, here, order({ toast: 1 }), { billId: bill }, 18);
    must(
      await db()
        .from("orders")
        .update({ status: "cancelled" })
        .eq("dining_session_id", bill)
        .eq("total", 18)
        .select(),
    );
    expect(await pay({ bills: [bill] }, "cash", 46)).toEqual({ result: "changed", amount: 2800 });
    const { receipt } = started(await pay({ bills: [bill] }, "cash", 28));
    expect(receipt!.bills[0]!.orders.map(({ total }) => total)).toEqual([28]);
  });

  describe("card and DuitNow QR", () => {
    it("keep a bill for themselves until the bank has answered", async () => {
      const { bill, tableId } = await billAt({ curry: 1 }, 28);
      const second = await guestAt(tableId, 24);
      const payment = started(await pay({ bills: [bill, second.bill] }, "card", 52));
      expect(payment).toMatchObject({ state: "waiting", receipt: null, change: null });
      expect(payment.endsAt! - payment.startedAt).toBe(180_000);

      expect(await pay({ bills: [bill] }, "cash", 28, { by: jiawei.id })).toEqual({
        result: "busy",
        paymentId: payment.id,
        cashier: "Mei Lin",
      });
      const more = order({ toast: 1 });
      expect(await sendRound(jiawei.id, here, more, { billId: bill }, 1800)).toMatchObject({
        result: "busy",
      });
      const phone = await dineIn({ guest: second.guest }, undefined, { table: second.code });
      expect(phone.error?.message).toContain("bill_being_paid");
      const direct = await db().rpc("confirm_dining_payment", { p_session_id: bill });
      expect(direct.error?.message).toContain("bill_being_paid");
      expect((await readCounter(jiawei.id, here))!.payments).toContainEqual(
        expect.objectContaining({ id: payment.id, state: "waiting", amount: 5200 }),
      );

      expect(await look(payment.id, "cancel")).toMatchObject({ state: "cancelled", receipt: null });
      expect(await billRow(bill)).toMatchObject(OPEN);
      expect(await billRow(second.bill)).toMatchObject(OPEN);
      // Too late for an answer now.
      expect((await look(payment.id, "approve")).state).toBe("cancelled");
      expect(await billRow(bill)).toMatchObject(OPEN);
      expect((await dineIn({ guest: second.guest }, undefined, { table: second.code })).error).toBe(
        null,
      );
    });

    it("are paid once the bank says so, and only once", async () => {
      const jiahui = await member();
      const { bill } = await billAt({ curry: 1 }, 28, { memberId: jiahui.id });
      const payment = started(await pay({ bills: [bill] }, "duitnow", 28));
      expect(payment.endsAt! - payment.startedAt).toBe(120_000);
      const answers = await Promise.all([
        look(payment.id, "approve"),
        look(payment.id, "approve", jiawei.id),
        look(payment.id),
      ]);
      expect(answers.some(({ state }) => state === "paid")).toBe(true);
      expect(await look(payment.id, "cancel")).toMatchObject({
        state: "paid",
        reference: expect.stringMatching(/^DEMO-/),
        receipt: { method: "duitnow", received: null, change: null },
      });
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 28);
    });

    it("leave everything as it was when the bank says no", async () => {
      const jiahui = await member();
      const o = order(RM_75, { memberId: jiahui.id, couponId: jiahui.rm10 });
      const first = started(await pay({ order: o }, "card", 65));
      expect(await couponRow(jiahui.rm10)).toEqual({
        used_at: expect.any(String),
        held_for: first.id,
      });
      expect((await look(first.id, "decline")).state).toBe("declined");
      expect(await ordersOf(o.id)).toEqual([]);
      expect(await couponRow(jiahui.rm10)).toEqual(FREE);
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points);
      // The same order can be paid for in another way.
      const second = started(await pay({ order: o }, "duitnow", 65));
      expect((await look(second.id, "approve")).state).toBe("paid");
      expect(await ordersOf(o.id)).toHaveLength(1);
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 65);
    });

    it("keep a coupon from everybody else, also when two start at the same time", async () => {
      const jiahui = await member();
      const one = () => order(RM_75, { memberId: jiahui.id, couponId: jiahui.rm5 });
      const answers = await Promise.all([
        pay({ order: one() }, "card", 70),
        pay({ order: one() }, "duitnow", 70, { by: jiawei.id }),
      ]);
      expect(answers.map(({ result }) => result).sort()).toEqual(["coupon", "started"]);
      const online = await dineIn({ member: jiahui.id }, undefined, {
        table: (await addTable(here)).code,
        coupon: jiahui.rm5,
      });
      expect(online.error?.message).toContain("coupon_not_usable");
      const { id } = started(answers.find(({ result }) => result === "started")!);
      await look(id, "cancel");
      expect(await couponRow(jiahui.rm5)).toEqual(FREE);
    });

    it("are checked before anybody can charge again when the answer got lost", async () => {
      const jiahui = await member();
      const { bill } = await billAt({ curry: 1 }, 28, { memberId: jiahui.id });
      const o = order(RM_75, { memberId: jiahui.id, couponId: jiahui.rm5 });
      const [good, bad] = [
        started(await pay({ bills: [bill] }, "card", 28)),
        started(await pay({ order: o }, "duitnow", 70)),
      ];
      expect((await look(good.id, "lost_approve")).state).toBe("checking");
      expect((await look(bad.id, "lost_decline")).state).toBe("checking");
      // Nobody can call it off or start again, and no other answer counts.
      for (const action of ["cancel", "decline", "look"] as const)
        expect((await look(good.id, action)).state).toBe("checking");
      expect(await pay({ bills: [bill] }, "cash", 28)).toMatchObject({ result: "busy" });
      expect(await pay({ order: o }, "cash", 70)).toMatchObject({ result: "busy" });
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points);
      await new Promise((done) => setTimeout(done, 20_500));
      // Whoever looks first learns it, also at another counter.
      expect(await pay({ bills: [bill] }, "cash", 28, { by: jiawei.id })).toEqual({
        result: "paid",
      });
      expect((await look(good.id)).state).toBe("paid");
      expect((await look(bad.id)).state).toBe("declined");
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 28);
      expect(await ordersOf(o.id)).toEqual([]);
      expect(await couponRow(jiahui.rm5)).toEqual(FREE);
    });
  });

  it("refuses an order that cannot be sold like that", async () => {
    must(
      await db()
        .from("branch_menu_overrides")
        .upsert({ branch_id: here, dish_id: "basque", available: false })
        .select(),
    );
    expect(await pay({ order: order({ basque: 1, toast: 1 }) }, "cash", 46)).toEqual({
      result: "unsold",
      dishes: ["basque"],
    });
    expect(await pay({ order: order({ toast: 1 }) }, "cash", 17)).toEqual({
      result: "changed",
      amount: 1800,
    });
    const [jiahui, gone] = await Promise.all([member(), member()]);
    for (const o of [
      order({ toast: 1 }, { memberId: jiahui.id, couponId: jiahui.rm5 }),
      order(RM_75, { memberId: gone.id, couponId: jiahui.rm5 }),
      order(RM_75, { couponId: jiahui.rm5 }),
    ])
      expect(await pay({ order: o }, "cash", 70)).toEqual({ result: "coupon" });
    must(await db().rpc("erase_member", { p_user_id: gone.id }));
    expect(await pay({ order: order(RM_75, { memberId: gone.id }) }, "cash", 75)).toEqual({
      result: "member",
    });
    const sent = order({ toast: 1 });
    await sendTo(meilin.id, here, sent, { tableId: (await addTable(here)).id }, 18);
    expect(await pay({ order: sent }, "cash", 18)).toEqual({ result: "sent" });
  });

  it("stays within its branch, for whoever takes payments there", async () => {
    const { bill } = await billAt({ curry: 1 }, 28);
    const far = await addTable(there);
    const theirs = await sendTo(elsewhere.id, there, order({ toast: 1 }), { tableId: far.id }, 18);
    const running = started(await pay({ bills: [bill] }, "card", 28));
    for (const by of [kitchen.id, elsewhere.id, crypto.randomUUID()]) {
      expect(await pay({ bills: [bill] }, "cash", 28, { by })).toEqual({ result: "forbidden" });
      expect(await pay({ order: order({ toast: 1 }) }, "cash", 18, { by })).toEqual({
        result: "forbidden",
      });
      expect(await readOpenBills(by, here)).toBeNull();
      expect(await lookAtPayment(by, running.id, "approve")).toBeNull();
    }
    expect((await look(running.id, "cancel")).state).toBe("cancelled");
    // Not a bill of another branch either, alone or among one's own.
    expect(await pay({ bills: [theirs] }, "cash", 18)).toEqual({ result: "gone" });
    expect(await pay({ bills: [bill, theirs] }, "cash", 46)).toEqual({ result: "gone" });
    expect(await billRow(bill)).toMatchObject(OPEN);
    expect(started(await pay({ bills: [bill] }, "cash", 28, { by: admin.id })).state).toBe("paid");
  });

  it("cannot be changed afterwards, by nobody", async () => {
    const { bill } = await billAt({ curry: 1 }, 28);
    const { id } = started(await pay({ bills: [bill] }, "cash", 28));
    const payments = db().from("counter_payments");
    expect((await payments.update({ amount_sen: 1 }).eq("id", id).select()).error).not.toBeNull();
    expect((await payments.delete().eq("id", id).select()).error).not.toBeNull();
  });
});
