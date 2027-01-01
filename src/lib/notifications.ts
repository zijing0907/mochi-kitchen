import { z } from "zod";
import type { Lang, NotificationKey } from "./i18n";
import { mytDayStart } from "./pickup";
import { plural } from "./plural";

export const NOTIFICATION_TABS = ["all", "orders", "rewards", "promotions", "support"] as const;
export type NotificationTab = (typeof NOTIFICATION_TABS)[number];
export const NOTIFICATION_KEY = "notifications";
export const UNREAD_KEY = "notification-summary";
export const notificationSchema = z.object({
  id: z.string(), category: z.enum(["orders", "rewards", "promotions", "support"]), event_type: z.string(),
  payload: z.record(z.string(), z.union([z.string(),z.number(),z.boolean(),z.null(),z.object({en:z.string(),zh:z.string()})])), read_at: z.string().nullable(), at: z.string(),
  expires_at: z.string(), announcement: z.boolean(),
});
export type Notification = z.infer<typeof notificationSchema>;
export const feedSchema = z.object({
  items: z.array(notificationSchema), counts: z.object({ all: z.number(), orders: z.number(), rewards: z.number(), promotions: z.number(), support: z.number() }),
  now: z.string(), nextCheck: z.string().nullable(), expiresNext: z.string().nullable(),
});
export type NotificationFeed = z.infer<typeof feedSchema>;
export type Cursor = { at: string; id: string };
export const EMPTY_COUNTS = { all: 0, orders: 0, rewards: 0, promotions: 0, support: 0 };
export const badgeText = (count: number) => count <= 0 ? "" : count > 99 ? "99+" : String(count);
export function notificationGroup(at: string, now: number): "nToday" | "nYesterday" | "nEarlier" {
  const diff = mytDayStart(now) - mytDayStart(Date.parse(at));
  return diff <= 0 ? "nToday" : diff === 86400000 ? "nYesterday" : "nEarlier";
}
export const EVENT_KEYS: Record<string, NotificationKey> = {
  dinein_ready: "nDineReady", dining_paid: "nDiningPaid", order_confirmed: "nConfirmed",
  pickup_ready: "nPickupReady", takeaway_ready: "nTakeawayReady", delivery_ready: "nDeliveryReady",
  pickup_done: "nPickupDone", pickup_reminder: "nPickupReminder",
  delivery_arrived: "nDeliveryArrived", delivery_done: "nDeliveryDone", delivery_failed: "nDeliveryFailed",
  delivery_unreached: "nDeliveryUnreached", delivery_retry: "nDeliveryRetry", delivery_remade: "nDeliveryRemade",
  delivery_held: "nDeliveryHeld", delivery_closed: "nDeliveryClosed",
  order_cancelled: "nCancelled", order_refunded: "nRefunded", refund_done: "nRefundDone", payment_expired: "nPaymentExpired",
  points_awarded: "nPointsAwarded", points_reversed: "nPointsReversed", points_expiring: "nPointsExpiring",
  tier_upgraded: "nTierUpgraded", tier_renewed: "nTierRenewed", tier_downgraded: "nTierDowngraded", tier_expiring: "nTierExpiring",
  welcome_rewards: "nWelcome", reward_redeemed: "nRedeemed", birthday_reward: "nBirthday", monthly_reward: "nMonthly", coupon_expiring: "nCouponExpiring",
  support_submitted: "nSupportSubmitted", support_reply: "nSupportReply", support_info_requested: "nSupportInfo", support_resolved: "nSupportResolved", support_closed: "nSupportClosed",
};
export function notificationMessage(n: Notification, lang: Lang, t: (key: NotificationKey) => string) {
  if (n.announcement) {
    const title = n.payload["title"];
    return title && typeof title === "object" ? String((title as Record<string, unknown>)[lang] ?? "") : t("nPromotion");
  }
  return plural(t(EVENT_KEYS[n.event_type] ?? "nUpdated"), Number(n.payload["points"])).replace(/\{(\w+)\}/g, (_, key: string) => {
    const value = n.payload[key];
    if (value && typeof value === "object") return String((value as Record<string, unknown>)[lang] ?? "");
    return value == null ? "" : String(value);
  });
}
export type NotificationTarget = { to: "/pickup/$orderId" | "/delivery/$orderId" | "/order/$orderId"; orderId: string } | { to: "/promotions/$id"; id: string } | { to: "/support/$ticketId"; ticketId: string } | { to: "/points" | "/membership" | "/coupons" | "/orders" | "/bill" | "/support" };
export function notificationTarget(n: Notification, currentSession: string | null): NotificationTarget {
  const id = n.payload["orderId"];
  const announcement = n.payload["announcementId"];
  if (n.announcement && typeof announcement === "string") return { to: "/promotions/$id", id: announcement };
  if (n.category === "support") {
    const ticketId = n.payload["ticketId"];
    return typeof ticketId === "string" && z.string().uuid().safeParse(ticketId).success ? { to: "/support/$ticketId", ticketId } : { to: "/support" };
  }
  if (n.category === "rewards") {
    if (n.event_type.startsWith("points_")) return { to: "/points" };
    if (n.event_type.startsWith("tier_")) return { to: "/membership" };
    return { to: "/coupons" };
  }
  if (typeof id !== "string" || !z.string().uuid().safeParse(id).success) return { to: "/orders" };
  if (n.event_type === "dinein_ready" && n.payload["sessionId"] === currentSession) return { to: "/bill" };
  if (n.event_type === "pickup_ready" || n.event_type === "pickup_reminder") return { to: "/pickup/$orderId", orderId: id };
  if (n.event_type.startsWith("delivery_") && n.event_type !== "delivery_done") return { to: "/delivery/$orderId", orderId: id };
  return { to: "/order/$orderId", orderId: id };
}
/** News that somebody has to do something about, or that ended badly. */
export const BAD_NEWS = new Set(["delivery_failed", "delivery_unreached", "delivery_closed"]);
const TOAST_EVENTS = new Set(["pickup_ready", "takeaway_ready", "delivery_ready", "delivery_arrived", "delivery_done", "delivery_failed", "delivery_unreached", "delivery_retry", "delivery_remade", "delivery_held", "delivery_closed", "support_reply", "support_info_requested", "support_resolved"]);
export function shouldToast(n: Notification, after: number, serverNow: number, pathname: string): boolean {
  const at = Date.parse(n.at);
  if (!TOAST_EVENTS.has(n.event_type) || at <= after || serverNow - at > 60_000 || n.read_at !== null) return false;
  // No alert for a conversation or order that is already on screen.
  if (n.category === "support") return pathname !== `/support/${String(n.payload["ticketId"])}`;
  const id = n.payload["orderId"];
  return pathname !== `/pickup/${String(id)}` && pathname !== `/delivery/${String(id)}` && pathname !== `/order/${String(id)}`;
}
