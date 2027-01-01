import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { CounterOrder } from "@/lib/counter";
import {
  deleteHeld,
  findMembers,
  holdOrder,
  readCounter,
  readHeld,
  resumeHeld,
  sendRound,
  type Hold,
} from "@/lib/counter.server";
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
  type Counters,
} from "./test-counter";
import { dineIn } from "./test-orders";

// Needs a throwaway database: COUNTER_DB_TEST=1 bunx vitest run src/test/counter.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["COUNTER_DB_TEST"] === "1";

describe.skipIf(!enabled)("the counter", () => {
  let all: Counters;
  let { here, there, admin, meilin, jiawei, kitchen, elsewhere } = {} as Counters;
  beforeAll(async () => {
    all = await openCounters();
    ({ here, there, admin, meilin, jiawei, kitchen, elsewhere } = all);
  });
  afterAll(() => closeCounters(all));

  const table = (branchId = here, active = true) => addTable(branchId, active);
  const send = (
    o: CounterOrder,
    to: Parameters<typeof sendRound>[3],
    expected: number,
    by: Actor = meilin.id,
    at = here,
  ) => sendRound(by, at, o, to, expected * 100);

  describe("sending a round to the kitchen", () => {
    it("starts a guest's bill at a free table, once however often it is sent", async () => {
      const t = await table();
      const o = order({ [LATTE]: 2, toast: 1 }, { note: " Less ice " });
      const [first, second] = await Promise.all([
        send(o, { tableId: t.id }, 62),
        send(o, { tableId: t.id }, 62),
      ]);
      expect(first).toMatchObject({ result: "sent" });
      expect(second).toEqual(first);
      expect(await send(o, { tableId: t.id }, 62, jiawei.id)).toEqual(first);
      const rows = await ordersOf(o.id);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({
        mode: "dinein",
        status: "preparing",
        started_at: null,
        payment_status: "offline",
        table_no: t.table_no,
        subtotal: 62,
        total: 62,
        user_id: null,
        remarks: "Less ice",
        taken_by: meilin.id,
      });
      // The kitchen can read it, also when the menu changes.
      expect(rows[0]!["lines"]).toMatchObject([
        { key: LATTE, qty: 2, unitPrice: 22, name: { en: expect.any(String) } },
        { key: "toast", qty: 1, unitPrice: 18 },
      ]);
    });

    it("says so when an earlier version of the order got through", async () => {
      const t = await table();
      const o = order({ toast: 1 });
      const sent = await send(o, { tableId: t.id }, 18);
      expect(await send({ ...o, lines: { toast: 2 } }, { tableId: t.id }, 36)).toEqual({
        ...sent,
        result: "other",
      });
      expect(await ordersOf(o.id)).toHaveLength(1);
    });

    it("adds a round to the bill of whoever ordered with their phone", async () => {
      const t = await table();
      const guest = newGuest();
      const first = must(await dineIn({ guest }, undefined, { table: t.code }));
      const o = order({ toast: 1 });
      const sent = await send(o, { billId: first.dining_session_id! }, 18);
      expect(sent).toMatchObject({ result: "sent", billId: first.dining_session_id });
      expect((await ordersOf(o.id))[0]).toMatchObject({ guest_token: guest, points_earned: 0 });
    });

    it("gives a member's round to that member, whoever else the counter had in mind", async () => {
      const [t, jiahui, other] = await Promise.all([table(), member(), member()]);
      const mine = await send(order({ curry: 1 }, { memberId: jiahui.id }), { tableId: t.id }, 28);
      if (mine.result !== "sent") throw new Error(mine.result);
      const o = order({ toast: 1 }, { memberId: other.id });
      await send(o, { billId: mine.billId }, 18);
      expect((await ordersOf(o.id))[0]).toMatchObject({
        user_id: jiahui.id,
        points_earned: 18,
        points_status: "pending",
      });
    });

    it("lets two cashiers have the same free table only once", async () => {
      const t = await table();
      const answers = await Promise.all([
        send(order({ toast: 1 }), { tableId: t.id }, 18),
        send(order({ curry: 1 }), { tableId: t.id }, 28, jiawei.id),
      ]);
      expect(answers.map(({ result }) => result).sort()).toEqual(["sent", "table_used"]);
    });

    it("refuses tables that are off or elsewhere, and bills that are paid, gone or elsewhere", async () => {
      const [off, far, t] = await Promise.all([table(here, false), table(there), table()]);
      expect(await send(order({ toast: 1 }), { tableId: off.id }, 18)).toEqual({
        result: "table_off",
      });
      expect(await send(order({ toast: 1 }), { tableId: far.id }, 18)).toEqual({
        result: "table_off",
      });
      const theirs = must(await dineIn({ guest: newGuest() }, undefined, { table: far.code }));
      expect(await send(order({ toast: 1 }), { billId: theirs.dining_session_id! }, 18)).toEqual({
        result: "gone",
      });
      const own = must(await dineIn({ guest: newGuest() }, undefined, { table: t.code }));
      must(await db().rpc("confirm_dining_payment", { p_session_id: own.dining_session_id! }));
      expect(await send(order({ toast: 1 }), { billId: own.dining_session_id! }, 18)).toEqual({
        result: "paid",
      });
    });

    it("refuses what is sold out there, and a total that is not right", async () => {
      const t = await table();
      must(
        await db()
          .from("branch_menu_overrides")
          .upsert({ branch_id: here, dish_id: "basque", available: false })
          .select(),
      );
      const o = order({ basque: 1, toast: 1 });
      expect(await send(o, { tableId: t.id }, 46)).toEqual({
        result: "unsold",
        dishes: ["basque"],
      });
      const p = order({ toast: 1 });
      expect(await send(p, { tableId: t.id }, 17)).toEqual({ result: "changed", amount: 1800 });
      expect(await send(order({ pizza: 1 }), { tableId: t.id }, 9)).toEqual({ result: "invalid" });
      expect(await ordersOf(o.id)).toEqual([]);
      expect(await ordersOf(p.id)).toEqual([]);
    });

    it("does nothing for whoever does not take orders at that branch", async () => {
      const t = await table();
      for (const who of [kitchen.id, elsewhere.id, crypto.randomUUID()]) {
        const o = order({ toast: 1 });
        expect(await send(o, { tableId: t.id }, 18, who)).toEqual({ result: "forbidden" });
        expect(await ordersOf(o.id)).toEqual([]);
        expect(await readCounter(who, here)).toBeNull();
        expect(await readHeld(who, here)).toBeNull();
        expect(await findMembers(who, here, { phone: "+60123456789" })).toBeNull();
        const hold = { requestId: crypto.randomUUID(), order: o };
        expect(await holdOrder(who, here, hold)).toEqual({ result: "forbidden" });
      }
      expect(await send(order({ toast: 1 }), { tableId: t.id }, 18, admin.id)).toMatchObject({
        result: "sent",
      });
    });
  });

  describe("a coupon on a round", () => {
    it("is kept for the bill at once, and used when that is paid", async () => {
      const [t, jiahui] = await Promise.all([table(), member()]);
      const o = order({ curry: 2 }, { memberId: jiahui.id, couponId: jiahui.rm5 });
      const sent = await send(o, { tableId: t.id }, 51);
      if (sent.result !== "sent") throw new Error(sent.result);
      expect(await couponRow(jiahui.rm5)).toEqual({
        used_at: expect.any(String),
        held_for: sent.billId,
      });
      // One coupon for a bill, and nobody can use this one anywhere else.
      const more = order({ curry: 3 }, { couponId: jiahui.rm10 });
      expect(await send(more, { billId: sent.billId }, 74)).toEqual({ result: "coupon" });
      const online = await dineIn({ member: jiahui.id }, undefined, {
        table: (await table()).code,
        coupon: jiahui.rm5,
      });
      expect(online.error?.message).toContain("coupon_not_usable");
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points);
      must(await db().rpc("confirm_dining_payment", { p_session_id: sent.billId }));
      expect(await couponRow(jiahui.rm5)).toEqual({ used_at: expect.any(String), held_for: null });
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points + 51);
    });

    it("goes to only one of two counters", async () => {
      const [a, b, jiahui] = await Promise.all([table(), table(), member()]);
      const one = () => order({ curry: 2 }, { memberId: jiahui.id, couponId: jiahui.rm5 });
      const answers = await Promise.all([
        send(one(), { tableId: a.id }, 51),
        send(one(), { tableId: b.id }, 51, jiawei.id),
      ]);
      expect(answers.map(({ result }) => result).sort()).toEqual(["coupon", "sent"]);
    });

    it("needs its member and enough in the order", async () => {
      const [t, jiahui, other] = await Promise.all([table(), member(), member()]);
      const to = { tableId: t.id };
      for (const o of [
        order({ curry: 1 }, { memberId: jiahui.id, couponId: jiahui.rm5 }),
        order({ curry: 2 }, { memberId: other.id, couponId: jiahui.rm5 }),
        order({ curry: 2 }, { couponId: jiahui.rm5 }),
      ]) {
        expect(await send(o, to, 51)).toEqual({ result: "coupon" });
        expect(await ordersOf(o.id)).toEqual([]);
      }
      expect(await couponRow(jiahui.rm5)).toEqual(FREE);
    });
  });

  it("finds a member by phone or card, and never tells the whole phone number", async () => {
    const phone = `+6011${String(Date.now()).slice(-8)}`;
    const jiahui = await member({ phone });
    const [found] = (await findMembers(meilin.id, here, { phone }))!;
    expect(found).toMatchObject({
      id: jiahui.id,
      name: "Jia Hui",
      phone: `011 ••• ${phone.slice(-4)}`,
      points: jiahui.points,
      tier: { code: "little", multiplier: 1 },
    });
    expect(found!.coupons.map(({ amountOff }) => amountOff).sort((a, b) => a - b)).toEqual([5, 10]);
    expect(JSON.stringify(found)).not.toContain(phone.slice(3));
    expect(JSON.stringify(found)).not.toContain(jiahui.email);
    expect(await findMembers(meilin.id, here, { code: found!.code })).toEqual([found]);
    expect(await findMembers(meilin.id, here, { id: jiahui.id })).toEqual([found]);

    must(await db().rpc("erase_member", { p_user_id: jiahui.id }));
    expect(await findMembers(meilin.id, here, { phone })).toEqual([]);
    expect(await findMembers(meilin.id, here, { id: jiahui.id })).toEqual([]);
    const t = await table();
    const o = order({ toast: 1 }, { memberId: jiahui.id });
    expect(await send(o, { tableId: t.id }, 18)).toEqual({ result: "member" });
  });

  it("knows what sells best there", async () => {
    const t = await table(there);
    const o = order({ toast: 1, curry: 3, bun: 2 });
    await send(o, { tableId: t.id }, 132, elsewhere.id, there);
    const counter = await readCounter(elsewhere.id, there);
    expect(counter).toMatchObject({ unsold: [], held: 0, payments: [] });
    expect(counter!.popular.slice(0, 2)).toEqual(["curry", "bun"]);
    expect((await readCounter(meilin.id, here))!.unsold).toContain("basque");
  });

  describe("orders on hold", () => {
    const hold = async (o: CounterOrder, by: Actor = meilin.id, at = here) => {
      const held = await holdOrder(by, at, { requestId: crypto.randomUUID(), order: o });
      if (held.result !== "held") throw new Error(held.result);
      return held;
    };
    const resume = (
      id: string,
      seen: number,
      by: Actor = jiawei.id,
      over: { requestId?: string; hold?: Hold | null } = {},
    ) =>
      resumeHeld(by, here, {
        id,
        seen,
        requestId: over.requestId ?? crypto.randomUUID(),
        hold: over.hold ?? null,
      });
    const find = async (id: string) => {
      const { held, ended } = (await readHeld(meilin.id, here))!;
      return [...held, ...ended].find((one) => one.id === id)!;
    };

    it("keeps everything, and touches neither the kitchen nor coupons or points", async () => {
      const jiahui = await member();
      const t = await table();
      const o = order(
        { [LATTE]: 2, curry: 1 },
        {
          mode: "dinein",
          table: { id: t.id, tableNo: t.table_no },
          memberId: jiahui.id,
          couponId: jiahui.rm10,
          note: "By the window",
        },
      );
      const requestId = crypto.randomUUID();
      const first = await holdOrder(meilin.id, here, { requestId, order: o });
      expect(first).toMatchObject({ result: "held", number: expect.stringMatching(/^H\d\d$/) });
      expect(await holdOrder(meilin.id, here, { requestId, order: o })).toEqual(first);
      if (first.result !== "held") throw new Error();
      expect(await ordersOf(o.id)).toEqual([]);
      expect(await couponRow(jiahui.rm10)).toEqual(FREE);
      expect(await pointsOf(jiahui.id)).toBe(jiahui.points);
      expect(await find(first.id)).toMatchObject({
        number: first.number,
        mode: "dinein",
        tableNo: t.table_no,
        name: "Jia Hui",
        heldBy: "Mei Lin",
        note: "By the window",
        total: 62,
        ended: null,
        check: { total: 62, discount: 10, soldOut: [], repriced: [], trouble: null },
      });
      const back = await resume(first.id, 62);
      expect(back).toEqual({ result: "done", number: first.number, order: o });
      expect((await find(first.id)).ended).toMatchObject({ state: "resumed", by: "Jia Wei" });
    });

    it("numbers them one after the other, also when many are held at once", async () => {
      const held = await Promise.all(
        [1, 2, 3, 4, 5].map((qty) => hold(order({ toast: qty }, { name: `Guest ${qty}` }))),
      );
      const numbers = held.map(({ number }) => Number(number.slice(1))).sort((a, b) => a - b);
      expect(numbers).toEqual(numbers.map((_, i) => numbers[0]! + i));
      expect((await find(held[0]!.id)).name).toBe("Guest 1");
    });

    it("goes on at one counter only", async () => {
      const { id } = await hold(order({ toast: 1 }));
      const answers = await Promise.all([resume(id, 18), resume(id, 18, meilin.id)]);
      const [won, late] = [...answers].sort((a) => (a.result === "done" ? -1 : 1));
      expect(won!.result).toBe("done");
      expect(late).toMatchObject({
        result: "resumed",
        by: expect.stringMatching(/Mei Lin|Jia Wei/),
      });
      expect(await deleteHeld(meilin.id, here, id, crypto.randomUUID())).toMatchObject({
        result: "resumed",
      });
    });

    it("gives the same answer again when that got lost", async () => {
      const { id } = await hold(order({ toast: 1 }));
      const requestId = crypto.randomUUID();
      const first = await resume(id, 18, jiawei.id, { requestId });
      expect(first.result).toBe("done");
      expect(await resume(id, 18, jiawei.id, { requestId })).toEqual(first);
    });

    it("takes the place of the order that is open, in one step", async () => {
      const { id } = await hold(order({ toast: 1 }));
      const open = order({ curry: 1 }, { name: "Wei Jie" });
      const mine = { requestId: crypto.randomUUID(), order: open };
      expect(await resume(id, 18, meilin.id, { hold: mine })).toMatchObject({ result: "done" });
      const { held } = (await readHeld(meilin.id, here))!;
      expect(held.filter(({ name }) => name === "Wei Jie")).toHaveLength(1);

      // An order that is with the kitchen already cannot be held: then nothing happens at all.
      const [t, next] = await Promise.all([table(), hold(order({ toast: 2 }))]);
      const sent = order({ curry: 1 });
      await send(sent, { tableId: t.id }, 28);
      const again = { requestId: crypto.randomUUID(), order: sent };
      expect(await holdOrder(meilin.id, here, again)).toEqual({ result: "sent" });
      expect(await resume(next.id, 36, meilin.id, { hold: again })).toEqual({ result: "not_held" });
      expect((await find(next.id)).ended).toBeNull();
    });

    it("shows what changed before it goes on", async () => {
      const [t, jiahui] = await Promise.all([table(), member()]);
      const o = order(
        { toast: 1, shortcake: 1 },
        {
          mode: "dinein",
          table: { id: t.id, tableNo: t.table_no },
          memberId: jiahui.id,
          couponId: jiahui.rm5,
        },
      );
      const { id } = await hold(o);
      const menu = db().from("branch_menu_overrides");
      must(await menu.upsert({ branch_id: here, dish_id: "shortcake", available: false }).select());
      await send(order({ toast: 1 }), { tableId: t.id }, 18);
      expect((await find(id)).check).toMatchObject({
        soldOut: ["shortcake"],
        trouble: { why: "min", short: 12 },
        placeGone: true,
        total: 18,
      });
      const early = await resume(id, 45);
      expect(early).toMatchObject({ result: "changed", held: { id, check: { total: 18 } } });
      expect((await find(id)).ended).toBeNull();
      expect(await resume(id, 18)).toMatchObject({
        result: "done",
        order: { lines: { toast: 1 }, couponId: null, memberId: jiahui.id, table: null },
      });
    });

    it("is gone once it is deleted, and stays within its branch", async () => {
      const { id } = await hold(order({ toast: 1 }));
      const other = await deleteHeld(elsewhere.id, there, id, crypto.randomUUID());
      expect(other).toEqual({ result: "gone" });
      expect(await deleteHeld(elsewhere.id, here, id, crypto.randomUUID())).toEqual({
        result: "forbidden",
      });
      expect(await deleteHeld(jiawei.id, here, id, crypto.randomUUID())).toEqual({
        result: "done",
      });
      expect(await resume(id, 18)).toMatchObject({ result: "deleted", by: "Jia Wei" });
    });

    it("forgets a member who deletes their account", async () => {
      const jiahui = await member();
      const { id } = await hold(
        order(
          { curry: 2 },
          { memberId: jiahui.id, couponId: jiahui.rm5, note: "Call 012-3456789" },
        ),
      );
      must(await db().rpc("erase_member", { p_user_id: jiahui.id }));
      expect(await find(id)).toMatchObject({ name: null, note: "", check: { total: 56 } });
      expect(await resume(id, 56)).toMatchObject({
        result: "done",
        order: { memberId: null, couponId: null, note: "", lines: { curry: 2 } },
      });
    });
  });

  it("keeps all of it away from browsers", async () => {
    const tables = [
      "counter_payments",
      "counter_payment_bills",
      "held_orders",
      "order_refunds",
      "receipt_copies",
    ];
    for (const client of [meilin.client, admin.client] as unknown as SupabaseClient[]) {
      for (const name of tables) {
        expect((await client.from(name).select("*").limit(1)).error).not.toBeNull();
      }
      const call = await client.rpc("hold_order", {
        p_actor: meilin.id,
        p_branch_id: here,
        p_hold: {},
      });
      expect(call.error).not.toBeNull();
    }
  });
});
