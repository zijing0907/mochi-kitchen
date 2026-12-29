import { describe, expect, it } from "vitest";

import { lineKey } from "@/lib/cart";
import { allDishes, toTable } from "@/lib/menu";
import { applyCoupon, couponUsable, priceCart, readSavedCart, type Coupon } from "@/lib/pricing";

const dishes = [
  { id: "roll", price: 12 },
  {
    id: "latte",
    price: 22,
    options: [
      {
        id: "shot",
        choices: [
          { id: "single", extra: 0 },
          { id: "double", extra: 4 },
        ],
      },
    ],
  },
];

const five: Coupon = { id: "a", amountOff: 5, minSpend: 30, usedAt: null };
const ten: Coupon = { id: "b", amountOff: 10, minSpend: 60, usedAt: null };

describe("pricing an order on the server", () => {
  it("prices lines from the menu, options included", () => {
    const priced = priceCart({ roll: 2, [lineKey("latte", { shot: "double" })]: 1 }, dishes);
    expect(priced?.subtotal).toBe(12 * 2 + 26);
    expect(priced?.lines.map((l) => l.unitPrice)).toEqual([12, 26]);
  });

  it("refuses unknown dishes, unknown options and bad quantities", () => {
    expect(priceCart({ ghost: 1 }, dishes)).toBeNull();
    expect(priceCart({ "latte|shot:triple": 1 }, dishes)).toBeNull();
    expect(priceCart({ latte: 1 }, dishes)).toBeNull();
    expect(priceCart({ roll: 0 }, dishes)).toBeNull();
    expect(priceCart({ roll: 1.5 }, dishes)).toBeNull();
    expect(priceCart({ roll: -2 }, dishes)).toBeNull();
  });

  it("prices every dish on the real menu with its default options", () => {
    for (const dish of allDishes) {
      const choices = Object.fromEntries(
        (dish.options ?? []).map((g) => [g.id, g.choices[0]?.id ?? ""]),
      );
      expect(priceCart({ [lineKey(dish.id, choices)]: 1 }, allDishes)?.subtotal).toBe(dish.price);
    }
  });
});

describe("coupons", () => {
  it("RM 5 off needs RM 30 and RM 10 off needs RM 60", () => {
    expect(couponUsable(five, 29)).toBe(false);
    expect(couponUsable(five, 30)).toBe(true);
    expect(couponUsable(ten, 59)).toBe(false);
    expect(couponUsable(ten, 60)).toBe(true);
  });

  it("a used coupon cannot be used again", () => {
    expect(couponUsable({ ...five, usedAt: "2026-12-24T00:00:00Z" }, 100)).toBe(false);
  });

  it("takes the coupon off the subtotal only when it is usable", () => {
    expect(applyCoupon(34, five)).toEqual({ discount: 5, total: 29 });
    expect(applyCoupon(34, ten)).toEqual({ discount: 0, total: 34 });
    expect(applyCoupon(34, null)).toEqual({ discount: 0, total: 34 });
  });
});

describe("saved cart", () => {
  it("keeps valid lines and drops everything else", () => {
    expect(readSavedCart('{"roll":2,"bad":0,"worse":"3","half":1.5}')).toEqual({ roll: 2 });
    expect(readSavedCart("not json")).toEqual({});
    expect(readSavedCart(null)).toEqual({});
    expect(readSavedCart("[1,2]")).toEqual({});
  });
});

describe("table from a QR code", () => {
  it("keeps short table names and ignores anything else", () => {
    expect(toTable("7")).toBe("7");
    expect(toTable(" A-12 ")).toBe("A-12");
    expect(toTable("<script>")).toBeNull();
    expect(toTable("123456789")).toBeNull();
    expect(toTable("")).toBeNull();
    expect(toTable(null)).toBeNull();
  });
});
