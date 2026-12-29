import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Database } from "@/integrations/supabase/types";
import { mytDayStart } from "@/lib/pickup";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/orders.integration.test.ts
vi.setConfig({ testTimeout: 30000, hookTimeout: 60000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
let client: ReturnType<typeof createClient<Database>> | undefined;
const db = () =>
  (client ??= createClient<Database>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));

// Every row these tests make belongs to one of these made-up guests, and is removed afterwards.
const guests: string[] = [];
const guest = () => {
  const token = crypto.randomUUID();
  guests.push(token);
  return token;
};
let branchId = "";
let tableId = "";
const NONE = null as unknown as string;
// Paid orders are booked for tomorrow noon in Malaysia, so the tests pass whatever the time is now.
const TOMORROW = {
  pickup_when: "scheduled",
  collect_at: new Date(mytDayStart(Date.now()) + 36 * 3_600_000).toISOString(),
};
const LINES = [{ key: "latte", dishId: "latte", choices: {}, qty: 1, unitPrice: 12 }];

async function order(token: string, over: Partial<Database["public"]["Tables"]["orders"]["Insert"]>) {
  const r = await db()
    .from("orders")
    .insert({
      guest_token: token,
      mode: "pickup",
      pickup_when: "asap",
      order_no: "TEST",
      status: "awaiting_payment",
      payment_status: "pending",
      branch_id: branchId,
      lines: LINES,
      subtotal: 12,
      total: 12,
      ...over,
    })
    .select("*")
    .single();
  if (r.error) throw r.error;
  return r.data;
}
async function read(id: string) {
  const r = await db().from("orders").select("*").eq("id", id).single();
  if (r.error) throw r.error;
  return r.data;
}
const overdue = async (id: string) => {
  const r = await db()
    .from("orders")
    .update({ payment_expires_at: new Date(Date.now() - 60_000).toISOString() })
    .eq("id", id);
  if (r.error) throw r.error;
};
const pay = async (id: string, token: string, succeed = true) => {
  const r = await db().rpc("pay_pickup_order", {
    p_order_id: id,
    p_user_id: NONE,
    p_guest_token: token,
    p_method: "card",
    p_succeed: succeed,
  });
  if (r.error) throw r.error;
  return r.data;
};
const expire = async (token: string) => {
  const r = await db().rpc("expire_unpaid_orders", { p_user_id: NONE, p_guest_token: token });
  if (r.error) throw r.error;
  return r.data;
};
const cancel = async (id: string, token: string, reason: string | null) => {
  const r = await db().rpc("cancel_pickup_order", {
    p_order_id: id,
    p_user_id: NONE,
    p_guest_token: token,
    p_reason: reason as string,
  });
  if (r.error) throw r.error;
  return r.data;
};
async function session(token: string, paid = false) {
  const r = await db()
    .from("dining_sessions")
    .insert({
      table_id: tableId,
      table_code: "A01",
      guest_token: token,
      access_expires_at: new Date(Date.now() - 3_600_000).toISOString(),
      payment_status: paid ? "paid" : "unpaid",
    })
    .select("id")
    .single();
  if (r.error) throw r.error;
  return r.data.id;
}
const round = (token: string, sessionId: string, status = "done") =>
  order(token, {
    mode: "dinein",
    table_no: "A01",
    branch_id: null,
    dining_session_id: sessionId,
    status,
    payment_status: "offline",
  });
const history = async (token: string, tab: string, limit = 21, offset = 0, query = "") => {
  const r = await db().rpc("order_history", {
    p_user_id: NONE,
    p_guest_token: token,
    p_tab: tab,
    p_mode: "all",
    p_since: NONE,
    p_query: query,
    p_dish_ids: [],
    p_offset: offset,
    p_limit: limit,
  });
  if (r.error) throw r.error;
  return r.data;
};

describe.skipIf(!enabled)("orders database rules", () => {
  beforeAll(async () => {
    const [branch, table] = await Promise.all([
      db().from("branches").select("id").eq("active", true).limit(1).single(),
      db().from("cafe_tables").select("id").eq("code", "A01").single(),
    ]);
    if (branch.error || table.error) throw branch.error ?? table.error;
    branchId = branch.data.id;
    tableId = table.data.id;
  });

  afterAll(async () => {
    for (const token of guests) {
      const hash=createHash("sha256").update(token).digest("hex");
      await db().from("notifications").delete().eq("guest_token_hash",hash);
      await db().from("announcement_reads").delete().eq("guest_token_hash",hash);
      const mine = await db().from("orders").select("id").eq("guest_token", token);
      const ids = (mine.data ?? []).map((o) => o.id);
      if (ids.length > 0) await db().from("order_payments").delete().in("order_id", ids);
      await db().from("orders").delete().eq("guest_token", token);
      await db().from("dining_sessions").delete().eq("guest_token", token);
    }
  });

  it("gives an unpaid online order a deadline and a copy of its branch, and dine-in neither deadline", async () => {
    const token = guest();
    const online = await order(token, {});
    const minutes =
      (new Date(online.payment_expires_at ?? 0).getTime() - new Date(online.created_at).getTime()) /
      60_000;
    expect(minutes).toBe(30);
    expect(online.branch_snapshot).toMatchObject({ name_en: expect.any(String) });
    const dine = await round(token, await session(token), "preparing");
    expect(dine.payment_expires_at).toBeNull();
  });

  it("refuses payment once the time has run out, and never both pays and expires an order", async () => {
    const token = guest();
    const late = await order(token, {});
    await overdue(late.id);
    expect(await pay(late.id, token)).toBe("expired");
    expect(await pay(late.id, token)).toBe("expired");
    const after = await read(late.id);
    expect([after.status, after.payment_status, after.cancel_reason]).toEqual([
      "cancelled",
      "void",
      "payment_expired",
    ]);
    const paid = await db()
      .from("order_payments")
      .select("id")
      .eq("order_id", late.id)
      .eq("outcome", "paid");
    expect(paid.data).toHaveLength(0);

    // An order still in time, paid while expiry runs alongside: it is paid, exactly once.
    const fresh = await order(token, TOMORROW);
    const [a, b] = await Promise.all([pay(fresh.id, token), pay(fresh.id, token), expire(token)]);
    expect([a, b].sort()).toEqual(["already_paid", "paid"]);
    const kept = await read(fresh.id);
    expect(kept.payment_status).toBe("paid");
    expect(kept.status).not.toBe("cancelled");
    const rows = await db()
      .from("order_payments")
      .select("id")
      .eq("order_id", fresh.id)
      .eq("outcome", "paid");
    expect(rows.data).toHaveLength(1);

    // An overdue order, paid and expired at the same moment: expired, and never charged.
    const racing = await order(token, {});
    await overdue(racing.id);
    const [p] = await Promise.all([pay(racing.id, token), expire(token)]);
    expect(p).toBe("expired");
    expect((await read(racing.id)).payment_status).toBe("void");
  });

  it("expires only the caller's own overdue online orders, never dine-in or someone else's", async () => {
    const mine = guest();
    const other = guest();
    const lateMine = await order(mine, {});
    const inTime = await order(mine, {});
    const lateOther = await order(other, {});
    const dine = await round(mine, await session(mine), "preparing");
    await overdue(lateMine.id);
    await overdue(lateOther.id);
    expect(await expire(mine)).toBe(1);
    expect(await expire(mine)).toBe(0);
    expect((await read(lateMine.id)).status).toBe("cancelled");
    expect((await read(inTime.id)).status).toBe("awaiting_payment");
    expect((await read(lateOther.id)).status).toBe("awaiting_payment");
    expect((await read(dine.id)).status).toBe("preparing");
  });

  it("keeps the cancellation reason, refunds once, and ignores a reason it does not know", async () => {
    const token = guest();
    const paid = await order(token, TOMORROW);
    expect(await pay(paid.id, token)).toBe("paid");
    const [first, second] = await Promise.all([
      cancel(paid.id, token, "long_wait"),
      cancel(paid.id, token, "long_wait"),
    ]);
    expect([first, second].sort()).toEqual(["already_cancelled", "cancelled"]);
    const after = await read(paid.id);
    expect([after.payment_status, after.cancel_reason]).toEqual(["refunded", "long_wait"]);
    const refunds = await db()
      .from("order_payments")
      .select("amount")
      .eq("order_id", paid.id)
      .eq("outcome", "refunded");
    expect(refunds.data).toEqual([{ amount: 12 }]);

    const unpaid = await order(token, {});
    expect(await cancel(unpaid.id, token, "<script>")).toBe("cancelled");
    const voided = await read(unpaid.id);
    expect([voided.payment_status, voided.cancel_reason]).toEqual(["void", null]);
  });

  it("lets only the owner cancel or pay an order", async () => {
    const token = guest();
    const mine = await order(token, {});
    const stranger = guest();
    expect(await pay(mine.id, stranger)).toBe("not_found");
    expect(await cancel(mine.id, stranger, null)).toBe("not_found");
    expect((await read(mine.id)).status).toBe("awaiting_payment");
  });

  it("takes one rating per collected order and one per paid dining visit", async () => {
    const token = guest();
    const collected = await order(token, { status: "done", payment_status: "paid" });
    const rate = (id: string, who = token) =>
      db().rpc("review_order", {
        p_order_id: id,
        p_user_id: NONE,
        p_guest_token: who,
        p_rating_order: 5,
        p_rating_delivery: 4,
        p_comment: "Lovely",
      });
    expect((await rate(collected.id, guest())).data).toBe("not_found");
    expect((await rate(collected.id)).data).toBe("saved");
    expect((await rate(collected.id)).data).toBe("already");
    const waiting = await order(token, { status: "confirmed", payment_status: "paid" });
    expect((await rate(waiting.id)).data).toBe("not_allowed");

    const unpaid = await session(token);
    await round(token, unpaid);
    const rateVisit = (id: string, who = token) =>
      db().rpc("review_dining_session", {
        p_session_id: id,
        p_user_id: NONE,
        p_guest_token: who,
        p_rating_food: 5,
        p_rating_experience: 5,
        p_comment: "",
      });
    expect((await rateVisit(unpaid)).data).toBe("not_allowed");
    const paid = await session(token, true);
    await round(token, paid);
    expect((await rateVisit(paid, guest())).data).toBe("not_found");
    const both = await Promise.all([rateVisit(paid), rateVisit(paid)]);
    expect(both.map((r) => r.data).sort()).toEqual(["already", "saved"]);
  });

  it("counts a dining visit as one entry before paging, and never mixes customers at a table", async () => {
    const mine = guest();
    const neighbour = guest();
    const visit = await session(mine);
    await round(mine, visit);
    await round(mine, visit);
    await round(mine, visit);
    await order(mine, { status: "confirmed", payment_status: "paid" });
    await order(mine, { status: "preparing", payment_status: "paid" });
    // Someone else, same table, their own visit.
    await round(neighbour, await session(neighbour));

    const all = await history(mine, "ongoing");
    expect(all).toHaveLength(3);
    const dining = all.find((g) => g.group_key === visit);
    expect(Array.isArray(dining?.orders) ? dining.orders.length : 0).toBe(3);
    expect(JSON.stringify(all)).not.toContain(neighbour);
    expect(JSON.stringify(all)).not.toContain(mine);

    // Two entries per page: the three rounds take one place, not three.
    const page1 = await history(mine, "ongoing", 2, 0);
    const page2 = await history(mine, "ongoing", 2, 2);
    expect(page1).toHaveLength(2);
    expect(page2).toHaveLength(1);
    const keys = [...page1, ...page2].map((g) => g.group_key);
    expect(new Set(keys).size).toBe(3);

    // Served but unpaid stays ongoing even though table access ran out; paying completes it.
    expect((await history(mine, "completed")).length).toBe(0);
    const paid = await db().rpc("confirm_dining_payment", { p_session_id: visit });
    expect(paid.data).toBe(true);
    const done = await history(mine, "completed");
    expect(done.map((g) => g.group_key)).toEqual([visit]);
    expect((await history(mine, "ongoing")).map((g) => g.group_key)).not.toContain(visit);
  });

  it("sorts cancelled and failed orders apart and finds orders by number", async () => {
    const token = guest();
    await order(token, { status: "cancelled", payment_status: "void", order_no: "T-CANCEL" });
    await order(token, {
      mode: "delivery",
      status: "delivery_failed",
      payment_status: "paid",
      order_no: "T-FAILED",
    });
    await order(token, { status: "done", payment_status: "paid", order_no: "T-DONE" });
    expect((await history(token, "cancelled")).length).toBe(2);
    expect((await history(token, "completed")).length).toBe(1);
    expect((await history(token, "cancelled", 21, 0, "T-FAIL")).length).toBe(1);
    expect((await history(token, "cancelled", 21, 0, "nothing-like-this")).length).toBe(0);
  });
});
