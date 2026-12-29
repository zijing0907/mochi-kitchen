import { describe, expect, it } from "vitest";

import { domainFrom, staffEmail } from "@/lib/staff-email";

const read = (typed: string) => staffEmail(typed, "mochi.com");

describe("the café's email domain", () => {
  it.each([
    ["is mochi.com until it is set", undefined, "mochi.com"],
    ["is mochi.com when it is set to nothing", "  ", "mochi.com"],
    ["is whatever each environment sets", "staff.mochi-kitchen.my", "staff.mochi-kitchen.my"],
    ["may be set with the @ and in capitals", " @Mochi.Example ", "mochi.example"],
    ["is not something else set by mistake", "https://mochi.example/", "mochi.com"],
    ["needs its ending", "mochi", "mochi.com"],
  ])("%s", (_, set, domain) => {
    expect(domainFrom(set)).toBe(domain);
  });
});

describe("the email made from a username", () => {
  it.each([["meilin"], ["  Meilin "], ["MEILIN"], ["meilin@mochi.com"], [" Meilin@Mochi.com "]])(
    "%s",
    (typed) => {
      expect(read(typed)).toEqual({ ok: true, email: "meilin@mochi.com" });
    },
  );

  it.each([["mei.lin"], ["mei-lin_2"], ["mei+night"], ["o'brien"], ["m"]])(
    "keeps what a username may have: %s",
    (typed) => {
      expect(read(typed)).toEqual({ ok: true, email: `${typed}@mochi.com` });
    },
  );

  it.each([[""], ["   "], ["@mochi.com"]])("asks for a username: %j", (typed) => {
    expect(read(typed)).toEqual({ ok: false, why: "missing" });
  });

  it.each([["mei lin"], ["meilin@"], [".meilin"], ["meilin."], ["mei..lin"], ["美玲"], ["a@b@c"]])(
    "is not made from %s",
    (typed) => {
      expect(read(typed)).toEqual({ ok: false, why: "wrong" });
    },
  );

  // Never quietly turned into boss@mochi.com, which would be someone else.
  it.each([["boss@example.test"], ["boss@mochi.com.example.test"], ["boss@notmochi.com"]])(
    "is not made from someone's address elsewhere: %s",
    (typed) => {
      expect(read(typed)).toEqual({ ok: false, why: "elsewhere" });
    },
  );
});
