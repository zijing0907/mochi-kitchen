import { parseLineKey, unitPrice, type Cart } from "./cart";
import type { Text } from "./i18n";
import { couponAvailable, couponSavings } from "./membership";
import { allDishes, categories, type Dish } from "./menu";
import { priceCart, readSavedCart, type Coupon, type OrderLine } from "./pricing";

// The order at the cashier's desk: what is in it, what it comes to, and what became of one that was put on
// hold. The server and the database work all of it out again before anything is sent, paid or refunded.

export const COUNTER_MODES = ["dinein", "takeaway"] as const;
export type CounterMode = (typeof COUNTER_MODES)[number];

/** A table, with the number that people see. */
export type At = { id: string; tableNo: string };
/** Somebody's bill at a table. Whose it is decides whose rounds these are, and it has one coupon at most. */
export type BillAt = At & { guest: boolean; hasCoupon: boolean };

/** The order that is open at the counter. It is only in that browser until it is sent, paid for or put on hold. */
export type CounterOrder = {
  /** Made once. Whatever is tapped twice, the database takes an order with this id only once. */
  id: string;
  mode: CounterMode;
  /** At a table: a free one, for a new bill, or a bill that is there already. Never both. */
  table: At | null;
  bill: BillAt | null;
  lines: Cart;
  memberId: string | null;
  couponId: string | null;
  /** Whom to call, when they are no member. */
  name: string;
  note: string;
};
export const MAX_NAME = 40;
export const MAX_NOTE = 200;

export const newOrder = (mode: CounterMode = "takeaway"): CounterOrder => ({
  id: crypto.randomUUID(),
  mode,
  table: null,
  bill: null,
  lines: {},
  memberId: null,
  couponId: null,
  name: "",
  note: "",
});

/** What a browser kept of an order. What does not look like one is null, and an unknown dish is left out. */
export function readSavedOrder(raw: string | null): CounterOrder | null {
  try {
    const saved = JSON.parse(raw ?? "null") as Partial<CounterOrder> | null;
    const mode = COUNTER_MODES.find((known) => known === saved?.mode);
    if (typeof saved?.id !== "string" || !mode) return null;
    const lines = Object.entries(readSavedCart(JSON.stringify(saved.lines ?? {})));
    return {
      ...newOrder(mode),
      ...saved,
      mode,
      lines: Object.fromEntries(lines.filter(([key]) => priceNow(key) !== null)),
    };
  } catch {
    return null;
  }
}

/** The most different lines and servings of one that an order can have. */
export const MAX_LINES = 60;
export const MAX_QTY = 99;
/** The same order with one line changed: other options, another quantity, or gone with none. It stays where it was. */
export function changeLine(lines: Cart, key: string, qty: number, nextKey = key): Cart {
  const known = key in lines ? lines : { ...lines, [key]: 0 };
  const next: Cart = {};
  for (const [at, had] of Object.entries(known)) {
    // With other options it can become the same as another line; then they are one.
    const [to, count] = at === key ? [nextKey, qty] : [at, had];
    const sum = Math.min((next[to] ?? 0) + count, MAX_QTY);
    if (sum > 0) next[to] = sum;
  }
  return Object.keys(next).length > MAX_LINES ? lines : next;
}

/** Fills a screen of the counter. */
const POPULAR = 9;
/** What sells best at the branch, and then the rest of the menu until there are enough. */
export function popularDishes(best: readonly string[]): Dish[] {
  const sold = best.flatMap((id) => allDishes.find((dish) => dish.id === id) ?? []);
  return [...new Set([...sold, ...allDishes])].slice(0, POPULAR);
}
/** The dishes whose name or category has all of these words, in either language. */
export function searchDishes(text: string): Dish[] {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean);
  return categories.flatMap(({ name, dishes }) =>
    dishes.filter((dish) => {
      const all = [dish.name.en, dish.name.zh, name.en, name.zh].join(" ").toLowerCase();
      return words.every((word) => all.includes(word));
    }),
  );
}

/** Why a coupon takes nothing off an order. */
export type CouponTrouble =
  | { why: "min"; short: number }
  /** It is for another kind of order. */
  | { why: "mode" }
  /** Nothing it is for is in the order. */
  | { why: "items" }
  /** Used, expired or taken back. */
  | { why: "over" };

/** null when it can be used. The database says the same with `coupon_saving`. */
export function couponTrouble(
  coupon: Coupon,
  lines: readonly OrderLine[],
  subtotal: number,
  mode: CounterMode,
  now = Date.now(),
): CouponTrouble | null {
  if (!couponAvailable(coupon, now)) return { why: "over" };
  if (coupon.modes && !coupon.modes.includes(mode)) return { why: "mode" };
  if (subtotal < coupon.minSpend) return { why: "min", short: coupon.minSpend - subtotal };
  const { product } = couponSavings(coupon, subtotal, mode, lines, 0, now);
  return product > 0 ? null : { why: "items" };
}

/** What an order comes to, in Ringgit. A coupon that cannot be used counts for nothing. */
export type Totals = {
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  total: number;
  trouble: CouponTrouble | null;
};
export function totalsOf(
  cart: Cart,
  mode: CounterMode,
  coupon: Coupon | null,
  now = Date.now(),
): Totals {
  const { lines, subtotal } = priceCart(cart, allDishes) ?? { lines: [], subtotal: 0 };
  const trouble = coupon && couponTrouble(coupon, lines, subtotal, mode, now);
  const discount =
    coupon && !trouble ? couponSavings(coupon, subtotal, mode, lines, 0, now).product : 0;
  return { lines, subtotal, discount, total: subtotal - discount, trouble };
}

/** The coupons of a member that take something off, the best first, and the others with why they don't. */
export function sortCoupons(
  coupons: readonly Coupon[],
  cart: Cart,
  mode: CounterMode,
  now = Date.now(),
) {
  const { lines, subtotal } = totalsOf(cart, mode, null, now);
  const all = coupons
    .filter((coupon) => couponAvailable(coupon, now))
    .map((coupon) => ({
      coupon,
      trouble: couponTrouble(coupon, lines, subtotal, mode, now),
      off: couponSavings(coupon, subtotal, mode, lines, 0, now).product,
    }))
    .sort(
      (a, b) =>
        b.off - a.off ||
        (a.coupon.expiresAt ?? "9999").localeCompare(b.coupon.expiresAt ?? "9999") ||
        a.coupon.id.localeCompare(b.coupon.id),
    );
  return {
    usable: all.filter(({ trouble }) => trouble === null),
    locked: all.filter(({ trouble }) => trouble !== null),
  };
}

/** The dish and options of a cart line, as far as they are still on the menu. */
export function dishOf(key: string): { dish: Dish | undefined; choices: Record<string, string> } {
  const { dishId, choices } = parseLineKey(key);
  return { dish: allDishes.find(({ id }) => id === dishId), choices };
}
/** What one of a cart line costs today; null when it is not on the menu like that any more. */
export function priceNow(key: string): number | null {
  if (!priceCart({ [key]: 1 }, allDishes)) return null;
  const { dish, choices } = dishOf(key);
  return dish ? unitPrice(dish, choices) : null;
}

/** A member as the counter sees them. Of their phone number only the ends ever leave the server. */
export type CounterMember = {
  id: string;
  name: string | null;
  phone: string | null;
  code: string;
  avatar: string;
  tier: { code: string; name: Text; multiplier: number };
  points: number;
  /** The ones that are not used or expired. */
  coupons: MemberCoupon[];
};
/** `heldFor` is the payment or the open bill that is using it right now. */
export type MemberCoupon = Coupon & { heldFor: string | null };
/** The member with the coupons they can use now, and the one that `paymentId` keeps for this order. */
export const withFreeCoupons = (
  member: CounterMember,
  paymentId: string | null = null,
): CounterMember => ({
  ...member,
  coupons: member.coupons.filter(({ heldFor }) => heldFor === null || heldFor === paymentId),
});
/** "+60123334821" is "012 ••• 4821". */
export function maskPhone(phone: string | null): string | null {
  const parts = /^\+60(1\d)\d+(\d{4})$/.exec(phone ?? "");
  return parts && `0${parts[1]} ••• ${parts[2]}`;
}
/** "+60123334821" is "012-333 4821", the way people write and dial it here. */
export function showPhone(phone: string | null): string | null {
  const parts = /^\+60(1\d)(\d+)(\d{4})$/.exec(phone ?? "");
  return parts ? `0${parts[1]}-${parts[2]} ${parts[3]}` : phone;
}
/** "jia@example.com" is "j•••@example.com". */
export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  return at > 0 ? `${email[0]}•••${email.slice(at)}` : "•••";
}
/** The code on a member's card, as it is typed or scanned: "MLK-K7P3-W82N". Anything else is null. */
export function toMemberCode(text: string): string | null {
  const code = text.trim().toUpperCase();
  return /^MLK-[A-Z0-9]{4}-[A-Z0-9]{4}$/.test(code) ? code : null;
}

/** How somebody will pay at the counter. */
export const COUNTER_METHODS = ["cash", "card", "duitnow"] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];
export const PAYMENT_STATES = [
  "waiting",
  "checking",
  "paid",
  "declined",
  "cancelled",
  "expired",
] as const;
/** "checking": the terminal or bank did not answer, so nobody knows yet whether the money was taken. */
export type PaymentState = (typeof PAYMENT_STATES)[number];
export const isRunning = (state: PaymentState): boolean =>
  state === "waiting" || state === "checking";
/** A payment at the branch that is not over yet, or was just taken for a takeaway order. */
export type OpenPayment = {
  id: string;
  method: CounterMethod;
  state: PaymentState;
  /** In sen. */
  amount: number;
  cashier: string;
  mine: boolean;
  /** The takeaway order it is for; null for bills. */
  cartId: string | null;
};

/** What the cashier's page has to know about its branch. */
export type CounterInfo = {
  /** The dishes that are not sold there now. */
  unsold: string[];
  /** What sells best there, best first. */
  popular: string[];
  held: number;
  payments: OpenPayment[];
};

type Refused = {
  /** "member": they deleted their account. "coupon": it cannot be used any more, also by somebody being faster. */
  result: "forbidden" | "invalid" | "member" | "coupon" | "failed";
};
/** What became of an order that was sent to the kitchen. */
export type SendResult =
  | Refused
  /** "other": an earlier version of this very order has reached the kitchen. */
  | { result: "sent" | "other"; orderId: string; orderNo: string; billId: string }
  | { result: "unsold"; dishes: string[] }
  | { result: "changed"; amount: number }
  | {
      /** The bill is "gone" to another, "paid", or "busy" being paid; the table is "table_used" or "table_off". */
      result: "gone" | "paid" | "busy" | "table_used" | "table_off" | "paying";
    };

/** An order on hold as it is kept, with what everything cost then. */
export type HeldCart = Pick<
  CounterOrder,
  "id" | "mode" | "table" | "bill" | "couponId" | "note"
> & {
  lines: { key: string; qty: number; price: number }[];
};
export const toHeldCart = (order: CounterOrder): HeldCart => ({
  id: order.id,
  mode: order.mode,
  table: order.table,
  bill: order.bill,
  couponId: order.couponId,
  note: order.note,
  lines: Object.entries(order.lines).map(([key, qty]) => ({ key, qty, price: priceNow(key) ?? 0 })),
});

/** What an order on hold would be if it went on now. */
export type HeldCheck = Omit<Totals, "lines"> & {
  /** What can still be sold, at today's prices. */
  cart: Cart;
  /** The lines that cannot. */
  soldOut: string[];
  repriced: { key: string; was: number; now: number }[];
  /** The coupon it was held with, as it is now; null when there was none or the member is gone. */
  coupon: Coupon | null;
  /** Somebody else sits at that table now, or that bill is paid. */
  placeGone: boolean;
};
export function checkHeld(
  { mode, lines }: Pick<HeldCart, "mode" | "lines">,
  unsold: readonly string[],
  coupon: Coupon | null,
  placeGone: boolean,
  now = Date.now(),
): HeldCheck {
  const sold = lines.flatMap((line) => {
    const price = unsold.includes(parseLineKey(line.key).dishId) ? null : priceNow(line.key);
    return price === null ? [] : [{ ...line, now: price }];
  });
  const cart = Object.fromEntries(sold.map(({ key, qty }) => [key, qty]));
  const { lines: _, ...totals } = totalsOf(cart, mode, coupon, now);
  return {
    ...totals,
    cart,
    soldOut: lines.map(({ key }) => key).filter((key) => !(key in cart)),
    repriced: sold
      .filter((line) => line.now !== line.price)
      .map(({ key, price: was, now }) => ({ key, was, now })),
    coupon,
    placeGone,
  };
}
/** Whether the customer should hear about it before the order goes on. */
export const hasChanged = ({ soldOut, repriced, trouble, placeGone }: HeldCheck): boolean =>
  soldOut.length > 0 || repriced.length > 0 || trouble !== null || placeGone;

export type HeldOrder = Pick<HeldCart, "mode" | "lines" | "note"> & {
  id: string;
  /** The how-manieth one of its day: "H03". */
  number: string;
  tableNo: string | null;
  /** It is for a bill that was there already, not for a free table. */
  onBill: boolean;
  /** A member's name, or the one that was typed in. */
  name: string | null;
  member: { avatar: string; tier: Text; points: number } | null;
  /** In Ringgit, when it was held. */
  total: number;
  heldAt: number;
  heldBy: string;
  check: HeldCheck;
  /** Who took it off hold since. */
  ended: { state: "resumed" | "deleted"; by: string; device: string | null; at: number } | null;
};
export const heldNo = (number: number): string => `H${String(number).padStart(2, "0")}`;

/** The orders on hold at a branch, and the ones that went on or were deleted just now. */
export type HeldOrders = { at: number; held: HeldOrder[]; ended: HeldOrder[] };

export type HoldResult =
  | Refused
  | { result: "held"; id: string; number: string }
  /** It has been sent or is being paid for, so there is nothing to hold. */
  | { result: "sent" };
export type ResumeResult =
  | Refused
  | { result: "done"; number: string; order: CounterOrder }
  /** It is not as it was shown any more. */
  | { result: "changed"; held: HeldOrder }
  /** Somebody else was faster. */
  | { result: "resumed" | "deleted"; by: string; device: string | null; at: number }
  /** The order that is open here could not be put on hold, so nothing happened. */
  | { result: "gone" | "not_held" };
export type DeleteHeldResult =
  | Exclude<ResumeResult, { result: "done" | "changed" | "not_held" }>
  | {
      result: "done";
    };
