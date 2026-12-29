import { describe, expect, it } from "vitest";

import { justSignedIn } from "@/lib/erasure.server";
import { mailbox, welcomeCode } from "@/lib/member.server";

describe("a fresh sign-in", () => {
  const NOW = Date.parse("2026-06-15T04:00:00Z");
  const at = (secondsAgo: number, method = "password") => ({
    method,
    timestamp: NOW / 1000 - secondsAgo,
  });

  it.each([
    ["with a password a minute ago", [at(60)]],
    ["with Google just under ten minutes ago", [at(599, "oauth")]],
    ["with a second step after an older first one", [at(4000), at(30, "totp")]],
    ["a moment ahead of this server's clock", [at(-20)]],
  ])("counts: %s", (_, amr) => {
    expect(justSignedIn({ amr }, NOW)).toBe(true);
  });

  it.each<[string, unknown]>([
    ["over ten minutes ago", [at(601)]],
    ["far in the future", [at(-3600)]],
    ["without a time", ["password"]],
    ["with a time that is not a number", [{ method: "password", timestamp: "now" }]],
    ["with nothing at all", []],
    ["with something else entirely", "password"],
    ["that is missing", undefined],
  ])("does not count: %s", (_, amr) => {
    expect(justSignedIn({ amr }, NOW)).toBe(false);
  });
});

describe("the welcome gift's memory", () => {
  it("sees one mailbox behind different spellings", () => {
    for (const email of [
      "Mei.Lin@Gmail.com",
      " meilin+cafe@gmail.com ",
      "m.e.i.l.i.n@googlemail.com",
    ]) {
      expect(mailbox(email)).toBe("meilin@gmail.com");
    }
    expect(mailbox("Mei+cafe@example.test")).toBe("mei@example.test");
  });

  it("keeps different people apart", () => {
    // Only Gmail ignores dots; an address that is nothing but a tag is left as it is.
    expect(mailbox("mei.lin@example.test")).not.toBe(mailbox("meilin@example.test"));
    expect(mailbox("+tag@example.test")).toBe("+tag@example.test");
  });

  it("is a code that needs the server's secret, and does not contain the address", () => {
    const code = welcomeCode("mei@example.test", "server-secret");
    expect(code).toMatch(/^[0-9a-f]{64}$/);
    expect(welcomeCode("MEI+2@example.test", "server-secret")).toBe(code);
    expect(welcomeCode("mei@example.test", "another-secret")).not.toBe(code);
  });
});
