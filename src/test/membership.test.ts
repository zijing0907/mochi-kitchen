import { describe, it, expect } from "vitest";
import {
  resolveTier,
  renewalTier,
  pointsFor,
  adaptiveProgress,
  couponSavings,
  bestCoupon,
  couponAvailable,
  fifoSpend,
  type Tier,
  type Membership,
} from "@/lib/membership";
import type { Coupon, OrderLine } from "@/lib/pricing";
const tiers: Tier[] = [
  ["little", 1, 0, 0, 1],
  ["honey", 2, 250, 150, 1.2],
  ["blossom", 3, 700, 500, 1.5],
  ["royal", 4, 1500, 1000, 2],
].map(([code, rank, upgrade, renewal, multiplier]) => ({
  code: String(code),
  rank: Number(rank),
  upgrade: Number(upgrade),
  renewal: Number(renewal),
  multiplier: Number(multiplier),
  name: { en: String(code), zh: String(code) },
  months: 12,
  birthday: null,
  monthly: null,
}));
const honey = tiers[1]!,
  blossom = tiers[2]!,
  royal = tiers[3]!;
const m: Membership = {
  memberCode: "MLK-AAAA-BBBB",
  avatar: "bear1",
  fullName: null,
  dob: null,
  since: null,
  tier: "blossom",
  started: "2026-01-01",
  expires: "2027-01-01",
  rollingSpend: 400,
  renewalSpend: 400,
  pending: 0,
  expiring: 0,
  expiringAt: null,
  event: null,
};
const coupon: Coupon = { id: "a", amountOff: 5, minSpend: 30, usedAt: null };
const lines: OrderLine[] = [
  {
    key: "latte|shot:double|sugar:100",
    dishId: "latte",
    choices: { shot: "double", sugar: "100" },
    qty: 1,
    unitPrice: 26,
  },
];
describe("membership tier rules", () => {
  it("starts at Little and upgrades exactly at each threshold", () => {
    expect(resolveTier(tiers, 0)?.code).toBe("little");
    expect(resolveTier(tiers, 249)?.code).toBe("little");
    expect(resolveTier(tiers, 250)?.code).toBe("honey");
    expect(resolveTier(tiers, 700)?.code).toBe("blossom");
    expect(resolveTier(tiers, 1500)?.code).toBe("royal");
  });
  it("skips intermediate tiers", () => expect(resolveTier(tiers, 1800)?.code).toBe("royal"));
  it("renews at the lower requirements", () => {
    expect(renewalTier(tiers, honey, 150).code).toBe("honey");
    expect(renewalTier(tiers, blossom, 500).code).toBe("blossom");
    expect(renewalTier(tiers, royal, 1000).code).toBe("royal");
  });
  it("downgrades one tier, keeps rolling spend and needs the full upgrade threshold", () => {
    const down = renewalTier(tiers, blossom, 400);
    expect(down.code).toBe("honey");
    expect(resolveTier(tiers, 400)?.code).toBe("honey");
    expect(resolveTier(tiers, 700)?.code).toBe("blossom");
    expect(renewalTier(tiers, royal, 0).code).toBe("blossom");
  });
  it("renewal may upgrade instead", () =>
    expect(renewalTier(tiers, honey, 800).code).toBe("blossom"));
  it("floor rounds the tier multiplier, never fractions", () => {
    expect(pointsFor(22, 1.2)).toBe(26);
    expect(pointsFor(31, 1.5)).toBe(46);
    expect(pointsFor(0, 2)).toBe(0);
  });
  it("shows renewal progress only near expiry, upgrade normally", () => {
    expect(adaptiveProgress(m, tiers, 60, Date.parse("2026-07-01")).renewal).toBe(false);
    const p = adaptiveProgress(m, tiers, 60, Date.parse("2026-12-01"));
    expect(p.renewal).toBe(true);
    expect(p.remaining).toBe(100);
    expect(p.percent).toBe(80);
  });
});
describe("reward coupons", () => {
  it("fixed amount uses pre-discount minimum", () => {
    expect(couponSavings(coupon, 30, "pickup", lines).product).toBe(5);
    expect(couponSavings(coupon, 29, "pickup", lines).product).toBe(0);
  });
  it("expired, withdrawn and used coupons are not available", () => {
    expect(couponAvailable({ ...coupon, expiresAt: "2020-01-01" })).toBe(false);
    expect(couponAvailable({ ...coupon, voidedAt: "2026-01-01" })).toBe(false);
    expect(couponAvailable({ ...coupon, usedAt: "2026-01-01" })).toBe(false);
  });
  it("percentage discounts floor and respect a maximum", () =>
    expect(
      couponSavings(
        { ...coupon, kind: "percent", percentOff: 20, maxDiscount: 6 },
        35,
        "pickup",
        lines,
      ).product,
    ).toBe(6));
  it("free drink pays the base price, not a premium shot", () =>
    expect(
      couponSavings(
        { ...coupon, minSpend: 0, kind: "free_item", cats: ["coffee", "tea"] },
        26,
        "pickup",
        lines,
      ).product,
    ).toBe(22));
  it("free cake is not usable on a drink", () =>
    expect(
      couponSavings(
        { ...coupon, minSpend: 0, kind: "free_item", cats: ["cake"] },
        26,
        "pickup",
        lines,
      ).product,
    ).toBe(0));
  it("free topping covers one paid topping", () =>
    expect(
      couponSavings(
        { ...coupon, minSpend: 0, kind: "free_topping", maxDiscount: 3 },
        22,
        "pickup",
        [
          {
            ...lines[0]!,
            dishId: "peach",
            choices: { ice: "normal", sugar: "100", topping: "boba" },
            unitPrice: 22,
          },
        ],
      ).product,
    ).toBe(3));
  it("free delivery affects only the fee and respects its mode", () => {
    const c = { ...coupon, minSpend: 0, kind: "free_delivery", modes: ["delivery"] };
    expect(couponSavings(c, 30, "delivery", lines, 5)).toEqual({ product: 0, fee: 5 });
    expect(couponSavings(c, 30, "pickup", lines, 5).fee).toBe(0);
    expect(couponSavings(c, 40, "delivery", lines, 0).fee).toBe(0);
  });
  it("suggests the greatest real saving without using an ineligible coupon", () => {
    expect(
      bestCoupon(
        [coupon, { ...coupon, id: "b", kind: "free_item", cats: ["coffee"] }],
        30,
        "pickup",
        lines,
      )?.id,
    ).toBe("b");
    expect(bestCoupon([coupon], 20, "pickup", lines)).toBeNull();
  });
  it("uses earliest-expiring points first and refuses insufficient lots", () => {
    expect(
      fifoSpend(
        [
          { points: 100, expires: 2 },
          { points: 50, expires: 1 },
        ],
        80,
      ),
    ).toEqual([
      { points: 0, expires: 1 },
      { points: 70, expires: 2 },
    ]);
    expect(fifoSpend([{ points: 10, expires: 1 }], 11)).toBeNull();
  });
});
