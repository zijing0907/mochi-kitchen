import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { browser, confirmed, db, forget, join, must, newGuest } from "./people";
import { PLACES, delivery, dineIn, openBranch, pickup, removeBranch } from "./test-orders";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/order-numbers.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const times = <T>(n: number, run: (i: number) => T) => Array.from({ length: n }, (_, i) => run(i));
/** The date part of a number: the day in Malaysia when the order was made. */
const day = (at: string) =>
  new Date(Date.parse(at) + 8 * 3.6e6).toISOString().slice(2, 10).replaceAll("-", "");
const take = async (at: string) =>
  must(await loose().rpc("next_order_no", { p_at: at })) as unknown as string;
const counted = (from: number, to: number, date: string) =>
  times(to - from + 1, (i) => `${date}-${String(from + i).padStart(4, "0")}`);

describe.skipIf(!enabled)("order numbers", () => {
  let branch = "";
  beforeAll(async () => {
    branch = await openBranch(PLACES.numbers);
  });
  afterAll(async () => {
    await forget();
    if (branch) await removeBranch(branch);
    await loose().from("order_counters").delete().gte("business_date", "2090-01-01");
  });

  it("are never shared, with 300 orders of every kind, 60 at the same moment", async () => {
    const orders: { order_no: string; created_at: string }[] = [];
    for (let round = 0; round < 5; round += 1) {
      const answers = await Promise.all(
        times(10, newGuest).flatMap((guest) => [
          ...times(2, () => dineIn({ guest })),
          ...times(2, () => pickup({ guest }, branch)),
          ...times(2, () => delivery({ guest }, PLACES.numbers)),
        ]),
      );
      orders.push(...answers.map((answer) => must(answer)));
    }
    expect(orders).toHaveLength(300);
    expect(300 - new Set(orders.map((o) => o.order_no)).size, "orders sharing a number").toBe(0);
    for (const o of orders) {
      expect(o.order_no).toMatch(/^\d{6}-\d{4,}$/);
      expect(o.order_no.slice(0, 6)).toBe(day(o.created_at));
    }
  });

  it("do not make members wait for each other when they order in every way at once", async () => {
    const members = await Promise.all(times(6, () => confirmed()));
    await Promise.all(members.map((m) => join(m, m.email)));
    const answers = await Promise.all(
      members.flatMap(({ id: member }) => [
        dineIn({ member }),
        pickup({ member }, branch),
        delivery({ member }, PLACES.numbers),
        dineIn({ member }),
      ]),
    );
    expect(answers.filter((a) => a.error)).toEqual([]);
    expect(new Set(answers.map((a) => must(a).order_no)).size).toBe(24);
  });

  it("run from 0001 without a gap, and start again at midnight in Malaysia", async () => {
    const lastSecond = "2098-12-31T15:59:59Z";
    const numbers = await Promise.all(times(50, () => take(lastSecond)));
    expect(numbers.sort()).toEqual(counted(1, 50, "981231"));
    expect(await take("2098-12-31T16:00:00Z")).toBe("990101-0001");
    expect(await take(lastSecond)).toBe("981231-0051");
  });

  it("go on after 9999", async () => {
    must(
      await loose()
        .from("order_counters")
        .insert({ business_date: "2097-05-01", last_no: 9998 })
        .select(),
    );
    const at = "2097-05-01T04:00:00Z";
    expect([await take(at), await take(at)]).toEqual(["970501-9999", "970501-10000"]);
  });

  it("already used are passed over, so a count that was set back never stops the orders", async () => {
    const guest_token = newGuest();
    const order = { guest_token, mode: "pickup", pickup_when: "asap", lines: [], subtotal: 30 };
    const done = { ...order, total: 30, status: "done", payment_status: "paid" };
    must(
      await db()
        .from("orders")
        .insert(counted(1, 3, "960501").map((order_no) => ({ ...done, order_no })))
        .select("id"),
    );
    expect(await take("2096-05-01T04:00:00Z")).toBe("960501-0004");
  });

  it("are used once by an order that is sent several times", async () => {
    const guest = newGuest();
    const requestId = crypto.randomUUID();
    const answers = await Promise.all(times(5, () => dineIn({ guest }, requestId)));
    expect(new Set(answers.map((a) => must(a).id)).size).toBe(1);
    expect(new Set(answers.map((a) => must(a).order_no)).size).toBe(1);
    expect(must(await db().from("orders").select("id").eq("guest_token", guest))).toHaveLength(1);
  });

  it("from before stay as they are, even when two orders share one", async () => {
    const guest_token = newGuest();
    const old = { guest_token, order_no: "12290001", mode: "pickup", pickup_when: "asap" };
    const amounts = { lines: [], subtotal: 30, total: 30, status: "done", payment_status: "paid" };
    const before = must(
      await db()
        .from("orders")
        .insert([
          { ...old, ...amounts },
          { ...old, ...amounts },
        ])
        .select("id, order_no"),
    );
    const next = must(await dineIn({ guest: guest_token }));
    expect(next.order_no).not.toBe("12290001");
    const after = must(
      await db()
        .from("orders")
        .select("id, order_no")
        .in(
          "id",
          before.map((o) => o.id),
        ),
    );
    expect(after.map((o) => o.order_no)).toEqual(["12290001", "12290001"]);

    // A number of the new kind cannot be given out a second time, whoever tries.
    const again = await db()
      .from("orders")
      .insert({ ...old, ...amounts, order_no: next.order_no })
      .select();
    expect(again.error?.code).toBe("23505");
  });

  it("have nothing to do with pick-up collection numbers", async () => {
    const orders = await Promise.all(
      times(5, async () => {
        const guest = newGuest();
        return { guest, order: must(await pickup({ guest }, branch)) };
      }),
    );
    expect(orders.map((o) => o.order.pickup_no)).toEqual(times(5, () => null));
    const paid = await Promise.all(
      orders.map(({ guest, order }) =>
        db().rpc("pay_pickup_order", {
          p_order_id: order.id,
          p_user_id: null as unknown as string,
          p_guest_token: guest,
          p_method: "card",
          p_succeed: true,
        }),
      ),
    );
    expect(paid.map((p) => must(p))).toEqual(times(5, () => "paid"));
    const rows = must(
      await db()
        .from("orders")
        .select("id, order_no, pickup_no")
        .in(
          "id",
          orders.map((o) => o.order.id),
        ),
    );
    expect(rows.map((r) => r.pickup_no).sort()).toEqual(["P001", "P002", "P003", "P004", "P005"]);
    for (const { order } of orders) {
      expect(rows.find((r) => r.id === order.id)?.order_no).toBe(order.order_no);
    }
  });

  it("cannot be taken or looked up from a browser", async () => {
    const member = await confirmed();
    for (const client of [browser(), member.client] as unknown as SupabaseClient[]) {
      expect((await client.rpc("next_order_no")).error?.code).toBe("42501");
      expect((await client.from("order_counters").select("*")).error?.code).toBe("42501");
    }
  });
});
