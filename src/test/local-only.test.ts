import { describe, expect, it } from "vitest";

import { refuseLiveDatabase } from "./local-only";

const LOCAL = "http://127.0.0.1:54321";
const LIVE = "https://abcdefghijklmnopqrst.supabase.co";
const check = (env: Record<string, string | undefined>) => () =>
  refuseLiveDatabase({ ORDERS_DB_TEST: "1", ...env });

describe("the database tests", () => {
  it.each([LOCAL, "http://localhost:54321", "http://[::1]:54321/"])("run against %s", (url) => {
    expect(check({ SUPABASE_URL: url })).not.toThrow();
    expect(check({ SUPABASE_URL: url, VITE_SUPABASE_URL: url })).not.toThrow();
  });

  it.each([
    LIVE,
    "http://127.0.0.1.example.com",
    "http://localhost.example.com:54321",
    "http://localhost@example.com",
    "http://localhost:54321@example.com",
    "http://192.168.0.10:54321",
    "",
    undefined,
  ])("refuse %s", (url) => {
    expect(check({ SUPABASE_URL: url })).toThrow("only run against a database on this computer");
  });

  it("refuse when only the browser's setting points somewhere else", () => {
    expect(check({ SUPABASE_URL: LOCAL, VITE_SUPABASE_URL: LIVE })).toThrow("VITE_SUPABASE_URL");
  });

  it("are all covered, whichever is switched on", () => {
    for (const flag of ["SUPPORT_DB_TEST", "ROLES_DB_TEST", "SOME_NEW_DB_TEST"]) {
      expect(() => refuseLiveDatabase({ [flag]: "1", SUPABASE_URL: LIVE })).toThrow();
    }
  });

  it("do not get in the way of the ordinary tests", () => {
    expect(() => refuseLiveDatabase({ SUPABASE_URL: LIVE })).not.toThrow();
    expect(check({ ORDERS_DB_TEST: "0", SUPABASE_URL: LIVE })).not.toThrow();
  });
});
