import type { Text } from "./i18n";
import type { Coupon, OrderLine } from "./pricing";
import { categories } from "./menu";

export type Tier = {
  code: string;
  rank: number;
  name: Text;
  upgrade: number;
  renewal: number;
  multiplier: number;
  months: number;
  birthday: string | null;
  monthly: string | null;
};
export type Membership = {
  memberCode: string;
  avatar: string;
  fullName: string | null;
  dob: string | null;
  since: string | null;
  tier: string;
  started: string;
  expires: string | null;
  rollingSpend: number;
  renewalSpend: number;
  pending: number;
  expiring: number;
  expiringAt: string | null;
  event: { event: string; from: string; to: string } | null;
};
export type Reward = {
  code: string;
  title: Text;
  kind: string;
  cost: number | null;
  minRank: number;
  limit: number | null;
  days: number;
  amount: number;
  cap: number | null;
  cats: string[] | null;
  modes: string[] | null;
  minSpend: number;
};
export type MembershipRules = {
  tiers: Tier[];
  rewards: Reward[];
  reminderDays: number;
  expiryMonths: number;
  soonDays: number;
};
export type PointEntry = {
  id: string;
  type: string;
  points: number;
  reason: string;
  date: string;
  expires: string | null;
  orderId: string | null;
  orderNo: string | null;
  mode: string | null;
};
export type Redemption = {
  id: string;
  title: Text;
  points: number;
  date: string;
  couponId: string;
};

/** What deleting an account came to. Anything but "erased" changed nothing. */
export type EraseResult =
  | "erased"
  | "sign_in_again"
  | "unpaid_bill"
  | "unpaid_order"
  | "order_in_progress"
  | "last_admin"
  | "not_found"
  | "failed";

export function resolveTier(tiers: readonly Tier[], spend: number): Tier | undefined {
  return [...tiers].sort((a, b) => b.rank - a.rank).find((t) => spend >= t.upgrade);
}
export function pointsFor(spend: number, multiplier: number): number {
  return Math.floor(Math.max(spend, 0) * multiplier);
}
export function renewalTier(tiers: readonly Tier[], current: Tier, spend: number): Tier {
  const best = resolveTier(tiers, spend);
  if (best && best.rank > current.rank) return best;
  if (spend >= current.renewal || current.rank === 1) return current;
  return [...tiers].sort((a, b) => b.rank - a.rank).find((t) => t.rank < current.rank) ?? current;
}
export function couponAvailable(c: Coupon, now = Date.now()): boolean {
  return c.usedAt === null && !c.voidedAt && (!c.expiresAt || Date.parse(c.expiresAt) > now);
}
export function couponSavings(
  c: Coupon,
  subtotal: number,
  mode: string,
  lines: readonly OrderLine[],
  fee = 0,
  now = Date.now(),
): { product: number; fee: number } {
  if (!couponAvailable(c, now) || subtotal < c.minSpend || (c.modes && !c.modes.includes(mode)))
    return { product: 0, fee: 0 };
  const kind = c.kind ?? "fixed";
  let off = 0;
  if (kind === "fixed") off = c.amountOff;
  if (kind === "percent") off = Math.floor((subtotal * (c.percentOff ?? 0)) / 100);
  if (kind === "free_item") {
    off = Math.max(
      0,
      ...lines.map((l) => {
        const cat = categories.find((cat) => cat.dishes.some((d) => d.id === l.dishId));
        const dish = cat?.dishes.find((d) => d.id === l.dishId);
        return cat && c.cats?.includes(cat.id) ? (dish?.price ?? 0) : 0;
      }),
    );
  }
  if (kind === "free_topping")
    off = Math.max(
      0,
      ...lines.map((l) => {
        const dish = categories.flatMap((cat) => cat.dishes).find((d) => d.id === l.dishId);
        return (
          dish?.options
            ?.find((g) => g.id === "topping")
            ?.choices.find((ch) => ch.id === l.choices["topping"])?.extra ?? 0
        );
      }),
    );
  if (kind === "free_delivery") return { product: 0, fee: Math.min(fee, c.maxDiscount ?? fee) };
  return { product: Math.min(off, subtotal, c.maxDiscount ?? subtotal), fee: 0 };
}
export function bestCoupon(
  coupons: readonly Coupon[],
  subtotal: number,
  mode: string,
  lines: readonly OrderLine[],
  fee = 0,
  now = Date.now(),
): Coupon | null {
  return (
    [...coupons]
      .map((c) => ({ c, s: couponSavings(c, subtotal, mode, lines, fee, now) }))
      .filter((v) => v.s.product + v.s.fee > 0)
      .sort(
        (a, b) =>
          b.s.product + b.s.fee - (a.s.product + a.s.fee) ||
          (a.c.expiresAt ?? "9999").localeCompare(b.c.expiresAt ?? "9999"),
      )[0]?.c ?? null
  );
}
export function adaptiveProgress(
  member: Membership,
  tiers: readonly Tier[],
  reminderDays: number,
  now = Date.now(),
) {
  const current = tiers.find((t) => t.code === member.tier);
  const next = tiers.find((t) => t.rank === (current?.rank ?? 1) + 1);
  const days = member.expires ? Math.ceil((Date.parse(member.expires) - now) / 86400000) : Infinity;
  const renewal = Boolean(
    current &&
    current.rank > 1 &&
    (!next || (days <= reminderDays && member.renewalSpend < current.renewal)),
  );
  const target = renewal ? (current?.renewal ?? 0) : (next?.upgrade ?? 0);
  const spend = renewal ? member.renewalSpend : member.rollingSpend;
  return {
    current,
    next,
    renewal,
    days,
    target,
    remaining: Math.max(target - spend, 0),
    percent: target > 0 ? Math.min(100, (100 * spend) / target) : 100,
  };
}
export function fifoSpend(lots: readonly { points: number; expires: number }[], cost: number) {
  const sorted = lots.map((l) => ({ ...l })).sort((a, b) => a.expires - b.expires);
  let left = cost;
  for (const l of sorted) {
    const used = Math.min(left, l.points);
    l.points -= used;
    left -= used;
  }
  return left > 0 ? null : sorted;
}
