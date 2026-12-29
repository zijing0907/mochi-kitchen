import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { defaultChoices, lineKey } from "@/lib/cart";
import { allDishes } from "@/lib/menu";
import { saveOrder } from "@/lib/orders.server";
import { submitFeedback, submitTicket, uploadPhoto } from "@/lib/support.server";

import { browser, confirmed, db, forget, must, newGuest, photo } from "./people";

// Needs a throwaway database: LIMITS_DB_TEST=1 bunx vitest run src/test/limits.integration.test.ts
vi.setConfig({ testTimeout: 40_000, hookTimeout: 60_000 });
const enabled = process.env["LIMITS_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const guard = () => import("@/lib/guest-limits.server");
type Action = "order" | "support" | "photo" | "address";
type Rule = {
  action: Action;
  scope: string;
  window_seconds: number;
  max_hits: number;
  enabled: boolean;
};
let rules: Rule[] = [];
/** The smallest number allowed for this action and scope: the one that is met first. */
const most = (action: Action, scope: string) =>
  Math.min(
    ...rules
      .filter((r) => r.enabled && r.action === action && r.scope === scope)
      .map((r) => r.max_hits),
  );
/** Each test is a Wi-Fi network of its own. */
const network = () => crypto.randomUUID().replaceAll("-", "").repeat(2);
const times = <T>(n: number, run: (i: number) => T) => Array.from({ length: n }, (_, i) => run(i));

const dish = allDishes[0]!;
const CART = { [lineKey(dish.id, defaultChoices(dish))]: 1 };
const TABLES = times(10, (i) => `A${String(i + 1).padStart(2, "0")}`);
type Who = { guestToken: string; network: string | null; tableNo: string; requestId?: string };
/** A guest's dine-in order, exactly as the server takes it. */
async function dineIn(who: Who) {
  const { limited } = await guard();
  const requestId = who.requestId ?? crypto.randomUUID();
  return limited("order", { ...who, requestId }, () =>
    saveOrder({
      userId: null,
      guestToken: who.guestToken,
      tableNo: who.tableNo,
      cart: CART,
      mode: "dinein",
      when: "asap",
      couponId: null,
      requestId,
    }),
  );
}
const wait = async (
  action: Action,
  who: { guestToken?: string; network?: string | null; tableNo?: string },
) => {
  const { guestWait } = await guard();
  return guestWait(action, { guestToken: null, network: null, ...who });
};
const hits = async () =>
  must(await loose().from("guest_limit_hits").select("*")) as Record<string, unknown>[];

describe.skipIf(!enabled)("limits for guests", () => {
  beforeEach(async () => {
    rules = must(await loose().from("guest_limits").select("*")) as Rule[];
    // Every test starts with an empty tally, so one test's guests never count against another's.
    const cleared = await loose().from("guest_limit_hits").delete().neq("subject", "");
    if (cleared.error) throw cleared.error;
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    if (rules.length > 0) must(await loose().from("guest_limits").upsert(rules).select());
  });
  afterAll(forget);

  describe("stop a flood", () => {
    it("of orders from one phone, and say how long to wait", async () => {
      const me = { guestToken: newGuest(), network: network(), tableNo: "A01" };
      const allowed = most("order", "guest");
      const answers = [];
      for (let i = 0; i < allowed + 5; i++) answers.push(await dineIn(me));
      expect(answers.filter((a) => a.ok)).toHaveLength(allowed);
      const refused = answers.filter((a) => !a.ok) as unknown as {
        error: string;
        minutes: number;
      }[];
      expect(refused).toHaveLength(5);
      for (const r of refused) {
        expect(r.error).toBe("too_many_requests");
        expect(r.minutes).toBeGreaterThanOrEqual(1);
        expect(r.minutes).toBeLessThanOrEqual(10);
      }
      expect(
        must(await db().from("orders").select("id").eq("guest_token", me.guestToken)),
      ).toHaveLength(allowed);
    });

    it("from someone who keeps changing the phone's code", async () => {
      const net = network();
      const allowed = most("order", "network");
      const answers = await Promise.all(
        times(allowed + 30, (i) =>
          wait("order", { guestToken: newGuest(), network: net, tableNo: TABLES[i % 10]! }),
        ),
      );
      expect(answers.filter((seconds) => seconds === 0)).toHaveLength(allowed);
      // Somebody else, on another network, is not affected.
      expect(
        await wait("order", { guestToken: newGuest(), network: network(), tableNo: "A03" }),
      ).toBe(0);
    });

    it("of new bills at one table, from many networks", async () => {
      const allowed = most("order", "table");
      const answers = await Promise.all(
        times(allowed + 10, () =>
          wait("order", { guestToken: newGuest(), network: network(), tableNo: "A02" }),
        ),
      );
      expect(answers.filter((seconds) => seconds === 0)).toHaveLength(allowed);
      expect(
        await wait("order", { guestToken: newGuest(), network: network(), tableNo: "A03" }),
      ).toBe(0);
    });

    it("at the same moment: exactly the allowed number get through", async () => {
      const me = { guestToken: newGuest(), network: network() };
      const answers = await Promise.all(times(60, () => wait("support", me)));
      expect(answers.filter((seconds) => seconds === 0)).toHaveLength(most("support", "guest"));
    });

    it("of enquiries, feedback and photos, without saving the rest", async () => {
      const { limited } = await guard();
      const guestToken = newGuest();
      const me = { userId: null, guestToken };
      const who = { guestToken, network: network() };
      const enquiry = () => {
        const requestId = crypto.randomUUID();
        return limited("support", { ...who, requestId }, () =>
          submitTicket(me, {
            requestId,
            category: "other",
            subject: "Hello",
            body: "Something went wrong here.",
            orderId: null,
            items: [],
            resolution: null,
            attachments: [],
            parent: null,
            force: false,
          }),
        );
      };
      const feedback = () => {
        const requestId = crypto.randomUUID();
        return limited("support", { ...who, requestId }, async () => ({
          ok: await submitFeedback(me, { requestId, topic: "idea", body: "More cakes please." }),
        }));
      };
      const talks = most("support", "guest");
      const answers = [];
      for (let i = 0; i < talks + 4; i++) answers.push(await (i % 2 ? feedback() : enquiry()));
      expect(answers.filter((a) => a.ok)).toHaveLength(talks);
      const rows = await Promise.all([
        db().from("support_tickets").select("id").eq("guest_token", guestToken),
        db().from("support_feedback").select("id").eq("guest_token", guestToken),
      ]);
      expect(rows.flatMap((r) => must(r))).toHaveLength(talks);

      const pictures = most("photo", "guest");
      const sent = [];
      for (let i = 0; i < pictures + 3; i++) {
        const r = await limited("photo", who, () => uploadPhoto(me, photo()));
        sent.push(r);
        // Sent with a message, so the older rule about photos waiting to be sent does not step in.
        if (r.ok && "id" in r)
          must(
            await db()
              .from("support_attachments")
              .update({ created_at: new Date(0).toISOString() })
              .eq("id", r.id)
              .select(),
          );
      }
      expect(sent.filter((a) => a.ok)).toHaveLength(pictures);
      expect(sent.at(-1)).toMatchObject({ ok: false, error: "too_many_requests" });
    });

    it("of address searches, per network", async () => {
      const net = network();
      const allowed = most("address", "network");
      const answers = await Promise.all(
        times(allowed + 20, () => wait("address", { network: net })),
      );
      expect(answers.filter((seconds) => seconds === 0)).toHaveLength(allowed);
      expect(await wait("address", { network: network() })).toBe(0);
    });
  });

  describe("leave real customers alone", () => {
    it("a full café on one Wi-Fi, each phone ordering three rounds", async () => {
      const wifi = network();
      const customers = times(50, (i) => ({
        guestToken: newGuest(),
        network: wifi,
        tableNo: TABLES[i % 10]!,
      }));
      for (let round = 0; round < 3; round++) {
        const answers = await Promise.all(customers.map(dineIn));
        expect(
          answers.filter((a) => !a.ok),
          `round ${round + 1}`,
        ).toEqual([]);
      }
    });

    it("another round on an open bill, even when the Wi-Fi and the table have reached their limits", async () => {
      const wifi = network();
      const me = { guestToken: newGuest(), network: wifi, tableNo: "A04" };
      expect((await dineIn(me)).ok).toBe(true);
      await Promise.all(
        times(most("order", "network") + 20, (i) =>
          wait("order", { guestToken: newGuest(), network: wifi, tableNo: TABLES[i % 10]! }),
        ),
      );
      expect(
        await wait("order", { guestToken: newGuest(), network: wifi, tableNo: "A06" }),
      ).toBeGreaterThan(0);
      await Promise.all(
        times(most("order", "table"), () =>
          wait("order", { guestToken: newGuest(), network: network(), tableNo: "A04" }),
        ),
      );
      expect(
        await wait("order", { guestToken: newGuest(), network: network(), tableNo: "A04" }),
      ).toBeGreaterThan(0);
      for (let round = 0; round < 3; round++) expect((await dineIn(me)).ok).toBe(true);
      // Someone else's open bill, or a bill that is already paid, does not open the door.
      expect(
        await wait("order", { guestToken: me.guestToken, network: wifi, tableNo: "A05" }),
      ).toBeGreaterThan(0);
      must(
        await db()
          .from("dining_sessions")
          .update({ status: "closed" })
          .eq("guest_token", me.guestToken)
          .select(),
      );
      expect(
        await wait("order", { guestToken: me.guestToken, network: wifi, tableNo: "A04" }),
      ).toBeGreaterThan(0);
    });

    it("a repeated tap gets its first order back, over the limit too, and uses nothing", async () => {
      const me = { guestToken: newGuest(), network: network(), tableNo: "A06" };
      const requestId = crypto.randomUUID();
      const first = await dineIn({ ...me, requestId });
      if (!first.ok) throw new Error("not placed");
      for (let i = 0; i < most("order", "guest") + 10; i++) {
        const again = await dineIn({ ...me, requestId });
        expect(again.ok && again.order.id).toBe(first.order.id);
      }
      expect((await dineIn(me)).ok).toBe(true);
    });

    it("one blocked phone cannot use up the Wi-Fi for the others", async () => {
      const wifi = network();
      const noisy = newGuest();
      await Promise.all(times(200, () => wait("support", { guestToken: noisy, network: wifi })));
      const mine = most("support", "guest");
      const others = most("support", "network") - mine;
      const answers = await Promise.all(
        times(others, () => wait("support", { guestToken: newGuest(), network: wifi })),
      );
      expect(answers.filter((seconds) => seconds > 0)).toEqual([]);
    });

    it("once the time has passed", async () => {
      const me = { guestToken: newGuest(), network: network() };
      await Promise.all(times(most("support", "guest") + 1, () => wait("support", me)));
      const seconds = await wait("support", me);
      expect(seconds).toBeGreaterThan(0);
      expect(seconds).toBeLessThanOrEqual(600);
      const rows = await hits();
      must(
        await loose()
          .from("guest_limit_hits")
          .upsert(
            rows.map((r) => ({
              ...r,
              window_start: new Date(0).toISOString(),
              expires_at: new Date(1).toISOString(),
            })),
          )
          .select(),
      );
      must(
        await loose()
          .from("guest_limit_hits")
          .delete()
          .gt("window_start", new Date(1).toISOString())
          .select(),
      );
      expect(await wait("support", me)).toBe(0);
      expect((await hits()).every((r) => Date.parse(r["expires_at"] as string) > Date.now())).toBe(
        true,
      );
    });

    it("whose network is not known, and everyone when the tally itself fails", async () => {
      const unknown = await Promise.all(
        times(80, () => wait("support", { guestToken: newGuest(), network: null })),
      );
      expect(unknown.filter((seconds) => seconds > 0)).toEqual([]);
      vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
      vi.spyOn(console, "error").mockImplementation(() => undefined);
      expect(
        await wait("order", { guestToken: newGuest(), network: network(), tableNo: "A01" }),
      ).toBe(0);
    });
  });

  it("can be changed or switched off without a new release", async () => {
    const set = async (over: Partial<Rule>) =>
      must(
        await loose()
          .from("guest_limits")
          .update(over)
          .eq("action", "address")
          .eq("scope", "network")
          .select(),
      );
    const net = network();
    await set({ max_hits: 2 });
    expect(await Promise.all(times(2, () => wait("address", { network: net })))).toEqual([0, 0]);
    expect(await wait("address", { network: net })).toBeGreaterThan(0);
    await set({ max_hits: 3 });
    expect(await wait("address", { network: net })).toBe(0);
    expect(await wait("address", { network: net })).toBeGreaterThan(0);
    await set({ enabled: false });
    expect(await wait("address", { network: net })).toBe(0);
  });

  it("keep no phone code and no address, and nothing for longer than a day", async () => {
    const guestToken = newGuest();
    await wait("order", { guestToken, network: network(), tableNo: "A07" });
    const rows = await hits();
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(guestToken);
    for (const r of rows)
      expect(Date.parse(r["expires_at"] as string) - Date.now()).toBeLessThanOrEqual(86_400_000);
  });

  it("cannot be read, changed or used up from a browser", async () => {
    const member = await confirmed();
    for (const page of [browser(), member.client] as unknown as SupabaseClient[]) {
      const args = {
        p_action: "order",
        p_guest: newGuest(),
        p_network: network(),
        p_table: "A01",
        p_request_id: crypto.randomUUID(),
      };
      expect((await page.rpc("take_guest_turn", args)).error?.code).toBe("42501");
      for (const table of ["guest_limits", "guest_limit_hits"]) {
        expect((await page.from(table).select("*")).data ?? []).toEqual([]);
      }
      const open = await page
        .from("guest_limits")
        .update({ max_hits: 100000 })
        .eq("action", "order")
        .select();
      expect(open.data ?? []).toEqual([]);
    }
  });
});
