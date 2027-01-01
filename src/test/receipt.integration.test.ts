import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CounterMethod, CounterOrder } from "@/lib/counter";
import type { Receipt } from "@/lib/counter-pay";
import { startPayment } from "@/lib/counter-pay.server";
import type { ReceiptOf } from "@/lib/receipt";
import { copyReceipt, readReceipt, type CopyRequest } from "@/lib/receipt.server";
import type { Actor } from "@/lib/staff";

import { db, must, newGuest } from "./people";
import {
  addTable,
  closeCounters,
  LATTE,
  member,
  openCounters,
  order,
  sendTo,
  type Counters,
} from "./test-counter";
import { dineIn, pickup } from "./test-orders";

// Needs a throwaway database: COUNTER_DB_TEST=1 bunx vitest run src/test/receipt.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["COUNTER_DB_TEST"] === "1";

/** A bun, a tin of cookies and two toasts: RM 75. */
const RM_75 = { bun: 1, cookies: 1, toast: 2 };

describe.skipIf(!enabled)("receipts of the counter", () => {
  let all: Counters;
  let { here, admin, hana, meilin, kitchen, elsewhere } = {} as Counters;
  beforeAll(async () => {
    all = await openCounters();
    ({ here, admin, hana, meilin, kitchen, elsewhere } = all);
  });
  afterAll(() => closeCounters(all));

  const pay = async (
    what: { bills: string[] } | { order: CounterOrder },
    expected: number,
    method: CounterMethod = "cash",
    received = expected,
  ) => {
    const answer = await startPayment(meilin.id, here, {
      requestId: crypto.randomUUID(),
      method,
      expected: expected * 100,
      received: method === "cash" ? received * 100 : null,
      what,
    });
    if (answer.result !== "started") throw new Error(answer.result);
    return answer.payment;
  };
  const takeaway = async (over: Partial<CounterOrder> = {}, total = 75) =>
    pay({ order: order(RM_75, over) }, total, "cash", 100);
  const read = (of: ReceiptOf, by: Actor = meilin.id) => readReceipt(by, of);
  const paper = async (of: ReceiptOf): Promise<Receipt> => {
    const info = await read(of);
    if (info?.paper.kind !== "paid") throw new Error("no receipt");
    return info.paper.paid;
  };
  const copy = (of: ReceiptOf, over: Partial<CopyRequest> = {}, by: Actor = meilin.id) =>
    copyReceipt(by, of, {
      requestId: crypto.randomUUID(),
      way: "print",
      to: null,
      later: false,
      fails: false,
      ...over,
    });
  const paymentRow = async (id: string) =>
    must(await db().from("counter_payments").select("*").eq("id", id).single());
  const copiesOf = async (payment_id: string) =>
    must(
      await db()
        .from("receipt_copies")
        .select("way, worked, reprint, sent_to, staff_name")
        .eq("payment_id", payment_id)
        .order("id"),
    );

  it("says everything about a member's takeaway: RM 75 less RM 5, and RM 30 change", async () => {
    const jiaHui = await member({ points: 120 });
    const payment = await takeaway({ memberId: jiaHui.id, couponId: jiaHui.rm5 }, 70);
    const info = (await read({ paymentId: payment.id }))!;
    expect(info.paper).toMatchObject({
      kind: "paid",
      paid: {
        cashier: "Mei Lin",
        method: "cash",
        amount: 7000,
        received: 10_000,
        change: 3000,
        bills: [
          {
            tableNo: null,
            points: { earned: 70, balance: 190 },
            orders: [
              { mode: "takeaway", subtotal: 75, discount: 5, total: 70, coupon: { amountOff: 5 } },
            ],
          },
        ],
      },
    });
    const { bills, branch } = await paper({ paymentId: payment.id });
    expect(branch.name.en).not.toBe("");
    expect(bills[0]!.orders[0]!.orderNo).toMatch(/^\d{6}-\d{4}$/);
    expect(bills[0]!.orders[0]!.lines.map(({ qty, unitPrice, name }) => [qty, unitPrice, name?.en]))
      .toMatchInlineSnapshot(`
        [
          [
            1,
            15,
            "Mochi Red Bean Bun",
          ],
          [
            1,
            24,
            "Bear Butter Cookies",
          ],
          [
            2,
            18,
            "Honey Milk Toast",
          ],
        ]
      `);
    // Only the hidden form of the address ever leaves the server.
    expect(info.members).toMatchObject([
      { name: "Jia Hui", tier: { en: "Little Bear" }, points: { earned: 70, balance: 190 } },
    ]);
    expect(info.email).toBe(
      `${jiaHui.email[0]}•••${jiaHui.email.slice(jiaHui.email.indexOf("@"))}`,
    );
    expect(JSON.stringify(info)).not.toContain(jiaHui.email);
    expect(info.copied).toEqual({ print: false, email: false });
  });

  it("stays as it was, whatever changes afterwards", async () => {
    const jiaHui = await member();
    const payment = await takeaway({ memberId: jiaHui.id });
    const before = await paper({ paymentId: payment.id });
    const [{ id } = { id: "" }] = before.bills[0]!.orders;
    const { name_en } = must(await db().from("branches").select("name_en").eq("id", here).single());
    must(await db().from("branches").update({ name_en: "Moved" }).eq("id", here).select());
    must(await db().from("profiles").update({ points: 3 }).eq("id", jiaHui.id).select());
    must(await db().from("orders").update({ status: "preparing" }).eq("id", id).select());
    try {
      expect(await paper({ paymentId: payment.id })).toEqual(before);
      expect(await paper({ orderId: id })).toEqual(before);
    } finally {
      must(await db().from("branches").update({ name_en }).eq("id", here).select());
    }
    // Not even the app's own server can write another one.
    const { error } = await db()
      .from("counter_payments")
      .update({ receipt: {} })
      .eq("id", payment.id);
    expect(error).not.toBeNull();
  });

  it("marks every copy after the first one, and printing and sending each by itself", async () => {
    const jiaHui = await member();
    const of = { paymentId: (await takeaway({ memberId: jiaHui.id })).id };
    const before = await paymentRow(of.paymentId);
    // Neither a printer without paper nor an email that fails changes the payment, or counts as a copy.
    expect(await copy(of, { fails: true })).toMatchObject({ worked: false, reprint: false });
    expect(await copy(of, { fails: true, way: "email" })).toMatchObject({
      worked: false,
      reprint: false,
    });
    expect((await read(of))!.copied).toEqual({ print: false, email: false });
    const first = { requestId: crypto.randomUUID() };
    const printed = await copy(of, first);
    expect(printed).toMatchObject({ worked: true, reprint: false, sentTo: null });
    // The same tap again, because its answer got lost: the same copy.
    expect(await copy(of, { ...first, fails: true })).toEqual(printed);
    expect((await read(of))!.copied).toEqual({ print: true, email: false });
    expect(await copy(of, { way: "email" })).toMatchObject({ worked: true, reprint: false });
    expect(await copy(of)).toMatchObject({ worked: true, reprint: true });
    expect(await copy(of, { way: "email" })).toMatchObject({ worked: true, reprint: true });

    expect(await paymentRow(of.paymentId)).toEqual(before);
    expect(
      (await copiesOf(of.paymentId)).map(({ way, worked, reprint }) => [way, worked, reprint]),
    ).toEqual([
      ["print", false, false],
      ["email", false, false],
      ["print", true, false],
      ["email", true, false],
      ["print", true, true],
      ["email", true, true],
    ]);
  });

  it("sends a guest's receipt to the address they say, and keeps only its hidden form", async () => {
    const { id } = await takeaway();
    const of = { paymentId: id };
    expect(await read(of)).toMatchObject({ members: [], email: null });
    // Without one there is nowhere to send it.
    expect(await copy(of, { way: "email" })).toBeNull();
    expect(await copy(of, { way: "email", to: "somebody.else@example.com" })).toMatchObject({
      worked: true,
      sentTo: "s•••@example.com",
    });
    expect(await copiesOf(id)).toEqual([
      {
        way: "email",
        worked: true,
        reprint: false,
        sent_to: "s•••@example.com",
        staff_name: "Mei Lin",
      },
    ]);
  });

  it("covers every bill that was paid together, and offers no address for them", async () => {
    const { id: tableId, code, table_no } = await addTable(here);
    const jiaHui = await member();
    const mine = await sendTo(
      meilin.id,
      here,
      order({ [LATTE]: 1, roll: 1 }, { memberId: jiaHui.id }),
      { tableId },
      34,
    );
    const guest = must(await dineIn({ guest: newGuest() }, undefined, { table: code, price: 24 }));
    const { id } = await pay({ bills: [mine, guest.dining_session_id!] }, 58, "cash", 60);
    const info = (await read({ paymentId: id }))!;
    expect(info.email).toBeNull();
    expect(info.members.map(({ name, points }) => [name, points?.earned])).toEqual([
      ["Jia Hui", 34],
    ]);
    const { bills, amount, change } = await paper({ paymentId: id });
    expect([amount, change]).toEqual([5800, 200]);
    expect(
      bills.map(({ tableNo, points, orders }) => [tableNo, points?.earned, orders.length]),
    ).toEqual([
      [table_no, 34, 1],
      [table_no, undefined, 1],
    ]);
    // The history finds it from either round.
    expect(await paper({ orderId: guest.id })).toEqual(await paper({ paymentId: id }));
  });

  it("is always a reprint when it comes from the order history", async () => {
    const { id, receipt } = await takeaway();
    const orderId = receipt!.bills[0]!.orders[0]!.id;
    expect(await copy({ orderId })).toMatchObject({ worked: true, reprint: true });
    expect(await copy({ paymentId: id }, { later: true })).toMatchObject({ reprint: true });
    expect((await copiesOf(id)).length).toBe(2);
  });

  it("knows no receipt for what is not paid, or was cancelled before that", async () => {
    const { id: tableId } = await addTable(here);
    const bill = await sendTo(meilin.id, here, order({ roll: 1 }), { tableId }, 12);
    await sendTo(meilin.id, here, order({ roll: 2 }), { billId: bill }, 24);
    const rounds = must(
      await db().from("orders").select("id").eq("dining_session_id", bill).order("created_at"),
    );
    const [first, second] = rounds.map(({ id }) => id);
    expect(await read({ orderId: first! })).toBeNull();
    must(await db().from("orders").update({ status: "cancelled" }).eq("id", second!).select());
    await pay({ bills: [bill] }, 12);
    expect(await read({ orderId: second! })).toBeNull();
    expect((await paper({ orderId: first! })).amount).toBe(1200);
    // A payment that nobody has finished has none either.
    const waiting = await pay({ order: order(RM_75) }, 75, "card");
    expect(await read({ paymentId: waiting.id })).toBeNull();
    expect(await copy({ paymentId: waiting.id })).toBeNull();
    expect(await read({ paymentId: crypto.randomUUID() })).toBeNull();
    expect(await read({ orderId: crypto.randomUUID() })).toBeNull();
  });

  it("makes one for an order that was paid for online", async () => {
    const jiaHui = await member();
    const row = must(await pickup({ member: jiaHui.id }, here));
    expect(await read({ orderId: row.id })).toBeNull();
    must(
      await db().rpc("pay_pickup_order", {
        p_order_id: row.id,
        p_user_id: jiaHui.id,
        p_guest_token: null as unknown as string,
        p_method: "tng",
        p_succeed: true,
      }),
    );
    const info = (await read({ orderId: row.id }))!;
    expect(info.paper).toMatchObject({
      paid: {
        cashier: null,
        method: "tng",
        amount: row.total * 100,
        received: null,
        change: null,
        // They get their points when they have collected it.
        bills: [{ tableNo: null, points: null, orders: [{ id: row.id, mode: "pickup" }] }],
      },
    });
    expect(info.members).toMatchObject([{ name: "Jia Hui" }]);
    expect(await copy({ orderId: row.id })).toMatchObject({ worked: true, reprint: true });
  });

  it("is only for whoever takes payments at that branch", async () => {
    const { id, receipt } = await takeaway();
    const orderId = receipt!.bills[0]!.orders[0]!.id;
    for (const by of [kitchen.id, elsewhere.id, crypto.randomUUID()]) {
      expect(await read({ paymentId: id }, by)).toBeNull();
      expect(await read({ orderId }, by)).toBeNull();
      expect(await copy({ paymentId: id }, {}, by)).toBeNull();
    }
    expect(await copiesOf(id)).toEqual([]);
    expect(await read({ paymentId: id }, hana.id)).not.toBeNull();
    expect(await read({ paymentId: id }, admin.id)).not.toBeNull();
    // A customer who is signed in cannot look into these tables, nor hand out copies.
    const { client } = await member();
    for (const table of ["receipt_copies", "counter_payments", "order_refunds"] as const) {
      const { data } = await client.from(table).select("*").limit(1);
      expect(data ?? []).toEqual([]);
    }
    const { error } = await client.rpc("note_receipt_copy", {
      p_actor: meilin.id,
      p_request_id: crypto.randomUUID(),
      p_payment_id: id,
      p_order_id: null as unknown as string,
      p_refund_id: null as unknown as string,
      p_way: "print",
      p_worked: true,
      p_sent_to: "",
      p_later: false,
    });
    expect(error).not.toBeNull();
  });
});
