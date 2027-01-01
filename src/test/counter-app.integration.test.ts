import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CounterMethod, CounterOrder } from "@/lib/counter";
import type { PaymentAction } from "@/lib/counter-pay";
import { lookAtPayment, startPayment } from "@/lib/counter-pay.server";
import { notificationFeed } from "@/lib/notifications.server";
import { refundOf } from "@/lib/order-history";
import { readHistory, readOrderDetail } from "@/lib/order-history.server";
import { cancelPickupOrder, linkBill, saveOrder } from "@/lib/orders.server";
import type { RefundItems } from "@/lib/refund";
import { approveRefund, askRefund, doRefund } from "@/lib/refund.server";
import { moneyOf } from "@/lib/staff";
import {
  readBillOf,
  readOpenOrders,
  readOrder,
  readPastOrders,
  readTables,
} from "@/lib/staff-live.server";
import { moveOrder } from "@/lib/staff-orders.server";

import { db, must, newGuest } from "./people";
import {
  addTable,
  closeCounters,
  LATTE,
  member,
  openCounters,
  order,
  sendTo,
  tabletAt,
  type Counters,
} from "./test-counter";
import { dineIn, pickup } from "./test-orders";

// Needs a throwaway database: COUNTER_DB_TEST=1 bunx vitest run src/test/counter-app.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["COUNTER_DB_TEST"] === "1";

/** A bun, a tin of cookies and two toasts: RM 75. */
const RM_75 = { bun: 1, cookies: 1, toast: 2 };
const EVERYTHING = { mode: "all", range: "all", query: "" } as const;

describe.skipIf(!enabled)("the counter and the rest of the app", () => {
  let all: Counters;
  let { here, hana, meilin, kitchen } = {} as Counters;
  let pin = "";
  beforeAll(async () => {
    all = await openCounters();
    ({ here, hana, meilin, kitchen } = all);
    pin = await (await tabletAt(here, all.admin)).givePin(hana);
  });
  afterAll(() => closeCounters(all));

  const start = async (
    what: { bills: string[] } | { order: CounterOrder },
    amount: number,
    method: CounterMethod,
  ) => {
    const answer = await startPayment(meilin.id, here, {
      requestId: crypto.randomUUID(),
      method,
      expected: amount * 100,
      received: method === "cash" ? amount * 100 : null,
      what,
    });
    if (answer.result !== "started") throw new Error(answer.result);
    return answer.payment;
  };
  const look = async (id: string, action: PaymentAction) =>
    (await lookAtPayment(meilin.id, id, action))!;
  const pay = async (...what: Parameters<typeof start>) => {
    const payment = await start(...what);
    return payment.state === "paid" ? payment : look(payment.id, "approve");
  };
  const askFor = async (orderId: string, items: RefundItems | null, amount: number) => {
    const answer = await askRefund(meilin.id, here, {
      requestId: crypto.randomUUID(),
      orderId,
      items,
      reason: "wrong_item",
      otherOrderNo: "",
      note: "",
      expected: amount,
    });
    if (answer.result !== "asked") throw new Error(answer.result);
    const { id } = answer.refund;
    const approved = await approveRefund(meilin.id, { id, amount, pin });
    expect(approved.result).toBe("approved");
    return id;
  };
  const refund = async (orderId: string, items: RefundItems | null, amount: number) => {
    const done = await doRefund(meilin.id, await askFor(orderId, items, amount), "returned");
    expect(done?.state).toBe("completed");
  };
  const steps = async (id: string, ...to: string[]) => {
    for (const status of to) expect(await moveOrder(meilin.id, id, status)).toBe("moved");
  };
  const feed = async (owner: Parameters<typeof notificationFeed>[0]) =>
    (await notificationFeed(owner, "all", null, 50, false)).items;

  it("takes a takeaway from the counter to the kitchen, and into the member's history", async () => {
    const jiaHui = await member();
    const me = { userId: jiaHui.id, guestToken: null };
    const what = order(RM_75, {
      memberId: jiaHui.id,
      couponId: jiaHui.rm5,
      note: "No cutlery, please.",
    });
    const paid = await pay({ order: what }, 70, "cash");
    const { id } = paid.receipt!.bills[0]!.orders[0]!;

    const waiting = (await readOpenOrders(meilin.id, here))!.orders.find((one) => one.id === id)!;
    expect(waiting).toMatchObject({ mode: "takeaway", isNew: true, status: "confirmed" });
    expect(waiting.remarks).toBe("No cutlery, please.");
    expect(moneyOf(waiting)).toBe("paid");
    // The kitchen gets it as well, without a word about the money.
    const there = (await readOpenOrders(kitchen.id, here))!.orders.find((one) => one.id === id)!;
    expect(there).toMatchObject({ mode: "takeaway", desk: null });

    const shown = async (tab: "ongoing" | "completed", mode: "takeaway" | "pickup" = "takeaway") =>
      (await readHistory(me, { ...EVERYTHING, tab, mode }, 0)).groups.map(({ key }) => key);
    expect(await shown("ongoing")).toEqual([id]);
    expect(await shown("ongoing", "pickup")).toEqual([]);
    await steps(id, "preparing", "ready", "done");
    expect(await shown("ongoing")).toEqual([]);
    expect(await shown("completed")).toEqual([id]);
    const past = { show: "takeaway", number: null, oldestFirst: false, limit: 20 } as const;
    expect((await readPastOrders(meilin.id, here, past))!.orders.map((one) => one.id)).toContain(
      id,
    );

    const detail = (await readOrderDetail(me, id))!;
    expect(detail.payments).toMatchObject([
      { method: "cash", outcome: "paid", amount: 7_000, demo: false },
    ]);
    expect(detail.points).toMatchObject([{ type: "earn", points: 70 }]);
    expect(detail.coupons).toMatchObject([{ restored: false }]);
  });

  it("tells the customer about every part that was given back, and counts none twice", async () => {
    const jiaHui = await member();
    const me = { userId: jiaHui.id, guestToken: null };
    const what = order(RM_75, { memberId: jiaHui.id, couponId: jiaHui.rm5 });
    const paid = await pay({ order: what }, 70, "cash");
    const { id, orderNo } = paid.receipt!.bills[0]!.orders[0]!;
    await steps(id, "preparing", "ready", "done");

    // One bun of RM 15: RM 14, which is its share after the coupon.
    await refund(id, { bun: 1 }, 1_400);
    let detail = (await readOrderDetail(me, id))!;
    expect(refundOf(detail.group)).toBe("some");
    expect(detail.payments).toMatchObject([
      { outcome: "paid", amount: 7_000 },
      { outcome: "refunded", amount: 1_400, method: "cash", demo: false },
    ]);
    expect(detail.coupons).toMatchObject([{ restored: false }]);
    const staffSee = async () => (await readOrder(meilin.id, here, id))!;
    expect(moneyOf(await staffSee())).toBe("partly");
    expect((await staffSee()).desk).toMatchObject({ refundedSen: 1_400 });

    await refund(id, null, 5_600);
    detail = (await readOrderDetail(me, id))!;
    expect(refundOf(detail.group)).toBe("all");
    expect(detail.payments.map(({ outcome, amount }) => [outcome, amount])).toEqual([
      ["paid", 7_000],
      ["refunded", 1_400],
      ["refunded", 5_600],
    ]);
    expect(detail.coupons).toMatchObject([{ restored: true }]);
    expect(moneyOf(await staffSee())).toBe("refunded");
    const told = (await feed(me)).filter(({ event_type }) => event_type === "refund_done");
    expect(told.map(({ payload }) => payload["amount"]).sort()).toEqual(["14.00", "56.00"]);
    expect(told.every(({ payload }) => payload["number"] === orderNo)).toBe(true);
    // The refund says it all, so the older words about a cancelled online order do not come as well.
    expect((await feed(me)).map(({ event_type }) => event_type)).not.toContain("order_refunded");
  });

  it("shows each customer at a table their own payment, and nothing of the others'", async () => {
    const table = await addTable(here);
    const jiaHui = await member();
    const latte = order({ [LATTE]: 1 }, { memberId: jiaHui.id });
    const theirs = await sendTo(meilin.id, here, latte, { tableId: table.id }, 22);
    // Somebody who sits down with them orders with their own phone.
    const guest = { userId: null, guestToken: newGuest() };
    const mine = must(
      await dineIn({ guest: guest.guestToken }, undefined, { table: table.code, price: 24 }),
    );
    const tables = (await readTables(meilin.id, here))!;
    expect(tables.find(({ id }) => id === table.id)!.bills).toHaveLength(2);
    const before = (await readOrder(meilin.id, here, mine.id))!;
    expect(moneyOf(before)).toBe("unpaid");
    expect(before).toMatchObject({ billId: mine.dining_session_id, money: { method: null } });

    await pay({ bills: [mine.dining_session_id!, theirs] }, 46, "card");
    expect((await readOrderDetail(guest, mine.id))!.payments).toMatchObject([
      { method: "card", outcome: "paid", amount: 2_400, demo: true },
    ]);
    const after = (await readOrder(meilin.id, here, mine.id))!;
    expect(moneyOf(after)).toBe("paid");
    expect(after.money).toMatchObject({ method: "card" });
    const free = (await readTables(meilin.id, here))!;
    expect(free.find(({ id }) => id === table.id)!.bills).toEqual([]);
  });

  it("still has a round on its bill that was refunded before it was served", async () => {
    const table = await addTable(here);
    const guest = { userId: null, guestToken: newGuest() };
    const by = { guest: guest.guestToken };
    const first = must(await dineIn(by, undefined, { table: table.code, price: 24 }));
    const second = must(await dineIn(by, undefined, { table: table.code, price: 30 }));
    await pay({ bills: [first.dining_session_id!] }, 54, "cash");
    await refund(second.id, null, 3_000);
    const bill = (await readBillOf(meilin.id, here, first.id))!;
    expect(bill).toMatchObject({ paid: true, total: 54, refundedSen: 3_000 });
    expect(bill.rounds.map(({ status, payment }) => [status, payment])).toEqual([
      ["preparing", "offline"],
      ["cancelled", "refunded"],
    ]);
    const { group, payments } = (await readOrderDetail(guest, first.id))!;
    expect(refundOf(group)).toBe("some");
    expect(payments.map(({ outcome, amount }) => [outcome, amount])).toEqual([
      ["paid", 5_400],
      ["refunded", 3_000],
    ]);
  });

  it("holds the customer's phone back while their bill is being paid", async () => {
    const table = await addTable(here);
    const guestToken = newGuest();
    const placed = must(await dineIn({ guest: guestToken }, undefined, { table: table.code }));
    const bill = placed.dining_session_id!;
    const again = () =>
      saveOrder({
        userId: null,
        guestToken,
        table: table.code,
        cart: { toast: 1 },
        mode: "dinein",
        when: "asap",
        couponId: null,
        requestId: crypto.randomUUID(),
      });
    const jiaHui = await member();
    const link = () => linkBill({ userId: jiaHui.id, guestToken, billId: bill });

    const payment = await start({ bills: [bill] }, 30, "duitnow");
    expect(await again()).toEqual({ ok: false, error: "bill_being_paid" });
    expect(await link()).toEqual({ ok: false, error: "paying" });
    expect((await look(payment.id, "cancel")).state).toBe("cancelled");
    expect(await again()).toMatchObject({ ok: true });
    expect(await link()).toEqual({ ok: true });
  });

  it("does not let customers cancel an order that the staff are paying back", async () => {
    const jiaHui = await member();
    const placed = must(await pickup({ member: jiaHui.id }, here));
    const mine = { orderId: placed.id, userId: jiaHui.id, guestToken: null };
    must(
      await db().rpc("pay_pickup_order", {
        p_order_id: placed.id,
        p_user_id: jiaHui.id,
        p_guest_token: null as unknown as string,
        p_method: "tng",
        p_succeed: true,
      }),
    );
    const refundId = await askFor(placed.id, null, placed.total * 100);
    const cancel = () => cancelPickupOrder({ ...mine, reason: "changed_mind" });
    expect(await cancel()).toEqual({ ok: false, error: "refunding" });
    await doRefund(meilin.id, refundId, "decline");
    expect(await cancel()).toMatchObject({ ok: true, order: { payment: "refunded" } });
    const { payments } = (await readOrderDetail({ ...mine }, placed.id))!;
    expect(payments.map(({ outcome, amount }) => [outcome, amount])).toEqual([
      ["paid", placed.total * 100],
      ["refunded", placed.total * 100],
    ]);
  });
});
