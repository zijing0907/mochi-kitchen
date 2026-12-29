import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { submitFeedback, submitTicket, uploadPhoto } from "@/lib/support.server";

import {
  browser,
  confirmed,
  db,
  forget,
  join,
  must,
  newAddress,
  PASSWORD,
  photo,
  rolesOf,
  type Person,
} from "./people";

// Needs a throwaway database: ERASURE_DB_TEST=1 bunx vitest run src/test/erasure.integration.test.ts
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["ERASURE_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const erasure = () => import("@/lib/erasure.server");
const welcome = () => import("@/lib/member.server");
const BUCKET = "support-attachments";
const NONE = null as unknown as string;
const LINES = [
  {
    key: "latte",
    dishId: "latte",
    choices: {},
    qty: 1,
    unitPrice: 30,
    name: { en: "Latte", zh: "拿铁" },
  },
];
const digits = () => String(Math.floor(Math.random() * 1e8)).padStart(8, "0");

type OrderInsert = Database["public"]["Tables"]["orders"]["Insert"];
const order = async (id: string, over: Partial<OrderInsert> = {}) =>
  must(
    await db()
      .from("orders")
      .insert({
        user_id: id,
        mode: "pickup",
        pickup_when: "asap",
        order_no: "TEST",
        status: "done",
        payment_status: "paid",
        lines: LINES,
        subtotal: 30,
        total: 30,
        points_status: "awarded",
        ...over,
      })
      .select()
      .single(),
  );
const claimsOf = async (person: Person) => {
  const { data } = await person.client.auth.getClaims();
  return data!.claims as Record<string, unknown>;
};
const profile = async (id: string) =>
  must(await db().from("profiles").select("*").eq("id", id).single());
const erase = async (id: string) => must(await db().rpc("erase_member", { p_user_id: id }));

/** Every row of every table, as text, so nothing can be overlooked. Tables added later are included. */
async function everything(): Promise<Map<string, string>> {
  const url = process.env["SUPABASE_URL"]!;
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"]!;
  const spec = (await (await fetch(`${url}/rest/v1/`, { headers: { apikey: key } })).json()) as {
    definitions: Record<string, unknown>;
  };
  const found = new Map<string, string>();
  await Promise.all(
    Object.keys(spec.definitions).map(async (table) => {
      let text = "";
      for (let page = 0; page < 30; page++) {
        const rows = must(
          await loose()
            .from(table)
            .select("*")
            .range(page * 1000, page * 1000 + 999),
        ) as unknown[];
        text += JSON.stringify(rows);
        if (rows.length < 1000) break;
      }
      found.set(table, text);
    }),
  );
  return found;
}
const placesWith = async (words: string[]) => {
  const all = await everything();
  return [...all].flatMap(([table, text]) =>
    words.filter((w) => text.includes(w)).map((w) => `${table}: ${w}`),
  );
};

/** A member with something personal in every corner of the app. */
async function regular() {
  const mark = `zq${crypto.randomUUID().replaceAll("-", "").slice(0, 10)}`;
  const phone = `+6011${digits()}`;
  const person = await confirmed(newAddress(mark));
  const { id } = person;
  const me = { userId: id, guestToken: null };
  await join(person, person.email, `Anna ${mark}`);
  expect(
    must(
      await db().rpc("update_member_profile", {
        p_user_id: id,
        p_display_name: `Anna ${mark}`,
        p_full_name: `Anna Full ${mark}`,
        p_phone: phone,
        p_avatar: "bear3",
        p_dob: "1990-05-17",
      }),
    ),
  ).toBe("saved");
  must(
    await db().rpc("save_delivery_address", {
      p_user_id: id,
      p_id: NONE,
      p_label: "home",
      p_name: `Anna ${mark}`,
      p_phone: phone,
      p_line: `1 Jalan ${mark}`,
      p_building: "",
      p_unit: "",
      p_postcode: "50000",
      p_city: "KL",
      p_state: "",
      p_note: `Gate ${mark}`,
      p_lat: 3.14,
      p_lng: 101.69,
      p_default: true,
    }),
  );
  const contact = {
    customer_name: `Anna ${mark}`,
    customer_phone: phone,
    remarks: `Less ice ${mark}`,
  };
  const orders = [
    await order(id, {
      ...contact,
      review_comment: `Nice ${mark}`,
      rating_order: 5,
      rating_delivery: 5,
    }),
    await order(id, {
      ...contact,
      mode: "delivery",
      delivery_address: { line: `1 Jalan ${mark}` },
      delivery_lat: 3.14,
      delivery_lng: 101.69,
    }),
  ];
  must(
    await db()
      .from("order_payments")
      .insert({ order_id: orders[0]!.id, method: "card", outcome: "paid", amount: 30 })
      .select(),
  );
  const table = must(await db().from("cafe_tables").select("id, code").limit(1).single());
  const visit = must(
    await db()
      .from("dining_sessions")
      .insert({
        user_id: id,
        table_id: table.id,
        table_code: table.code,
        access_expires_at: new Date().toISOString(),
        payment_status: "paid",
        paid_at: new Date().toISOString(),
        review_comment: `Cosy ${mark}`,
      })
      .select()
      .single(),
  );
  orders.push(
    await order(id, {
      mode: "dinein",
      table_no: table.code,
      dining_session_id: visit.id,
      payment_status: "offline",
    }),
  );
  const sent = await uploadPhoto(me, photo());
  const waiting = await uploadPhoto(me, photo());
  if (!sent.ok || !waiting.ok) throw new Error("photo not saved");
  const ticket = await submitTicket(me, {
    requestId: crypto.randomUUID(),
    category: "other",
    subject: `About ${mark}`,
    body: `Please call me, ${mark}`,
    orderId: orders[0]!.id,
    items: [],
    resolution: null,
    attachments: [sent.id],
    parent: null,
    force: false,
  });
  if (!ticket.ok) throw new Error("enquiry not saved");
  await submitFeedback(me, {
    requestId: crypto.randomUUID(),
    topic: "idea",
    body: `More cakes ${mark}`,
  });
  await db().rpc("read_notifications", { p_user: id, p_guest: NONE, p_tab: "all" });
  must(await db().from("user_roles").insert({ user_id: id, role: "staff" }).select());
  must(await db().from("role_invites").insert({ email: person.email, role: "staff" }).select());
  const files = must(
    await db().from("support_attachments").select("object_path").eq("user_id", id),
  ).map((f) => f.object_path);
  return { ...person, mark, phone, orders, files, visit };
}
const stored = async (path: string) => !(await db().storage.from(BUCKET).download(path)).error;

describe.skipIf(!enabled)("deleting an account and its personal data", () => {
  afterEach(() => vi.restoreAllMocks());
  afterAll(forget);

  it("leaves nothing personal anywhere, and keeps the café's sales records", async () => {
    const { eraseAccount } = await erasure();
    const anna = await regular();
    const before = must(
      await db()
        .from("orders")
        .select("id, total, subtotal, discount, lines, status, payment_status, created_at")
        .eq("user_id", anna.id)
        .order("id"),
    );
    expect(await eraseAccount(anna.id, await claimsOf(anna))).toBe("erased");

    expect(await placesWith([anna.mark, anna.phone, anna.email])).toEqual([]);
    const after = must(
      await db()
        .from("orders")
        .select("id, total, subtotal, discount, lines, status, payment_status, created_at")
        .eq("user_id", anna.id)
        .order("id"),
    );
    expect(after).toEqual(before);
    expect(after).toHaveLength(3);
    expect(
      must(await db().from("order_payments").select("amount").eq("order_id", anna.orders[0]!.id)),
    ).toEqual([{ amount: 30 }]);
    for (const table of [
      "notifications",
      "announcement_reads",
      "user_roles",
      "support_tickets",
      "support_attachments",
      "support_feedback",
      "delivery_addresses",
    ] as const) {
      expect(must(await loose().from(table).select("*").eq("user_id", anna.id)), table).toEqual([]);
    }
    for (const path of anna.files) expect(await stored(path), path).toBe(false);
    expect(anna.files).toHaveLength(2);
  });

  it("removes the sign-in as well", async () => {
    const { eraseAccount } = await erasure();
    const anna = await regular();
    expect(await eraseAccount(anna.id, await claimsOf(anna))).toBe("erased");
    expect((await db().auth.admin.getUserById(anna.id)).data.user).toBeNull();
    expect(
      (await browser().auth.signInWithPassword({ email: anna.email, password: PASSWORD })).error,
    ).not.toBeNull();
    expect((await anna.client.auth.refreshSession()).error).not.toBeNull();
    expect(must(await loose().from("account_erasures").select("*").eq("user_id", anna.id))).toEqual(
      [],
    );
  });

  describe("the details do not come back", () => {
    it("when another open page signs in again with the old details", async () => {
      const anna = await regular();
      expect(await erase(anna.id)).toBe("erased");
      await join(anna, anna.email, `Anna ${anna.mark}`);
      const row = await profile(anna.id);
      expect([row.display_name, row.full_name, row.email, row.phone, row.date_of_birth]).toEqual([
        null,
        null,
        null,
        null,
        null,
      ]);
      expect(await rolesOf(anna.id)).toEqual([]);
    });

    it("whatever an old sign-in still tries to save", async () => {
      const anna = await regular();
      await order(anna.id, { total: 9000, subtotal: 9000, qualified_at: new Date().toISOString() });
      expect(await erase(anna.id)).toBe("erased");
      const me = { userId: anna.id, guestToken: null };
      const { mark, phone } = anna;
      const history = async () =>
        must(await db().from("membership_history").select("id").eq("user_id", anna.id)).length;
      const steps = await history();
      const branch = must(
        await db().from("branches").select("id").eq("active", true).limit(1).single(),
      ).id;
      const noon = new Date(
        (Math.floor((Date.now() + 8 * 3.6e6) / 8.64e7) + 1) * 8.64e7 + 4 * 3.6e6,
      ).toISOString();
      const priced = [{ ...LINES[0], base: 30, cat: "coffee", top: 0 }];
      await Promise.all([
        db().rpc("update_member_profile", {
          p_user_id: anna.id,
          p_display_name: mark,
          p_full_name: mark,
          p_phone: phone,
          p_avatar: "bear1",
          p_dob: "1990-05-17",
        }),
        db().rpc("save_delivery_address", {
          p_user_id: anna.id,
          p_id: NONE,
          p_label: "home",
          p_name: mark,
          p_phone: phone,
          p_line: `1 Jalan ${mark}`,
          p_building: "",
          p_unit: "",
          p_postcode: "50000",
          p_city: "KL",
          p_state: "",
          p_note: "",
          p_lat: 3.14,
          p_lng: 101.69,
          p_default: true,
        }),
        db().rpc("place_pickup_order", {
          p_user_id: anna.id,
          p_guest_token: NONE,
          p_branch_id: branch,
          p_when: "scheduled",
          p_collect_at: noon,
          p_lines: priced,
          p_subtotal: 30,
          p_coupon_id: NONE,
          p_request_id: crypto.randomUUID(),
          p_name: mark,
          p_phone: phone,
          p_remarks: mark,
        }),
        db().rpc("review_dining_session", {
          p_session_id: anna.visit.id,
          p_user_id: anna.id,
          p_guest_token: NONE,
          p_rating_food: 5,
          p_rating_experience: 5,
          p_comment: mark,
        }),
        db().rpc("review_order", {
          p_order_id: anna.orders[1]!.id,
          p_user_id: anna.id,
          p_guest_token: NONE,
          p_rating_order: 5,
          p_rating_delivery: 5,
          p_comment: mark,
        }),
        submitTicket(me, {
          requestId: crypto.randomUUID(),
          category: "other",
          subject: mark,
          body: `Hello ${mark}`,
          orderId: null,
          items: [],
          resolution: null,
          attachments: [],
          parent: null,
          force: false,
        }),
        submitFeedback(me, {
          requestId: crypto.randomUUID(),
          topic: "idea",
          body: `Hello ${mark}`,
        }),
        uploadPhoto(me, photo()),
        db().rpc("membership_snapshot", { p_user_id: anna.id }),
        db().rpc("sync_notification_reminders", { p_user: anna.id, p_guest: NONE }),
      ]);
      // The spending of the past year would make Anna a higher tier, with vouchers and notices.
      expect(await history()).toBe(steps);
      expect((await profile(anna.id)).tier_code).toBe("little");
      const notices = must(
        await db().from("notifications").select("event_type").eq("user_id", anna.id),
      );
      expect(notices.map((n) => n.event_type)).toEqual([]);
      expect(await placesWith([mark, phone])).toEqual([]);
      expect(
        must(await db().from("support_attachments").select("id").eq("user_id", anna.id)),
      ).toEqual([]);
      expect(must(await db().from("orders").select("id").eq("user_id", anna.id))).toHaveLength(4);
      expect(
        must(
          await db()
            .from("coupons")
            .select("id")
            .eq("user_id", anna.id)
            .is("voided_at", null)
            .is("used_at", null),
        ),
      ).toEqual([]);
    });

    it("from an order sent at the same moment: it stops the deletion, or it is refused", async () => {
      const branch = must(
        await db().from("branches").select("id").eq("active", true).limit(1).single(),
      ).id;
      const noon = new Date(
        (Math.floor((Date.now() + 8 * 3.6e6) / 8.64e7) + 1) * 8.64e7 + 4 * 3.6e6,
      ).toISOString();
      const people = await Promise.all(Array.from({ length: 10 }, () => confirmed()));
      const seen = await Promise.all(
        people.map(async (p, i) => {
          await join(p, p.email);
          const place = async () => {
            await new Promise((r) => setTimeout(r, i % 4));
            return db().rpc("place_pickup_order", {
              p_user_id: p.id,
              p_guest_token: NONE,
              p_branch_id: branch,
              p_when: "scheduled",
              p_collect_at: noon,
              p_lines: [{ ...LINES[0], base: 30, cat: "coffee", top: 0 }],
              p_subtotal: 30,
              p_coupon_id: NONE,
              p_request_id: crypto.randomUUID(),
              p_name: "Same Moment",
              p_phone: `+6011${digits()}`,
              p_remarks: "",
            });
          };
          const [placed, erased] = await Promise.all([
            place(),
            db().rpc("erase_member", { p_user_id: p.id }),
          ]);
          const rows = must(await db().from("orders").select("customer_name").eq("user_id", p.id));
          return { placed: !placed.error, answer: erased.data as string, rows };
        }),
      );
      for (const s of seen) {
        if (s.answer === "erased") expect(s).toMatchObject({ placed: false, rows: [] });
        else
          expect(s).toMatchObject({
            placed: true,
            answer: "unpaid_order",
            rows: [{ customer_name: "Same Moment" }],
          });
      }
    });
  });

  describe("waits for open orders, and says which", () => {
    const later = () => new Date(Date.now() + 600_000).toISOString();
    const member = async () => {
      const p = await confirmed();
      await join(p, p.email);
      return p;
    };

    it("a table bill that is not paid", async () => {
      const p = await member();
      const placed = must(
        await db().rpc("place_order", {
          p_user_id: p.id,
          p_guest_token: NONE,
          p_table_no: "A01",
          p_mode: "dinein",
          p_pickup_when: "asap",
          p_lines: [{ ...LINES[0], base: 30, cat: "coffee", top: 0 }],
          p_subtotal: 30,
          p_coupon_id: NONE,
          p_request_id: crypto.randomUUID(),
        }),
      );
      expect(await erase(p.id)).toBe("unpaid_bill");
      expect((await profile(p.id)).email).toBe(p.email);
      must(await db().rpc("confirm_dining_payment", { p_session_id: placed.dining_session_id! }));
      expect(await erase(p.id)).toBe("order_in_progress");
      must(await db().from("orders").update({ status: "ready" }).eq("id", placed.id).select());
      must(await db().from("orders").update({ status: "done" }).eq("id", placed.id).select());
      expect(await erase(p.id)).toBe("erased");
    });

    it("an online order waiting for payment, but not one whose time has run out", async () => {
      const p = await member();
      const waiting = await order(p.id, {
        status: "awaiting_payment",
        payment_status: "pending",
        customer_name: "Wait",
      });
      expect(await erase(p.id)).toBe("unpaid_order");
      expect((await profile(p.id)).email).toBe(p.email);
      must(
        await db()
          .from("orders")
          .update({ payment_expires_at: new Date(Date.now() - 1000).toISOString() })
          .eq("id", waiting.id)
          .select(),
      );
      expect(await erase(p.id)).toBe("erased");
      const kept = must(
        await db().from("orders").select("status, customer_name").eq("id", waiting.id).single(),
      );
      expect(kept).toEqual({ status: "cancelled", customer_name: null });
    });

    it("a paid order that is still being made or delivered", async () => {
      const p = await member();
      const paid = await order(p.id, { status: "confirmed", collect_at: later() });
      expect(await erase(p.id)).toBe("order_in_progress");
      must(await db().from("orders").update({ status: "preparing" }).eq("id", paid.id).select());
      must(await db().from("orders").update({ status: "ready" }).eq("id", paid.id).select());
      expect(await erase(p.id)).toBe("order_in_progress");
      must(await db().from("orders").update({ status: "done" }).eq("id", paid.id).select());
      expect(await erase(p.id)).toBe("erased");
      expect(await erase(p.id)).toBe("erased");
      expect(
        must(
          await db().from("points_ledger").select("id").eq("user_id", p.id).eq("reason", "erased"),
        ),
      ).toHaveLength(1);
    });
  });

  describe("needs the member to sign in again first", () => {
    it("an older sign-in is refused, also after the page renewed it", async () => {
      const { eraseAccount } = await erasure();
      const p = await confirmed();
      await join(p, p.email, "Old Sign-in");
      const now = await claimsOf(p);
      await p.client.auth.refreshSession();
      expect((await claimsOf(p))["amr"]).toEqual(now["amr"]);
      const old = [{ method: "password", timestamp: Math.floor(Date.now() / 1000) - 3600 }];
      for (const amr of [
        old,
        [],
        ["pwd"],
        undefined,
        [{ method: "password", timestamp: Date.now() }],
      ]) {
        expect(await eraseAccount(p.id, { ...now, amr }), JSON.stringify(amr)).toBe(
          "sign_in_again",
        );
      }
      expect((await profile(p.id)).display_name).toBe("Old Sign-in");
      expect((await db().auth.admin.getUserById(p.id)).data.user?.email).toBe(p.email);
    });
  });

  describe("finishes what could not be done at once", () => {
    it("photos: nobody can open them meanwhile, and the next try removes them", async () => {
      const { eraseAccount, finishErasures } = await erasure();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const anna = await regular();
      const files = supabaseAdmin.storage.from(BUCKET);
      vi.spyOn(Object.getPrototypeOf(files), "remove").mockResolvedValue({
        data: null,
        error: new Error("storage is down"),
      });
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(await eraseAccount(anna.id, await claimsOf(anna))).toBe("erased");
      vi.restoreAllMocks();
      expect(await stored(anna.files[0]!)).toBe(true);
      expect(
        must(await db().from("support_attachments").select("id").eq("user_id", anna.id)),
      ).toEqual([]);
      const left = must(
        await loose().from("account_erasures").select("*").eq("user_id", anna.id),
      ) as Record<string, unknown>[];
      expect(left).toHaveLength(1);
      expect(JSON.stringify(left)).not.toContain(anna.mark);
      must(
        await loose()
          .from("account_erasures")
          .update({ next_try_at: new Date(0).toISOString() })
          .eq("user_id", anna.id)
          .select(),
      );
      await finishErasures();
      for (const path of anna.files) expect(await stored(path)).toBe(false);
      expect(
        must(await loose().from("account_erasures").select("*").eq("user_id", anna.id)),
      ).toEqual([]);
    });

    it("the sign-in: a later visit closes it instead of filling the details in again", async () => {
      const { eraseAccount } = await erasure();
      const { joinNow } = await welcome();
      const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
      const anna = await regular();
      const claims = await claimsOf(anna);
      vi.spyOn(supabaseAdmin.auth.admin, "deleteUser").mockResolvedValue({
        data: { user: null },
        error: new Error("down"),
      } as never);
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(await eraseAccount(anna.id, claims)).toBe("erased");
      vi.restoreAllMocks();
      expect((await db().auth.admin.getUserById(anna.id)).data.user).not.toBeNull();
      expect(await joinNow(anna.id, claims)).toBe("erased");
      expect((await db().auth.admin.getUserById(anna.id)).data.user).toBeNull();
      expect((await profile(anna.id)).email).toBeNull();
    });
  });

  describe("does not start the welcome gift again", () => {
    const gifts = async (id: string) => ({
      coupons: must(await db().from("coupons").select("id").eq("user_id", id)).length,
      points: (await profile(id)).points,
      notices: must(
        await db()
          .from("notifications")
          .select("id")
          .eq("user_id", id)
          .eq("event_type", "welcome_rewards"),
      ).length,
    });
    const NEW = { coupons: 2, points: 50, notices: 1 };

    it("for the same mailbox, also with a + tag, but a new customer still gets it", async () => {
      const { eraseAccount } = await erasure();
      const { joinNow } = await welcome();
      const email = newAddress("gift");
      const tagged = email.replace("@", "+again@");
      const first = await confirmed(email);
      expect(await joinNow(first.id, await claimsOf(first))).toBe("member");
      expect(await gifts(first.id)).toEqual(NEW);
      expect(await eraseAccount(first.id, await claimsOf(first))).toBe("erased");
      for (const address of [email, tagged]) {
        const back = await confirmed(address);
        for (let visit = 0; visit < 2; visit++)
          expect(await joinNow(back.id, await claimsOf(back))).toBe("member");
        expect(await gifts(back.id)).toEqual({ coupons: 0, points: 0, notices: 0 });
        expect((await profile(back.id)).email).toBe(address);
      }
      const other = await confirmed();
      await joinNow(other.id, await claimsOf(other));
      expect(await gifts(other.id)).toEqual(NEW);
    });

    it("for two accounts of one mailbox that join at the same moment", async () => {
      const { joinNow } = await welcome();
      const email = newAddress("twins");
      const twins = await Promise.all([confirmed(email), confirmed(email.replace("@", "+two@"))]);
      await Promise.all(twins.map(async (p) => joinNow(p.id, await claimsOf(p))));
      const got = await Promise.all(twins.map((p) => gifts(p.id)));
      expect(got.map((g) => g.coupons).sort()).toEqual([0, 2]);
      expect(got.map((g) => g.points).sort()).toEqual([0, 50]);
    });

    it("for someone who only changed the address of their account", async () => {
      const { joinNow } = await welcome();
      const email = newAddress("moved");
      const first = await confirmed(email);
      const claims = await claimsOf(first);
      await joinNow(first.id, claims);
      const next = newAddress("moved-to");
      must(
        (await db().auth.admin.updateUserById(first.id, {
          email: next,
          email_confirm: true,
        })) as never,
      );
      await joinNow(first.id, { ...claims, email: next });
      const again = await confirmed(email);
      await joinNow(again.id, await claimsOf(again));
      expect(await gifts(again.id)).toEqual({ coupons: 0, points: 0, notices: 0 });
      expect(await gifts(first.id)).toEqual(NEW);
    });

    it("and keeps only a scrambled code with a month, which runs out", async () => {
      const { eraseAccount } = await erasure();
      const { joinNow } = await welcome();
      const { createHash } = await import("node:crypto");
      const known = async () =>
        must(await loose().from("welcome_codes").select("*").is("user_id", null)) as {
          code: string;
          expires_on: string;
        }[];
      const email = newAddress("code");
      const first = await confirmed(email);
      await joinNow(first.id, await claimsOf(first));
      const before = (await known()).map((c) => c.code);
      expect(await eraseAccount(first.id, await claimsOf(first))).toBe("erased");
      const added = (await known()).filter((c) => !before.includes(c.code));
      // One code: not whose it was, not a plain hash anyone could try addresses against.
      expect(added).toEqual([
        {
          code: expect.stringMatching(/^[0-9a-f]{64}$/),
          user_id: null,
          expires_on: expect.stringMatching(/-01$/),
        },
      ]);
      expect(added[0]!.code).not.toBe(createHash("sha256").update(email).digest("hex"));
      const kept = (Date.parse(added[0]!.expires_on) - Date.now()) / 86_400_000;
      expect(kept).toBeGreaterThan(330);
      expect(kept).toBeLessThanOrEqual(366);
      must(
        await loose()
          .from("welcome_codes")
          .update({ expires_on: "2020-01-01" })
          .in(
            "code",
            added.map((c) => c.code),
          )
          .select(),
      );
      const back = await confirmed(email);
      await joinNow(back.id, await claimsOf(back));
      expect(await gifts(back.id)).toEqual(NEW);
    });
  });

  it("cannot be read or started from a browser", async () => {
    const p = await confirmed();
    const page = p.client as unknown as SupabaseClient;
    for (const [name, args] of [
      ["erase_member", { p_user_id: p.id }],
      ["take_erasure_work", { p_limit: 5 }],
      ["finish_erasure", { p_user_id: p.id, p_files_done: true, p_sign_in_done: true }],
      ["ensure_member", { p_user_id: p.id, p_email: p.email, p_name: "x" }],
    ] as const) {
      expect((await page.rpc(name, args)).error?.code, name).toBe("42501");
    }
    for (const table of ["account_erasures", "welcome_codes"]) {
      expect((await page.from(table).select("*")).data ?? [], table).toEqual([]);
    }
  });
});
