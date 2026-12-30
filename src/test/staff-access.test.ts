import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { isOnTeam, staffAccess } from "@/lib/staff-access.server";

// Who gets in with a real sign-in service and database is tested in roles.integration.test.ts.
const { joinNow } = vi.hoisted(() => ({ joinNow: vi.fn() }));
vi.mock("@/lib/member.server", () => ({ joinNow }));

const user = { id: "u1", email_confirmed_at: "2026-06-01T00:00:00Z" as string | undefined };
const places = [{ branchId: "b1", role: "cashier" }];
/** What the database says about whoever asks. */
const mine = { name: "Mei Lin", admin: false, staff: false, places };
const rpc = vi.fn();
const enter = (answer: { user?: typeof user; error?: Error }) =>
  staffAccess({
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: answer.user ?? null }, error: answer.error ?? null }),
      },
      rpc,
    },
    userId: "u1",
    claims: {},
  } as unknown as Parameters<typeof staffAccess>[0]);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  joinNow.mockReset().mockResolvedValue("member");
  rpc.mockReset().mockResolvedValue({ data: mine, error: null });
});

describe("who may open the staff pages", () => {
  it.each([
    ["someone who works at a branch", mine, { name: "Mei Lin", admin: false, places }],
    [
      "an admin",
      { ...mine, admin: true, places: [] },
      { name: "Mei Lin", admin: true, places: [] },
    ],
    [
      "someone from before staff had branches, who has to wait for one",
      { name: null, admin: false, staff: true, places: [] },
      { name: "", admin: false, places: [] },
    ],
  ])("is %s", async (_, data, me) => {
    rpc.mockResolvedValue({ data, error: null });
    expect(await enter({ user })).toEqual({ access: "granted", me });
    expect(rpc).toHaveBeenCalledWith("my_staff_access");
  });

  it("is nobody else", async () => {
    rpc.mockResolvedValue({
      data: { name: "Mei Lin", admin: false, staff: false, places: [] },
      error: null,
    });
    expect(await enter({ user })).toEqual({ access: "denied" });
  });

  it("is nobody whose address was never confirmed, whatever their role", async () => {
    expect(await enter({ user: { ...user, email_confirmed_at: undefined } })).toEqual({
      access: "unconfirmed",
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("is nobody whose account was deleted", async () => {
    joinNow.mockResolvedValue("erased");
    expect(await enter({ user })).toEqual({ access: "ended" });
    expect(await enter({ error: new AuthApiError("gone", 403, "user_not_found") })).toEqual({
      access: "ended",
    });
  });

  it.each([
    new AuthRetryableFetchError("Bad gateway", 502),
    new AuthApiError("slow down", 429, "over_request_rate_limit"),
    new AuthApiError("oh no", 500, "unexpected_failure"),
  ])("is not decided while the sign-in service does not answer: $status", async (error) => {
    await expect(enter({ error })).rejects.toThrow("Could not check the sign-in");
  });

  it("is not decided while the database does not answer", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "No connection" } });
    await expect(enter({ user })).rejects.toThrow("Could not check your role");
  });
});

describe("the way to the staff pages in a member's own account", () => {
  const link = () => isOnTeam({ rpc } as unknown as Parameters<typeof isOnTeam>[0]);

  it("is there for the team only", async () => {
    expect(await link()).toBe(true);
    rpc.mockResolvedValue({ data: { ...mine, places: [] }, error: null });
    expect(await link()).toBe(false);
  });

  it("is left out when nobody can say, and the account still opens", async () => {
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "no such function" } });
    expect(await link()).toBe(false);
  });
});
