import { describe, expect, it } from "vitest";

import {
  addToCart,
  cartCount,
  cartTotal,
  defaultChoices,
  dishCount,
  lineKey,
  parseLineKey,
  removeFromCart,
  unitPrice,
} from "@/lib/cart";

const dishes = [
  { id: "roll", price: 12 },
  {
    id: "latte",
    price: 22,
    options: [
      {
        id: "sugar",
        choices: [
          { id: "100", extra: 0 },
          { id: "50", extra: 0 },
        ],
      },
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
const latte = dishes[1]!;

describe("cart", () => {
  it("totals price times quantity", () => {
    let cart = addToCart({}, "roll");
    cart = addToCart(cart, "roll");
    cart = addToCart(cart, "latte");
    expect(cartTotal(cart, dishes)).toBe(46);
    expect(cartCount(cart)).toBe(3);
  });

  it("drops a dish when its quantity reaches zero", () => {
    const cart = removeFromCart(addToCart({}, "roll"), "roll");
    expect(cart).toEqual({});
    expect(cartTotal(cart, dishes)).toBe(0);
  });

  it("adds the extra of a chosen option to the price", () => {
    expect(unitPrice(latte, defaultChoices(latte))).toBe(22);
    expect(unitPrice(latte, { sugar: "50", shot: "double" })).toBe(26);
  });

  it("keeps the same dish with different options on separate lines", () => {
    const plain = lineKey("latte", defaultChoices(latte));
    const strong = lineKey("latte", { sugar: "50", shot: "double" });
    let cart = addToCart({}, plain);
    cart = addToCart(cart, strong);
    cart = addToCart(cart, strong);
    expect(Object.keys(cart)).toHaveLength(2);
    expect(dishCount(cart, "latte")).toBe(3);
    expect(cartTotal(cart, dishes)).toBe(22 + 26 * 2);
  });

  it("reads a line key back into its dish and options", () => {
    const choices = { sugar: "50", shot: "double" };
    expect(parseLineKey(lineKey("latte", choices))).toEqual({ dishId: "latte", choices });
  });
});
