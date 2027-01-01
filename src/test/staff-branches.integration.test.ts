import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import { defaultChoices, lineKey } from "@/lib/cart";
import { allDishes } from "@/lib/menu";
import {
  BRANCH_ROLES,
  PAST_MAX,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  roleMay,
  STAFF_ROLES,
  type NewStaff,
  type StaffRole,
  type TeamMember,
} from "@/lib/staff";

import {
  atWork,
  browser,
  confirmed,
  db,
  forget,
  join,
  must,
  newAddress,
  place,
  rolesOf,
  type Person,
} from "./people";
import { openBranch, PLACES, removeBranch } from "./test-orders";

// Needs a throwaway database: STAFF_DB_TEST=1 bunx vitest run src/test/staff-branches.integration.test.ts
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["STAFF_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const team = () => import("@/lib/team.server");
const { bangsar, klcc, ttdi } = { bangsar: "bangsar", klcc: "klcc", ttdi: "ttdi" };
const branch: Record<string, string> = {};
const at = (code: string) => branch[code]!;

/** What the app's server does when one of these people opens a staff page or taps something there. */
const meOf = async (p: Person) => (await import("@/lib/staff-access.server")).staffMe(p.client);
/** All they get to see of a branch's orders: what there is to do, and at the desk also what is over. */
const ordersFor = async (p: Person, branchId: string | null) => {
  const { readOpenOrders, readPastOrders } = await import("@/lib/staff-live.server");
  const [open, past] = await Promise.all([
    readOpenOrders(p.id, branchId),
    readPastOrders(p.id, branchId, {
      show: null,
      number: null,
      oldestFirst: false,
      limit: PAST_MAX,
    }),
  ]);
  return open && [...open.orders, ...(past?.orders ?? [])];
};
const sees = async (p: Person, branchId: string | null) =>
  (await ordersFor(p, branchId))?.map((o) => o.id);
const move = async (p: Person, id: string, status: string) =>
  (await import("@/lib/staff-orders.server")).moveOrder(p.id, id, status);
const teamAt = async (p: Person, branchId: string | null) =>
  (await team()).readTeam(p.id, branchId);
const invite = async (p: Person, over: Partial<NewStaff> = {}, again = false) =>
  (await team()).inviteStaff(
    p.id,
    { name: "Priya", email: newAddress(), role: "cashier", branchId: at(bangsar), ...over },
    again,
  );
const memberOf = async (id: string): Promise<TeamMember> => {
  const everyone = await (await team()).readTeam(admin.id, null);
  const found = everyone?.members.find((m) => m.userId === id);
  if (!found) throw new Error("not on the team");
  return found;
};
/** Changes someone as a page would that was opened just now. */
const save = async (
  p: Person,
  target: { id: string },
  role: StaffRole,
  branchId: string | null,
  { active = true, version }: { active?: boolean; version?: number } = {},
) =>
  (await team()).saveStaff(p.id, {
    userId: target.id,
    role,
    branchId,
    active,
    version: version ?? (await memberOf(target.id)).version,
  });
const placesOf = async (id: string) =>
  Object.fromEntries(
    (await memberOf(id)).places.map((p) => [
      Object.keys(branch).find((code) => branch[code] === p.branchId),
      p.active ? p.role : `${p.role}, off`,
    ]),
  );
const historyOf = async (column: "user_id" | "email", value: string) =>
  must(await loose().from("staff_audit").select("*").eq(column, value).order("id")) as {
    at: string;
    actor_id: string | null;
    action: string;
    email: string | null;
    branch_id: string | null;
    old_values: unknown;
    new_values: unknown;
  }[];

const testTables = ["Z91", "Z92", "TTDI-A01"];
const testBranches: string[] = [];
let admin: Person;
let buyer: Person;
/** Newer than any other test's orders, so it is always among the newest that a page gets. */
let ahead = Date.now() + 9e8;
async function order(over: Record<string, unknown> = {}): Promise<string> {
  ahead += 1000;
  const row = {
    user_id: buyer.id,
    mode: "pickup",
    pickup_when: "asap",
    order_no: "TEST",
    status: "scheduled",
    payment_status: "paid",
    branch_id: at(bangsar),
    customer_name: "Mrs Private",
    customer_phone: "+60129998877",
    remarks: "Less ice",
    lines: [
      {
        key: "latte",
        dishId: "latte",
        choices: {},
        qty: 2,
        unitPrice: 4321,
        name: { en: "Latte", zh: "拿铁" },
      },
    ],
    subtotal: 8642,
    total: 8642,
    created_at: new Date(ahead).toISOString(),
    ...over,
  };
  return (must(await loose().from("orders").insert(row).select("id").single()) as { id: string })
    .id;
}
const statusOf = async (id: string) =>
  must(await db().from("orders").select("status").eq("id", id).single()).status;

describe.skipIf(!enabled)("staff, branches and roles", () => {
  beforeAll(async () => {
    for (const b of must(await db().from("branches").select("id, code"))) branch[b.code] = b.id;
    [admin, buyer] = await Promise.all([atWork("admin"), confirmed()]);
    await join(buyer, buyer.email);
  });
  afterAll(async () => {
    await forget();
    must(await loose().from("cafe_tables").delete().in("code", testTables).select());
    for (const id of testBranches) await removeBranch(id);
  });

  it("the pages and the database agree on what each role may do", async () => {
    for (const role of [...STAFF_ROLES, "staff", "nobody"]) {
      const allowed = await Promise.all(
        PERMISSIONS.map(async (p) =>
          must(await db().rpc("staff_role_can", { p_role: role, p_permission: p })) ? p : null,
        ),
      );
      const says: readonly string[] = ROLE_PERMISSIONS[role as StaffRole] ?? [];
      expect(allowed.filter(Boolean), role).toEqual(PERMISSIONS.filter((p) => says.includes(p)));
    }
  });

  describe("orders", () => {
    it("are only there for people at that branch, whoever asks for them", async () => {
      const [here, there] = [await order(), await order({ branch_id: at(klcc) })];
      const cashier = await atWork("cashier", at(bangsar));
      const manager = await atWork("manager", at(klcc));
      expect(await sees(cashier, at(bangsar))).toContain(here);
      expect(await sees(cashier, at(bangsar))).not.toContain(there);
      expect(await sees(manager, at(klcc))).toContain(there);
      expect(await sees(manager, at(klcc))).not.toContain(here);
      for (const [person, elsewhere] of [
        [cashier, at(klcc)],
        [cashier, null],
        [manager, at(bangsar)],
        [manager, null],
        [buyer, at(bangsar)],
        [buyer, null],
      ] as const) {
        expect(await ordersFor(person, elsewhere)).toBeNull();
        // The database says the same when it is asked directly.
        const rows = await loose().rpc("staff_orders", {
          p_actor: person.id,
          p_branch_id: elsewhere,
        });
        expect(must(rows)).toEqual([]);
      }
      expect(await sees(admin, null)).toEqual(expect.arrayContaining([here, there]));
      expect(await sees(admin, at(klcc))).not.toContain(here);
    });

    it("follow someone who works at two branches, with the role they have at each", async () => {
      const [here, there] = [await order(), await order({ branch_id: at(klcc) })];
      const both = await atWork("kitchen", at(bangsar));
      await place(both, "manager", at(klcc));
      expect(await meOf(both)).toMatchObject({
        admin: false,
        places: [
          { branchId: at(bangsar), role: "kitchen" },
          { branchId: at(klcc), role: "manager" },
        ],
      });
      const [first] = (await ordersFor(both, at(bangsar)))!.filter((o) => o.id === here);
      const [second] = (await ordersFor(both, at(klcc)))!.filter((o) => o.id === there);
      expect(first!.desk).toBeNull();
      expect(second!.desk).toMatchObject({ total: 8642 });
      expect(await teamAt(both, at(bangsar))).toBeNull();
      expect(await teamAt(both, at(klcc))).not.toBeNull();
      expect(await move(both, here, "preparing")).toBe("moved");
      expect(await ordersFor(both, null)).toBeNull();
    });

    it("reach the kitchen without names, phone numbers, addresses or money, once there is work to do", async () => {
      const home = {
        label: "home",
        line: "12 Secret Road",
        building: "",
        unit: "",
        postcode: "",
        city: "",
        state: "",
      };
      const drive = {
        mode: "delivery",
        status: "confirmed",
        delivery_address: home,
        delivery_lat: 3.1,
        delivery_lng: 101.6,
      };
      const [ids, kitchen, cashier] = [
        {
          pickup: await order(),
          delivery: await order({ ...drive, remarks: "Gate code 4242" }),
          unpaid: await order({ status: "awaiting_payment", payment_status: "pending" }),
          finished: await order({ status: "done" }),
        },
        await atWork("kitchen", at(bangsar)),
        await atWork("cashier", at(bangsar)),
      ];
      const work = (await ordersFor(kitchen, at(bangsar)))!;
      const mine = work.filter((o) => Object.values(ids).includes(o.id));
      expect(mine.map((o) => o.id).sort()).toEqual([ids.pickup, ids.delivery].sort());
      expect(mine.find((o) => o.id === ids.pickup)).toMatchObject({
        remarks: "Less ice",
        desk: null,
      });
      expect(JSON.stringify(work)).not.toMatch(
        /Private|9998877|Secret|4242|4321|8642|total|payment/,
      );
      const desk = (await ordersFor(cashier, at(bangsar)))!;
      expect(desk.map((o) => o.id)).toEqual(
        expect.arrayContaining([ids.pickup, ids.delivery, ids.finished]),
      );
      expect(desk.map((o) => o.id)).not.toContain(ids.unpaid);
      expect(desk.find((o) => o.id === ids.delivery)).toMatchObject({
        remarks: "Gate code 4242",
        desk: {
          total: 8642,
          customerName: "Mrs Private",
          customerPhone: "+60129998877",
          address: { line: "12 Secret Road" },
        },
      });
    });

    it("without a branch are for admins, until their table has one", async () => {
      const table = async (code: string, branch_id: string | null) =>
        (
          must(
            await loose()
              .from("cafe_tables")
              .insert({ code, table_no: code, branch_id })
              .select("id")
              .single(),
          ) as { id: string }
        ).id;
      const eat = async (table_id: string, table_code: string) => {
        const visit = {
          table_id,
          table_code,
          user_id: buyer.id,
          payment_status: "paid",
          status: "closed",
          access_expires_at: new Date().toISOString(),
        };
        const { id } = must(
          await loose().from("dining_sessions").insert(visit).select("id").single(),
        ) as { id: string };
        return order({
          mode: "dinein",
          branch_id: null,
          table_no: table_code,
          dining_session_id: id,
          status: "preparing",
          payment_status: "offline",
        });
      };
      const [placed, loosely] = [
        await eat(await table("Z91", at(bangsar)), "Z91"),
        await eat(await table("Z92", null), "Z92"),
      ];
      const [cashier, other] = [
        await atWork("cashier", at(bangsar)),
        await atWork("cashier", at(klcc)),
      ];
      expect(await sees(cashier, at(bangsar))).toContain(placed);
      expect(await sees(cashier, at(bangsar))).not.toContain(loosely);
      expect(await sees(other, at(klcc))).not.toContain(placed);
      expect(await sees(admin, null)).toEqual(expect.arrayContaining([placed, loosely]));
      expect(await move(cashier, loosely, "preparing")).toBe("forbidden");
      expect(await move(cashier, placed, "preparing")).toBe("moved");
      expect(await move(admin, loosely, "preparing")).toBe("moved");
    });

    it("are moved only by people at that branch, and by the kitchen only while preparing", async () => {
      const id = await order();
      const [cashier, kitchen, elsewhere] = [
        await atWork("cashier", at(bangsar)),
        await atWork("kitchen", at(bangsar)),
        await atWork("manager", at(klcc)),
      ];
      for (const person of [elsewhere, buyer])
        expect(await move(person, id, "preparing")).toBe("forbidden");
      for (const wrong of ["cancelled", "scheduled", "delivery_failed", "awaiting_payment"]) {
        expect(await move(admin, id, wrong), wrong).toBe("forbidden");
      }
      expect(await statusOf(id)).toBe("scheduled");
      expect(await move(kitchen, id, "preparing")).toBe("moved");
      expect(await move(kitchen, id, "ready")).toBe("moved");
      expect(await move(kitchen, id, "done")).toBe("forbidden");
      // Nobody collects what can still turn out not to be ready.
      expect(await move(cashier, id, "done")).toBe("changed");
      await vi.waitFor(
        async () => {
          await ordersFor(cashier, at(bangsar));
          expect(await statusOf(id)).toBe("ready");
        },
        { timeout: 10_000, interval: 500 },
      );
      expect(await move(cashier, id, "done")).toBe("moved");
      expect(await move(cashier, id, "preparing")).toBe("changed");
      expect(await statusOf(id)).toBe("done");
      expect(await move(admin, crypto.randomUUID(), "ready")).toBe("not_found");
    });

    it("are started by exactly those of whom the team page says so", async () => {
      const atBranch = BRANCH_ROLES.map(
        async (role) => [role, await atWork(role, at(bangsar))] as const,
      );
      for (const [role, person] of [
        ...(await Promise.all(atBranch)),
        ["admin", admin] as const,
        [null, buyer] as const,
      ]) {
        const says = roleMay(role, "kitchen") ? "moved" : "forbidden";
        expect(await move(person, await order(), "preparing"), `${role}`).toBe(says);
      }
    });

    it("cannot be read past the server: a browser only gets the person's own", async () => {
      const theirs = await order();
      const manager = await atWork("manager", at(bangsar));
      const own = await order({ user_id: manager.id });
      for (const [person, ids] of [
        [manager, [own]],
        [admin, []],
      ] as const) {
        const rows = must(await person.client.from("orders").select("id").in("id", [theirs, own]));
        expect(rows.map((r) => r.id)).toEqual(ids);
      }
    });
  });

  describe("tables", () => {
    const TEN = Array.from({ length: 10 }, (_, i) => `A${String(i + 1).padStart(2, "0")}`);
    const server = () => import("@/lib/orders.server");
    /** A round, ordered with the code in the table's QR link. */
    const eat = async (table: string, requestId: string = crypto.randomUUID()) => {
      const answer = await (
        await server()
      ).saveOrder({
        userId: buyer.id,
        guestToken: null,
        table,
        cart: { [lineKey(allDishes[0]!.id, defaultChoices(allDishes[0]!))]: 1 },
        mode: "dinein",
        when: "asap",
        couponId: null,
        requestId,
      });
      if (!answer.ok) throw new Error(answer.error);
      ahead += 1000;
      const created_at = new Date(ahead).toISOString();
      const { id } = answer.order;
      must(await loose().from("orders").update({ created_at }).eq("id", id).select("id"));
      return answer.order;
    };

    it("A01 to A10 are at KLCC, and open with the QR links they always had", async () => {
      const rows = must(await db().from("cafe_tables").select("*").in("code", TEN).order("code"));
      expect(rows.map((t) => [t.code, t.table_no, t.branch_id, t.active])).toEqual(
        TEN.map((code) => [code, code, at(klcc), true]),
      );
      const { tableAccess } = await server();
      for (const table of TEN) {
        const answer = await tableAccess(table.toLowerCase());
        expect(answer).toMatchObject({ ok: true, table, tableNo: table });
      }
    });

    it("may have the same number at two branches, and nobody mixes them up", async () => {
      const theirs = { code: "TTDI-A01", table_no: "A01", branch_id: at(ttdi) };
      must(await db().from("cafe_tables").insert(theirs).select("id"));
      expect(await (await server()).tableAccess("ttdi-a01")).toMatchObject({
        ok: true,
        table: "TTDI-A01",
        tableNo: "A01",
      });
      const [here, there, again] = [await eat("A01"), await eat("TTDI-A01"), await eat("A01")];
      expect([here.tableNo, there.tableNo]).toEqual(["A01", "A01"]);
      expect(again.sessionId).toBe(here.sessionId);
      expect(there.sessionId).not.toBe(here.sessionId);

      const [cashier, kitchen, elsewhere] = [
        await atWork("cashier", at(klcc)),
        await atWork("kitchen", at(klcc)),
        await atWork("manager", at(ttdi)),
      ];
      for (const [person, branchId, own, other] of [
        [cashier, at(klcc), here, there],
        [kitchen, at(klcc), here, there],
        [elsewhere, at(ttdi), there, here],
      ] as const) {
        expect(await sees(person, branchId)).toContain(own.id);
        expect(await sees(person, branchId)).not.toContain(other.id);
        expect(await move(person, other.id, "preparing")).toBe("forbidden");
      }
      const all = (await ordersFor(admin, null))!;
      for (const [{ id }, code] of [
        [here, klcc],
        [there, ttdi],
      ] as const) {
        expect(all.find((o) => o.id === id)).toMatchObject({ tableNo: "A01", branchId: at(code) });
      }
      expect(await move(kitchen, here.id, "preparing")).toBe("moved");
      expect(await move(elsewhere, there.id, "preparing")).toBe("moved");
    });

    it("have rounds that are new until somebody at the branch starts on them, each once", async () => {
      const own = await openBranch(PLACES.bell);
      const code = `B-${crypto.randomUUID().slice(0, 6).toUpperCase()}`;
      must(
        await db().from("cafe_tables").insert({ code, table_no: "A01", branch_id: own }).select(),
      );
      testBranches.push(own);
      testTables.push(code);
      const [cashier, kitchen, elsewhere] = [
        await atWork("cashier", own),
        await atWork("kitchen", own),
        await atWork("manager", at(bangsar)),
      ];
      const news = async (p: Person, branchId: string | null) =>
        (await ordersFor(p, branchId))!.filter((o) => o.isNew).map((o) => o.id);
      let rings = 0;
      const { data } = await cashier.client.auth.getSession();
      const { realtime } = browser();
      await realtime.setAuth(data.session!.access_token);
      const channel = realtime.channel(`staff-orders:${own}`, { config: { private: true } });
      channel.on("broadcast", { event: "orders_changed" }, () => rings++);
      await new Promise<void>((resolve) => {
        channel.subscribe((status) => status === "SUBSCRIBED" && resolve());
      });
      const pause = () => new Promise((resolve) => setTimeout(resolve, 500));
      const heard = (n: number) => vi.waitFor(() => expect(rings).toBe(n), 5_000);
      // Just after the test database starts, signals get lost until the live service is awake.
      await vi.waitFor(async () => {
        await order({ branch_id: own, status: "done" });
        await pause();
        expect(rings).toBeGreaterThan(0);
      }, 20_000);
      await pause();
      rings = 0;

      const first = await eat(code);
      await heard(1);
      for (const p of [cashier, kitchen]) expect(await news(p, own)).toEqual([first.id]);
      expect(await news(admin, null)).toContain(first.id);
      expect(await news(elsewhere, at(bangsar))).not.toContain(first.id);

      // Only the people there can take it on. Two of them at once is one start, and one ring.
      expect(await move(elsewhere, first.id, "preparing")).toBe("forbidden");
      expect(await news(cashier, own)).toEqual([first.id]);
      expect(
        await Promise.all([cashier, kitchen].map((p) => move(p, first.id, "preparing"))),
      ).toEqual(["moved", "moved"]);
      await heard(2);
      for (const p of [cashier, kitchen]) expect(await news(p, own)).toEqual([]);
      expect(await statusOf(first.id)).toBe("preparing");

      // The next round on the same bill is new again, and only once when the phone sends it twice.
      const requestId = crypto.randomUUID();
      const second = await eat(code, requestId);
      expect((await eat(code, requestId)).id).toBe(second.id);
      expect(second.sessionId).toBe(first.sessionId);
      await heard(3);
      expect(await news(kitchen, own)).toEqual([second.id]);
      // It cannot be ready before somebody has started on it.
      expect(await move(kitchen, second.id, "ready")).toBe("changed");
      expect(await news(cashier, own)).toEqual([second.id]);
      expect(await move(kitchen, second.id, "preparing")).toBe("moved");
      expect(await news(cashier, own)).toEqual([]);
      await heard(4);
      void realtime.disconnect();
    });

    it("cannot share a number at one branch, or a QR link anywhere", async () => {
      for (const twice of [
        { code: "KLCC-A01", table_no: "A01", branch_id: at(klcc) },
        { code: "A01", table_no: "A99", branch_id: at(ttdi) },
      ]) {
        expect((await db().from("cafe_tables").insert(twice)).error?.code).toBe("23505");
      }
    });
  });

  describe("someone without a branch", () => {
    it("from before there were branches gets in, but sees nothing until an admin gives them one", async () => {
      const old = await confirmed();
      await join(old, old.email, "Old Hand");
      must(await db().from("user_roles").insert({ user_id: old.id, role: "staff" }).select());
      expect(await meOf(old)).toEqual({ name: "Old Hand", admin: false, places: [] });
      for (const where of [at(bangsar), null]) {
        expect(await ordersFor(old, where)).toBeNull();
        expect(await teamAt(old, where)).toBeNull();
      }
      expect(await move(old, await order(), "preparing")).toBe("forbidden");
      expect(await memberOf(old.id)).toMatchObject({ name: "Old Hand", waiting: true, places: [] });
      expect(await save(admin, old, "cashier", at(bangsar))).toBe("saved");
      expect(await rolesOf(old.id)).toEqual([]);
      expect(await memberOf(old.id)).toMatchObject({ waiting: false });
      expect(await sees(old, at(bangsar))).toBeDefined();
    });
  });

  describe("a branch manager", () => {
    let manager: Person;
    beforeAll(async () => {
      manager = await atWork("manager", at(bangsar), "Aisha");
    });

    it("sees the team at their branch, and is not told where else someone works", async () => {
      const [both, elsewhere] = [
        await atWork("cashier", at(bangsar), "Jia Wei"),
        await atWork("cashier", at(klcc)),
      ];
      await place(both, "manager", at(klcc));
      const mine = (await teamAt(manager, at(bangsar)))!;
      expect(mine.members.map((m) => m.userId)).toEqual(
        expect.arrayContaining([manager.id, both.id]),
      );
      expect(mine.members.map((m) => m.userId)).not.toContain(elsewhere.id);
      expect(mine.members.map((m) => m.userId)).not.toContain(admin.id);
      expect(mine.members.find((m) => m.userId === both.id)).toMatchObject({
        name: "Jia Wei",
        email: both.email,
        places: [{ branchId: at(bangsar), role: "cashier", active: true }],
      });
      expect(await teamAt(manager, at(klcc))).toBeNull();
      expect(await teamAt(manager, null)).toBeNull();
      expect(await placesOf(both.id)).toEqual({ bangsar: "cashier", klcc: "manager" });
    });

    it("invites cashiers and kitchen staff to their own branch, and nobody else", async () => {
      for (const role of ["cashier", "kitchen"] as const)
        expect(await invite(manager, { role })).toBe("invited");
      for (const no of [
        { role: "manager" },
        { role: "admin", branchId: null },
        { role: "admin" },
        { branchId: at(klcc) },
        { branchId: null },
        { role: "staff" as StaffRole },
      ] as const) {
        expect(await invite(manager, no), JSON.stringify(no)).toBe("forbidden");
      }
      for (const role of ["cashier", "kitchen"] as const) {
        expect(await invite(await atWork(role, at(bangsar)))).toBe("forbidden");
      }
      expect(await invite(buyer)).toBe("forbidden");
    });

    it("leaves anyone who also works elsewhere to an admin", async () => {
      const [works, admins, invited] = [
        await atWork("cashier", at(klcc)),
        await atWork("admin"),
        newAddress(),
      ];
      expect(await invite(admin, { email: invited, branchId: at(klcc) })).toBe("invited");
      for (const email of [works.email, admins.email, invited])
        expect(await invite(manager, { email })).toBe("ask_admin");
      expect(await invite(admin, { email: works.email })).toBe("granted");
      expect(await placesOf(works.id)).toEqual({ bangsar: "cashier", klcc: "cashier" });
      // Someone an admin moved away does not come back by a manager's hand either.
      expect(await save(admin, works, "cashier", at(bangsar), { active: false })).toBe("saved");
      expect(await save(manager, works, "cashier", at(bangsar))).toBe("ask_admin");
    });

    it("changes their cashiers and kitchen staff, but nobody above that, elsewhere, or themselves", async () => {
      const mei = await atWork("cashier", at(bangsar));
      expect(await save(manager, mei, "kitchen", at(bangsar))).toBe("saved");
      expect(await save(manager, mei, "kitchen", at(bangsar), { active: false })).toBe("saved");
      expect(await save(manager, mei, "cashier", at(bangsar))).toBe("saved");
      expect(await placesOf(mei.id)).toEqual({ bangsar: "cashier" });
      const [second, elsewhere, boss] = [
        await atWork("manager", at(bangsar)),
        await atWork("cashier", at(klcc)),
        await atWork("admin"),
      ];
      const tries: [{ id: string }, StaffRole, string | null, boolean][] = [
        [mei, "manager", at(bangsar), true],
        [mei, "admin", null, true],
        [mei, "admin", null, false],
        [mei, "cashier", at(klcc), true],
        [second, "cashier", at(bangsar), true],
        [second, "manager", at(bangsar), false],
        [elsewhere, "cashier", at(klcc), false],
        [elsewhere, "cashier", at(bangsar), true],
        [boss, "cashier", at(bangsar), true],
        [boss, "admin", null, false],
      ];
      for (const [who, role, where, active] of tries) {
        expect(
          await save(manager, who, role, where, { active }),
          `${role} ${where} ${active}`,
        ).toBe("forbidden");
      }
      expect(await save(manager, manager, "admin", null)).toBe("own");
      expect(await save(manager, manager, "manager", at(klcc))).toBe("own");
      expect(await placesOf(mei.id)).toEqual({ bangsar: "cashier" });
      expect(await rolesOf(boss.id)).toEqual(["admin"]);
    });

    it("cannot cancel or replace an invitation that was not theirs to give", async () => {
      const { cancelInvite } = await team();
      const email = newAddress();
      expect(await invite(admin, { email, role: "manager" })).toBe("invited");
      const [waiting] = (await teamAt(manager, at(bangsar)))!.invites.filter(
        (i) => i.email === email,
      );
      expect(waiting).toMatchObject({ role: "manager", branchId: at(bangsar), name: "Priya" });
      expect(await cancelInvite(manager.id, waiting!.id)).toBe("forbidden");
      expect(await invite(manager, { email, role: "cashier" }, true)).toBe("ask_admin");
      expect(await cancelInvite(admin.id, waiting!.id)).toBe("cancelled");
      expect(await invite(manager, { email, role: "cashier" })).toBe("invited");
    });
  });

  describe("an admin", () => {
    it("gives someone a role at each of several branches, and takes one away", async () => {
      const jia = await atWork("cashier", at(bangsar));
      expect(await save(admin, jia, "manager", at(klcc))).toBe("saved");
      expect(await save(admin, jia, "kitchen", at(ttdi))).toBe("saved");
      expect(await save(admin, jia, "manager", at(klcc), { active: false })).toBe("saved");
      expect(await placesOf(jia.id)).toEqual({
        bangsar: "cashier",
        klcc: "manager, off",
        ttdi: "kitchen",
      });
      expect((await meOf(jia))?.places.map((p) => p.role).sort()).toEqual(["cashier", "kitchen"]);
      expect(await ordersFor(jia, at(klcc))).toBeNull();
      expect(
        await save(admin, await atWork("cashier", at(klcc)), "cashier", at(ttdi), {
          active: false,
        }),
      ).toBe("not_found");
    });

    it("makes someone an admin, and a cashier again, with nothing left over", async () => {
      const jia = await atWork("manager", at(bangsar));
      expect(await save(admin, jia, "admin", null)).toBe("saved");
      expect(await memberOf(jia.id)).toMatchObject({ admin: true, places: [] });
      expect(await sees(jia, null)).toBeDefined();
      expect(await save(admin, jia, "cashier", at(klcc))).toBe("saved");
      expect(await rolesOf(jia.id)).toEqual([]);
      expect(await placesOf(jia.id)).toEqual({ klcc: "cashier" });
      expect(await ordersFor(jia, null)).toBeNull();
      expect(await ordersFor(jia, at(bangsar))).toBeNull();
    });

    it("switches someone off everywhere at once", async () => {
      const [jia, boss] = [await atWork("cashier", at(bangsar)), await atWork("admin")];
      await place(jia, "manager", at(klcc));
      for (const person of [jia, boss]) {
        expect(await save(admin, person, "admin", null, { active: false })).toBe("saved");
        expect(await meOf(person)).toBeNull();
        expect(await save(admin, person, "admin", null, { active: false })).toBe("not_found");
      }
      expect(await placesOf(jia.id)).toEqual({ bangsar: "cashier, off", klcc: "manager, off" });
      expect(await memberOf(boss.id)).toMatchObject({ admin: false, waiting: false, places: [] });
    });
  });

  describe("invitations", () => {
    it("give exactly the role and branch in them, once the address is proven", async () => {
      const email = newAddress();
      expect(await invite(admin, { email, role: "manager", name: "Aisha" })).toBe("invited");
      expect(await invite(admin, { email, role: "kitchen", branchId: at(klcc) })).toBe("invited");
      const aisha = await confirmed(email);
      expect(await meOf(aisha)).toBeNull();
      await join(aisha, email, "A Customer Name");
      expect(await meOf(aisha)).toEqual({
        name: "Aisha",
        admin: false,
        places: [
          { branchId: at(bangsar), role: "manager" },
          { branchId: at(klcc), role: "kitchen" },
        ],
      });
      expect((await teamAt(admin, null))!.invites.map((i) => i.email)).not.toContain(email);
    });

    it("are open only once for a branch, unless they are sent again", async () => {
      const [email, manager] = [newAddress(), await atWork("manager", at(bangsar))];
      const open = async () =>
        (await teamAt(admin, null))!.invites.filter((i) => i.email === email);
      expect(await invite(admin, { email })).toBe("invited");
      const [first] = await open();
      for (const person of [admin, manager]) {
        expect(await invite(person, { email: ` ${email.toUpperCase()} `, role: "kitchen" })).toBe(
          "duplicate",
        );
      }
      expect(await open()).toEqual([first]);
      expect(await invite(manager, { email, role: "kitchen" }, true)).toBe("invited");
      const again = await open();
      expect(again).toMatchObject([{ role: "kitchen", branchId: at(bangsar) }]);
      expect(again[0]!.id).not.toBe(first!.id);
      expect((await historyOf("email", email)).map((h) => h.action)).toEqual([
        "invited",
        "invite_renewed",
      ]);
    });

    it("do not bring back someone who was switched off since", async () => {
      const mei = await atWork("cashier", at(bangsar));
      must(
        await loose()
          .from("role_invites")
          .insert({
            email: mei.email,
            role: "staff",
            branch_id: at(bangsar),
            branch_role: "cashier",
          })
          .select(),
      );
      expect(await save(admin, mei, "cashier", at(bangsar), { active: false })).toBe("saved");
      await join(mei, mei.email);
      expect(await placesOf(mei.id)).toEqual({ bangsar: "cashier, off" });
      expect(await meOf(mei)).toBeNull();
      expect(await invite(admin, { email: mei.email })).toBe("inactive");
    });

    it("never go to the demo's domain, which belongs to somebody else", async () => {
      expect(await invite(admin, { email: "meilin@mochi.com" })).toBe("demo");
      expect(await invite(admin, { email: "MeiLin@Mochi.com " })).toBe("demo");
      expect(
        must(await db().from("role_invites").select("id").ilike("email", "%@mochi.com")),
      ).toEqual([]);
    });
  });

  describe("a change", () => {
    it("works at once, with the sign-in they already have, and keeps what they did", async () => {
      const [mei, id] = [await atWork("cashier", at(bangsar)), await order()];
      expect(await sees(mei, at(bangsar))).toContain(id);
      expect(await move(mei, id, "preparing")).toBe("moved");
      expect(await save(admin, mei, "kitchen", at(bangsar))).toBe("saved");
      expect((await ordersFor(mei, at(bangsar)))!.every((o) => o.desk === null)).toBe(true);
      expect(await save(admin, mei, "kitchen", at(bangsar), { active: false })).toBe("saved");
      expect(await ordersFor(mei, at(bangsar))).toBeNull();
      expect(await move(mei, id, "ready")).toBe("forbidden");
      expect(await meOf(mei)).toBeNull();
      expect(await statusOf(id)).toBe("preparing");
      expect((await historyOf("user_id", mei.id)).length).toBeGreaterThan(1);
      expect(await save(admin, mei, "cashier", at(bangsar))).toBe("saved");
      expect(await move(mei, id, "ready")).toBe("moved");
    });

    it("to a manager cancels what they sent for that branch", async () => {
      const [boss, email, other] = [
        await atWork("manager", at(bangsar)),
        newAddress(),
        newAddress(),
      ];
      await place(boss, "manager", at(klcc));
      expect(await invite(boss, { email })).toBe("invited");
      expect(await invite(boss, { email: other, branchId: at(klcc) })).toBe("invited");
      expect(await save(admin, boss, "cashier", at(bangsar))).toBe("saved");
      const left = (await teamAt(admin, null))!.invites.map((i) => i.email);
      expect(left).not.toContain(email);
      expect(left).toContain(other);
      expect(await invite(boss)).toBe("forbidden");
      expect((await historyOf("email", email)).map((h) => h.action)).toEqual([
        "invited",
        "invite_cancelled",
      ]);
    });

    it("from a page that shows an older state is refused", async () => {
      const mei = await atWork("cashier", at(bangsar));
      const { version } = await memberOf(mei.id);
      expect(await save(admin, mei, "kitchen", at(bangsar), { version })).toBe("saved");
      expect(await save(admin, mei, "manager", at(bangsar), { version })).toBe("changed");
      expect(await placesOf(mei.id)).toEqual({ bangsar: "kitchen" });
    });

    it("made by two people at once is made once", async () => {
      const boss = await atWork("admin");
      for (let round = 0; round < 5; round++) {
        const mei = await atWork("cashier", at(bangsar));
        const { version } = await memberOf(mei.id);
        const answers = await Promise.all([
          save(admin, mei, "kitchen", at(bangsar), { version }),
          save(boss, mei, "manager", at(klcc), { version }),
        ]);
        expect([...answers].sort()).toEqual(["changed", "saved"]);
        expect(await placesOf(mei.id)).toEqual(
          answers[0] === "saved" ? { bangsar: "kitchen" } : { bangsar: "cashier", klcc: "manager" },
        );
      }
    });

    it("never lets two managers invite the same person at once", async () => {
      const [here, second, there] = await Promise.all([
        atWork("manager", at(bangsar)),
        atWork("manager", at(bangsar)),
        atWork("manager", at(klcc)),
      ]);
      for (let round = 0; round < 5; round++) {
        const email = newAddress();
        const answers = await Promise.all([
          invite(here, { email }),
          invite(second, { email }),
          invite(there, { email, branchId: at(klcc) }),
        ]);
        expect(answers.filter((a) => a === "invited")).toHaveLength(1);
        expect((await teamAt(admin, null))!.invites.filter((i) => i.email === email)).toHaveLength(
          1,
        );
      }
    });

    it("never leaves an invitation from a manager who was switched off in the same moment", async () => {
      for (let round = 0; round < 6; round++) {
        const [boss, email] = [await atWork("manager", at(bangsar)), newAddress()];
        const { version } = await memberOf(boss.id);
        const [saved, sent] = await Promise.all([
          save(admin, boss, "manager", at(bangsar), { active: false, version }),
          invite(boss, { email }),
        ]);
        expect(saved).toBe("saved");
        expect(["invited", "forbidden"]).toContain(sent);
        expect((await teamAt(admin, null))!.invites.map((i) => i.email)).not.toContain(email);
      }
    });

    it("does not get stuck when an invitation is used while the same person is being changed", async () => {
      for (let round = 0; round < 6; round++) {
        const jia = await atWork("cashier", at(bangsar));
        expect(await invite(admin, { email: jia.email, branchId: at(klcc) })).toBe("granted");
        const { version } = await memberOf(jia.id);
        const answers = await Promise.all([
          save(admin, jia, "kitchen", at(bangsar), { version }),
          invite(admin, { email: jia.email, branchId: at(ttdi) }),
          join(jia, jia.email),
        ]);
        expect(["saved", "changed"]).toContain(answers[0]);
        expect(answers[1]).toBe("granted");
      }
    });
  });

  describe("the history", () => {
    it("says who changed what, for whom, where, from what, to what and when", async () => {
      const started = Date.now();
      const [boss, email] = [await atWork("manager", at(bangsar)), newAddress()];
      await invite(boss, { email, role: "cashier" });
      const mei = await confirmed(email);
      await join(mei, email);
      await save(boss, mei, "kitchen", at(bangsar));
      await save(boss, mei, "kitchen", at(bangsar), { active: false });
      await save(admin, mei, "manager", at(klcc));
      await save(admin, mei, "admin", null);
      await save(admin, mei, "admin", null, { active: false });
      const here = at(bangsar);
      const cashier = { role: "cashier", active: true };
      const kitchen = { role: "kitchen", active: true };
      expect(await historyOf("email", email)).toMatchObject([
        {
          action: "invited",
          actor_id: boss.id,
          branch_id: here,
          old_values: null,
          new_values: { role: "cashier" },
        },
      ]);
      const mine = await historyOf("user_id", mei.id);
      expect(mine.map(({ at: _at, ...h }) => h)).toMatchObject([
        { action: "invite_accepted", actor_id: mei.id, branch_id: here, new_values: cashier },
        {
          action: "role_changed",
          actor_id: boss.id,
          branch_id: here,
          old_values: cashier,
          new_values: kitchen,
        },
        {
          action: "deactivated",
          actor_id: boss.id,
          branch_id: here,
          old_values: kitchen,
          new_values: { ...kitchen, active: false },
        },
        {
          action: "added",
          actor_id: admin.id,
          branch_id: at(klcc),
          old_values: null,
          new_values: { role: "manager", active: true },
        },
        {
          action: "role_changed",
          actor_id: admin.id,
          branch_id: null,
          old_values: { role: null, branches: [{ branch_id: at(klcc), role: "manager" }] },
          new_values: { role: "admin", active: true },
        },
        {
          action: "deactivated",
          actor_id: admin.id,
          branch_id: null,
          old_values: { role: "admin", branches: [] },
          new_values: { active: false },
        },
      ]);
      for (const { at: when } of mine)
        expect(Math.abs(Date.parse(when) - started)).toBeLessThan(60_000);
      expect(mine.every((h) => h.email === null)).toBe(true);
    });

    it("cannot be written, changed or removed, not even by the app's own server", async () => {
      const mei = await atWork("cashier", at(bangsar));
      await save(admin, mei, "kitchen", at(bangsar));
      const kept = await historyOf("user_id", mei.id);
      const log = () => loose().from("staff_audit");
      for (const answer of [
        await log().insert({ action: "added" }),
        await log().update({ action: "added" }).eq("user_id", mei.id),
        await log().delete().eq("user_id", mei.id),
      ]) {
        expect(answer.error?.code).toBe("42501");
      }
      expect(await historyOf("user_id", mei.id)).toEqual(kept);
      for (const table of ["staff_audit", "staff_members", "staff_assignments", "role_invites"]) {
        const answer = await (admin.client as unknown as SupabaseClient).from(table).select("*");
        expect(answer.data ?? [], table).toEqual([]);
      }
    });

    it("stays without a name or address when the person deletes their account", async () => {
      const email = newAddress();
      await invite(admin, { email, name: "Farah Private" });
      const farah = await confirmed(email);
      await join(farah, email, "Farah Private");
      await invite(admin, { email: newAddress(), role: "manager" });
      expect(must(await db().rpc("erase_member", { p_user_id: farah.id }))).toBe("erased");
      expect(await historyOf("email", email)).toEqual([]);
      const mine = await historyOf("user_id", farah.id);
      expect(mine.map((h) => h.action)).toEqual(["invite_accepted"]);
      for (const table of ["staff_members", "staff_assignments"]) {
        expect(must(await loose().from(table).select("*").eq("user_id", farah.id)), table).toEqual(
          [],
        );
      }
      expect(await meOf(farah)).toBeNull();
      const again = await loose().rpc("place_staff", {
        p_user_id: farah.id,
        p_name: "Farah",
        p_role: "cashier",
        p_branch_id: at(bangsar),
        p_by: admin.id,
      });
      expect(again.error?.message).toContain("account_erased");
    });
  });

  describe("live updates", () => {
    /** On a connection of its own: a "no" keeps everything else on that connection waiting. */
    const hears = async (p: Person, topic: string) => {
      const { data } = await p.client.auth.getSession();
      const { realtime } = browser();
      await realtime.setAuth(data.session!.access_token);
      const heard = await new Promise<boolean>((resolve) => {
        realtime.channel(topic, { config: { private: true } }).subscribe((status, error) => {
          if (status === "SUBSCRIBED") resolve(true);
          if (error?.message.startsWith("Unauthorized")) resolve(false);
        });
      });
      void realtime.disconnect();
      return heard;
    };

    it("of a branch reach only the people who work there, and admins", async () => {
      const [cashier, off] = [
        await atWork("cashier", at(bangsar)),
        await atWork("cashier", at(bangsar)),
      ];
      await save(admin, off, "cashier", at(bangsar), { active: false });
      const branches = [`staff-orders:${at(bangsar)}`, `staff-orders:${at(klcc)}`, "staff-orders"];
      const own = [`member-orders:${cashier.id}`, `member-orders:${off.id}`];
      const answers = await Promise.all(
        [admin, cashier, off, buyer].map((p) =>
          Promise.all([...branches, ...own].map((topic) => hears(p, topic))),
        ),
      );
      expect(answers).toEqual([
        [true, true, true, false, false],
        [true, false, false, true, false],
        [false, false, false, false, true],
        [false, false, false, false, false],
      ]);
    });
  });

  describe("enquiries", () => {
    it("are answered by people who help customers at that branch", async () => {
      const ticket = async (branch_id: string | null, dining_session_id: string | null = null) => {
        const row = {
          user_id: buyer.id,
          category: "other",
          subject: "Help",
          branch_id,
          dining_session_id,
          request_id: crypto.randomUUID(),
          reference: `T-${crypto.randomUUID().slice(0, 8)}`,
        };
        return (
          must(await loose().from("support_tickets").insert(row).select("id").single()) as {
            id: string;
          }
        ).id;
      };
      const answer = async (p: Person, id: string) => {
        const said = await loose().rpc("support_staff_update", {
          p_ticket: id,
          p_staff: p.id,
          p_body: "On our way.",
        });
        return said.error ? said.error.message : said.data;
      };
      const [here, general] = [await ticket(at(bangsar)), await ticket(null)];
      const no = "Staff only";
      expect(await answer(await atWork("cashier", at(bangsar)), here)).toBe("saved");
      expect(await answer(await atWork("manager", at(bangsar)), general)).toBe(no);
      expect(await answer(await atWork("kitchen", at(bangsar)), here)).toBe(no);
      expect(await answer(await atWork("manager", at(klcc)), here)).toBe(no);
      expect(await answer(buyer, here)).toBe(no);
      expect(await answer(admin, general)).toBe("saved");

      // About a meal: the branch is where the table is.
      const table = must(await db().from("cafe_tables").select("id").eq("code", "A02").single());
      const visit = {
        table_id: table.id,
        table_code: "A02",
        user_id: buyer.id,
        access_expires_at: new Date().toISOString(),
      };
      const { id } = must(await db().from("dining_sessions").insert(visit).select("id").single());
      const meal = await ticket(null, id);
      expect(await answer(await atWork("cashier", at(bangsar)), meal)).toBe(no);
      expect(await answer(await atWork("cashier", at(klcc)), meal)).toBe("saved");
    });
  });
});
