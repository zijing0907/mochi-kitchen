import type { Bill, Order } from "./order-types";

/**
 * The table this device is ordering at, and when that access runs out. `table` is the code in its QR
 * link, one of a kind in the whole café; `tableNo` is what people see, and another branch may use it too.
 * `branchId` is where it stands, which decides what can be ordered there.
 */
export type Dining = {
  table: string;
  tableNo: string;
  branchId: string | null;
  expiresAt: number;
};

const TABLE = /^[A-Z0-9-]{1,8}$/;

/** Reads the table saved in the browser; an outdated or malformed one is dropped. */
export function readSavedDining(raw: string | null, now: number): Dining | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    // Kept from before tables had a number of their own, it is the same as the code.
    const { table, tableNo = table, branchId, expiresAt } = parsed as Record<string, unknown>;
    if (typeof table !== "string" || !TABLE.test(table)) return null;
    if (typeof tableNo !== "string" || !TABLE.test(tableNo)) return null;
    if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt) || expiresAt <= now)
      return null;
    return { table, tableNo, branchId: typeof branchId === "string" ? branchId : null, expiresAt };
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
  return bills.find((b) => b.table === table && !b.paid && b.accessExpiresAt > now) ?? null;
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
