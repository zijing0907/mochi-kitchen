import { describe, expect, it } from "vitest";

import { networkCode } from "@/lib/guest-limits.server";

const DAY = new Date("2026-06-15T04:00:00Z");
const from = (headers: Record<string, string>, secret = "server-secret", at = DAY) =>
  networkCode(new Headers(headers), secret, at);

describe("the code for a visitor's network", () => {
  it("is the same for everyone on one network, and different for others", () => {
    const wifi = from({ "cf-connecting-ip": "203.0.113.7" });
    expect(wifi).toMatch(/^[0-9a-f]{64}$/);
    expect(from({ "cf-connecting-ip": "203.0.113.7", "user-agent": "another phone" })).toBe(wifi);
    expect(from({ "cf-connecting-ip": "203.0.113.8" })).not.toBe(wifi);
  });

  it("covers one home or café on IPv6, where every phone has many addresses", () => {
    const wifi = from({ "cf-connecting-ip": "2001:db8:1:2:aaaa::1" });
    expect(wifi).not.toBeNull();
    expect(from({ "cf-connecting-ip": "2001:0DB8:0001:0002:ffff:1:2:3" })).toBe(wifi);
    expect(from({ "cf-connecting-ip": "2001:db8:1:3:aaaa::1" })).not.toBe(wifi);
    expect(from({ "cf-connecting-ip": "2001:db8::2:aaaa:0:0:1" })).not.toBe(wifi);
    expect(from({ "cf-connecting-ip": "::ffff:203.0.113.7" })).toBe(
      from({ "cf-connecting-ip": "203.0.113.7" }),
    );
  });

  it("cannot be turned back into an address, and changes every day", () => {
    const today = from({ "cf-connecting-ip": "203.0.113.7" });
    expect(from({ "cf-connecting-ip": "203.0.113.7" }, "another-secret")).not.toBe(today);
    expect(
      from(
        { "cf-connecting-ip": "203.0.113.7" },
        "server-secret",
        new Date("2026-06-15T23:59:00Z"),
      ),
    ).toBe(today);
    expect(
      from(
        { "cf-connecting-ip": "203.0.113.7" },
        "server-secret",
        new Date("2026-06-16T00:01:00Z"),
      ),
    ).not.toBe(today);
  });

  // Guessing here would put strangers together, or let a flood choose its own address.
  it.each<[string, Record<string, string>]>([
    ["nothing is known", {}],
    [
      "only a header anyone can write is there",
      { "x-forwarded-for": "203.0.113.7", "x-real-ip": "203.0.113.7" },
    ],
    [
      "the address is that of the host's own servers",
      { "cf-connecting-ip": "2a06:98c0:3600::103" },
    ],
    [
      "another server passed the request on",
      { "cf-connecting-ip": "203.0.113.7", "cf-worker": "example.test" },
    ],
    ["it is not an address", { "cf-connecting-ip": "unknown" }],
  ])("is left out when %s", (_, headers) => {
    expect(from(headers)).toBeNull();
  });
});
