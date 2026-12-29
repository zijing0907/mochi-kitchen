import type { Bill, Order } from "./order-types";

/** The table this device is ordering at, and when that access runs out. */
export type Dining = { table: string; expiresAt: number };

/** Reads the table saved in the browser; an outdated or malformed one is dropped. */
export function readSavedDining(raw: string | null, now: number): Dining | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const { table, expiresAt } = parsed as Record<string, unknown>;
    if (typeof table !== "string" || !/^[A-Z0-9-]{1,8}$/.test(table)) return null;
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt) || expiresAt <= now)
      return null;
    return { table, expiresAt };
  } catch {
    return null;
  }
}

/** The customer's open bill at the table this device is ordering at, if they have one. */
export function currentBill(
  bills: readonly Bill[],
  table: string | null,
  now: number,
): Bill | null {
  if (!table) return null;
  return bills.find((b) => b.tableNo === table && !b.paid && b.accessExpiresAt > now) ?? null;
}

/** The rounds on a bill, first round first. */
export function billRounds(orders: readonly Order[], billId: string): Order[] {
  return orders.filter((o) => o.sessionId === billId).sort((a, b) => a.placedAt - b.placedAt);
}

/** What a personal bill adds up to: every round, the coupon taken off once, and points still waiting for payment. */
export function billTotals(rounds: readonly Order[]): {
  subtotal: number;
  discount: number;
  total: number;
  pendingPoints: number;
} {
  let subtotal = 0;
  let discount = 0;
  let total = 0;
  let pendingPoints = 0;
  for (const round of rounds) {
    subtotal += round.subtotal;
    discount += round.discount;
    total += round.total;
    if (round.pointsPending) pendingPoints += round.pointsEarned;
  }
  return { subtotal, discount, total, pendingPoints };
}
