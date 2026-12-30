import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type { Database } from "@/integrations/supabase/types";
import { feedSchema } from "@/lib/notifications";
import type { Owner } from "@/lib/order-history.server";
import { MAX_PHOTO_BYTES, type Category } from "@/lib/support";
import {
  addMessage,
  closeTicket,
  listTickets,
  markRead,
  removePhoto,
  submitFeedback,
  submitTicket,
  ticketDetail,
  uploadPhoto,
} from "@/lib/support.server";

// Needs a throwaway database: SUPPORT_DB_TEST=1 bunx vitest run src/test/support.integration.test.ts
// Everything it creates belongs to throwaway guests and members and is removed afterwards.
vi.setConfig({ testTimeout: 40_000, hookTimeout: 90_000 });
const enabled = process.env["SUPPORT_DB_TEST"] === "1";

type Db = ReturnType<typeof createClient<Database>>;
let cached: Db | undefined;
const db = () =>
  (cached ??= createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_SERVICE_ROLE_KEY"]!, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));
const NONE = null as unknown as string;
const guests: string[] = [];
const members: string[] = [];
let tableId = "";
let branchId = "";
let staffId = "";

const guest = (): Owner => {
  const id = crypto.randomUUID();
  guests.push(id);
  return { userId: null, guestToken: id };
};
async function member(): Promise<Owner> {
  const id = crypto.randomUUID();
  members.push(id);
  const r = await db().rpc("ensure_member", { p_user_id: id, p_email: NONE, p_name: "Support Test" });
  if (r.error) throw r.error;
  return { userId: id, guestToken: null };
}
type OrderInsert = Database["public"]["Tables"]["orders"]["Insert"];
const LINES = [
  { dishId: "latte", qty: 2, name: { en: "Latte", zh: "拿铁" } },
  { dishId: "bun", qty: 1, name: { en: "Bun", zh: "面包" } },
];
async function order(owner: Owner, over: Partial<OrderInsert> = {}) {
  const r = await db()
    .from("orders")
    .insert({
      mode: "pickup",
      pickup_when: "asap",
      user_id: owner.userId,
      guest_token: owner.userId ? null : owner.guestToken,
      branch_id: branchId,
      order_no: "SUPPORTTEST",
      status: "done",
      payment_status: "paid",
      lines: LINES,
      subtotal: 30,
      total: 30,
      ...over,
    })
    .select()
    .single();
  if (r.error) throw r.error;
  return r.data;
}
async function visit(owner: Owner) {
  const r = await db()
    .from("dining_sessions")
    .insert({
      table_id: tableId,
      table_code: "A01",
      user_id: owner.userId,
      guest_token: owner.userId ? null : owner.guestToken,
      access_expires_at: new Date(Date.now() - 3_600_000).toISOString(),
      payment_status: "unpaid",
    })
    .select("id")
    .single();
  if (r.error) throw r.error;
  return r.data.id;
}
const ask = (
  owner: Owner,
  over: Partial<Parameters<typeof submitTicket>[1]> & { category?: Category } = {},
) =>
  submitTicket(owner, {
    requestId: crypto.randomUUID(),
    category: "other",
    subject: "Help please",
    body: "Something went wrong with this.",
    orderId: null,
    items: [],
    resolution: null,
    attachments: [],
    parent: null,
    force: false,
    ...over,
  });
async function saved(owner: Owner, over: Parameters<typeof ask>[1] = {}) {
  const r = await ask(owner, over);
  if (!r.ok) throw new Error(`enquiry not saved: ${r.error}`);
  return r.id;
}
async function staff(ticket: string, body: string | null, status: string | null = null) {
  const r = await db().rpc("support_staff_update", {
    p_ticket: ticket,
    p_staff: staffId,
    p_body: body as string,
    p_status: status as string,
    p_request_id: crypto.randomUUID(),
  });
  if (r.error) throw r.error;
  return r.data;
}
const say = (owner: Owner, ticketId: string, over: Partial<Parameters<typeof addMessage>[1]> = {}) =>
  addMessage(owner, { ticketId, requestId: crypto.randomUUID(), body: "One more detail.", attachments: [], reopen: false, ...over });
const row = async (id: string) => {
  const r = await db().from("support_tickets").select().eq("id", id).single();
  if (r.error) throw r.error;
  return r.data;
};
const detail = async (owner: Owner, id: string) => {
  const d = await ticketDetail(owner, id, null, 51);
  if (!d) throw new Error("enquiry not readable by its owner");
  return d;
};
async function feed(owner: Owner) {
  const r = await db().rpc("notification_feed", {
    p_user: owner.userId as string,
    p_guest: owner.guestToken as string,
    p_tab: "support",
    p_limit: 51,
    p_before: NONE,
    p_before_id: NONE,
  });
  if (r.error) throw r.error;
  return feedSchema.parse(r.data);
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const chunk = (type: string, data: number[]) => [...u32(data.length), ...[...type].map((c) => c.charCodeAt(0)), ...data, 0, 0, 0, 0];
const picture = () =>
  new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...chunk("IHDR", [...u32(8), ...u32(8), 8, 2, 0, 0, 0]),
    ...chunk("IDAT", [1, 2, 3]),
    ...chunk("IEND", []),
  ]);
/** Only what the upload reads from a chosen file. */
const file = (bytes: Uint8Array, size = bytes.length) =>
  ({ size, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) }) as unknown as File;
async function photo(owner: Owner) {
  const r = await uploadPhoto(owner, file(picture()));
  if (!r.ok) throw new Error(`photo not kept: ${r.error}`);
  return r.id;
}

describe.skipIf(!enabled)("customer support database rules", () => {
  beforeAll(async () => {
    const [branch, table] = await Promise.all([
      db().from("branches").select("id").eq("active", true).limit(1).single(),
      db().from("cafe_tables").select("id").eq("code", "A01").single(),
    ]);
    if (branch.error || table.error) throw branch.error ?? table.error;
    branchId = branch.data.id;
    tableId = table.data.id;
    staffId = (await member()).userId!;
    const role = await db().from("user_roles").insert({ user_id: staffId, role: "admin" });
    if (role.error) throw role.error;
  });

  afterAll(async () => {
    const hashes = guests.map((g) => createHash("sha256").update(g).digest("hex"));
    for (const [column, ids] of [["guest_token", guests], ["user_id", members]] as const) {
      if (ids.length === 0) continue;
      const photos = await db().from("support_attachments").select("object_path").in(column, ids);
      if (photos.data?.length) await db().storage.from("support-attachments").remove(photos.data.map((p) => p.object_path));
      await db().from("support_attachments").delete().in(column, ids);
      await db().from("support_tickets").delete().in(column, ids);
      await db().from("support_feedback").delete().in(column, ids);
      const mine = await db().from("orders").select("id").in(column, ids);
      if (mine.data?.length) await db().from("order_payments").delete().in("order_id", mine.data.map((o) => o.id));
      await db().from("orders").delete().in(column, ids);
      await db().from("dining_sessions").delete().in(column, ids);
    }
    for (const table of ["notifications", "announcement_reads"] as const) {
      if (hashes.length) await db().from(table).delete().in("guest_token_hash", hashes);
      if (members.length) await db().from(table).delete().in("user_id", members);
    }
    if (members.length) {
      await db().from("user_roles").delete().in("user_id", members);
      await db().from("staff_members").delete().in("user_id", members);
      for (const table of ["points_ledger", "membership_history", "coupons"] as const) {
        await db().from(table).delete().in("user_id", members);
      }
      await db().from("profiles").delete().in("id", members);
    }
  });

  it("saves one enquiry when the same submission arrives several times at once", async () => {
    const g = guest();
    const requestId = crypto.randomUUID();
    const results = await Promise.all([1, 2, 3].map(() => ask(g, { requestId })));
    expect(results.every((r) => r.ok)).toBe(true);
    expect(new Set(results.map((r) => (r.ok ? r.id : ""))).size).toBe(1);
    const list = await listTickets(g, "all", null, 21);
    expect(list.total).toBe(1);
    expect((await detail(g, list.items[0]!.id)).messages).toHaveLength(1);
  });

  it("points to the open enquiry about the same order and issue instead of making a second one", async () => {
    const g = guest();
    const o = await order(g);
    const first = await saved(g, { category: "late", orderId: o.id });
    const again = await ask(g, { category: "late", orderId: o.id });
    expect(again).toMatchObject({ ok: false, error: "existing", id: first });
    // A different issue, or the customer insisting, is a separate enquiry.
    expect((await ask(g, { category: "quality", orderId: o.id })).ok).toBe(true);
    expect((await ask(g, { category: "late", orderId: o.id, force: true })).ok).toBe(true);
    expect((await listTickets(g, "all", null, 21)).total).toBe(3);
  });

  it("saves a repeated message once", async () => {
    const g = guest();
    const id = await saved(g);
    const requestId = crypto.randomUUID();
    const sent = await Promise.all([say(g, id, { requestId }), say(g, id, { requestId }), say(g, id, { requestId })]);
    expect(sent.every((r) => r.ok)).toBe(true);
    expect((await detail(g, id)).messages).toHaveLength(2);
  });

  it("keeps guests' and members' enquiries apart", async () => {
    const a = guest();
    const b = guest();
    const m = await member();
    const n = await member();
    const guestTicket = await saved(a);
    const memberTicket = await saved(m);
    for (const [stranger, id] of [[b, guestTicket], [m, guestTicket], [a, memberTicket], [n, memberTicket]] as const) {
      expect(await ticketDetail(stranger, id, null, 31)).toBeNull();
      expect(await say(stranger, id)).toEqual({ ok: false, error: "not_found" });
      expect(await closeTicket(stranger, id, "withdraw")).toEqual({ ok: false, error: "not_found" });
    }
    expect((await listTickets(b, "all", null, 21)).total).toBe(0);
    expect((await listTickets(n, "all", null, 21)).total).toBe(0);
    expect((await row(guestTicket)).status).toBe("submitted");
    // No owner, or both halves at once, is never accepted.
    expect((await ask({ userId: null, guestToken: null })).ok).toBe(false);
    expect((await ask({ userId: m.userId, guestToken: a.guestToken })).ok).toBe(false);
  });

  it("gives the public key no way to read or call support", async () => {
    const g = guest();
    const id = await saved(g);
    const anon = createClient<Database>(process.env["SUPABASE_URL"]!, process.env["SUPABASE_PUBLISHABLE_KEY"]!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    for (const table of ["support_tickets", "support_messages", "support_attachments", "support_feedback"] as const) {
      const r = await anon.from(table).select("id").limit(5);
      expect(r.data ?? []).toHaveLength(0);
    }
    const call = await anon.rpc("support_ticket_detail", {
      p_user: NONE,
      p_guest: g.guestToken!,
      p_ticket: id,
      p_before: NONE,
      p_before_id: NONE,
      p_limit: 5,
    });
    expect(call.error).not.toBeNull();
    expect((await anon.storage.from("support-attachments").list()).data ?? []).toHaveLength(0);
  });

  it("ties an enquiry to the customer's own order and personal dining visit only", async () => {
    const g = guest();
    const other = guest();
    const sessionId = await visit(g);
    const round = await order(g, {
      mode: "dinein",
      table_no: "A01",
      branch_id: null,
      dining_session_id: sessionId,
      payment_status: "offline",
    });
    const id = await saved(g, { category: "bill", orderId: round.id });
    expect(await row(id)).toMatchObject({ order_id: round.id, dining_session_id: sessionId });

    const pickup = await order(g);
    const withItems = await saved(g, {
      category: "missing_item",
      orderId: pickup.id,
      items: [{ orderId: pickup.id, line: 0, qty: 2 }],
    });
    expect(await row(withItems)).toMatchObject({ order_id: pickup.id, branch_id: branchId, dining_session_id: null });
    expect((await detail(g, withItems)).items).toEqual([expect.objectContaining({ qty: 2, orderNo: "SUPPORTTEST" })]);

    // Someone else's order, an issue that does not fit, or more items than were ordered are refused.
    expect(await ask(other, { category: "late", orderId: pickup.id })).toEqual({ ok: false, error: "not_found" });
    expect(await ask(g, { category: "bill", orderId: pickup.id })).toEqual({ ok: false, error: "invalid" });
    expect(await ask(g, { category: "wrong_item", orderId: pickup.id })).toEqual({ ok: false, error: "invalid" });
    expect(
      await ask(g, { category: "wrong_item", orderId: pickup.id, items: [{ orderId: pickup.id, line: 0, qty: 3 }] }),
    ).toEqual({ ok: false, error: "invalid" });
    expect(await ask(g, { category: "late" })).toEqual({ ok: false, error: "invalid" });
    expect(await ask(g, { category: "points" })).toEqual({ ok: false, error: "invalid" });
  });

  it("reopens a resolved enquiry within seven days and keeps the whole conversation", async () => {
    const g = guest();
    const id = await saved(g);
    await staff(id, "We have looked into it.", "resolved");
    expect((await detail(g, id)).ticket).toMatchObject({ status: "resolved", resolution: "We have looked into it." });
    // A plain message does not reopen by accident.
    expect(await say(g, id)).toEqual({ ok: false, error: "resolved" });
    await db().from("support_tickets").update({ resolved_at: new Date(Date.now() - 6 * 86_400_000).toISOString() }).eq("id", id);
    expect(await say(g, id, { reopen: true, body: "It is still not right." })).toEqual({ ok: true, reopened: true });
    const after = await detail(g, id);
    expect(after.ticket.status).toBe("in_review");
    expect(after.messages.map((m) => m.body).reverse()).toEqual([
      "Something went wrong with this.",
      "We have looked into it.",
      "It is still not right.",
    ]);
    expect(after.events.map((e) => e.event)).toEqual(["submitted", "resolved", "reopened"]);
    expect((await row(id)).reopen_count).toBe(1);
  });

  it("closes a resolved enquiry after seven days and links the follow-up to it", async () => {
    const g = guest();
    const o = await order(g);
    const id = await saved(g, { category: "quality", orderId: o.id });
    // While it is still open, a follow-up is refused: the conversation continues where it is.
    expect(await ask(g, { parent: id })).toEqual({ ok: false, error: "parent_open" });
    await staff(id, "Sorry about that — noted for the kitchen.", "resolved");
    await db().from("support_tickets").update({ resolved_at: new Date(Date.now() - 8 * 86_400_000).toISOString() }).eq("id", id);
    expect(await say(g, id, { reopen: true })).toEqual({ ok: false, error: "too_late" });

    const closed = await detail(g, id);
    expect(closed.ticket).toMatchObject({ status: "closed", closeReason: "expired" });
    expect(await say(g, id)).toEqual({ ok: false, error: "closed" });

    const follow = await saved(g, { parent: id, body: "Following up on my earlier enquiry." });
    expect(await row(follow)).toMatchObject({ parent_ticket_id: id, order_id: o.id });
    expect((await detail(g, follow)).ticket.parent).toMatchObject({ id });
    const original = await detail(g, id);
    expect(original.ticket.followUps.map((f) => f.id)).toEqual([follow]);
    expect(original.messages).toHaveLength(2);
    expect(original.events.map((e) => e.event)).toEqual(["submitted", "resolved", "closed"]);
    // Another customer cannot attach a follow-up to it.
    expect(await ask(guest(), { parent: id })).toEqual({ ok: false, error: "not_found" });
  });

  it("lets the customer withdraw or confirm, which only closes the conversation", async () => {
    const g = guest();
    const open = await saved(g);
    expect(await closeTicket(g, open, "confirm")).toEqual({ ok: false, error: "not_allowed" });
    expect(await closeTicket(g, open, "withdraw")).toEqual({ ok: true });
    expect(await closeTicket(g, open, "withdraw")).toEqual({ ok: true });
    expect(await row(open)).toMatchObject({ status: "closed", close_reason: "withdrawn" });
    const done = await saved(g);
    await staff(done, "All sorted.", "resolved");
    expect(await closeTicket(g, done, "withdraw")).toEqual({ ok: false, error: "not_allowed" });
    expect(await closeTicket(g, done, "confirm")).toEqual({ ok: true });
    expect(await row(done)).toMatchObject({ status: "closed", close_reason: "confirmed" });
    expect((await detail(g, done)).messages).toHaveLength(2);
  });

  it("acknowledges general feedback once, apart from enquiries and order ratings", async () => {
    const g = guest();
    const o = await order(g);
    const requestId = crypto.randomUUID();
    const input = { requestId, topic: "idea" as const, body: "More matcha desserts please!" };
    expect(await Promise.all([submitFeedback(g, input), submitFeedback(g, input)])).toEqual([true, true]);
    const kept = await db().from("support_feedback").select("id, topic").eq("guest_token", g.guestToken!);
    expect(kept.data).toHaveLength(1);
    // No enquiry, no conversation, no notification, and the order's rating is untouched.
    expect((await listTickets(g, "all", null, 21)).total).toBe(0);
    expect((await feed(g)).items.filter((n) => !n.announcement)).toHaveLength(0);
    const rated = await db().from("orders").select("*").eq("id", o.id).single();
    expect(rated.data).toEqual(o);
  });

  it("notifies the customer of replies and counts them until they are read", async () => {
    const g = guest();
    const quiet = guest();
    const id = await saved(g);
    expect((await feed(g)).items.map((n) => n.event_type)).toEqual(["support_submitted"]);
    expect((await listTickets(g, "all", null, 0)).unreadTickets).toBe(0);

    await staff(id, "Could you tell us which branch?", "awaiting_customer");
    await staff(id, "And roughly what time?");
    const list = await listTickets(g, "all", null, 21);
    expect(list).toMatchObject({ unread: 2, unreadTickets: 1 });
    expect(list.items[0]).toMatchObject({ id, unread: 2, status: "awaiting_customer" });
    const events = (await feed(g)).items.map((n) => n.event_type);
    expect(events).toEqual(expect.arrayContaining(["support_info_requested", "support_reply", "support_submitted"]));
    expect((await feed(g)).counts.support).toBe(3);
    // Nobody else hears about it.
    expect((await feed(quiet)).counts.support).toBe(0);
    expect((await listTickets(quiet, "all", null, 0)).unreadTickets).toBe(0);

    const newest = (await detail(g, id)).messages[0]!;
    expect(await markRead(quiet, id, newest.id)).toBe(true);
    expect((await listTickets(g, "all", null, 0)).unreadTickets).toBe(1);
    expect(await markRead(g, id, newest.id)).toBe(true);
    expect((await listTickets(g, "all", null, 0))).toMatchObject({ unread: 0, unreadTickets: 0 });
    // Replying moves it back to the team.
    expect(await say(g, id)).toEqual({ ok: true, reopened: false });
    expect((await row(id)).status).toBe("in_review");
  });

  it("never changes an order, payment, refund, coupon or points", async () => {
    const m = await member();
    const coupon = await db().from("coupons").insert({ user_id: m.userId!, amount_off: 3, min_spend: 10 }).select().single();
    if (coupon.error) throw coupon.error;
    const o = await order(m, { coupon_id: coupon.data.id, discount: 3, total: 27, points_earned: 27 });
    const snapshot = async () => {
      const [ord, pay, prof, coupons, ledger] = await Promise.all([
        db().from("orders").select("*").eq("id", o.id).single(),
        db().from("order_payments").select("*").eq("order_id", o.id),
        db().from("profiles").select("*").eq("id", m.userId!).single(),
        db().from("coupons").select("*").eq("user_id", m.userId!).order("id"),
        db().from("points_ledger").select("*").eq("user_id", m.userId!).order("id"),
      ]);
      return { order: ord.data, payments: pay.data, profile: prof.data, coupons: coupons.data, ledger: ledger.data };
    };
    const before = await snapshot();

    const refund = await saved(m, { category: "refund", orderId: o.id, resolution: "refund_review" });
    const points = await saved(m, { category: "points", orderId: o.id });
    const couponIssue = await saved(m, { category: "coupon" });
    await staff(refund, "We are reviewing your refund request.", "awaiting_customer");
    await say(m, refund);
    await staff(refund, "Reviewed.", "resolved");
    await say(m, refund, { reopen: true });
    await staff(refund, "Reviewed again.", "resolved");
    await closeTicket(m, refund, "confirm");
    await closeTicket(m, points, "withdraw");
    await staff(couponIssue, null, "closed");

    expect(await snapshot()).toEqual(before);
  });

  it("keeps photos private, checked, removable and shown only through expiring links", async () => {
    const g = guest();
    const stranger = guest();
    // Refused before anything is stored.
    expect(await uploadPhoto(g, file(new TextEncoder().encode("GIF89a pretending to be a photo")))).toEqual({ ok: false, error: "unsupported" });
    expect(await uploadPhoto(g, file(picture(), MAX_PHOTO_BYTES + 1))).toEqual({ ok: false, error: "too_large" });
    expect(await uploadPhoto({ userId: null, guestToken: null }, file(picture()))).toEqual({ ok: false, error: "failed" });

    // A photo chosen and then removed leaves nothing behind.
    const dropped = await photo(g);
    const stored = await db().from("support_attachments").select("object_path").eq("id", dropped).single();
    expect(await removePhoto(stranger, dropped)).toBe(false);
    expect(await removePhoto(g, dropped)).toBe(true);
    expect((await db().from("support_attachments").select("id").eq("id", dropped)).data).toHaveLength(0);
    expect((await db().storage.from("support-attachments").download(stored.data!.object_path)).error).not.toBeNull();

    // Only the owner can send their own photos, three at most.
    const mine = await Promise.all([photo(g), photo(g), photo(g), photo(g)]);
    expect(await ask(stranger, { attachments: [mine[0]!] })).toEqual({ ok: false, error: "invalid" });
    expect(await ask(g, { attachments: mine })).toEqual({ ok: false, error: "invalid" });
    const id = await saved(g, { attachments: mine.slice(0, 2) });
    // Once sent, a photo stays with its message.
    expect(await removePhoto(g, mine[0]!)).toBe(false);

    const shown = (await detail(g, id)).messages[0]!.photos;
    expect(shown).toHaveLength(2);
    const url = shown[0]!.url!;
    expect(url).toContain("token=");
    expect(shown[0]).not.toHaveProperty("path");
    expect((await fetch(url)).status).toBe(200);
    // Without the signed part, or as someone else, there is no picture.
    expect((await fetch(url.split("?")[0]!)).ok).toBe(false);
    expect((await fetch(url.split("?")[0]!.replace("/object/sign/", "/object/public/"))).ok).toBe(false);
    expect(await ticketDetail(stranger, id, null, 31)).toBeNull();
    const bucket = await db().storage.getBucket("support-attachments");
    expect(bucket.data).toMatchObject({ public: false });
  });

  it("pages long lists without repeating or skipping enquiries", async () => {
    const g = guest();
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push(await saved(g, { body: `Enquiry number ${i} here.` }));
    const first = await listTickets(g, "all", null, 3);
    expect(first.items).toHaveLength(3);
    const last = first.items[1]!;
    const next = await listTickets(g, "all", { at: last.at, id: last.id }, 3);
    const seen = [...first.items.slice(0, 2), ...next.items].map((t) => t.id);
    expect(new Set(seen).size).toBe(5);
    expect(new Set(seen)).toEqual(new Set(ids));
    await closeTicket(g, ids[0]!, "withdraw");
    expect((await listTickets(g, "open", null, 21)).items).toHaveLength(4);
    expect((await listTickets(g, "closed", null, 21)).items.map((t) => t.id)).toEqual([ids[0]]);
  });
});
