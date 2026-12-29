import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { notificationFeed } from "@/lib/notifications.server";
import { readHistory, readOrderDetail } from "@/lib/order-history.server";
import { guestBills, guestData, linkBill } from "@/lib/orders.server";
import {
  addMessage,
  closeTicket,
  listTickets,
  photoLink,
  submitFeedback,
  submitTicket,
  ticketDetail,
  uploadPhoto,
} from "@/lib/support.server";

import {
  browser,
  confirmed,
  db,
  forget,
  join,
  must,
  newGuest,
  photo,
  scrambled,
  type Person,
} from "./people";
import { PLACES, dineIn, openBranch, pickup, removeBranch, type Owner } from "./test-orders";

// Needs a throwaway database: ORDERS_DB_TEST=1 bunx vitest run src/test/guest-bill.integration.test.ts
vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });
const enabled = process.env["ORDERS_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const NONE = null as unknown as string;
const times = <T>(n: number, run: (i: number) => T) => Array.from({ length: n }, (_, i) => run(i));
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

type Row = Record<string, unknown> & { id: string };
type Look = { table?: string; price?: number; coupon?: string };
const asGuest = (guest: string) => ({ userId: null, guestToken: guest });
const asMember = (who: Person) => ({ userId: who.id, guestToken: null });
const member = async () => {
  const person = await confirmed();
  await join(person, person.email);
  return person;
};
const round = async (owner: Owner, look?: Look) => {
  const order = must(await dineIn(owner, undefined, look));
  return { ...order, bill: order.dining_session_id! };
};
const link = (who: { id: string }, guest: string, bill: string) =>
  linkBill({ userId: who.id, guestToken: guest, billId: bill });
const pay = async (bill: string) =>
  must(await db().rpc("confirm_dining_payment", { p_session_id: bill }));
const kitchen = async (order: string, ...steps: string[]) => {
  for (const status of steps) {
    must(await db().from("orders").update({ status }).eq("id", order).select());
  }
};
const runOut = async (bill: string) =>
  must(
    await db()
      .from("dining_sessions")
      .update({ access_expires_at: new Date(Date.now() - 1000).toISOString() })
      .eq("id", bill)
      .select(),
  );
const billRow = async (id: string) =>
  must(await loose().from("dining_sessions").select("*").eq("id", id).single()) as Row;
const pointsOf = async (who: Person) =>
  must(await db().from("profiles").select("points").eq("id", who.id).single()).points;
const earnedBy = async (who: Person) =>
  must(
    await db()
      .from("points_ledger")
      .select("order_id, points")
      .eq("user_id", who.id)
      .eq("entry_type", "earn"),
  );
const ask = async (
  owner: { userId: string | null; guestToken: string | null },
  over: Partial<Parameters<typeof submitTicket>[1]> = {},
) => {
  const sent = await submitTicket(owner, {
    requestId: crypto.randomUUID(),
    category: over.orderId ? "quality" : "other",
    subject: "My toast was cold",
    body: "It was cold when it came.",
    orderId: null,
    items: [],
    resolution: null,
    attachments: [],
    parent: null,
    force: false,
    ...over,
  });
  if (!sent.ok) throw new Error(sent.error);
  return sent.id;
};

/** Every row kept for a guest's code or a member, table by table. */
async function kept(owner: Owner) {
  const [column, value] = owner.member
    ? ["user_id", owner.member]
    : ["guest_token", owner.guest ?? ""];
  const all = async (table: string, by: string, values: string[]) =>
    must(await loose().from(table).select("*").in(by, values).order("id")) as Row[];
  const [orders, bills, tickets, photos, feedback, notices] = await Promise.all([
    all("orders", column, [value]),
    all("dining_sessions", column, [value]),
    all("support_tickets", column, [value]),
    all("support_attachments", column, [value]),
    all("support_feedback", column, [value]),
    owner.member
      ? all("notifications", "user_id", [value])
      : all("notifications", "guest_token_hash", [scrambled(value)]),
  ]);
  const ids = tickets.map((t) => t.id);
  const [messages, events, items] = await Promise.all(
    ["support_messages", "support_ticket_events", "support_ticket_items"].map((table) =>
      all(table, "ticket_id", ids),
    ),
  );
  return {
    orders,
    bills,
    tickets,
    photos,
    feedback,
    // A member's welcome gift has a notice too, which has nothing to do with any bill.
    notices: notices.filter((n) => n["category"] !== "rewards"),
    messages,
    events,
    items,
  };
}
const without = (rows: Row[] | undefined, columns: string[]) =>
  (rows ?? []).map((row) =>
    Object.fromEntries(Object.entries(row).filter(([name]) => !columns.includes(name))),
  );
const OWNER = ["user_id", "guest_token", "guest_token_hash"];
const POINTS = ["points_earned", "points_multiplier", "points_status"];

describe.skipIf(!enabled)("a guest's table bill, linked to an account", () => {
  let branch = "";
  let staff = "";
  beforeAll(async () => {
    branch = await openBranch(PLACES.link);
    staff = (await member()).id;
    must(await db().from("user_roles").insert({ user_id: staff, role: "staff" }).select());
  });
  afterAll(async () => {
    await forget();
    if (branch) await removeBranch(branch);
  });
  const reply = async (ticket: string, body: string) =>
    must(
      await db().rpc("support_staff_update", { p_ticket: ticket, p_staff: staff, p_body: body }),
    );

  describe("what moves", () => {
    it("is the bill with its rounds: only the owner and the points change", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const first = await round({ guest });
      const second = await round({ guest }, { price: 45 });
      await kitchen(first.id, "ready", "done");
      const before = await kept({ guest });
      expect(second.bill).toBe(first.bill);

      expect(await link(mei, guest, first.bill)).toEqual({ ok: true });

      const after = await kept({ member: mei.id });
      expect(without(after.orders, [...OWNER, ...POINTS])).toEqual(
        without(before.orders, [...OWNER, ...POINTS]),
      );
      expect(without(after.bills, OWNER)).toEqual(without(before.bills, OWNER));
      for (const order of after.orders) {
        expect(order).toMatchObject({ user_id: mei.id, guest_token: null });
        expect(order).toMatchObject({ points_earned: order["total"], points_status: "pending" });
      }
      expect(after.bills).toMatchObject([{ user_id: mei.id, guest_token: null, status: "open" }]);
      expect(after.orders.reduce((sum, o) => sum + Number(o["total"]), 0)).toBe(75);
      // The member's own sign-in may read it, which is how the app loads their account.
      const seen = must(await mei.client.from("dining_sessions").select("id, payment_status"));
      expect(seen).toEqual([{ id: first.bill, payment_status: "unpaid" }]);
      const history = await readHistory(
        asMember(mei),
        { tab: "ongoing", mode: "all", range: "all", query: "" },
        1,
      );
      expect(history.groups.map((g) => g.orders.length)).toEqual([2]);
    });

    it("includes the conversation about it, with photos, read marks and notices", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const order = await round({ guest });
      const upload = await uploadPhoto(asGuest(guest), photo());
      if (!upload.ok) throw new Error(upload.error);
      const ticket = await ask(asGuest(guest), {
        orderId: order.id,
        items: [{ orderId: order.id, line: 0, qty: 1 }],
        attachments: [upload.id],
      });
      await reply(ticket, "Sorry! We are making a new one.");
      await kitchen(order.id, "ready");
      const before = await kept({ guest });
      const seen = await ticketDetail(asGuest(guest), ticket, null, 30);
      expect(before.notices.map((n) => n["event_type"]).sort()).toEqual([
        "dinein_ready",
        "support_reply",
        "support_submitted",
      ]);

      expect(await link(mei, guest, order.bill)).toEqual({ ok: true });

      const after = await kept({ member: mei.id });
      for (const table of [
        "tickets",
        "photos",
        "notices",
        "messages",
        "events",
        "items",
      ] as const) {
        expect(without(after[table], OWNER), table).toEqual(without(before[table], OWNER));
      }
      const still = await ticketDetail(asMember(mei), ticket, null, 30);
      const words = (d: typeof seen) =>
        d && { ...d, now: 0, messages: d.messages.map((m) => ({ ...m, photos: m.photos.length })) };
      expect(words(still)).toEqual(words(seen));
      expect(still?.ticket.unread).toBe(1);
      expect(await photoLink(asMember(mei), upload.id)).toContain("support-attachments");
      const answer = await addMessage(asMember(mei), {
        ticketId: ticket,
        requestId: crypto.randomUUID(),
        body: "Thank you!",
        attachments: [],
        reopen: false,
      });
      expect(answer.ok).toBe(true);
    });

    it("lets the member go on ordering on the same bill, with one coupon for the visit", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const first = await round({ guest });
      expect(await link(mei, guest, first.bill)).toEqual({ ok: true });
      const coupons = must(
        await db()
          .from("coupons")
          .insert(times(2, () => ({ user_id: mei.id, amount_off: 5, min_spend: 30 })))
          .select("id"),
      ).map((c) => c.id);

      const next = await round({ member: mei.id }, { coupon: coupons[0]! });
      expect(next).toMatchObject({ bill: first.bill, discount: 5, total: 25 });
      const again = await dineIn({ member: mei.id }, undefined, { coupon: coupons[1]! });
      expect(again.error?.message).toContain("session_coupon_used");
      expect((await round({ member: mei.id })).bill).toBe(first.bill);
      const row = await billRow(first.bill);
      expect(row["coupon_id"]).toBe(coupons[0]);
      expect(Date.parse(String(row["access_expires_at"]))).toBeGreaterThan(Date.now() + 179 * 60e3);
    });

    it("gives the member back a round whose answer got lost before they signed in", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const sent = crypto.randomUUID();
      const first = must(await dineIn({ guest }, sent));
      await link(mei, guest, first.dining_session_id!);
      expect(must(await dineIn({ member: mei.id }, sent)).id).toBe(first.id);
      expect((await dineIn({ guest }, sent)).error?.message).toContain("request_conflict");
    });
  });

  describe("points", () => {
    it("come once, after payment, at the member's level", async () => {
      const [mei, guest] = [await member(), newGuest()];
      must(
        await db()
          .from("profiles")
          .update({
            tier_code: "honey",
            tier_expires_at: new Date(Date.now() + 200 * 8.64e7).toISOString(),
          })
          .eq("id", mei.id)
          .select(),
      );
      const start = await pointsOf(mei);
      const first = await round({ guest }, { price: 33 });
      const second = await round({ guest }, { price: 50 });
      expect(await link(mei, guest, first.bill)).toEqual({ ok: true });
      const third = await round({ member: mei.id }, { price: 10 });
      expect(third.bill).toBe(first.bill);
      expect([await pointsOf(mei), await earnedBy(mei)]).toEqual([start, []]);

      expect(await pay(first.bill)).toBe(true);
      // RM 33, 50 and 10, times 1.2 for a Honey Bear, whole points only.
      const expected = [
        { order_id: first.id, points: 39 },
        { order_id: second.id, points: 60 },
        { order_id: third.id, points: 12 },
      ];
      const sorted = (rows: { order_id: string | null }[]) =>
        [...rows].sort((a, b) => String(a.order_id).localeCompare(String(b.order_id)));
      expect(sorted(await earnedBy(mei))).toEqual(sorted(expected));
      expect(await pointsOf(mei)).toBe(start + 111);

      // Paying or linking once more gives nothing more.
      expect(await pay(first.bill)).toBe(false);
      expect(await link(mei, guest, first.bill)).toEqual({ ok: true });
      expect(await pointsOf(mei)).toBe(start + 111);
      const orders = (await kept({ member: mei.id })).orders;
      expect(orders.map((o) => o["points_status"])).toEqual(["awarded", "awarded", "awarded"]);
    });

    it("are not given for a cancelled round", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const first = await round({ guest });
      const cancelled = await round({ guest }, { price: 80 });
      await kitchen(cancelled.id, "cancelled");
      expect((await guestBills(guest))[0]?.rounds.map((o) => o.total)).toEqual([30]);
      await link(mei, guest, first.bill);
      await pay(first.bill);
      expect(await earnedBy(mei)).toEqual([{ order_id: first.id, points: 30 }]);
    });

    it("are not given for a bill that was paid before it was linked", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const { bill } = await round({ guest });
      await pay(bill);
      const before = await kept({ guest });
      expect(await link(mei, guest, bill)).toEqual({ ok: false, error: "paid" });
      expect(await kept({ guest })).toEqual(before);
      expect(await earnedBy(mei)).toEqual([]);
    });
  });

  describe("who may link what", () => {
    it("needs the private code the bill was ordered with, whatever the table", async () => {
      const [mei, ann] = [await member(), await member()];
      const [guest, neighbour] = [newGuest(), newGuest()];
      const mine = await round({ guest });
      const theirs = await round({ guest: neighbour });
      const anns = await round({ member: ann.id });
      expect([theirs.table_no, anns.table_no]).toEqual([mine.table_no, mine.table_no]);
      const before = [await kept({ guest: neighbour }), await kept({ member: ann.id })];

      for (const other of [theirs.bill, anns.bill, crypto.randomUUID()]) {
        expect(await link(mei, guest, other)).toEqual({ ok: false, error: "not_found" });
      }
      expect(await link(mei, newGuest(), mine.bill)).toEqual({ ok: false, error: "not_found" });
      expect(await link(mei, guest, mine.bill)).toEqual({ ok: true });
      // Nobody else can take it over any more, with or without the code.
      expect(await link(ann, guest, mine.bill)).toEqual({ ok: false, error: "not_found" });

      expect([await kept({ guest: neighbour }), await kept({ member: ann.id })]).toEqual(before);
      expect((await kept({ member: mei.id })).orders.map((o) => o.id)).toEqual([mine.id]);
    });

    it("cannot be done from a browser directly", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const { bill } = await round({ guest });
      const args = { p_user_id: mei.id, p_guest_token: guest, p_session_id: bill };
      for (const client of [browser(), mei.client]) {
        const tried = await (client as unknown as SupabaseClient).rpc("link_guest_bill", args);
        expect(tried.error?.code).toBe("42501");
      }
      expect((await billRow(bill))["guest_token"]).toBe(guest);
    });

    it("leaves every other order, enquiry and notice of this guest where it was", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const me = asGuest(guest);
      const collected = must(await pickup({ guest }, branch));
      const paid = await round({ guest });
      await kitchen(paid.id, "ready", "done");
      await pay(paid.bill);
      const left = await round({ guest });
      await kitchen(left.id, "ready");
      await runOut(left.bill);
      const elsewhere = await round({ guest }, { table: "A02" });
      const general = await ask(me);
      await ask(me, { orderId: paid.id });
      await ask(me, { orderId: left.id, category: "bill" });
      expect(await closeTicket(me, general, "withdraw")).toEqual({ ok: true });
      expect(
        await submitFeedback(me, { requestId: crypto.randomUUID(), topic: "app", body: "Nice" }),
      ).toBe(true);
      const before = await kept({ guest });

      const now = await round({ guest });
      await kitchen(now.id, "ready");
      expect([paid.bill, left.bill, elsewhere.bill]).not.toContain(now.bill);
      // This one goes on from an earlier enquiry that has nothing to do with the visit.
      const about = await ask(me, { orderId: now.id, parent: general });
      expect(await link(mei, guest, now.bill)).toEqual({ ok: true });

      expect(await kept({ guest })).toEqual(before);
      const moved = await kept({ member: mei.id });
      expect(moved.orders.map((o) => o.id)).toEqual([now.id]);
      expect(moved.bills.map((b) => b.id)).toEqual([now.bill]);
      expect(moved.tickets.map((t) => t.id)).toEqual([about]);
      expect(moved.feedback).toEqual([]);
      expect(moved.notices).toHaveLength(2);
      expect((await guestData(guest)).orders.map((o) => o.id).sort()).toEqual(
        [collected.id, paid.id, left.id, elsewhere.id].sort(),
      );
      // Neither side is told about an enquiry of the other.
      expect((await ticketDetail(me, general, null, 30))?.ticket.followUps).toEqual([]);
      expect((await ticketDetail(asMember(mei), about, null, 30))?.ticket.parent).toBeNull();
    });

    it("refuses a bill whose time at the table has run out", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const { bill } = await round({ guest });
      await runOut(bill);
      const before = await kept({ guest });
      expect(await guestBills(guest)).toEqual([]);
      expect(await link(mei, guest, bill)).toEqual({ ok: false, error: "expired" });
      expect(await kept({ guest })).toEqual(before);
    });

    it("refuses an account that was deleted, and keeps the bill for the guest", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const { bill } = await round({ guest });
      expect(must(await db().rpc("erase_member", { p_user_id: mei.id }))).toBe("erased");
      const before = await kept({ guest });
      expect(await link(mei, guest, bill)).toEqual({ ok: false, error: "failed" });
      expect(await kept({ guest })).toEqual(before);
      expect((await guestBills(guest)).map((b) => b.id)).toEqual([bill]);
    });
  });

  it("offers only this guest's open bills, each with its rounds in order", async () => {
    const [guest, neighbour] = [newGuest(), newGuest()];
    await round({ guest: neighbour });
    const paid = await round({ guest }, { table: "A03" });
    await pay(paid.bill);
    const emptied = await round({ guest }, { table: "A02" });
    await kitchen(emptied.id, "cancelled");
    const first = await round({ guest });
    const second = await round({ guest }, { price: 45 });
    const offered = await guestBills(guest);
    expect(offered).toHaveLength(1);
    expect(offered[0]).toMatchObject({ id: first.bill, tableNo: "A01", paid: false });
    expect(offered[0]?.rounds.map((o) => [o.id, o.total])).toEqual([
      [first.id, 30],
      [second.id, 45],
    ]);
    expect(await guestBills(newGuest())).toEqual([]);
  });

  it("is closed to the guest's code from then on, also after the member signs out", async () => {
    const [mei, guest] = [await member(), newGuest()];
    const me = asGuest(guest);
    const first = await round({ guest });
    const upload = await uploadPhoto(me, photo());
    if (!upload.ok) throw new Error(upload.error);
    const ticket = await ask(me, { orderId: first.id, attachments: [upload.id] });
    expect((await guestData(guest)).orders).toHaveLength(1);
    expect(await link(mei, guest, first.bill)).toEqual({ ok: true });
    await kitchen(first.id, "ready");

    expect(await guestData(guest)).toEqual({ orders: [], bills: [] });
    expect(await guestBills(guest)).toEqual([]);
    expect(await readOrderDetail(me, first.id)).toBeNull();
    const all = { tab: "ongoing", mode: "all", range: "all", query: "" } as const;
    expect((await readHistory(me, all, 1)).groups).toEqual([]);
    expect(await ticketDetail(me, ticket, null, 30)).toBeNull();
    expect((await listTickets(me, "all", null, 20)).total).toBe(0);
    expect(await photoLink(me, upload.id)).toBeNull();
    const message = {
      ticketId: ticket,
      requestId: crypto.randomUUID(),
      body: "Hi",
      attachments: [],
    };
    expect(await addMessage(me, { ...message, reopen: false })).toMatchObject({ ok: false });
    const notices = (await notificationFeed(me, "all", null, 20, true)).items;
    expect(notices.filter((n) => !n.announcement)).toEqual([]);
    const news = (await notificationFeed(asMember(mei), "orders", null, 20, true)).items;
    expect(news.map((n) => n.event_type)).toEqual(["dinein_ready"]);
    expect(Object.values(await kept({ guest })).flat()).toEqual([]);

    // Ordering as a guest again starts a bill of its own, and does not touch the member's.
    const next = await round({ guest });
    expect(next.bill).not.toBe(first.bill);
    expect((await kept({ member: mei.id })).orders.map((o) => o.id)).toEqual([first.id]);
  });

  describe("a member who already has a bill", () => {
    it("at this table gets one bill for everything, with the coupon it already has", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const start = await pointsOf(mei);
      const coupons = must(
        await db()
          .from("coupons")
          .insert(times(2, () => ({ user_id: mei.id, amount_off: 5, min_spend: 20 })))
          .select("id"),
      ).map((c) => c.id);
      const own = await round({ member: mei.id }, { price: 20, coupon: coupons[0]! });
      const before = await round({ guest });
      const ticket = await ask(asGuest(guest), { orderId: before.id });
      await kitchen(before.id, "ready");
      await runOutSoon(own.bill);
      const until = (await billRow(before.bill))["access_expires_at"];

      expect(await link(mei, guest, before.bill)).toEqual({ ok: true });

      const { orders, bills, tickets, notices } = await kept({ member: mei.id });
      expect(orders.map((o) => o["dining_session_id"])).toEqual([own.bill, own.bill]);
      expect(orders.reduce((sum, o) => sum + Number(o["total"]), 0)).toBe(15 + 30);
      expect(bills.find((b) => b.id === own.bill)).toMatchObject({
        status: "open",
        coupon_id: coupons[0],
        access_expires_at: until,
        merged_into: null,
      });
      expect(bills.find((b) => b.id === before.bill)).toMatchObject({
        status: "closed",
        payment_status: "unpaid",
        merged_into: own.bill,
      });
      expect(tickets).toMatchObject([{ id: ticket, dining_session_id: own.bill }]);
      const ready = notices.find((n) => n["event_type"] === "dinein_ready");
      expect(ready?.["payload"]).toMatchObject({ orderId: before.id, sessionId: own.bill });
      const again = await dineIn({ member: mei.id }, undefined, { coupon: coupons[1]! });
      expect(again.error?.message).toContain("session_coupon_used");

      // The emptied bill can neither be paid nor taken for a paid one.
      const old = await db().rpc("confirm_dining_payment", { p_session_id: before.bill });
      expect(old.error?.message).toContain("bill_combined");
      expect(await link(mei, guest, before.bill)).toEqual({ ok: true });
      expect(await pay(own.bill)).toBe(true);
      expect(await pointsOf(mei)).toBe(start + 15 + 30);
      expect(await earnedBy(mei)).toHaveLength(2);
    });

    it("keeps it apart when it is at another table, already paid, or from an earlier visit", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const elsewhere = await round({ member: mei.id }, { table: "A02" });
      const paid = await round({ member: mei.id });
      await pay(paid.bill);
      const earlier = await round({ member: mei.id });
      await runOut(earlier.bill);
      const before = await kept({ member: mei.id });

      const now = await round({ guest });
      expect(await link(mei, guest, now.bill)).toEqual({ ok: true });

      const after = await kept({ member: mei.id });
      expect(after.orders.filter((o) => o.id !== now.id)).toEqual(before.orders);
      expect(after.bills.filter((b) => b.id !== now.bill)).toEqual(before.bills);
      expect([elsewhere.bill, paid.bill, earlier.bill]).not.toContain(now.bill);
      expect(after.orders.find((o) => o.id === now.id)?.["dining_session_id"]).toBe(now.bill);
    });
  });

  describe("at the same moment as", () => {
    /** Every round is on a bill of its own owner, and nothing got lost or doubled. */
    const tidy = async (who: Person, guest: string, rounds: number) => {
      const [mine, left] = [await kept({ member: who.id }), await kept({ guest })];
      expect(mine.orders.length + left.orders.length).toBe(rounds);
      for (const side of [mine, left]) {
        const own = side.bills.map((b) => b.id);
        for (const order of side.orders) expect(own).toContain(order["dining_session_id"]);
      }
      return mine;
    };
    const open = (bills: Row[]) => bills.filter((b) => b["status"] === "open");

    it("a second tap, it moves once", async () => {
      const [mei, guest] = [await member(), newGuest()];
      const { bill } = await round({ guest });
      const answers = await Promise.all(times(10, () => link(mei, guest, bill)));
      expect(answers).toEqual(times(10, () => ({ ok: true })));
      const mine = await tidy(mei, guest, 1);
      expect(mine.bills).toHaveLength(1);
      await pay(bill);
      expect(await earnedBy(mei)).toHaveLength(1);
    });

    it("another account with the same phone, one of them gets it", async () => {
      await Promise.all(
        times(6, async () => {
          const guest = newGuest();
          const people = [await member(), await member()];
          const { bill, id } = await round({ guest });
          const answers = await Promise.all(people.map((p) => link(p, guest, bill)));
          expect(answers.map((a) => (a.ok ? "linked" : a.error)).sort()).toEqual([
            "linked",
            "not_found",
          ]);
          const winner = people[answers.findIndex((a) => a.ok)]!;
          const loser = people[answers.findIndex((a) => !a.ok)]!;
          expect((await kept({ member: winner.id })).orders.map((o) => o.id)).toEqual([id]);
          expect(Object.values(await kept({ member: loser.id })).flat()).toEqual([]);
        }),
      );
    });

    it("the payment, it is either paid by the guest or paid with points", async () => {
      const seen = await Promise.all(
        times(12, async (i) => {
          const [mei, guest] = [await member(), newGuest()];
          const { bill } = await round({ guest });
          await round({ guest });
          const [answer, paid] = await Promise.all([
            link(mei, guest, bill),
            pause(i * 2).then(() => pay(bill)),
          ]);
          expect(paid).toBe(true);
          expect(await billRow(bill)).toMatchObject({
            payment_status: "paid",
            user_id: answer.ok ? mei.id : null,
            guest_token: answer.ok ? null : guest,
          });
          if (!answer.ok) expect(answer.error).toBe("paid");
          expect((await earnedBy(mei)).map((e) => e.points)).toEqual(answer.ok ? [30, 30] : []);
          await tidy(mei, guest, 2);
          return answer.ok;
        }),
      );
      expect(seen).toContain(true);
    });

    it("more rounds from the guest and the member, all end up on one bill", async () => {
      await Promise.all(
        times(8, async (i) => {
          const [mei, guest] = [await member(), newGuest()];
          const { bill } = await round({ guest });
          await Promise.all([
            pause(i % 4).then(() => link(mei, guest, bill)),
            round({ guest }),
            round({ guest }),
            round({ member: mei.id }),
          ]);
          await tidy(mei, guest, 4);
          // A round that came too late is offered again, like any other bill.
          for (const late of await guestBills(guest)) {
            expect(await link(mei, guest, late.id)).toEqual({ ok: true });
          }
          const mine = await tidy(mei, guest, 4);
          expect(mine.orders).toHaveLength(4);
          const [only, ...more] = open(mine.bills);
          expect(more).toEqual([]);
          expect(new Set(mine.orders.map((o) => o["dining_session_id"]))).toEqual(
            new Set([only?.id]),
          );
        }),
      );
    });

    it("an enquiry about it, the enquiry goes along or is not taken", async () => {
      await Promise.all(
        times(8, async (i) => {
          const [mei, guest] = [await member(), newGuest()];
          const order = await round({ guest });
          const [answer, sent] = await Promise.all([
            pause(i).then(() => link(mei, guest, order.bill)),
            ask(asGuest(guest), { orderId: order.id }).catch((e: Error) => e.message),
          ]);
          expect(answer).toEqual({ ok: true });
          expect((await kept({ guest })).tickets).toEqual([]);
          const mine = (await kept({ member: mei.id })).tickets.map((t) => t.id);
          expect(mine).toEqual(sent === "not_found" ? [] : [sent]);
        }),
      );
    });

    it("the account's deletion, the bill is never lost with it", async () => {
      await Promise.all(
        times(6, async () => {
          const [mei, guest] = [await member(), newGuest()];
          const { bill, id } = await round({ guest });
          const [answer, erased] = await Promise.all([
            link(mei, guest, bill),
            db().rpc("erase_member", { p_user_id: mei.id }),
          ]);
          const outcome = [answer.ok, must(erased)];
          expect([
            [true, "unpaid_bill"],
            [false, "erased"],
          ]).toContainEqual(outcome);
          const owner = answer.ok ? { member: mei.id } : { guest };
          expect((await kept(owner)).orders.map((o) => o.id)).toEqual([id]);
        }),
      );
    });
  });

  it("changes nothing at all when it fails half-way, and works afterwards", async () => {
    const [mei, guest] = [await member(), newGuest()];
    const own = await round({ member: mei.id });
    const order = await round({ guest });
    await ask(asGuest(guest), { orderId: order.id });
    await kitchen(order.id, "ready");
    // The very last step meets a notice it cannot store twice.
    const inTheWay = must(
      await db()
        .from("notifications")
        .insert({
          user_id: mei.id,
          category: "orders",
          event_type: "dinein_ready",
          dedupe_key: `order:${order.id}:dinein_ready`,
        })
        .select("id")
        .single(),
    );
    const before = [await kept({ guest }), await kept({ member: mei.id })];
    const quiet = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(await link(mei, guest, order.bill)).toEqual({ ok: false, error: "failed" });
    quiet.mockRestore();
    expect([await kept({ guest }), await kept({ member: mei.id })]).toEqual(before);

    // The guest still has the bill, and can go on ordering on it.
    expect((await guestData(guest)).bills.map((b) => b.id)).toEqual([order.bill]);
    expect((await round({ guest })).bill).toBe(order.bill);
    must(await db().from("notifications").delete().eq("id", inTheWay.id).select());
    expect(await link(mei, guest, order.bill)).toEqual({ ok: true });
    const mine = await kept({ member: mei.id });
    expect(mine.orders.map((o) => o["dining_session_id"])).toEqual(times(3, () => own.bill));
    expect(Object.values(await kept({ guest })).flat()).toEqual([]);
  });

  /** Still open, but with less time left than any new bill. */
  const runOutSoon = async (bill: string) =>
    must(
      await db()
        .from("dining_sessions")
        .update({ access_expires_at: new Date(Date.now() + 60_000).toISOString() })
        .eq("id", bill)
        .select(),
    );
});
