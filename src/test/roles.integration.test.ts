import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";

import {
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
vi.setConfig({ testTimeout: 30_000, hookTimeout: 60_000 });
const enabled = process.env["ROLES_DB_TEST"] === "1";
const loose = () => db() as unknown as SupabaseClient;
const team = () => import("@/lib/team.server");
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
      const { inviteStaff } = await team();
      const days = must(await loose().from("cafe_settings").select("staff_invite_days").single())
        .staff_invite_days as number;
      const email = newAddress("later");
      expect(await inviteStaff(admin.id, email, "staff")).toBe("invited");
      const left = async () => Date.parse((await invitesFor(email))[0]!.expires_at) - Date.now();
      expect(Math.abs((await left()) - days * DAY)).toBeLessThan(60_000);
      must(
        await loose()
          .from("role_invites")
          .update({ expires_at: new Date(0).toISOString() })
          .eq("email", email)
          .select(),
      );
      expect(await inviteStaff(admin.id, email, "staff")).toBe("invited");
      expect(await left()).toBeGreaterThan((days - 1) * DAY);
      expect(await invitesFor(email)).toHaveLength(1);
    });

    it("can be cancelled, and then give nothing", async () => {
      const { inviteStaff, cancelInvite, readTeam } = await team();
      const email = newAddress("cancelled");
      await inviteStaff(admin.id, email, "staff");
      expect((await readTeam(admin.id))?.invites.map((i) => i.email)).toContain(email);
      expect(await cancelInvite(admin.id, email, "staff")).toBe("cancelled");
      expect(await cancelInvite(admin.id, email, "staff")).toBe("not_found");
      expect((await readTeam(admin.id))?.invites.map((i) => i.email)).not.toContain(email);
      const person = await confirmed(email);
      await join(person, email);
      expect(await rolesOf(person.id)).toEqual([]);
    });

    it("are either cancelled or used when both happen at once, never both", async () => {
      const { inviteStaff, cancelInvite } = await team();
      const people = await Promise.all(Array.from({ length: 8 }, () => confirmed()));
      await Promise.all(people.map((p) => inviteStaff(admin.id, p.email, "staff")));
      await Promise.all(
        people.map(async (p) => {
          const [answer] = await Promise.all([
            cancelInvite(admin.id, p.email, "staff"),
            join(p, p.email),
          ]);
          expect(await rolesOf(p.id)).toEqual(answer === "cancelled" ? [] : ["staff"]);
        }),
      );
    });

    it("wait when the address belongs to an account that never confirmed it", async () => {
      const { inviteStaff } = await team();
      const someone = await unconfirmed();
      await join(someone, someone.email);
      expect(await inviteStaff(admin.id, someone.email, "admin")).toBe("invited");
      expect(await rolesOf(someone.id)).toEqual([]);
    });

    it("wait until someone with a confirmed account opens the app for the first time", async () => {
      const { inviteStaff, readTeam } = await team();
      const person = await confirmed();
      expect(await inviteStaff(admin.id, person.email, "staff")).toBe("invited");
      expect((await readTeam(admin.id))?.members.map((m) => m.userId)).not.toContain(person.id);
      await join(person, person.email);
      expect(await rolesOf(person.id)).toEqual(["staff"]);
      expect(await invitesFor(person.email)).toEqual([]);
      expect((await readTeam(admin.id))?.members).toContainEqual({
        userId: person.id,
        email: person.email,
        role: "staff",
      });
    });

    it("are not needed when the owner is already a member", async () => {
      const { inviteStaff } = await team();
      const colleague = await confirmed();
      await join(colleague, colleague.email);
      expect(await inviteStaff(admin.id, colleague.email, "staff")).toBe("granted");
      expect(await inviteStaff(admin.id, colleague.email, "staff")).toBe("already");
      expect(await rolesOf(colleague.id)).toEqual(["staff"]);
      expect(await invitesFor(colleague.email)).toHaveLength(0);
    });
  });

  describe("are checked in the database itself", () => {
    it("so only an admin can invite, list, cancel or remove", async () => {
      const { inviteStaff, cancelInvite, readTeam, removeRole } = await team();
      const staff = await withRole("staff");
      const member = await confirmed();
      const email = newAddress("target");
      const victim = await withRole("staff");
      await inviteStaff(admin.id, email, "staff");
      for (const actor of [staff.id, member.id, crypto.randomUUID()]) {
        expect(await inviteStaff(actor, newAddress(), "admin")).toBe("forbidden");
        expect(await cancelInvite(actor, email, "staff")).toBe("forbidden");
        expect(await removeRole(actor, victim.id, "staff")).toBe("forbidden");
        expect(await readTeam(actor)).toBeNull();
      }
      expect(await rolesOf(victim.id)).toEqual(["staff"]);
      expect(await invitesFor(email)).toHaveLength(1);
    });

    it("so a removed admin can do nothing more, and what they sent is cancelled", async () => {
      const { inviteStaff, removeRole } = await team();
      const other = await withRole("admin");
      const email = newAddress("friend");
      expect(await inviteStaff(other.id, email, "admin")).toBe("invited");
      expect(await removeRole(admin.id, other.id, "admin")).toBe("removed");
      expect(await inviteStaff(other.id, newAddress(), "admin")).toBe("forbidden");
      expect(await invitesFor(email)).toHaveLength(0);
    });

    it("so the café always keeps an admin", async () => {
      const { removeRole } = await team();
      expect(await removeRole(admin.id, admin.id, "admin")).toBe("own_admin");
      for (let round = 0; round < 4; round++) {
        const other = await withRole("admin");
        const answers = await Promise.all([
          removeRole(admin.id, other.id, "admin"),
          removeRole(other.id, admin.id, "admin"),
        ]);
        expect(answers.sort()).toEqual(["forbidden", "removed"]);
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
        ["invite_staff", { p_actor: admin.id, p_email: member.email, p_role: "admin" }],
        ["cancel_role_invite", { p_actor: admin.id, p_email: member.email, p_role: "admin" }],
        ["remove_staff_role", { p_actor: admin.id, p_user_id: admin.id, p_role: "admin" }],
        ["list_role_invites", { p_actor: admin.id }],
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

    it("so a removed role stops working at once, with the same sign-in", async () => {
      const staff = await withRole("staff");
      const seen = async () =>
        must(await staff.client.from("orders").select("id").neq("user_id", staff.id).limit(1))
          .length;
      const buyer = await confirmed();
      const row = {
        mode: "pickup",
        pickup_when: "asap",
        order_no: "TEST",
        lines: [],
        subtotal: 1,
        total: 1,
      };
      must(
        await db()
          .from("orders")
          .insert({ ...row, user_id: buyer.id })
          .select(),
      );
      expect(await seen()).toBe(1);
      must(await db().from("user_roles").delete().eq("user_id", staff.id).select());
      expect(await seen()).toBe(0);
    });
  });

  describe("open the staff pages", () => {
    const enter = async ({ client, id }: Person) => {
      const { staffAccess } = await import("@/lib/staff-access.server");
      const { claims } = must(await client.auth.getClaims());
      return staffAccess({ supabase: client, userId: id, claims });
    };

    it.each(["staff", "admin"] as const)("to %s, and say so", async (role) => {
      expect(await enter(await withRole(role))).toEqual({ access: "granted", roles: [role] });
    });

    it("to someone invited, the first time they sign in", async () => {
      const { inviteStaff } = await team();
      const email = newAddress("invited");
      expect(await inviteStaff(admin.id, email, "staff")).toBe("invited");
      const invited = await confirmed(email);
      expect(await enter(invited)).toEqual({ access: "granted", roles: ["staff"] });
      expect(await invitesFor(email)).toHaveLength(0);
    });

    it("not to a customer, nor to someone whose invitation is for an address they never proved", async () => {
      expect(await enter(await confirmed())).toEqual({ access: "denied" });
      const thief = await waved();
      await invite(thief.email, "admin");
      expect(await enter(thief)).toEqual({ access: "denied" });
    });

    it("no more once the role was taken away, with the same sign-in", async () => {
      const { removeRole } = await team();
      const staff = await withRole("staff");
      expect(await enter(staff)).toMatchObject({ access: "granted" });
      expect(await removeRole(admin.id, staff.id, "staff")).toBe("removed");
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
