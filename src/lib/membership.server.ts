import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables } from "@/integrations/supabase/types";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import type { Membership, MembershipRules, PointEntry, Redemption } from "./membership";
import type { Coupon } from "./pricing";
import { z } from "zod";

export const COUPON_COLUMNS =
  "id, amount_off, min_spend, used_at, kind, title_en, title_zh, expires_at, voided_at, percent_off, max_discount, modes, item_categories, source" as const;
export function toCoupon(
  c: Pick<
    Tables<"coupons">,
    | "id"
    | "amount_off"
    | "min_spend"
    | "used_at"
    | "kind"
    | "title_en"
    | "title_zh"
    | "expires_at"
    | "voided_at"
    | "percent_off"
    | "max_discount"
    | "modes"
    | "item_categories"
    | "source"
  >,
): Coupon {
  return {
    id: c.id,
    amountOff: c.amount_off,
    minSpend: c.min_spend,
    usedAt: c.used_at,
    kind: c.kind,
    title: c.title_en && c.title_zh ? { en: c.title_en, zh: c.title_zh } : null,
    expiresAt: c.expires_at,
    voidedAt: c.voided_at,
    percentOff: c.percent_off,
    maxDiscount: c.max_discount,
    modes: c.modes,
    cats: c.item_categories,
    source: c.source,
  };
}
const snapshotSchema = z.object({
  member_code: z.string(),
  avatar: z.string(),
  full_name: z.string().nullable(),
  date_of_birth: z.string().nullable(),
  member_since: z.string().nullable(),
  tier: z.string(),
  tier_started_at: z.string(),
  tier_expires_at: z.string().nullable(),
  rolling_spend: z.number(),
  renewal_spend: z.number(),
  pending_points: z.number(),
  expiring_points: z.number(),
  expiring_at: z.string().nullable(),
  event: z.object({ event: z.string(), from: z.string(), to: z.string() }).nullable(),
});
export async function membershipSnapshot(userId: string): Promise<Membership> {
  const { data, error } = await supabaseAdmin.rpc("membership_snapshot", { p_user_id: userId });
  if (error) throw new Error("Could not load membership");
  const s = snapshotSchema.parse(data);
  return {
    memberCode: s.member_code,
    avatar: s.avatar,
    fullName: s.full_name,
    dob: s.date_of_birth,
    since: s.member_since,
    tier: s.tier,
    started: s.tier_started_at,
    expires: s.tier_expires_at,
    rollingSpend: s.rolling_spend,
    renewalSpend: s.renewal_spend,
    pending: s.pending_points,
    expiring: s.expiring_points,
    expiringAt: s.expiring_at,
    event: s.event,
  };
}
export async function evaluateMember(userId: string) {
  const { error } = await supabaseAdmin.rpc("evaluate_membership", { p_user_id: userId });
  if (error) throw new Error("Could not check membership");
}
export async function readMembershipRules(
  client: SupabaseClient<Database>,
): Promise<MembershipRules> {
  const [tiers, rewards, settings] = await Promise.all([
    client.from("membership_tiers").select("*").order("rank"),
    client.from("rewards_catalog").select("*").eq("active", true).order("sort_order"),
    client
      .from("membership_settings")
      .select("renewal_reminder_days,points_expiry_months,expiring_soon_days")
      .single(),
  ]);
  if (tiers.error || rewards.error || settings.error)
    throw new Error("Could not load membership rules");
  return {
    tiers: tiers.data.map((t) => ({
      code: t.code,
      rank: t.rank,
      name: { en: t.name_en, zh: t.name_zh },
      upgrade: t.upgrade_spend,
      renewal: t.renewal_spend,
      multiplier: Number(t.points_multiplier),
      months: t.validity_months,
      birthday: t.birthday_reward,
      monthly: t.monthly_reward,
    })),
    rewards: rewards.data.map((r) => ({
      code: r.code,
      title: { en: r.title_en, zh: r.title_zh },
      kind: r.kind,
      cost: r.points_cost,
      minRank: r.min_tier_rank,
      limit: r.monthly_limit,
      days: r.valid_days,
      amount: r.amount_off,
      cap: r.max_discount,
      cats: r.item_categories,
      modes: r.modes,
      minSpend: r.min_spend,
    })),
    reminderDays: settings.data.renewal_reminder_days,
    expiryMonths: settings.data.points_expiry_months,
    soonDays: settings.data.expiring_soon_days,
  };
}
export async function readPoints(
  _client: SupabaseClient<Database>,
  userId: string,
  filter: string,
  page: number,
): Promise<{ entries: PointEntry[]; more: boolean }> {
  await evaluateMember(userId);
  const { data, error } = await supabaseAdmin.rpc("member_points_history", {
    p_user_id: userId,
    p_filter: filter,
    p_offset: (page - 1) * 20,
    p_limit: 21,
  });
  if (error) throw new Error("Could not load points");
  return {
    entries: (data ?? [])
      .slice(0, 20)
      .map((e) => ({
        id: e.id,
        type: e.entry_type,
        points: e.points,
        reason: e.reason,
        date: e.created_at,
        expires: e.expires_at,
        orderId: e.order_id,
        orderNo: e.order_no,
        mode: e.mode,
      })),
    more: (data?.length ?? 0) > 20,
  };
}
export async function readRedemptions(
  client: SupabaseClient<Database>,
  userId: string,
  page: number,
): Promise<{ entries: Redemption[]; more: boolean }> {
  const start = (page - 1) * 20;
  const { data, error } = await client
    .from("reward_redemptions")
    .select("id,title_en,title_zh,points_cost,created_at,coupon_id")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .order("id")
    .range(start, start + 20);
  if (error) throw new Error("Could not load redemptions");
  return {
    entries: (data ?? []).slice(0, 20).map((r) => ({
      id: r.id,
      title: { en: r.title_en, zh: r.title_zh },
      points: r.points_cost,
      date: r.created_at,
      couponId: r.coupon_id,
    })),
    more: (data?.length ?? 0) > 20,
  };
}
export function pricedRewardLines(lines: readonly import("./pricing").OrderLine[]) {
  return lines.map((l) => {
    const cat = categories.find((c) => c.dishes.some((d) => d.id === l.dishId));
    const dish = cat?.dishes.find((d) => d.id === l.dishId);
    return {
      ...l,
      // Kept with the order, so history and receipts stay as they were if the menu changes.
      ...(dish ? { name: dish.name, options: choiceNames(dish, l.choices) } : {}),
      base: dish?.price ?? 0,
      cat: cat?.id ?? "",
      top:
        dish?.options
          ?.find((g) => g.id === "topping")
          ?.choices.find((c) => c.id === l.choices["topping"])?.extra ?? 0,
    };
  });
}
import { categories, choiceNames } from "./menu";
