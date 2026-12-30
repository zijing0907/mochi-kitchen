import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import type { StaffRole } from "@/lib/staff";

import {
  atWork,
  browser,
  confirmed,
  db,
  forget,
  join,
  must,
  newAddress,
  PASSWORD,
  rolesOf,
  unconfirmed,
  waved,
  type Person,
} from "./people";

// Needs a throwaway database: ROLES_DB_TEST=1 bunx vitest run src/test/roles.integration.test.ts
// Run it by itself: for a moment it takes every other admin's role away.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["ROLES_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const team = () => import("@/lib/team.server");
let bangsar = "";
/** Asks for the everyday case: a cashier at one branch. */
const invited = async (actor: string, email: string, role: StaffRole = "cashier", again = false) =>
  (await team()).inviteStaff(
    actor,
    { name: "Test", email, role, branchId: role === "admin" ? null : bangsar },
    again,
  );
const everyone = async (actor: string) => (await team()).readTeam(actor, null);
const saved = async (actor: string, userId: string, role: StaffRole, active: boolean) => {
  const { saveStaff } = await team();
  const version = must(
    await db().from("staff_members").select("version").eq("user_id", userId).single(),
  ).version;
  const branchId = role === "admin" ? null : bangsar;
  return saveStaff(actor, { userId, role, active, version, branchId });
};
const cancelled = async (actor: string, email: string) => {
  const { cancelInvite } = await team();
  const [found] = await invitesFor(email);
  return cancelInvite(actor, found?.id ?? crypto.randomUUID());
};
/** Where someone works, or "admin". */
const worksAs = async (id: string) => [
  ...(await rolesOf(id)),
  ...must(await db().from("staff_assignments").select("role, active").eq("user_id", id))
    .filter((a) => a.active)
    .map((a) => a.role),
];
const DAY = 86_400_000;

async function invite(email: string, role = "staff", over: Record<string, unknown> = {}) {
  must(
    await loose()
      .from("role_invites")
      .insert({ email, role, ...over })
      .select(),
  );
}
const invitesFor = async (email: string) =>
  must(await loose().from("role_invites").select("*").eq("email", email)) as {
    id: string;
    role: string;
    expires_at: string;
  }[];
async function withRole(role: "staff" | "admin"): Promise<Person> {
  const person = await confirmed();
  must(await db().from("user_roles").insert({ user_id: person.id, role }).select());
  return person;
}

describe.skipIf(!enabled)("staff roles", () => {
  let admin: Person;
  beforeAll(async () => {
    bangsar = must(await db().from("branches").select("id").eq("code", "bangsar").single()).id;
    admin = await withRole("admin");
  });
  afterAll(forget);

  describe("only go to someone who proved the address is theirs", () => {
    it("not to an account that never confirmed it", async () => {
      const thief = await unconfirmed();
      await invite(thief.email, "admin");
      await join(thief, thief.email);
      expect(await rolesOf(thief.id)).toEqual([]);
      expect(await invitesFor(thief.email)).toHaveLength(1);
    });

    it("not to an account made while 'Confirm email' was switched off", async () => {
      const thief = await waved();
      await invite(thief.email, "admin");
      await join(thief, thief.email);
      expect(await rolesOf(thief.id)).toEqual([]);
    });

    it("not to a member who sends along someone else's address", async () => {
      const member = await confirmed();
      const invited = newAddress("boss");
      await invite(invited, "admin");
      await join(member, invited);
      expect(await rolesOf(member.id)).toEqual([]);
      expect(await invitesFor(invited)).toHaveLength(1);
    });

    it("not to a member who marks their own address as checked", async () => {
      const thief = await waved();
      const edit = await thief.client.auth.updateUser({ data: { email_verified: true } });
      expect(edit.error).toBeNull();
      await invite(thief.email, "admin");
      await join(thief, thief.email);
      expect(await rolesOf(thief.id)).toEqual([]);
    });

    it("yes to the owner, once, however the address was typed", async () => {
      const email = newAddress("sam");
      await invite(email.toUpperCase());
      const sam = await confirmed(email);
      await join(sam, email);
      expect(await rolesOf(sam.id)).toEqual(["staff"]);
      expect(await invitesFor(email.toUpperCase())).toHaveLength(0);
    });
  });

  describe("invitations", () => {
    it("run out", async () => {
      const late = await confirmed();
      await invite(late.email, "staff", { expires_at: new Date(Date.now() - 1000).toISOString() });
      await join(late, late.email);
      expect(await rolesOf(late.id)).toEqual([]);
    });

    it("last as long as the café set, and inviting again starts over", async () => {
      const days = must(await loose().from("cafe_settings").select("staff_invite_days").single())
        .staff_invite_days as number;
      const email = newAddress("later");
      expect(await invited(admin.id, email)).toBe("invited");
      const left = async () => Date.parse((await invitesFor(email))[0]!.expires_at) - Date.now();
      expect(Math.abs((await left()) - days * DAY)).toBeLessThan(60_000);
      must(
        await loose()
          .from("role_invites")
          .update({ expires_at: new Date(0).toISOString() })
          .eq("email", email)
          .select(),
      );
      expect(await invited(admin.id, email)).toBe("invited");
      expect(await left()).toBeGreaterThan((days - 1) * DAY);
      expect(await invitesFor(email)).toHaveLength(1);
    });

    it("can be cancelled, and then give nothing", async () => {
      const email = newAddress("cancelled");
      await invited(admin.id, email);
      expect((await everyone(admin.id))?.invites.map((i) => i.email)).toContain(email);
      expect(await cancelled(admin.id, email)).toBe("cancelled");
      expect(await cancelled(admin.id, email)).toBe("not_found");
      expect((await everyone(admin.id))?.invites.map((i) => i.email)).not.toContain(email);
      const person = await confirmed(email);
      await join(person, email);
      expect(await worksAs(person.id)).toEqual([]);
    });

    it("are either cancelled or used when both happen at once, never both", async () => {
      const { cancelInvite } = await team();
      const people = await Promise.all(Array.from({ length: 8 }, () => confirmed()));
      await Promise.all(people.map((p) => invited(admin.id, p.email)));
      const ids = await Promise.all(people.map(async (p) => (await invitesFor(p.email))[0]!.id));
      await Promise.all(
        people.map(async (p, i) => {
          const [answer] = await Promise.all([cancelInvite(admin.id, ids[i]!), join(p, p.email)]);
          expect(await worksAs(p.id)).toEqual(answer === "cancelled" ? [] : ["cashier"]);
        }),
      );
    });

    it("wait when the address belongs to an account that never confirmed it", async () => {
      const someone = await unconfirmed();
      await join(someone, someone.email);
      expect(await invited(admin.id, someone.email, "admin")).toBe("invited");
      expect(await rolesOf(someone.id)).toEqual([]);
    });

    it("wait until someone with a confirmed account opens the app for the first time", async () => {
      const person = await confirmed();
      expect(await invited(admin.id, person.email)).toBe("invited");
      expect((await everyone(admin.id))?.members.map((m) => m.userId)).not.toContain(person.id);
      await join(person, person.email);
      expect(await worksAs(person.id)).toEqual(["cashier"]);
      expect(await invitesFor(person.email)).toEqual([]);
      expect((await everyone(admin.id))?.members).toContainEqual({
        userId: person.id,
        name: "Test",
        email: person.email,
        version: expect.any(Number),
        admin: false,
        waiting: false,
        places: [{ branchId: bangsar, role: "cashier", active: true }],
      });
    });

    it("are not needed when the owner is already a member", async () => {
      const colleague = await confirmed();
      await join(colleague, colleague.email);
      expect(await invited(admin.id, colleague.email)).toBe("granted");
      expect(await invited(admin.id, colleague.email)).toBe("already");
      expect(await worksAs(colleague.id)).toEqual(["cashier"]);
      expect(await invitesFor(colleague.email)).toHaveLength(0);
    });
  });

  describe("are checked in the database itself", () => {
    it("so only an admin can invite, list, cancel or remove in the whole café", async () => {
      const staff = await withRole("staff");
      const member = await confirmed();
      const email = newAddress("target");
      const victim = await atWork("cashier", bangsar);
      await invited(admin.id, email);
      for (const actor of [staff.id, member.id, crypto.randomUUID()]) {
        expect(await invited(actor, newAddress(), "admin")).toBe("forbidden");
        expect(await invited(actor, newAddress())).toBe("forbidden");
        expect(await cancelled(actor, email)).toBe("forbidden");
        expect(await saved(actor, victim.id, "cashier", false)).toBe("forbidden");
        expect(await saved(actor, victim.id, "admin", true)).toBe("forbidden");
        expect(await everyone(actor)).toBeNull();
      }
      expect(await worksAs(victim.id)).toEqual(["cashier"]);
      expect(await invitesFor(email)).toHaveLength(1);
    });

    it("so a removed admin can do nothing more, and what they sent is cancelled", async () => {
      const other = await withRole("admin");
      const email = newAddress("friend");
      expect(await invited(other.id, email, "admin")).toBe("invited");
      expect(await saved(admin.id, other.id, "admin", false)).toBe("saved");
      expect(await invited(other.id, newAddress(), "admin")).toBe("forbidden");
      expect(await invitesFor(email)).toHaveLength(0);
    });

    it("so the café always keeps an admin", async () => {
      for (const [role, active] of [
        ["admin", false],
        ["cashier", true],
      ] as const) {
        expect(await saved(admin.id, admin.id, role, active)).toBe("own");
      }
      for (let round = 0; round < 4; round++) {
        const other = await withRole("admin");
        const answers = await Promise.all([
          saved(admin.id, other.id, "admin", false),
          // Made a cashier instead, they would be an admin no more either.
          saved(other.id, admin.id, round % 2 ? "admin" : "cashier", round % 2 === 0),
        ]);
        expect(answers.sort()).toEqual(["forbidden", "saved"]);
        const left = [...(await rolesOf(admin.id)), ...(await rolesOf(other.id))];
        expect(left).toEqual(["admin"]);
        if ((await rolesOf(admin.id)).length === 0) admin = other;
      }
      // Anyone else who is an admin in this database is set aside for a moment.
      const others = must(
        await db()
          .from("user_roles")
          .delete()
          .eq("role", "admin")
          .neq("user_id", admin.id)
          .select(),
      );
      must(
        (await db().rpc("ensure_member", {
          p_user_id: admin.id,
          p_email: admin.email,
          p_name: "Admin",
        })) as {
          data: unknown;
          error: unknown;
        },
      );
      const answer = await db().rpc("erase_member", { p_user_id: admin.id });
      if (others.length > 0) must(await db().from("user_roles").insert(others).select());
      expect(must(answer)).toBe("last_admin");
      expect(await rolesOf(admin.id)).toEqual(["admin"]);
    });

    it("so a browser can reach none of it", async () => {
      const member = await confirmed();
      const page = member.client as unknown as SupabaseClient;
      const calls: [string, Record<string, unknown>][] = [
        [
          "invite_staff",
          { p_actor: admin.id, p_name: "Me", p_email: member.email, p_role: "admin" },
        ],
        ["cancel_staff_invite", { p_actor: admin.id, p_invite_id: member.id }],
        [
          "set_staff_access",
          {
            p_actor: admin.id,
            p_user_id: member.id,
            p_version: 1,
            p_role: "admin",
            p_active: true,
          },
        ],
        [
          "place_staff",
          { p_user_id: member.id, p_name: "Me", p_role: "admin", p_branch_id: null, p_by: null },
        ],
        ["staff_team", { p_actor: admin.id }],
        ["staff_orders", { p_actor: admin.id }],
        ["staff_move_order", { p_actor: admin.id, p_order_id: member.id, p_status: "ready" }],
        ["staff_can", { p_user_id: admin.id, p_permission: "orders" }],
        ["may_give_role", { p_actor: admin.id, p_role: "admin", p_branch_id: null }],
        ["join_team", { p_user_id: member.id }],
        ["drop_invites_of", { p_inviter: admin.id, p_branch_id: null }],
        ["branch_of", { p_branch_id: null, p_dining_session_id: null }],
        ["claim_role_invites", { p_user_id: member.id }],
        ["proven_email", { p_user_id: admin.id }],
      ];
      for (const [name, args] of calls) {
        const answer = await page.rpc(name, args);
        expect(answer.error?.code, name).toBe("42501");
      }
      await invite(member.email, "admin");
      expect((await page.from("role_invites").select("*")).data ?? []).toEqual([]);
      const forged = await page.from("user_roles").insert({ user_id: member.id, role: "admin" });
      expect(forged.error).not.toBeNull();
    });
  });

  describe("open the staff pages", () => {
    const enter = async ({ client, id }: Person) => {
      const { staffAccess } = await import("@/lib/staff-access.server");
      const { claims } = must(await client.auth.getClaims());
      return staffAccess({ supabase: client, userId: id, claims });
    };

    it.each(["cashier", "admin"] as const)("to a %s, and say so", async (role) => {
      const admin = role === "admin";
      expect(await enter(await atWork(role, admin ? undefined : bangsar, "Mei Lin"))).toEqual({
        access: "granted",
        me: { name: "Mei Lin", admin, places: admin ? [] : [{ branchId: bangsar, role }] },
      });
    });

    it("to someone invited, the first time they sign in", async () => {
      const email = newAddress("invited");
      expect(await invited(admin.id, email)).toBe("invited");
      const mei = await confirmed(email);
      expect(await enter(mei)).toMatchObject({
        access: "granted",
        me: { places: [{ branchId: bangsar, role: "cashier" }] },
      });
      expect(await invitesFor(email)).toHaveLength(0);
    });

    it("not to a customer, nor to someone whose invitation is for an address they never proved", async () => {
      expect(await enter(await confirmed())).toEqual({ access: "denied" });
      const thief = await waved();
      await invite(thief.email, "admin");
      expect(await enter(thief)).toEqual({ access: "denied" });
    });

    it("no more once the role was taken away, with the same sign-in", async () => {
      const staff = await atWork("cashier", bangsar);
      expect(await enter(staff)).toMatchObject({ access: "granted" });
      expect(await saved(admin.id, staff.id, "cashier", false)).toBe("saved");
      expect(await enter(staff)).toEqual({ access: "denied" });
    });

    // The token itself stays good for up to an hour, on a tablet somebody forgot, say.
    it("no more once they signed out everywhere, or the account is gone", async () => {
      const staff = await withRole("staff");
      const elsewhere = browser();
      const again = { email: staff.email, password: PASSWORD };
      expect((await elsewhere.auth.signInWithPassword(again)).error).toBeNull();
      expect((await elsewhere.auth.signOut()).error).toBeNull();
      expect(await enter(staff)).toEqual({ access: "ended" });

      const gone = await withRole("staff");
      must(await db().from("user_roles").delete().eq("user_id", gone.id).select());
      expect((await db().auth.admin.deleteUser(gone.id)).error).toBeNull();
      expect(await enter(gone)).toEqual({ access: "ended" });
    });
  });
});
