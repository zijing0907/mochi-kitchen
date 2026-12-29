import { AuthApiError, AuthRetryableFetchError } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { staffAccess } from "@/lib/staff-access.server";

// Who gets in with a real sign-in service and database is tested in roles.integration.test.ts.
const { joinNow, callerRoles } = vi.hoisted(() => ({ joinNow: vi.fn(), callerRoles: vi.fn() }));
vi.mock("@/lib/member.server", () => ({ joinNow }));
vi.mock("@/lib/orders.server", () => ({ callerRoles }));

const user = { id: "u1", email_confirmed_at: "2026-06-01T00:00:00Z" as string | undefined };
const enter = (answer: { user?: typeof user; error?: Error }) =>
  staffAccess({
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: answer.user ?? null }, error: answer.error ?? null }),
      },
    },
    userId: "u1",
    claims: {},
  } as unknown as Parameters<typeof staffAccess>[0]);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  joinNow.mockReset().mockResolvedValue("member");
  callerRoles.mockReset().mockResolvedValue(["staff"]);
});

describe("who may open the staff pages", () => {
  it("is someone with a role and a confirmed address", async () => {
    expect(await enter({ user })).toEqual({ access: "granted", roles: ["staff"] });
  });

  it("is nobody whose address was never confirmed, whatever their role", async () => {
    expect(await enter({ user: { ...user, email_confirmed_at: undefined } })).toEqual({
      access: "unconfirmed",
    });
    expect(callerRoles).not.toHaveBeenCalled();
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
});
