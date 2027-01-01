import { describe, it, expect, afterAll, vi } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { mytClock } from "@/lib/pickup";
vi.setConfig({ testTimeout: 20000, hookTimeout: 60000 });
const enabled = process.env["MEMBERSHIP_DB_TEST"] === "1";
let client: ReturnType<typeof createClient<Database>> | undefined;
const db = () =>
  (client ??= createClient<Database>(
    process.env["SUPABASE_URL"]!,
    process.env["SUPABASE_SERVICE_ROLE_KEY"]!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  ));
const ids: string[] = [];
async function member() {
  const id = crypto.randomUUID();
  ids.push(id);
  const r = await db().rpc("ensure_member", {
    p_user_id: id,
    p_email: "",
    p_name: "Membership rule test",
  });
  if (r.error) throw r.error;
  return id;
}
async function row(id: string) {
  const r = await db().from("profiles").select("*").eq("id", id).single();
  if (r.error) throw r.error;
  return r.data;
}
async function spend(id: string, amount: number, date: string) {
  const r = await db()
    .from("orders")
    .insert({
      user_id: id,
      mode: "pickup",
      pickup_when: "asap",
      order_no: "TEST",
      status: "done",
      payment_status: "paid",
      lines: [],
      subtotal: amount,
      total: amount,
      qualified_at: date,
      completed_at: date,
      points_status: "awarded",
    });
  if (r.error) throw r.error;
}
async function evalMember(id: string) {
  const r = await db().rpc("evaluate_membership", { p_user_id: id });
  if (r.error) throw r.error;
}
describe.skipIf(!enabled)("membership database transactions", () => {
  afterAll(async () => {
    for (const id of ids) {
      for (const table of [
        "notifications",
        "announcement_reads",
        "points_ledger",
        "reward_redemptions",
        "membership_history",
        "orders",
        "coupons",
        "dining_sessions",
      ] as const) {
        const r = await db().from(table).delete().eq("user_id", id);
        if (r.error) throw r.error;
      }
      const r = await db().from("profiles").delete().eq("id", id);
      if (r.error) throw r.error;
    }
  }, 60000);
  it("welcome is once only and existing balance is preserved by evaluation", async () => {
    const id = await member();
    expect((await row(id)).points).toBe(50);
    await db().rpc("ensure_member", { p_user_id: id, p_email: "", p_name: "Membership rule test" });
    await evalMember(id);
    expect((await row(id)).points).toBe(50);
    const c = await db().from("coupons").select("*").eq("user_id", id);
    expect(c.data?.length).toBe(2);
  });
  it("upgrades skip tiers and retain the active tier when qualifying spend is refunded", async () => {
    const id = await member();
    await spend(id, 800, new Date().toISOString());
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("blossom");
    const o = await db().from("orders").select("id").eq("user_id", id).single();
    await db().from("orders").update({ payment_status: "refunded" }).eq("id", o.data!.id);
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("blossom");
  });
  it("Blossom with RM400 downgrades to Honey without resetting spend and upgrades at RM700", async () => {
    const id = await member();
    const end = new Date(Date.now() - 86400000).toISOString();
    await spend(id, 400, new Date(Date.now() - 30 * 86400000).toISOString());
    await db().from("profiles").update({ tier_code: "blossom", tier_expires_at: end }).eq("id", id);
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("honey");
    const s = await db().rpc("membership_snapshot", { p_user_id: id });
    expect((s.data as { rolling_spend: number }).rolling_spend).toBe(400);
    await spend(id, 300, new Date().toISOString());
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("blossom");
  });
  it("missed annual renewals downgrade one tier per cycle", async () => {
    const id = await member();
    await db()
      .from("profiles")
      .update({
        tier_code: "royal",
        tier_expires_at: new Date(Date.now() - 400 * 86400000).toISOString(),
      })
      .eq("id", id);
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("honey");
  });
  it("points expire once and redemption cannot use expired points", async () => {
    const id = await member();
    await db()
      .from("points_ledger")
      .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("user_id", id);
    const r = await db().rpc("redeem_reward", {
      p_user_id: id,
      p_reward_code: "rm3",
      p_request_id: crypto.randomUUID(),
    });
    expect((r.data as { status: string }).status).toBe("insufficient_points");
    expect((await row(id)).points).toBe(0);
    await evalMember(id);
    const e = await db()
      .from("points_ledger")
      .select("*")
      .eq("user_id", id)
      .eq("entry_type", "expire");
    expect(e.data?.length).toBe(1);
  });
  it("concurrent redemption and retry spend points and issue a voucher only once", async () => {
    const id = await member();
    await db().rpc("grant_points", {
      p_user_id: id,
      p_points: 100,
      p_type: "bonus",
      p_reason: "test",
      p_order_id: null as unknown as string,
    });
    const request = crypto.randomUUID();
    const r = await Promise.all(
      Array.from({ length: 3 }, () =>
        db().rpc("redeem_reward", { p_user_id: id, p_reward_code: "rm3", p_request_id: request }),
      ),
    );
    expect(r.every((x) => !x.error)).toBe(true);
    expect((await row(id)).points).toBe(50);
    const red = await db().from("reward_redemptions").select("*").eq("user_id", id);
    expect(red.data?.length).toBe(1);
    expect(
      new Date(
        (await db().from("coupons").select("expires_at").eq("id", red.data![0]!.coupon_id).single())
          .data!.expires_at!,
      ).getTime() - Date.now(),
    ).toBeGreaterThan(29 * 86400000);
  });
  it("different simultaneous redemptions never overspend", async () => {
    const id = await member();
    await db().rpc("grant_points", {
      p_user_id: id,
      p_points: 100,
      p_type: "bonus",
      p_reason: "test",
      p_order_id: null as unknown as string,
    });
    const r = await Promise.all(
      Array.from({ length: 2 }, () =>
        db().rpc("redeem_reward", {
          p_user_id: id,
          p_reward_code: "rm3",
          p_request_id: crypto.randomUUID(),
        }),
      ),
    );
    expect(r.filter((x) => (x.data as { status: string }).status === "redeemed")).toHaveLength(1);
    expect((await row(id)).points).toBe(50);
  });
  it("birthday is locked, issued once and an unused voucher swaps after upgrade", async () => {
    const id = await member();
    const today = mytClock(Date.now()).date.slice(5);
    await db()
      .from("profiles")
      .update({
        tier_code: "honey",
        tier_expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
      })
      .eq("id", id);
    const args = {
      p_user_id: id,
      p_display_name: "Bear",
      p_full_name: "",
      p_phone: null as unknown as string,
      p_avatar: "bear2",
      p_dob: `2000-${today}`,
    };
    const r = await db().rpc("update_member_profile", args);
    expect(r.data).toBe("saved");
    expect((await db().rpc("update_member_profile", { ...args, p_dob: "2001-01-01" })).data).toBe(
      "dob_locked",
    );
    await evalMember(id);
    let c = await db().from("coupons").select("*").eq("user_id", id).eq("source", "birthday");
    expect(c.data?.length).toBe(1);
    await spend(id, 800, new Date().toISOString());
    await evalMember(id);
    c = await db().from("coupons").select("*").eq("user_id", id).eq("source", "birthday");
    expect(c.data?.length).toBe(2);
    expect(c.data?.filter((x) => !x.voided_at)[0]?.reward_code).toBe("bday_drink");
  });
  it("Dine-in snapshots the multiplier and awards the ledger once at payment", async () => {
    const id = await member();
    await db()
      .from("profiles")
      .update({
        tier_code: "honey",
        tier_expires_at: new Date(Date.now() + 365 * 86400000).toISOString(),
      })
      .eq("id", id);
    const request = crypto.randomUUID();
    const args = {
      p_user_id: id,
      p_guest_token: null as unknown as string,
      p_table_no: "A01",
      p_mode: "dinein",
      p_pickup_when: "asap",
      p_lines: [
        {
          dishId: "latte",
          key: "latte",
          choices: {},
          qty: 1,
          unitPrice: 22,
          base: 22,
          cat: "coffee",
          top: 0,
        },
      ],
      p_subtotal: 22,
      p_coupon_id: null as unknown as string,
      p_request_id: request,
    };
    const r = await db().rpc("place_order", args);
    if (r.error) throw r.error;
    expect(r.data!.points_earned).toBe(26);
    expect((await row(id)).points).toBe(50);
    await db().rpc("place_order", args);
    const session = r.data!.dining_session_id!;
    expect((await db().rpc("confirm_dining_payment", { p_session_id: session })).data).toBe(true);
    expect((await db().rpc("confirm_dining_payment", { p_session_id: session })).data).toBe(false);
    expect((await row(id)).points).toBe(76);
    const e = await db()
      .from("points_ledger")
      .select("*")
      .eq("order_id", r.data!.id)
      .eq("entry_type", "earn");
    expect(e.data?.length).toBe(1);
  });
  it("refunding a completed order removes its points once without taking the protected tier away", async () => {
    const id = await member();
    await spend(id, 300, new Date().toISOString());
    const o = (await db().from("orders").select("id").eq("user_id", id).single()).data!;
    await db().rpc("grant_points", {
      p_user_id: id,
      p_points: 300,
      p_type: "earn",
      p_reason: "order",
      p_order_id: o.id,
    });
    await evalMember(id);
    expect((await row(id)).tier_code).toBe("honey");
    await db().from("orders").update({ payment_status: "refunded" }).eq("id", o.id);
    expect((await row(id)).points).toBe(50);
    await db().from("orders").update({ payment_status: "refunded" }).eq("id", o.id);
    const c = await db()
      .from("points_ledger")
      .select("id")
      .eq("order_id", o.id)
      .eq("entry_type", "clawback");
    expect(c.data?.length).toBe(1);
    expect((await row(id)).tier_code).toBe("honey");
  });
  it("All history includes pending orders without changing points balances", async () => {
    const id = await member();
    const r = await db()
      .from("orders")
      .insert({
        user_id: id,
        mode: "pickup",
        pickup_when: "asap",
        order_no: "TEST",
        status: "confirmed",
        payment_status: "paid",
        lines: [],
        subtotal: 22,
        total: 22,
        points_earned: 22,
        points_status: "pending",
      });
    if (r.error) throw r.error;
    const history = await db().rpc("member_points_history", {
      p_user_id: id,
      p_filter: "all",
      p_offset: 0,
      p_limit: 21,
    });
    expect(history.data?.some((e) => e.entry_type === "pending" && e.points === 22)).toBe(true);
    expect((await row(id)).points).toBe(50);
  });
});
