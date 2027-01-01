import { createHash } from "node:crypto";

import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import type {
  DeviceCheck,
  DeviceEvent,
  DeviceState,
  EnterResult,
  PinTicket,
  SharedDevice,
} from "@/lib/device";
import type { BranchRole, StaffRole } from "@/lib/staff";

import {
  atWork,
  browser,
  confirmed,
  db,
  forget,
  join,
  must,
  newAddress,
  type Person,
} from "./people";

/** What a browser sends along with its request, and what it is given to keep. */
const request = vi.hoisted(() => ({
  cookies: new Map<string, string>(),
  headers: new Map<string, string>(),
  given: [] as { name: string; value: string; how: object }[],
  answer: new Map<string, string>(),
}));
vi.mock("@tanstack/react-start/server", async (original) => ({
  ...(await original<object>()),
  getCookie: (name: string) => request.cookies.get(name),
  getRequestHeader: (name: string) => request.headers.get(name),
  setCookie: (name: string, value: string, how: object) =>
    void request.given.push({ name, value, how }),
  setResponseHeader: (name: string, value: string) => void request.answer.set(name, value),
}));

// Needs a throwaway database: DEVICES_DB_TEST=1 bunx vitest run src/test/devices.integration.test.ts
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["DEVICES_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const devices = () => import("@/lib/device.server");
const team = () => import("@/lib/team.server");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const branch: Record<string, string> = {};
const at = (code: "bangsar" | "klcc" | "ttdi") => branch[code]!;
let admin: Person;
let manager: Person;

/** A browser that was approved, with all that is kept in it. */
type Tablet = { id: string; name: string; cookie: string; secret: string };
let made = 0;
const wish = (over: Partial<Parameters<typeof authorise>[1]> = {}) => ({
  branchId: at("bangsar"),
  name: `Test ${crypto.randomUUID().slice(0, 8)} ${++made}`,
  kind: "counter" as const,
  model: "ipad" as const,
  requestId: crypto.randomUUID() as string,
  ...over,
});
const authorise = async (
  by: { id: string },
  device: Parameters<Awaited<ReturnType<typeof devices>>["authoriseDevice"]>[1],
  old: Tablet | null = null,
) => (await devices()).authoriseDevice(by.id, device, old?.secret ?? null);
async function tablet(
  over: Partial<Parameters<typeof authorise>[1]> = {},
  by: { id: string } = admin,
  old: Tablet | null = null,
): Promise<Tablet> {
  const { answer, cookie } = await authorise(by, wish(over), old);
  if (answer.result !== "authorised" || !cookie) throw new Error(`not approved: ${answer.result}`);
  const { secretOf } = await devices();
  return { id: answer.id, name: answer.name, cookie, secret: secretOf(cookie) };
}
const check = async (t: Tablet, over: Partial<DeviceCheck> = {}): Promise<DeviceState> =>
  (await devices()).checkDevice(t.secret, {
    desk: null,
    idle: null,
    closed: null,
    byItself: false,
    listen: false,
    ...over,
  });
const active = async (t: Tablet, over: Partial<DeviceCheck> = {}): Promise<SharedDevice> => {
  const state = await check(t, over);
  if (state.status !== "active") throw new Error(`the tablet is ${state.status}`);
  return state;
};
const personAt = async (t: Tablet) => (await active(t)).desk?.userId ?? null;

const used = new Set<string>();
/** Nobody has it, and it is not one that is refused for being easy. */
async function newPin(): Promise<string> {
  const { isWeakPin } = await import("@/lib/pins.server");
  for (;;) {
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0]! % 1e6).padStart(6, "0");
    if (used.has(pin) || isWeakPin(pin)) continue;
    used.add(pin);
    return pin;
  }
}
const ticketFor = async (t: Tablet, p: { id: string }) =>
  (await devices()).startPin(t.secret, p.id);
async function mayChoose(t: Tablet, p: { id: string }): Promise<PinTicket> {
  const answer = await ticketFor(t, p);
  if (answer.result !== "ready") throw new Error(`no ticket: ${answer.result}`);
  return answer;
}
const choose = async (t: Tablet, ticket: string, pin: string, again: string | null = pin) =>
  (await devices()).choosePin(t.secret, { ticket, pin, again });
/** Gives them a PIN the way they do it themselves. */
async function givePin(t: Tablet, p: { id: string }, pin?: string): Promise<string> {
  const own = pin ?? (await newPin());
  expect(await choose(t, (await mayChoose(t, p)).ticket, own)).toBe("saved");
  return own;
}
const enter = async (t: Tablet, pin: string): Promise<EnterResult> =>
  (await devices()).enterPin(t.secret, pin);
/** Whoever is at a tablet, as the staff server functions take them. */
type Desk = { userId: string; desk: string };
async function open(t: Tablet, pin: string): Promise<Desk> {
  expect(await enter(t, pin)).toEqual({ result: "open" });
  const { desk } = await active(t);
  return { userId: desk!.userId, desk: desk!.id };
}
async function worker(role: StaffRole, branchId = at("bangsar"), name = "Test") {
  return atWork(role, role === "admin" ? undefined : branchId, name);
}
const setPlace = async (p: Person, role: BranchRole, isActive: boolean, branchId = at("bangsar")) =>
  must(
    await db()
      .from("staff_assignments")
      .update({ role, active: isActive })
      .match({ user_id: p.id, branch_id: branchId })
      .select(),
  );
/** Moves what happened at a tablet into the past, as if nobody had come since. */
const letPass = async (t: Tablet, ms: number, what: "touched" | "seen" = "touched") => {
  const then = new Date(Date.now() - ms).toISOString();
  if (what === "seen") {
    must(await db().from("staff_devices").update({ last_seen_at: then }).eq("id", t.id).select());
  } else {
    must(
      await db()
        .from("staff_device_sessions")
        .update({ active_at: then })
        .eq("device_id", t.id)
        .is("ended_at", null)
        .select(),
    );
  }
};

const reads = () => import("@/lib/staff-live.server");
const orders = async (actor: string | Desk, branchId: string | null) =>
  (await (await reads()).readOpenOrders(actor, branchId))?.orders ?? null;
const move = async (actor: string | Desk, id: string, status: string) =>
  (await import("@/lib/staff-orders.server")).moveOrder(actor, id, status);
async function order(branchId = at("bangsar"), over: Record<string, unknown> = {}) {
  const row = {
    user_id: buyer.id,
    mode: "pickup",
    pickup_when: "asap",
    order_no: "TEST",
    status: "scheduled",
    payment_status: "paid",
    branch_id: branchId,
    customer_name: "Mrs Private",
    customer_phone: "+60129998877",
    lines: [
      { key: "latte", dishId: "latte", choices: {}, qty: 1, name: { en: "Latte", zh: "拿铁" } },
    ],
    subtotal: 15,
    total: 15,
    ...over,
  };
  return (must(await loose().from("orders").insert(row).select("id").single()) as { id: string })
    .id;
}
let buyer: Person;

type Row = {
  action: string;
  actor_id: string | null;
  user_id: string | null;
  branch_id: string;
  old_values: unknown;
  new_values: unknown;
};
const historyOf = async (t: { id: string }) =>
  must(await loose().from("staff_audit").select("*").eq("device_id", t.id).order("id")) as Row[];
const actionsOf = async (t: { id: string }) => (await historyOf(t)).map(({ action }) => action);

describe.skipIf(!enabled)("shared tablets", () => {
  beforeAll(async () => {
    for (const b of must(await db().from("branches").select("id, code"))) branch[b.code] = b.id;
    [admin, manager, buyer] = await Promise.all([
      worker("admin", undefined, "Ada Admin"),
      worker("manager", at("bangsar"), "Mona Manager"),
      confirmed(),
    ]);
    await join(buyer, buyer.email);
  });
  afterAll(async () => {
    // Their history stays, so they do too, but none of them is approved any more.
    must(
      await db()
        .from("staff_devices")
        .update({ revoked_at: new Date().toISOString() })
        .is("revoked_at", null)
        .select(),
    );
    await forget();
  });

  describe("are approved", () => {
    it("by the managers of that branch and by admins, and by nobody else", async () => {
      const [cashier, kitchen, elsewhere, off] = await Promise.all([
        worker("cashier"),
        worker("kitchen"),
        worker("manager", at("klcc")),
        worker("manager"),
      ]);
      await setPlace(off, "manager", false);
      const answers = await Promise.all(
        [admin, manager, cashier, kitchen, elsewhere, off, buyer].map(
          async (p) => (await authorise(p, wish())).answer.result,
        ),
      );
      expect(answers).toEqual(["authorised", "authorised", ...Array(5).fill("forbidden")]);
      const refused = await authorise(cashier, wish({ name: "Never" }));
      expect(refused.cookie).toBeNull();
      expect(must(await db().from("staff_devices").select("id").eq("name", "Never"))).toEqual([]);
    });

    it("with a secret that is only in their own cookie, and nowhere here", async () => {
      const t = await tablet();
      const row = must(await db().from("staff_devices").select("*").eq("id", t.id).single());
      expect(row.secret_hash).toBe(createHash("sha256").update(t.cookie).digest("hex"));
      expect(JSON.stringify([row, await historyOf(t)])).not.toContain(t.cookie);
      expect(Buffer.from(t.cookie, "base64url")).toHaveLength(32);
      // Neither the scramble nor a guess opens anything.
      const { checkDevice, secretOf } = await devices();
      const nothing = { desk: null, idle: null, closed: null, byItself: false, listen: false };
      for (const cookie of [t.secret, "", "undefined"]) {
        expect(await checkDevice(secretOf(cookie), nothing)).toEqual({ status: "none" });
      }
      expect(await checkDevice(null, nothing)).toEqual({ status: "none" });
    });

    it("once, however often the same request comes in, and the last answer counts", async () => {
      const same = wish();
      const first = await authorise(manager, same);
      const second = await authorise(manager, same);
      expect(second.answer).toEqual(first.answer);
      const { secretOf } = await devices();
      const [lost, kept] = [first, second].map(({ cookie }) => ({
        ...first.answer,
        cookie: cookie!,
        secret: secretOf(cookie!),
      })) as unknown as [Tablet, Tablet];
      expect(await check(lost)).toEqual({ status: "none" });
      expect((await active(kept)).name).toBe(same.name);
      // It works now, so nobody can get another secret for it with an old request.
      expect((await authorise(manager, same)).answer).toEqual({ result: "already" });
      expect((await authorise(admin, same)).answer).toEqual({ result: "forbidden" });
      expect((await active(kept)).name).toBe(same.name);
    });

    it("with a name of their own at each branch, and a number that is never given twice", async () => {
      const name = `Counter ${crypto.randomUUID().slice(0, 8)}`;
      const t = await tablet({ name });
      for (const again of [name, name.toUpperCase(), `  ${name.replace(" ", "   ")} `]) {
        expect((await authorise(admin, wish({ name: again }))).answer.result).toBe("name_taken");
      }
      await tablet({ name, branchId: at("klcc") });
      expect(await (await devices()).revokeDevice(admin.id, t.id)).toBe("revoked");
      await tablet({ name });

      const many = await Promise.all(Array.from({ length: 6 }, () => tablet()));
      const rows = must(
        await db()
          .from("staff_devices")
          .select("number")
          .in(
            "id",
            many.map(({ id }) => id),
          ),
      );
      expect(new Set(rows.map((r) => r.number)).size).toBe(6);
    });

    it("again after they were taken back: the same tablet, with everything it had to know new", async () => {
      const t = await tablet();
      const topic = (await active(t)).topic;
      await (await devices()).revokeDevice(admin.id, t.id);
      const back = await tablet({ name: "Back again" }, manager, t);
      expect(back.id).toBe(t.id);
      expect(await check(t)).toEqual({ status: "none" });
      const now = await active(back);
      expect(now.name).toBe("Back again");
      expect(now.topic).not.toBe(topic);
      expect(await actionsOf(t)).toEqual([
        "device_authorised",
        "device_revoked",
        "device_authorised",
      ]);
      // One that still works is not approved a second time, and one from elsewhere is a new one here.
      expect((await authorise(manager, wish(), back)).answer).toEqual({ result: "already" });
      await (await devices()).revokeDevice(admin.id, t.id);
      expect((await tablet({ branchId: at("klcc") }, admin, back)).id).not.toBe(t.id);
    });

    it("until nobody used them for a month", async () => {
      const t = await tablet();
      await active(t);
      const left = async () =>
        Date.parse(
          must(await db().from("staff_devices").select("expires_at").eq("id", t.id).single())
            .expires_at,
        ) - Date.now();
      expect(await left()).toBeGreaterThan(29.9 * DAY);
      const until = async (ms: number) =>
        must(
          await db()
            .from("staff_devices")
            .update({ expires_at: new Date(Date.now() + ms).toISOString() })
            .eq("id", t.id)
            .select(),
        );
      // Every use starts the month again.
      await until(DAY);
      await active(t);
      expect(await left()).toBeGreaterThan(29.9 * DAY);
      const pin = await givePin(t, await worker("cashier"));
      const desk = await open(t, pin);
      expect(await orders(desk, at("bangsar"))).not.toBeNull();

      await until(-1000);
      expect(await check(t)).toEqual({ status: "expired", name: t.name, branchId: at("bangsar") });
      expect(await enter(t, pin)).toEqual({ result: "gone" });
      expect(await orders(desk, at("bangsar"))).toBeNull();
      // Its name is free again, and so is the tablet.
      await tablet({ name: t.name });
      expect((await tablet({}, manager, t)).id).toBe(t.id);
    });
  });

  describe("a PIN", () => {
    let t: Tablet;
    beforeAll(async () => {
      t = await tablet();
    });

    it("is chosen by whoever works at that branch, after their password", async () => {
      const [cashier, elsewhere, off] = await Promise.all([
        worker("cashier", at("bangsar"), "Mei Lin"),
        worker("cashier", at("klcc")),
        worker("cashier"),
      ]);
      await setPlace(off, "cashier", false);
      for (const p of [elsewhere, off, buyer]) {
        expect(await ticketFor(t, p)).toEqual({ result: "denied" });
      }
      const first = await mayChoose(t, cashier);
      expect(first).toMatchObject({ name: "Mei Lin", role: "cashier", hasPin: false });
      const pin = await newPin();
      // Asking whether it is free keeps nothing.
      expect(await choose(t, first.ticket, pin, null)).toBe("free");
      expect(await enter(t, pin)).toMatchObject({ result: "wrong" });
      expect(await choose(t, first.ticket, pin, await newPin())).toBe("mismatch");
      expect(await choose(t, first.ticket, pin)).toBe("saved");
      expect(await open(t, pin)).toMatchObject({ userId: cashier.id });
      expect(await mayChoose(t, cashier)).toMatchObject({ hasPin: true });
      expect((await historyOf(t)).filter((h) => h.user_id === cashier.id)).toMatchObject([
        { action: "pin_created", actor_id: cashier.id, new_values: null },
        { action: "signed_in", actor_id: cashier.id, new_values: { method: "pin" } },
      ]);
    });

    it("that is easy to guess, or somebody's, is refused without saying which", async () => {
      const [cashier, colleague] = [await worker("cashier"), await worker("kitchen", at("klcc"))];
      must(
        await db()
          .from("profiles")
          .update({ date_of_birth: "1998-07-24", phone: "+60129374106" })
          .eq("id", cashier.id)
          .select(),
      );
      const taken = await givePin(await tablet({ branchId: at("klcc") }), colleague);
      const { ticket } = await mayChoose(t, cashier);
      for (const pin of ["123456", "240798", "374106", taken]) {
        expect(await choose(t, ticket, pin, null), pin).toBe("refused");
        expect(await choose(t, ticket, pin), pin).toBe("refused");
      }
      // Theirs from before is somebody's as well.
      const own = await newPin();
      expect(await choose(t, ticket, own)).toBe("saved");
      expect(await choose(t, (await mayChoose(t, cashier)).ticket, own)).toBe("refused");
    });

    it("is refused only so often: every no could be a colleague's PIN", async () => {
      const cashier = await worker("cashier");
      const { ticket } = await mayChoose(t, cashier);
      for (let i = 0; i < 19; i++) expect(await choose(t, ticket, "111111", null)).toBe("refused");
      expect(await choose(t, ticket, "111111", null)).toBe("expired");
      expect(await choose(t, ticket, await newPin())).toBe("expired");
      // Also at another tablet, and after signing in again.
      expect(await ticketFor(await tablet(), cashier)).toEqual({ result: "too_many" });
    });

    it("needs a ticket that is theirs, from this tablet, still good, and used once", async () => {
      const [cashier, other] = [await worker("cashier"), await tablet()];
      const { ticket } = await mayChoose(t, cashier);
      const pin = await newPin();
      expect(await choose(other, ticket, pin)).toBe("expired");
      expect(await choose(t, crypto.randomUUID(), pin)).toBe("expired");
      must(
        await loose()
          .from("staff_pin_tickets")
          .update({ expires_at: new Date(Date.now() - 1000).toISOString() })
          .eq("device_id", t.id)
          .select(),
      );
      expect(await choose(t, ticket, pin)).toBe("expired");
      const next = await mayChoose(t, cashier);
      expect(await choose(t, ticket, pin)).toBe("expired");
      // Whoever lost their place in the meantime has nothing to set up.
      await setPlace(cashier, "cashier", false);
      expect(await choose(t, next.ticket, pin)).toBe("expired");
      await setPlace(cashier, "cashier", true);
      expect(await choose(t, next.ticket, pin)).toBe("saved");
      expect(await choose(t, next.ticket, await newPin())).toBe("expired");
      expect(await enter(t, pin)).toEqual({ result: "open" });
    });

    it("replaces the one before at once, and ends what that one had opened", async () => {
      const [cashier, other] = [await worker("cashier"), await tablet()];
      const old = await givePin(t, cashier);
      const there = await open(other, old);
      expect(await orders(there, at("bangsar"))).not.toBeNull();
      const pin = await givePin(t, cashier);
      expect(await orders(there, at("bangsar"))).toBeNull();
      expect(await personAt(other)).toBeNull();
      for (const where of [t, other]) {
        expect(await enter(where, old)).toMatchObject({ result: "wrong" });
        expect(await enter(where, pin)).toEqual({ result: "open" });
      }
      expect(await actionsOf(t)).toContain("pin_reset");
    });

    it("belongs to one person in the whole café, also when two choose it at once", async () => {
      const [one, two] = [await worker("cashier"), await worker("cashier", at("klcc"))];
      const there = await tablet({ branchId: at("klcc") });
      const [first, second] = [await mayChoose(t, one), await mayChoose(there, two)];
      const pin = await newPin();
      const answers = await Promise.all([
        choose(t, first.ticket, pin),
        choose(there, second.ticket, pin),
      ]);
      expect(answers.sort()).toEqual(["refused", "saved"]);
    });

    it("is never kept, and nobody can read what is: not even the app's own server", async () => {
      const cashier = await worker("cashier");
      const pin = await givePin(t, cashier);
      await open(t, pin);
      await enter(t, await newPin());
      expect(JSON.stringify(await historyOf(t))).not.toContain(pin);
      const { data } = await cashier.client.auth.getSession();
      expect(data.session).not.toBeNull();
      for (const client of [db(), cashier.client, browser()] as unknown as SupabaseClient[]) {
        for (const table of ["staff_pins", "staff_pin_salt"]) {
          expect((await client.from(table).select("*")).error?.code, table).toBe("42501");
        }
      }
      for (const client of [cashier.client, browser()] as unknown as SupabaseClient[]) {
        for (const table of ["staff_devices", "staff_device_sessions", "staff_pin_tickets"]) {
          expect((await client.from(table).select("*")).error?.code, table).toBe("42501");
        }
        const secret = { p_secret: t.secret };
        for (const [name, args] of Object.entries({
          check_device: secret,
          enter_pin: { ...secret, p_pin: "0".repeat(64) },
          enter_password: { ...secret, p_user_id: cashier.id },
          open_pin_ticket: { ...secret, p_user_id: cashier.id },
          staff_device_list: { p_actor: admin.id },
          staff_may: { p_user_id: admin.id, p_permission: "team" },
          open_desk: { p_desk: crypto.randomUUID() },
        })) {
          expect((await client.rpc(name, args)).error?.code, name).toBe("42501");
        }
      }
      // It would not even be taken as it is.
      const raw = await loose().rpc("enter_pin", { ...{ p_secret: t.secret }, p_pin: pin });
      expect(raw.error?.message).toBe("pin_not_scrambled");
    });
  });

  describe("open", () => {
    it("with the role that person has at that branch, and never for more than that branch", async () => {
      const [here, there] = [await tablet(), await tablet({ branchId: at("klcc") })];
      const both = await worker("cashier");
      must(
        await db()
          .from("staff_assignments")
          .insert({ user_id: both.id, branch_id: at("klcc"), role: "manager" })
          .select(),
      );
      const pin = await givePin(here, both);
      const [first, second] = [await open(here, pin), await open(there, pin)];
      expect((await active(here)).desk?.me).toEqual({
        name: "Test",
        admin: false,
        places: [{ branchId: at("bangsar"), role: "cashier" }],
      });
      expect((await active(there)).desk?.me.places).toEqual([
        { branchId: at("klcc"), role: "manager" },
      ]);
      const { readTeam } = await team();
      expect(await orders(first, at("bangsar"))).not.toBeNull();
      expect(await orders(first, at("klcc"))).toBeNull();
      expect(await readTeam(first, at("bangsar"))).toBeNull();
      expect(await readTeam(first, at("klcc"))).toBeNull();
      expect(await readTeam(second, at("klcc"))).not.toBeNull();
      expect(await readTeam(second, at("bangsar"))).toBeNull();
      // Somebody from another branch is as unknown here as a wrong PIN.
      const stranger = await givePin(there, await worker("manager", at("klcc")));
      expect(await enter(here, stranger)).toMatchObject({ result: "wrong" });
    });

    it("for an admin, but only as one at that branch", async () => {
      const t = await tablet();
      const desk = await open(t, await givePin(t, admin));
      expect((await active(t)).desk?.me).toEqual({
        name: "Ada Admin",
        admin: false,
        places: [{ branchId: at("bangsar"), role: "admin" }],
      });
      expect(await orders(desk, at("bangsar"))).not.toBeNull();
      expect(await orders(desk, at("klcc"))).toBeNull();
      expect(await orders(desk, null)).toBeNull();
      expect(await orders(admin.id, null)).not.toBeNull();
      const { readDevices } = await devices();
      expect(await readDevices(desk, null, null)).toBeNull();
      expect(await readDevices(desk, at("klcc"), null)).toBeNull();
      const list = await readDevices(desk, at("bangsar"), t.secret);
      expect(list?.here).toBe(t.id);
      expect(new Set(list?.devices.map((d) => d.branchId))).toEqual(new Set([at("bangsar")]));
    });

    it("one person at a time: whoever was there before is out in the same moment", async () => {
      const t = await tablet();
      const [mei, arif] = [
        await worker("manager", at("bangsar"), "Mei Lin"),
        await worker("kitchen", at("bangsar"), "Arif"),
      ];
      const [pin, other] = [await givePin(t, mei), await givePin(t, arif)];
      const id = await order();
      const before = await open(t, pin);
      expect(await (await team()).readTeam(before, at("bangsar"))).not.toBeNull();
      const now = await open(t, other);
      expect(now.desk).not.toBe(before.desk);
      // Not with their name on it, and not with the next person's either.
      for (const old of [before, { ...now, desk: before.desk }, { ...before, desk: now.desk }]) {
        expect(await orders(old, at("bangsar"))).toBeNull();
        expect(await move(old, id, "preparing")).toBe("forbidden");
        expect(await (await team()).readTeam(old, at("bangsar"))).toBeNull();
      }
      expect(await (await team()).readTeam(now, at("bangsar"))).toBeNull();
      expect(await move(now, id, "preparing")).toBe("moved");
      expect((await historyOf(t)).at(-1)).toMatchObject({
        action: "staff_switched",
        actor_id: arif.id,
        user_id: arif.id,
        old_values: { user_id: mei.id },
        new_values: { method: "pin" },
      });
    });

    it("only on that tablet: a session is worth nothing anywhere else", async () => {
      const [t, other] = [await tablet(), await tablet()];
      const desk = await open(t, await givePin(t, await worker("cashier")));
      const { personAtDesk } = await devices();
      expect(await personAtDesk(t.secret, desk.desk)).toBe(desk.userId);
      expect(await personAtDesk(other.secret, desk.desk)).toBeNull();
      // Nor can the other one lock it, or keep it open.
      await active(other, { closed: desk.desk, desk: desk.desk, idle: 0 });
      expect(await personAt(t)).toBe(desk.userId);
    });

    it("a kitchen display for anyone there, but always with the kitchen's view", async () => {
      const t = await tablet({ kind: "kitchen" });
      const id = await order();
      const desk = await open(t, await givePin(t, await worker("manager")));
      const state = await active(t);
      expect(state).toMatchObject({ kind: "kitchen", lockMinutes: null });
      expect(state.desk?.me.places).toEqual([{ branchId: at("bangsar"), role: "kitchen" }]);
      const shown = (await orders(desk, at("bangsar")))?.find((o) => o.id === id);
      expect(shown).toMatchObject({ desk: null });
      expect(await (await team()).readTeam(desk, at("bangsar"))).toBeNull();
      expect(await move(desk, id, "preparing")).toBe("moved");
      expect(await move(desk, id, "done")).toBe("forbidden");
    });

    it("the team page as a manager has it, also for an admin", async () => {
      const t = await tablet();
      const boss = await worker("admin");
      const [cashier, other, chief] = [
        await worker("cashier"),
        await worker("cashier", at("klcc")),
        await worker("manager"),
      ];
      const desk = await open(t, await givePin(t, boss));
      const { inviteStaff, saveStaff, cancelInvite, readTeam } = await team();
      const invite = (role: StaffRole, branchId: string | null, by: string | Desk = desk) =>
        inviteStaff(by, { name: "New", email: newAddress(), role, branchId });
      expect(await invite("cashier", at("bangsar"))).toBe("invited");
      expect(await invite("manager", at("bangsar"))).toBe("forbidden");
      expect(await invite("cashier", at("klcc"))).toBe("forbidden");
      expect(await invite("admin", null)).toBe("forbidden");
      expect(await invite("admin", null, boss.id)).toBe("invited");

      const save = (p: Person, role: StaffRole, isActive: boolean, branchId: string | null) =>
        saveStaff(desk, { userId: p.id, version: 1, role, active: isActive, branchId });
      const versionOf = async (p: Person) =>
        must(await db().from("staff_members").select("version").eq("user_id", p.id).single())
          .version;
      expect(await save(cashier, "manager", true, at("bangsar"))).toBe("forbidden");
      expect(await save(chief, "cashier", true, at("bangsar"))).toBe("forbidden");
      expect(await save(other, "cashier", false, at("klcc"))).toBe("forbidden");
      expect(await save(other, "cashier", true, at("bangsar"))).toBe("forbidden");
      expect(await save(cashier, "cashier", false, null)).toBe("forbidden");
      expect(await save(admin, "cashier", true, at("bangsar"))).toBe("forbidden");
      const version = await versionOf(cashier);
      expect(
        await saveStaff(desk, {
          userId: cashier.id,
          version,
          role: "kitchen",
          active: true,
          branchId: at("bangsar"),
        }),
      ).toBe("saved");

      const invites = must(
        await loose().from("role_invites").select("id, branch_id, role").eq("invited_by", boss.id),
      ) as { id: string; branch_id: string | null; role: string }[];
      const here = invites.find((i) => i.branch_id === at("bangsar"))!;
      const wide = invites.find((i) => i.role === "admin")!;
      expect(await cancelInvite(desk, wide.id)).toBe("forbidden");
      const seen = await readTeam(desk, at("bangsar"));
      expect(seen?.invites.map((i) => i.id)).toContain(here.id);
      expect(seen?.members.flatMap((m) => m.places.map((p) => p.branchId))).not.toContain(
        at("klcc"),
      );
      expect(await cancelInvite(desk, here.id)).toBe("cancelled");
      await active(t, { closed: desk.desk });
      expect(await invite("cashier", at("bangsar"))).toBe("forbidden");
    });
  });

  describe("wrong PINs", () => {
    it("are counted, and after five of them only a password helps", async () => {
      const [t, other] = [await tablet(), await tablet()];
      const [mei, stranger] = [await worker("cashier"), await worker("cashier", at("klcc"))];
      const pin = await givePin(t, mei);
      for (const left of [4, 3, 2, 1]) {
        expect(await enter(t, await newPin())).toEqual({ result: "wrong", left });
      }
      expect((await active(t)).paused).toBe(false);
      expect(await enter(t, await newPin())).toEqual({ result: "paused" });
      expect((await active(t)).paused).toBe(true);
      // The right one does not help any more, but it does at the next tablet.
      expect(await enter(t, pin)).toEqual({ result: "paused" });
      expect(await enter(other, pin)).toEqual({ result: "open" });
      const { enterAs } = await devices();
      for (const p of [stranger, buyer]) {
        expect(await enterAs(t.secret, p.id)).toEqual({ result: "denied" });
      }
      expect((await active(t)).paused).toBe(true);
      expect(await enterAs(t.secret, mei.id)).toEqual({ result: "open" });
      expect(await active(t)).toMatchObject({ paused: false, desk: { userId: mei.id } });
      expect(await enter(t, await newPin())).toEqual({ result: "wrong", left: 4 });
      expect(await enter(t, pin)).toEqual({ result: "open" });
      expect(await actionsOf(t)).toEqual([
        "device_authorised",
        "pin_created",
        ...Array(5).fill("pin_wrong"),
        "pin_paused",
        "signed_in",
        "pin_wrong",
        "signed_in",
      ]);
      const [guess] = (await historyOf(t)).filter((h) => h.action === "pin_wrong");
      expect(guess).toMatchObject({ actor_id: null, user_id: null, new_values: null });
    });

    it("are counted one by one, also when they all arrive at once", async () => {
      const t = await tablet();
      const pins = await Promise.all(Array.from({ length: 12 }, newPin));
      const answers = await Promise.all(pins.map((pin) => enter(t, pin)));
      expect(answers.filter((a) => a.result === "wrong")).toHaveLength(4);
      expect(answers.filter((a) => a.result === "paused")).toHaveLength(8);
      expect((await actionsOf(t)).filter((a) => a === "pin_wrong")).toHaveLength(5);
    });

    it("cannot go on for ever in between right ones", async () => {
      const t = await tablet();
      const [mei, pin] = [await worker("cashier"), await newPin()];
      await givePin(t, mei, pin);
      const answers: EnterResult[] = [];
      for (let i = 0; i < 20; i++) {
        if (i % 4 === 0) expect(await enter(t, pin)).toEqual({ result: "open" });
        answers.push(await enter(t, await newPin()));
      }
      expect(answers.slice(0, 16).map((a) => ("left" in a ? a.left : 0))).toEqual(
        Array(4).fill([4, 3, 2, 1]).flat(),
      );
      expect(answers.slice(-4)).toEqual([
        { result: "wrong", left: 3 },
        { result: "wrong", left: 2 },
        { result: "wrong", left: 1 },
        { result: "paused" },
      ]);
      expect(await enter(t, pin)).toEqual({ result: "paused" });
      // Somebody proves who they are: from there on it counts anew.
      expect(await (await devices()).enterAs(t.secret, mei.id)).toEqual({ result: "open" });
      expect(await enter(t, await newPin())).toEqual({ result: "wrong", left: 4 });
    });

    it("do not disturb whoever is at the tablet, nor other tablets", async () => {
      const t = await tablet();
      const desk = await open(t, await givePin(t, await worker("cashier")));
      for (let i = 0; i < 5; i++) await enter(t, await newPin());
      expect((await active(t)).paused).toBe(true);
      expect(await orders(desk, at("bangsar"))).not.toBeNull();
      expect((await active(await tablet())).paused).toBe(false);
    });
  });

  describe("lock", () => {
    it("for the person who is there, once, and not for the next one", async () => {
      const t = await tablet();
      const [mei, arif] = [await worker("cashier"), await worker("cashier")];
      const [pin, other] = [await givePin(t, mei), await givePin(t, arif)];
      const first = await open(t, pin);
      expect((await active(t, { closed: first.desk })).desk).toBeNull();
      expect(await orders(first, at("bangsar"))).toBeNull();
      const second = await open(t, other);
      // A page that was offline says so late.
      expect((await active(t, { closed: first.desk })).desk?.userId).toBe(arif.id);
      expect((await active(t, { closed: second.desk, byItself: true })).desk).toBeNull();
      expect((await historyOf(t)).slice(-4)).toMatchObject([
        { action: "signed_in", user_id: mei.id },
        { action: "screen_locked", user_id: mei.id, actor_id: mei.id },
        { action: "staff_switched", user_id: arif.id },
        { action: "auto_locked", user_id: arif.id, actor_id: null },
      ]);
    });

    it("by themselves when nobody touched them for too long, even without the page", async () => {
      const t = await tablet();
      const pin = await givePin(t, await worker("cashier"));
      const desk = await open(t, pin);
      expect((await active(t)).lockMinutes).toBe(5);
      await letPass(t, 6 * MINUTE);
      expect(await orders(desk, at("bangsar"))).not.toBeNull();
      // A page that says somebody is there keeps it open; one that says nothing does not.
      await active(t, { desk: desk.desk, idle: 10 });
      await letPass(t, 8 * MINUTE);
      expect(await orders(desk, at("bangsar"))).toBeNull();
      // Too late to say so now.
      expect((await active(t, { desk: desk.desk, idle: 0 })).desk).toBeNull();
      expect((await actionsOf(t)).at(-1)).toBe("auto_locked");

      const next = await open(t, pin);
      const since = async () =>
        Date.now() -
        Date.parse(
          must(
            await db()
              .from("staff_device_sessions")
              .select("active_at")
              .eq("id", next.desk)
              .single(),
          ).active_at,
        );
      await letPass(t, 4 * MINUTE);
      await active(t, { desk: next.desk, idle: 100 });
      expect(await since()).toBeGreaterThan(95_000);
      expect(await since()).toBeLessThan(110_000);
      // Never back in time, and only for the session the page is showing.
      await active(t, { desk: next.desk, idle: 3000 });
      await active(t, { desk: desk.desk, idle: 0 });
      expect(await since()).toBeGreaterThan(95_000);
      expect(await since()).toBeLessThan(110_000);
    });

    it("never by themselves as a kitchen display", async () => {
      const t = await tablet({ kind: "kitchen" });
      const desk = await open(t, await givePin(t, await worker("kitchen")));
      await letPass(t, 10 * 60 * MINUTE);
      expect((await active(t)).desk?.userId).toBe(desk.userId);
      expect(await orders(desk, at("bangsar"))).not.toBeNull();
    });
  });

  describe("a change to someone's access", () => {
    it("counts at once at every tablet", async () => {
      const t = await tablet();
      const cashier = await worker("cashier");
      const pin = await givePin(t, cashier);
      const id = await order();
      const desk = await open(t, pin);
      await setPlace(cashier, "kitchen", true);
      expect((await active(t)).desk?.me.places).toEqual([
        { branchId: at("bangsar"), role: "kitchen" },
      ]);
      expect((await orders(desk, at("bangsar")))?.find((o) => o.id === id)?.desk).toBeNull();
      expect(await move(desk, id, "preparing")).toBe("moved");
      expect(await move(desk, id, "done")).toBe("forbidden");

      await setPlace(cashier, "kitchen", false);
      expect(await orders(desk, at("bangsar"))).toBeNull();
      expect(await personAt(t)).toBeNull();
      expect((await actionsOf(t)).at(-1)).toBe("access_ended");
      expect(await enter(t, pin)).toMatchObject({ result: "wrong" });
      expect(await (await devices()).enterAs(t.secret, cashier.id)).toEqual({ result: "denied" });
      // Back at work, with the PIN they had, but nothing opens by itself.
      await setPlace(cashier, "cashier", true);
      expect(await personAt(t)).toBeNull();
      expect(await enter(t, pin)).toEqual({ result: "open" });
    });

    it("takes an admin out who is none any more, and somebody who moved to another branch", async () => {
      const [t, there] = [await tablet(), await tablet({ branchId: at("ttdi") })];
      const boss = await worker("admin");
      const pin = await givePin(t, boss);
      const desk = await open(t, pin);
      must(await db().from("user_roles").delete().eq("user_id", boss.id).select());
      expect(await orders(desk, at("bangsar"))).toBeNull();
      expect(await personAt(t)).toBeNull();
      must(
        await db()
          .from("staff_assignments")
          .insert({ user_id: boss.id, branch_id: at("ttdi"), role: "cashier" })
          .select(),
      );
      expect(await enter(t, pin)).toMatchObject({ result: "wrong" });
      expect(await enter(there, pin)).toEqual({ result: "open" });
    });

    it("ends what was open, also for those who get it back before the tablet looks again", async () => {
      const [t, cashier] = await Promise.all([tablet(), worker("cashier")]);
      const desk = await open(t, await givePin(t, cashier));
      await setPlace(cashier, "cashier", false);
      await setPlace(cashier, "cashier", true);
      expect(await orders(desk, at("bangsar"))).toBeNull();
      expect(await personAt(t)).toBeNull();
    });

    it("leaves an account that was blocked without its PIN", async () => {
      const [t, cashier] = await Promise.all([tablet(), worker("cashier")]);
      const pin = await givePin(t, cashier);
      const block = async (ban_duration: string) => {
        const { error } = await db().auth.admin.updateUserById(cashier.id, { ban_duration });
        expect(error).toBeNull();
      };
      await block("1h");
      expect(await enter(t, pin)).toMatchObject({ result: "wrong" });
      await block("none");
      expect(await enter(t, pin)).toEqual({ result: "open" });
    });

    it("and somebody who deletes their account leaves no PIN and no session behind", async () => {
      const t = await tablet();
      const cashier = await worker("cashier");
      const pin = await givePin(t, cashier);
      const desk = await open(t, pin);
      must(await db().from("staff_members").delete().eq("user_id", cashier.id).select());
      expect(await orders(desk, at("bangsar"))).toBeNull();
      expect(await personAt(t)).toBeNull();
      expect(await enter(t, pin)).toMatchObject({ result: "wrong" });
      // Their PIN is free again.
      await givePin(t, await worker("cashier"), pin);
      expect((await actionsOf(t)).filter((a) => a === "pin_created")).toHaveLength(2);
    });
  });

  describe("taken back", () => {
    it("open nothing from that moment, and nothing of their history is lost", async () => {
      const t = await tablet();
      const cashier = await worker("cashier");
      const pin = await givePin(t, cashier);
      const id = await order();
      const desk = await open(t, pin);
      const { ticket } = await mayChoose(t, cashier);
      expect(await move(desk, id, "preparing")).toBe("moved");
      const { revokeDevice, enterAs, personAtDesk } = await devices();
      expect(await revokeDevice(manager.id, t.id)).toBe("revoked");
      expect(await revokeDevice(manager.id, t.id)).toBe("already");

      expect(await orders(desk, at("bangsar"))).toBeNull();
      expect(await move(desk, id, "ready")).toBe("forbidden");
      expect(await enter(t, pin)).toEqual({ result: "gone" });
      expect(await enterAs(t.secret, cashier.id)).toEqual({ result: "gone" });
      expect(await ticketFor(t, cashier)).toEqual({ result: "gone" });
      expect(await choose(t, ticket, await newPin())).toBe("expired");
      const gone = { status: "revoked", name: t.name, branchId: at("bangsar") };
      expect(await check(t, { desk: desk.desk, idle: 0 })).toEqual(gone);
      expect(await check(t)).toEqual(gone);
      // Whose work it was is still known, and the order is as they left it.
      expect(await personAtDesk(t.secret, desk.desk)).toBe(cashier.id);
      const kept = must(await db().from("orders").select("status").eq("id", id).single());
      expect(kept.status).toBe("preparing");
      expect((await historyOf(t)).at(-1)).toMatchObject({
        action: "device_revoked",
        actor_id: manager.id,
        old_values: { name: t.name },
      });
    });

    it("by those who look after them, also from a shared tablet, and by nobody else", async () => {
      const [t, own] = [await tablet(), await tablet()];
      const { revokeDevice, renameDevice } = await devices();
      const [cashier, elsewhere] = [await worker("cashier"), await worker("manager", at("klcc"))];
      const till = await open(own, await givePin(own, cashier));
      for (const actor of [cashier.id, elsewhere.id, buyer.id, till]) {
        expect(await revokeDevice(actor, t.id)).toBe("forbidden");
        expect(await renameDevice(actor, t.id, "Mine")).toBe("forbidden");
      }
      const desk = await open(own, await givePin(own, await worker("manager")));
      const far = await tablet({ branchId: at("klcc") });
      expect(await revokeDevice(desk, far.id)).toBe("forbidden");
      expect(await revokeDevice(desk, t.id)).toBe("revoked");
      // The one they are using goes too, and with it what they could do there.
      const last = await tablet();
      expect(await revokeDevice(desk, own.id)).toBe("revoked");
      expect(await revokeDevice(desk, last.id)).toBe("forbidden");
      expect(await revokeDevice(admin.id, crypto.randomUUID())).toBe("not_found");
    });

    it("are renamed until then", async () => {
      const [t, other] = [await tablet(), await tablet()];
      const { revokeDevice, renameDevice } = await devices();
      const name = `Till ${crypto.randomUUID().slice(0, 8)}`;
      expect(await renameDevice(manager.id, t.id, `  ${name} `)).toBe("saved");
      expect((await active(t)).name).toBe(name);
      expect(await renameDevice(manager.id, t.id, name)).toBe("saved");
      expect(await renameDevice(manager.id, other.id, name.toLowerCase())).toBe("name_taken");
      expect(await renameDevice(manager.id, t.id, name.toUpperCase())).toBe("saved");
      expect((await actionsOf(t)).filter((a) => a === "device_renamed")).toHaveLength(2);
      await revokeDevice(manager.id, t.id);
      expect(await renameDevice(manager.id, t.id, "Late")).toBe("not_found");
      expect(await renameDevice(manager.id, other.id, name)).toBe("saved");
    });
  });

  describe("a request", () => {
    const tokenOf = async ({ client }: Person) =>
      (await client.auth.getSession()).data.session!.access_token;
    /** Whom the staff server functions work for when a browser with these asks. */
    async function asks(from: { tablet?: Tablet; desk?: string; signedIn?: Person | string }) {
      request.cookies.clear();
      request.headers.clear();
      request.answer.clear();
      if (from.tablet) request.cookies.set("mochi-device", from.tablet.cookie);
      if (from.desk) request.headers.set("x-mochi-desk", from.desk);
      if (from.signedIn) {
        const token =
          typeof from.signedIn === "string" ? from.signedIn : await tokenOf(from.signedIn);
        request.headers.set("authorization", `Bearer ${token}`);
      }
      const { whoAsks } = await import("@/lib/staff-request.server");
      return (await whoAsks()).actor;
    }
    const may = async (actor: Awaited<ReturnType<typeof asks>>, what: "orders" | "team") =>
      (await import("@/lib/staff-actor.server")).may(actor, at("bangsar"), what);

    it("from a tablet is for whoever is at it, never for a sign-in that was left there", async () => {
      const [t, cashier] = await Promise.all([tablet(), worker("cashier")]);
      const here = await open(t, await givePin(t, cashier));
      const actor = await asks({ tablet: t, desk: here.desk, signedIn: admin });
      expect(actor).toEqual(here);
      expect(await may(actor, "orders")).toBe(true);
      expect(await may(actor, "team")).toBe(false);
      expect(request.answer.get("cache-control")).toBe("no-store");
    });

    it("from a tablet nobody has opened is refused, whoever is signed in there", async () => {
      const t = await tablet();
      await expect(asks({ tablet: t, signedIn: admin })).rejects.toThrow("Unauthorized");
      await expect(asks({ tablet: t })).rejects.toThrow("Unauthorized");
    });

    it("with a session from another tablet is nobody's, and one that is over may do nothing", async () => {
      const [one, two, cashier] = await Promise.all([tablet(), tablet(), worker("cashier")]);
      const here = await open(one, await givePin(one, cashier));
      for (const from of [
        { tablet: two, desk: here.desk },
        { desk: here.desk, signedIn: admin },
        { tablet: one, desk: crypto.randomUUID() },
      ]) {
        const actor = await asks(from);
        expect(actor).toMatchObject({ userId: "00000000-0000-0000-0000-000000000000" });
        expect(await may(actor, "orders")).toBe(false);
      }
      await expect(asks({ tablet: one, desk: "not a session" })).rejects.toThrow("Unauthorized");
      expect(await may(await asks({ tablet: one, desk: here.desk }), "orders")).toBe(true);
      await check(one, { closed: here.desk });
      expect(await may(await asks({ tablet: one, desk: here.desk }), "orders")).toBe(false);
    });

    it("from a tablet that was taken back is for its own sign-in again, and for nobody without", async () => {
      const [t, cashier] = await Promise.all([tablet(), worker("cashier")]);
      const here = await open(t, await givePin(t, cashier));
      expect(await (await devices()).revokeDevice(admin.id, t.id)).toBe("revoked");
      expect(await may(await asks({ tablet: t, desk: here.desk }), "orders")).toBe(false);
      expect(await asks({ tablet: t, signedIn: manager })).toBe(manager.id);
      await expect(asks({ tablet: t })).rejects.toThrow("Unauthorized");
    });

    it("from somebody's own browser is for who is signed in there", async () => {
      expect(await asks({ signedIn: manager })).toBe(manager.id);
      await expect(asks({})).rejects.toThrow("Unauthorized");
      await expect(asks({ signedIn: "not.a.token" })).rejects.toThrow("Unauthorized");
    });

    it("gives a tablet a cookie that pages cannot read and other websites cannot send", async () => {
      const { keepDevice } = await import("@/lib/staff-request.server");
      request.given = [];
      request.cookies.clear();
      keepDevice();
      expect(request.given).toEqual([]);
      keepDevice("a secret");
      expect(request.given).toEqual([
        {
          name: "mochi-device",
          value: "a secret",
          how: expect.objectContaining({
            httpOnly: true,
            sameSite: "strict",
            path: "/",
            maxAge: 400 * 24 * 60 * 60,
          }) as object,
        },
      ]);
    });

    it("with a password that was just typed proves who somebody is, if they are staff", async () => {
      const { whoProved } = await import("@/lib/staff-access.server");
      const cashier = await worker("cashier");
      const token = await tokenOf(cashier);
      expect(await whoProved(token)).toEqual({ userId: cashier.id });
      expect(await whoProved(await tokenOf(buyer))).toEqual({ result: "denied" });
      expect(await whoProved("not.a.token")).toEqual({ result: "failed" });
      // The token itself stays good for up to an hour after they signed out.
      await cashier.client.auth.signOut();
      expect(await whoProved(token)).toEqual({ result: "failed" });
    });
  });

  describe("the page about them", () => {
    it("shows a manager their own branch, an admin every branch, and others nothing", async () => {
      const [here, there] = [
        await tablet({ model: "android" }),
        await tablet({ branchId: at("klcc") }),
      ];
      await active(here);
      const { readDevices, revokeDevice } = await devices();
      const own = await readDevices(manager.id, at("bangsar"), null);
      const row = own!.devices.find((d) => d.id === here.id)!;
      expect(row).toMatchObject({
        name: here.name,
        branchId: at("bangsar"),
        kind: "counter",
        model: "android",
        lockMinutes: 5,
        authorisedBy: "Ada Admin",
        endedAt: null,
        revokedBy: null,
      });
      expect(row.code).toMatch(/^BAN-\d{3,}$/);
      expect(Math.abs(own!.at - row.lastSeenAt!)).toBeLessThan(10_000);
      expect(own!.devices.map((d) => d.id)).not.toContain(there.id);
      expect(own!.here).toBeNull();
      expect((await readDevices(admin.id, at("bangsar"), here.secret))?.here).toBe(here.id);
      expect((await readDevices(admin.id, null, null))?.devices.map((d) => d.id)).toEqual(
        expect.arrayContaining([here.id, there.id]),
      );
      await revokeDevice(manager.id, here.id);
      const after = await readDevices(manager.id, at("bangsar"), null);
      expect(after?.devices.find((d) => d.id === here.id)).toMatchObject({
        endedAt: expect.any(Number) as number,
        revokedBy: "Mona Manager",
        unused: false,
      });
      const cashier = await worker("cashier");
      expect(await readDevices(manager.id, null, null)).toBeNull();
      expect(await readDevices(manager.id, at("klcc"), null)).toBeNull();
      expect(await readDevices(cashier.id, at("bangsar"), null)).toBeNull();
      // Nothing that would let anybody be that tablet, or listen in on it.
      const all = JSON.stringify(after);
      for (const hidden of [here.secret, here.cookie, "secret", "live_key", "staff-device:"]) {
        expect(all).not.toContain(hidden);
      }
    });

    it("tells what happened, newest first, also when a tablet was away", async () => {
      const t = await tablet();
      const { readDeviceHistory } = await devices();
      const pin = await givePin(t, await worker("cashier", at("bangsar"), "Mei Lin"));
      await open(t, pin);
      await letPass(t, 2 * MINUTE, "seen");
      await active(t);
      expect(await actionsOf(t)).not.toContain("device_offline");
      await letPass(t, 18 * MINUTE, "seen");
      await active(t);
      const history = (await readDeviceHistory(manager.id, t.id, 50))!;
      const short = history.map(({ action, name }) => [action, name]);
      expect(short).toEqual([
        ["device_online", null],
        ["signed_in", "Mei Lin"],
        ["pin_created", "Mei Lin"],
        ["device_authorised", "Ada Admin"],
        ["device_offline", null],
      ]);
      const away = history.find((e: DeviceEvent) => e.action === "device_offline")!;
      expect(Date.now() - away.at).toBeGreaterThan(17 * MINUTE);
      expect(await readDeviceHistory(manager.id, t.id, 2)).toHaveLength(2);
      const elsewhere = await worker("manager", at("klcc"));
      expect(await readDeviceHistory(elsewhere.id, t.id, 50)).toBeNull();
      expect(await readDeviceHistory(buyer.id, t.id, 50)).toBeNull();
    });
  });

  describe("live updates", () => {
    it("reach a tablet without any sign-in, and carry nothing", async () => {
      const t = await tablet();
      const cashier = await worker("cashier");
      const pin = await givePin(t, cashier);
      const { topic } = await active(t);
      const { realtime } = browser();
      const heard: unknown[] = [];
      const channel = realtime.channel(topic, { config: { private: true } });
      channel.on("broadcast", { event: "orders_changed" }, ({ payload }) => heard.push(payload));
      await new Promise<void>((resolve) => {
        channel.subscribe((status) => status === "SUBSCRIBED" && resolve());
      });
      const pause = () => new Promise((resolve) => setTimeout(resolve, 500));
      /** What rings, and nothing else does. */
      const rings = async (what: () => Promise<unknown>, times: number) => {
        await pause();
        heard.length = 0;
        await what();
        await vi.waitFor(() => expect(heard).toHaveLength(times), 5_000);
        await pause();
        expect(heard).toHaveLength(times);
      };
      // Just after the test database starts, signals get lost until the live service is awake.
      await vi.waitFor(async () => {
        await order();
        await pause();
        expect(heard.length).toBeGreaterThan(0);
      }, 20_000);

      let id = "";
      await rings(async () => (id = await order()), 1);
      expect(Object.keys(heard[0] as object).filter((key) => key !== "id")).toEqual([]);
      await rings(() => order(at("klcc")), 0);
      await rings(() => move(cashier.id, id, "preparing"), 1);
      await rings(() => enter(t, pin), 1);
      await rings(() => setPlace(cashier, "kitchen", true), 2);
      const { revokeDevice } = await devices();
      await rings(() => revokeDevice(admin.id, t.id), 1);
      // It hears that it was taken back, and nothing after that.
      await rings(() => order(), 0);
      // Nobody can say something there, or listen to a topic by its first letters.
      const answer = await channel.send({
        type: "broadcast",
        event: "orders_changed",
        payload: {},
      });
      await pause();
      expect([answer, heard]).toEqual([expect.any(String), []]);
      void realtime.disconnect();
    });

    it("let a locked tablet know that there is something new, and not what", async () => {
      const t = await tablet({ branchId: at("ttdi") });
      const cashier = await worker("cashier", at("ttdi"));
      const listen = async () => (await active(t, { listen: true })).news!;
      const before = await listen();
      const id = await order(at("ttdi"));
      const later = await order(at("ttdi"), {
        pickup_when: "scheduled",
        collect_at: new Date(Date.now() + DAY).toISOString(),
      });
      const [code] = (await listen()).filter((one) => !before.includes(one));
      expect(await listen()).toHaveLength(before.length + 1);
      expect(code).toMatch(/^[0-9a-f]{16}$/);
      expect([id, later].join().replaceAll("-", "")).not.toContain(code);
      // The next tablet has another code for it, and nobody is told unless they ask or while it is open.
      const next = await tablet({ branchId: at("ttdi") });
      expect((await active(next, { listen: true })).news).not.toContain(code);
      expect((await active(t)).news).toBeNull();
      expect(await move(cashier.id, id, "preparing")).toBe("moved");
      expect(await listen()).toEqual(before);
      await open(t, await givePin(t, cashier));
      expect((await active(t, { listen: true })).news).toBeNull();
    });
  });
});
