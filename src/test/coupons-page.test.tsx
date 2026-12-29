import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { Coupon } from "@/lib/pricing";

import { makeAccount, MEMBER, open, signedInAs } from "./app";

const coupons: Coupon[] = [
  { id: "c1", amountOff: 5, minSpend: 20, usedAt: null },
  { id: "c2", amountOff: 8, minSpend: 30, usedAt: "2026-06-01T00:00:00Z" },
  { id: "c3", amountOff: 3, minSpend: 10, usedAt: null, expiresAt: "2026-06-14T00:00:00Z" },
];
const shown = () => screen.queryAllByTestId("my-coupon").map((el) => el.querySelector("h2"));
const only = (text: string) =>
  waitFor(() => {
    expect(shown()).toHaveLength(1);
    expect(shown()[0]).toHaveTextContent(text);
  });
const goToTab = (name: string) => fireEvent.click(screen.getByRole("link", { name }));

describe("My Coupons", () => {
  // Switching once broke the page: the number of things it remembers changed with the address.
  it("switches between Available, Used and Expired, back and forth", async () => {
    signedInAs(MEMBER, makeAccount({ coupons }));
    const app = await open("/coupons");
    await only("RM 5 off");

    for (const [tab, coupon] of [
      ["Used", "RM 8 off"],
      ["Expired", "RM 3 off"],
      ["Available", "RM 5 off"],
      ["Expired", "RM 3 off"],
      ["Used", "RM 8 off"],
    ] as const) {
      goToTab(tab);
      await waitFor(() => expect(app.url()).toBe(`/coupons?tab=${tab.toLowerCase()}`));
      await only(coupon);
      expect(screen.queryByText("This page didn't load")).toBeNull();
    }
  });

  it("switches in Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    signedInAs(MEMBER, makeAccount({ coupons }));
    await open("/coupons");
    await waitFor(() => expect(shown()).toHaveLength(1));
    for (const [tab, coupon] of [
      ["已使用", "减 RM 8"],
      ["已过期", "减 RM 3"],
      ["可用", "减 RM 5"],
    ] as const) {
      goToTab(tab);
      await only(coupon);
    }
  });

  it("goes back a tab with the browser's back button", async () => {
    signedInAs(MEMBER, makeAccount({ coupons }));
    const app = await open("/coupons");
    await only("RM 5 off");
    goToTab("Used");
    await only("RM 8 off");
    app.back();
    await only("RM 5 off");
  });

  it.each([
    ["/coupons?tab=used", "RM 8 off"],
    ["/coupons?tab=expired", "RM 3 off"],
    ["/coupons?tab=nonsense", "RM 5 off"],
  ])("opens straight on %s", async (url, coupon) => {
    signedInAs(MEMBER, makeAccount({ coupons }));
    await open(url);
    await only(coupon);
  });
});
