import { lineKey, parseLineKey, unitPrice, type Cart, type Choices, type Priced } from "./cart";

export type OrderLine = {
  key: string;
  dishId: string;
  choices: Choices;
  qty: number;
  unitPrice: number;
  /** The dish and option names as they were when ordered; absent on older orders. */
  name?: import("./i18n").Text | undefined;
  options?: import("./i18n").Text[] | undefined;
};

export type Coupon = {
  id: string;
  amountOff: number;
  minSpend: number;
  usedAt: string | null;
  kind?: string;
  title?: import("./i18n").Text | null;
  expiresAt?: string | null;
  voidedAt?: string | null;
  percentOff?: number | null;
  maxDiscount?: number | null;
  modes?: string[] | null;
  cats?: string[] | null;
  source?: string;
};

/**
 * Prices a cart from the menu alone: quantities and option ids come from the customer, prices never do.
 * Returns null when a line names an unknown dish or option, or a quantity that is not a whole number above zero.
 */
export function priceCart(
  cart: Cart,
  dishes: readonly Priced[],
): { lines: OrderLine[]; subtotal: number } | null {
  const lines: OrderLine[] = [];
  let subtotal = 0;
  for (const [key, qty] of Object.entries(cart)) {
    if (!Number.isInteger(qty) || qty <= 0) return null;
    const { dishId, choices } = parseLineKey(key);
    const dish = dishes.find((d) => d.id === dishId);
    if (!dish) return null;
    const groups = dish.options ?? [];
    if (Object.keys(choices).length !== groups.length) return null;
    for (const group of groups) {
      if (!group.choices.some((c) => c.id === choices[group.id])) return null;
    }
    // The key must be the one the app builds, so the same line cannot be sent twice under two spellings.
    if (lineKey(dishId, choices) !== key) return null;
    const price = unitPrice(dish, choices);
    lines.push({ key, dishId, choices, qty, unitPrice: price });
    subtotal += price * qty;
  }
  return { lines, subtotal };
}

/** A coupon can be used once, and only when the order reaches its minimum spend. */
export function couponUsable(coupon: Coupon, subtotal: number): boolean {
  return (
    coupon.usedAt === null &&
    !coupon.voidedAt &&
    (!coupon.expiresAt || Date.parse(coupon.expiresAt) > Date.now()) &&
    subtotal >= coupon.minSpend
  );
}

/** What the customer pays: the coupon's amount comes off the subtotal, never below zero. */
export function applyCoupon(
  subtotal: number,
  coupon: Coupon | null,
): { discount: number; total: number } {
  const off = coupon && couponUsable(coupon, subtotal) ? coupon.amountOff : 0;
  const total = Math.max(subtotal - off, 0);
  return { discount: subtotal - total, total };
}

/** Reads a cart saved in the browser, dropping anything that is not a line with a whole quantity above zero. */
export function readSavedCart(raw: string | null): Cart {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const cart: Cart = {};
    for (const [key, qty] of Object.entries(parsed)) {
      if (typeof qty === "number" && Number.isInteger(qty) && qty > 0 && qty <= 99) cart[key] = qty;
    }
    return cart;
  } catch {
    return {};
  }
}
