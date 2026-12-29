import { z } from "zod";

import type { Key } from "./i18n";
import type { Mode } from "./menu";
import type { Order, PaymentStatus, Status, TooManyRequests } from "./order-types";

/** Query-key prefix of every support query: `[SUPPORT_KEY, owner, ...]`. */
export const SUPPORT_KEY = "support";
/** Where the browser keeps an enquiry that has not gone through yet, see `supportRequestId`. */
export const SUPPORT_REQUEST_KEY = "mochi-support-request";

export const CATEGORIES = [
  "missing_item",
  "wrong_item",
  "quality",
  "damaged",
  "late",
  "not_received",
  "bill",
  "payment",
  "refund",
  "points",
  "coupon",
  "membership",
  "account",
  "technical",
  "other",
] as const;
export type Category = (typeof CATEGORIES)[number];
/** Issues about one order: they are only offered from an order or a dining visit. */
export const ORDER_CATEGORIES: readonly Category[] = [
  "missing_item",
  "wrong_item",
  "quality",
  "damaged",
  "late",
  "not_received",
  "bill",
];
/** Issues where the customer may point at the affected items; the first two must. */
export const ITEM_CATEGORIES: readonly Category[] = ["missing_item", "wrong_item", "quality", "damaged"];
export const ITEMS_REQUIRED: readonly Category[] = ["missing_item", "wrong_item"];
export const MEMBER_CATEGORIES: readonly Category[] = ["points", "coupon", "membership"];

export const RESOLUTIONS = ["explain", "replace", "refund_review"] as const;
export type Resolution = (typeof RESOLUTIONS)[number];
export const TICKET_STATUSES = ["submitted", "in_review", "awaiting_customer", "resolved", "closed"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];
export const TICKET_FILTERS = ["all", "open", "resolved", "closed"] as const;
export type TicketFilter = (typeof TICKET_FILTERS)[number];
export const FEEDBACK_TOPICS = ["food", "service", "app", "idea", "other"] as const;
export type FeedbackTopic = (typeof FEEDBACK_TOPICS)[number];

export const MAX_PHOTOS = 3;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTO_SIDE = 4096;
export const MIN_DESCRIPTION = 10;
export const MAX_MESSAGE = 2000;
export const TICKET_PAGE = 20;
export const MESSAGE_PAGE = 30;

export const CATEGORY_KEYS: Record<Category, Key> = {
  missing_item: "supCatMissing",
  wrong_item: "supCatWrong",
  quality: "supCatQuality",
  damaged: "supCatDamaged",
  late: "supCatLate",
  not_received: "supCatNotReceived",
  bill: "supCatBill",
  payment: "supCatPayment",
  refund: "supCatRefund",
  points: "supCatPoints",
  coupon: "supCatCoupon",
  membership: "supCatMembership",
  account: "supCatAccount",
  technical: "supCatTechnical",
  other: "supCatOther",
};
export const STATUS_KEYS: Record<TicketStatus, Key> = {
  submitted: "supStSubmitted",
  in_review: "supStInReview",
  awaiting_customer: "supStAwaiting",
  resolved: "supStResolved",
  closed: "supStClosed",
};

export type HelpOrder = { mode: Mode; status: Status; payment: PaymentStatus };

/**
 * The issue types offered for where the customer came from, most likely first. An order still
 * waiting for payment has nothing to be missing or late; a cancelled one is about its payment.
 */
export function suggestedCategories(order: HelpOrder | null, member: boolean): Category[] {
  const rewards: Category[] = member ? ["points", "coupon", "membership"] : [];
  if (!order) return [...rewards, "payment", "account", "technical", "other"];
  if (order.status === "awaiting_payment") return ["payment", "technical", "other"];
  if (order.status === "cancelled" || order.payment === "refunded" || order.payment === "void") {
    return ["refund", "payment", ...(member ? (["points", "coupon"] as const) : []), "other"];
  }
  const money: Category[] = order.payment === "paid" ? ["payment"] : [];
  const points: Category[] = member ? ["points"] : [];
  if (order.mode === "dinein") {
    return ["wrong_item", "missing_item", "quality", "bill", ...points, "other"];
  }
  if (order.mode === "delivery") {
    return ["late", "not_received", "missing_item", "wrong_item", "damaged", "quality", ...money, ...points, "other"];
  }
  return ["late", "wrong_item", "missing_item", "damaged", "quality", ...money, ...points, "other"];
}

export type ItemPick = { orderId: string; line: number; qty: number };
/** Affected items must be lines of the listed orders, each within the quantity that was ordered. */
export function validItems(picks: readonly ItemPick[], orders: readonly Pick<Order, "id" | "lines">[]): boolean {
  const seen = new Set<string>();
  return picks.every((p) => {
    const key = `${p.orderId}:${p.line}`;
    if (seen.has(key)) return false;
    seen.add(key);
    const line = orders.find((o) => o.id === p.orderId)?.lines[p.line];
    return !!line && Number.isInteger(p.qty) && p.qty >= 1 && p.qty <= line.qty;
  });
}

const orderRef = z.object({
  id: z.string(),
  orderNo: z.string(),
  mode: z.string(),
  pickupNo: z.string().nullable(),
  tableNo: z.string().nullable(),
});
export type TicketOrder = z.infer<typeof orderRef>;
const status = z.enum(TICKET_STATUSES);
const category = z.enum(CATEGORIES);

export const ticketSummarySchema = z.object({
  id: z.string(),
  reference: z.string(),
  category,
  subject: z.string(),
  status,
  at: z.string(),
  createdAt: z.string(),
  unread: z.number(),
  order: orderRef.nullable(),
  preview: z.object({ author: z.enum(["customer", "staff"]), body: z.string() }).nullable(),
});
export type TicketSummary = z.infer<typeof ticketSummarySchema>;
export const ticketListSchema = z.object({
  items: z.array(ticketSummarySchema),
  unread: z.number(),
  unreadTickets: z.number(),
  total: z.number(),
  now: z.string(),
});
export type TicketList = z.infer<typeof ticketListSchema>;
export type TicketCursor = { at: string; id: string };

const link = z.object({ id: z.string(), reference: z.string() });
const text = z.object({ en: z.string(), zh: z.string() });
const detailShape = <P extends z.ZodType>(photo: P) =>
  z.object({
    ticket: z.object({
      id: z.string(),
      reference: z.string(),
      category,
      subject: z.string(),
      status,
      createdAt: z.string(),
      resolvedAt: z.string().nullable(),
      closedAt: z.string().nullable(),
      closeReason: z.enum(["withdrawn", "confirmed", "expired", "staff"]).nullable(),
      resolution: z.string().nullable(),
      preferred: z.enum(RESOLUTIONS).nullable(),
      readAt: z.string(),
      reopenUntil: z.string().nullable(),
      unread: z.number(),
      parent: link.nullable(),
      followUps: z.array(link),
    }),
    order: orderRef.nullable(),
    items: z.array(
      z.object({
        orderNo: z.string(),
        qty: z.number(),
        line: z.object({ dishId: z.string(), name: text.optional(), options: z.array(text).optional() }),
      }),
    ),
    events: z.array(
      z.object({
        id: z.string(),
        event: z.string(),
        from: z.string().nullable(),
        to: z.string(),
        actor: z.enum(["customer", "staff", "system"]),
        at: z.string(),
      }),
    ),
    messages: z.array(
      z.object({
        id: z.string(),
        author: z.enum(["customer", "staff"]),
        body: z.string(),
        at: z.string(),
        photos: z.array(photo),
      }),
    ),
    now: z.string(),
  });
const size = { id: z.string(), width: z.number(), height: z.number() };
/** As the database returns it: photos by their private storage path. */
export const rawDetailSchema = detailShape(z.object({ ...size, path: z.string() }));
/** As the customer's browser gets it: photos by a short-lived private link, or null when it could not be made. */
export const ticketDetailSchema = detailShape(z.object({ ...size, url: z.string().nullable() }));
export type TicketDetail = z.infer<typeof ticketDetailSchema>;
export type TicketMessage = TicketDetail["messages"][number];

/** What the customer may do with an enquiry right now. Closing or reopening only affects the conversation. */
export function ticketActions(
  ticket: Pick<TicketDetail["ticket"], "status" | "reopenUntil">,
  now: number,
): { reply: boolean; withdraw: boolean; reopen: boolean; confirm: boolean; followUp: boolean } {
  const open = ticket.status !== "resolved" && ticket.status !== "closed";
  const inWindow =
    ticket.status === "resolved" && ticket.reopenUntil !== null && now < Date.parse(ticket.reopenUntil);
  return {
    reply: open,
    withdraw: open,
    reopen: inWindow,
    confirm: ticket.status === "resolved",
    followUp: ticket.status === "closed" || (ticket.status === "resolved" && !inWindow),
  };
}

/** Whole days left to reopen, rounded up; 0 once the window has passed. */
export function reopenDaysLeft(reopenUntil: string | null, now: number): number {
  if (!reopenUntil) return 0;
  return Math.max(0, Math.ceil((Date.parse(reopenUntil) - now) / 86_400_000));
}

export type SubmitResult =
  | TooManyRequests
  | { ok: true; id: string; reference: string }
  | { ok: false; error: "existing"; id: string; reference: string }
  | { ok: false; error: "not_found" | "invalid" | "parent_open" | "failed" };
export type MessageResult =
  | TooManyRequests
  | { ok: true; reopened: boolean }
  | { ok: false; error: "closed" | "resolved" | "too_late" | "not_resolved" | "not_found" | "invalid" | "failed" };
export type CloseResult = { ok: true } | { ok: false; error: "closed" | "not_allowed" | "not_found" | "failed" };
export type UploadResult =
  | TooManyRequests
  | { ok: true; id: string }
  | { ok: false; error: "too_large" | "unsupported" | "too_many" | "failed" };

/** A date and time in Malaysia time, in the reader's language. */
export function supportTime(at: string, lang: "en" | "zh"): string {
  return new Date(at).toLocaleString(lang === "zh" ? "zh-CN" : "en-MY", {
    timeZone: "Asia/Kuala_Lumpur",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
/** Fills `{name}` placeholders of a translated sentence. */
export const fill = (text: string, values: Record<string, string | number>) =>
  text.replace(/\{(\w+)\}/g, (_, key: string) => String(values[key] ?? ""));
