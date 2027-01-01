import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { allDishes } from "./menu";
import {
  HISTORY_PAGE_SIZE,
  matchingDishIds,
  rangeStart,
  type HistoryFilter,
  type HistoryPage,
  type OrderDetail,
  type OrderGroup,
  type PaymentEntry,
  type Visit,
} from "./order-history";
import type { ReviewResult } from "./order-types";
import { expireUnpaid, ORDER_COLUMNS, toOrder, withTroubles, type OrderRow } from "./orders.server";
import { paymentOf } from "./payment-of.server";

/** Whose orders are read: a member by their id, or a guest by the private code kept in their browser. */
export type Owner = { userId: string | null; guestToken: string | null };

const visitSchema = z.object({
  id: z.string(),
  payment_status: z.string(),
  paid_at: z.string().nullable(),
  created_at: z.string(),
  rating_food: z.number().nullable(),
  rating_experience: z.number().nullable(),
  review_comment: z.string().nullable(),
});
const VISIT_COLUMNS =
  "id, payment_status, paid_at, created_at, rating_food, rating_experience, review_comment" as const;

function toVisit(value: unknown): Visit | null {
  const parsed = visitSchema.safeParse(value);
  if (!parsed.success) return null;
  const v = parsed.data;
  return {
    id: v.id,
    paid: v.payment_status === "paid",
    paidAt: v.paid_at ? new Date(v.paid_at).getTime() : null,
    startedAt: new Date(v.created_at).getTime(),
    review:
      v.rating_food !== null && v.rating_experience !== null
        ? { food: v.rating_food, experience: v.rating_experience, comment: v.review_comment }
        : null,
  };
}

/**
 * One page of a customer's own history. The database groups each personal dining visit into one
 * entry before it pages, and only ever looks at the caller's orders.
 */
export async function readHistory(
  owner: Owner,
  filter: HistoryFilter,
  page: number,
): Promise<HistoryPage> {
  if (!owner.userId && !owner.guestToken) return { groups: [], more: false };
  await expireUnpaid(owner);
  const query = filter.query.trim().slice(0, 40);
  const since = rangeStart(filter.range, Date.now());
  // The generated types mark every argument as required; the database function accepts null for these.
  const { data, error } = await supabaseAdmin.rpc("order_history", {
    p_user_id: owner.userId as string,
    p_guest_token: owner.guestToken as string,
    p_tab: filter.tab,
    p_mode: filter.mode,
    p_since: (since === null ? null : new Date(since).toISOString()) as string,
    // Typed text is matched as written: % and _ are not wildcards.
    p_query: query.replace(/[\\%_]/g, "\\$&"),
    p_dish_ids: matchingDishIds(query, allDishes),
    p_offset: (page - 1) * HISTORY_PAGE_SIZE,
    p_limit: HISTORY_PAGE_SIZE + 1,
  });
  if (error) {
    console.error("order_history failed", error);
    throw new Error("Could not load your orders");
  }
  const rows = (data ?? []).slice(0, HISTORY_PAGE_SIZE).map((row) => ({
    ...row,
    orders: (Array.isArray(row.orders) ? (row.orders as unknown as OrderRow[]) : []).map(toOrder),
  }));
  const known = await withTroubles(rows.flatMap(({ orders }) => orders));
  const groups: OrderGroup[] = rows.map((row) => ({
    key: row.group_key,
    at: new Date(row.sort_at).getTime(),
    visit: toVisit(row.session),
    orders: row.orders.map((order) => known.find(({ id }) => id === order.id) ?? order),
  }));
  return { groups, more: (data?.length ?? 0) > HISTORY_PAGE_SIZE };
}

/** How a visit was paid for; nothing about one that was paid for before the counter kept that. */
async function paidAtCounter(order: {
  id: string;
  dining_session_id: string | null;
}): Promise<PaymentEntry[]> {
  const payment = await paymentOf(order);
  if (!payment) return [];
  return [
    {
      orderId: order.id,
      method: payment.method,
      outcome: "paid",
      amount: payment.amount_sen,
      reference: payment.reference,
      at: Date.parse(payment.settled_at ?? ""),
      demo: payment.method !== "cash",
    },
  ];
}

/**
 * One order with everything its details and receipt show: every round of its dining visit, the
 * payment attempts and refunds, the points and the coupon. Null unless the order is the caller's own.
 */
export async function readOrderDetail(owner: Owner, orderId: string): Promise<OrderDetail | null> {
  if (!owner.userId && !owner.guestToken) return null;
  await expireUnpaid(owner);
  const mine = <T extends { eq: (c: string, v: string) => T; is: (c: string, v: null) => T }>(
    q: T,
  ): T =>
    owner.userId
      ? q.eq("user_id", owner.userId)
      : q.is("user_id", null).eq("guest_token", owner.guestToken ?? "");

  const first = await mine(
    supabaseAdmin.from("orders").select(`${ORDER_COLUMNS}, coupon_id`).eq("id", orderId),
  ).maybeSingle();
  if (first.error) {
    console.error("readOrderDetail failed", first.error);
    throw new Error("Could not load the order");
  }
  if (!first.data) return null;

  let rows = [first.data];
  let visit: Visit | null = null;
  const sessionId = first.data.dining_session_id;
  if (sessionId) {
    const [session, rounds] = await Promise.all([
      mine(
        supabaseAdmin.from("dining_sessions").select(VISIT_COLUMNS).eq("id", sessionId),
      ).maybeSingle(),
      mine(
        supabaseAdmin
          .from("orders")
          .select(`${ORDER_COLUMNS}, coupon_id`)
          .eq("dining_session_id", sessionId),
      )
        .order("created_at")
        .order("id")
        .limit(100),
    ]);
    if (session.error || rounds.error) throw new Error("Could not load the order");
    visit = toVisit(session.data);
    if (rounds.data && rounds.data.length > 0) rows = rounds.data;
  }

  const ids = rows.map((r) => r.id);
  const couponIds = rows.flatMap((r) => (r.coupon_id ? [r.coupon_id] : []));
  const [payments, refunds, points, coupons] = await Promise.all([
    supabaseAdmin
      .from("order_payments")
      .select("order_id, method, outcome, amount, reference, created_at, demo")
      .in("order_id", ids)
      .order("created_at")
      .order("id")
      .limit(200),
    supabaseAdmin
      .from("order_refunds")
      .select("order_id, method, amount_sen, reference, ended_at")
      .in("order_id", ids)
      .eq("state", "completed")
      .limit(200),
    owner.userId
      ? supabaseAdmin
          .from("points_ledger")
          .select("order_id, entry_type, points, created_at")
          .eq("user_id", owner.userId)
          .in("order_id", ids)
          .order("created_at")
          .order("id")
          .limit(200)
      : Promise.resolve({ data: [], error: null }),
    owner.userId && couponIds.length > 0
      ? supabaseAdmin
          .from("coupons")
          .select("id, title_en, title_zh, used_at")
          .eq("user_id", owner.userId)
          .in("id", couponIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (payments.error || refunds.error || points.error || coupons.error) {
    throw new Error("Could not load the order");
  }

  const orders = await withTroubles(rows.map(toOrder));
  const last = orders[orders.length - 1];
  const atCounter = visit?.paid ? await paidAtCounter(first.data) : [];
  // What staff gave back has its own list, with every part of it, so it must not count twice.
  const byStaff = new Set(refunds.data.map(({ reference }) => reference));
  return {
    group: {
      key: sessionId ?? first.data.id,
      at: last?.placedAt ?? Date.now(),
      visit,
      orders,
    },
    payments: [
      ...atCounter,
      ...payments.data
        .filter((p) => p.outcome !== "refunded" || !byStaff.has(p.reference))
        .map((p) => ({
          orderId: p.order_id,
          method: p.method,
          outcome: p.outcome,
          amount: p.amount * 100,
          reference: p.reference,
          at: Date.parse(p.created_at),
          demo: p.demo,
        })),
      ...refunds.data.map((p) => ({
        orderId: p.order_id,
        method: p.method,
        outcome: "refunded",
        amount: p.amount_sen,
        reference: p.reference,
        at: Date.parse(p.ended_at ?? ""),
        demo: p.method !== "cash",
      })),
    ].sort((a, b) => a.at - b.at),
    points: (points.data ?? []).flatMap((p) =>
      p.order_id
        ? [
            {
              orderId: p.order_id,
              type: p.entry_type,
              points: p.points,
              at: new Date(p.created_at).getTime(),
            },
          ]
        : [],
    ),
    coupons: rows.flatMap((r) => {
      const coupon = (coupons.data ?? []).find((c) => c.id === r.coupon_id);
      if (!coupon) return [];
      return [
        {
          orderId: r.id,
          title:
            coupon.title_en && coupon.title_zh ? { en: coupon.title_en, zh: coupon.title_zh } : null,
          restored:
            coupon.used_at === null &&
            (r.status === "cancelled" || r.payment_status === "refunded"),
        },
      ];
    }),
  };
}

/** Saves the customer's rating of their own paid dining visit; a visit is rated once. */
export async function reviewDiningVisit(input: {
  sessionId: string;
  userId: string | null;
  guestToken: string | null;
  food: number;
  experience: number;
  comment: string;
}): Promise<ReviewResult> {
  const { data, error } = await supabaseAdmin.rpc("review_dining_session", {
    p_session_id: input.sessionId,
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_rating_food: input.food,
    p_rating_experience: input.experience,
    p_comment: input.comment,
  });
  if (error) {
    console.error("review_dining_session failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "saved") return { ok: true };
  return { ok: false, error: data === "already" ? "already" : "not_allowed" };
}
