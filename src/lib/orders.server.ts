import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables } from "@/integrations/supabase/types";

import type { Cart } from "./cart";
import { ADDRESS_LABELS, DELIVERY_PREFS } from "./delivery";
import { billRounds } from "./dining";
import {
  allDishes,
  PAID_WITH,
  toMode,
  toTable,
  WHENS,
  type DeliveryWhen,
  type PaymentMethod,
} from "./menu";
import {
  CANCEL_REASONS,
  PAYMENT_STATUSES,
  STATUSES,
  TROUBLES,
  type Bill,
  type CancelResult,
  type GuestBill,
  type GuestData,
  type LinkBillResult,
  type Order,
  type PayResult,
  type PickupDetails,
  type PlaceOrderResult,
  type TableCheck,
  type Trouble,
} from "./order-types";
import { toMyMobile } from "./pickup";
import { priceCart } from "./pricing";
import { pricedRewardLines, evaluateMember } from "./membership.server";

export const ORDER_COLUMNS =
  "id, user_id, order_no, created_at, mode, pickup_when, table_no, status, lines, subtotal, discount, total, points_earned, points_status, dining_session_id, branch_id, collect_at, pickup_no, ready_at, customer_name, customer_phone, remarks, payment_status, payment_method, delivery_fee, delivery_address, delivery_lat, delivery_lng, delivery_km, delivery_pref, prep_minutes, travel_minutes, eta_min_minutes, eta_max_minutes, eta_from, eta_to, delivery_simulated, rider_name, rider_plate, status_changed_at, rating_order, rating_delivery, review_comment, paid_at, completed_at, cancelled_at, refunded_at, refunded_sen, cancel_reason, payment_expires_at, points_multiplier, fee_discount, coupon_id, branch_snapshot" as const;

export const BILL_COLUMNS = "id, table_code, payment_status, access_expires_at, coupon_id" as const;

const textSchema = z.object({ en: z.string(), zh: z.string() });
export const lineSchema = z.object({
  key: z.string(),
  dishId: z.string(),
  choices: z.record(z.string(), z.string()),
  qty: z.number(),
  unitPrice: z.number(),
  name: textSchema.optional().catch(undefined),
  options: z.array(textSchema).optional().catch(undefined),
});
export const branchSchema = z.object({
  name_en: z.string(),
  name_zh: z.string(),
  address_en: z.string(),
  address_zh: z.string(),
});

export type OrderRow = Pick<
  Tables<"orders">,
  | "id"
  | "order_no"
  | "created_at"
  | "mode"
  | "pickup_when"
  | "table_no"
  | "status"
  | "lines"
  | "subtotal"
  | "discount"
  | "total"
  | "points_earned"
  | "points_status"
  | "dining_session_id"
  | "branch_id"
  | "collect_at"
  | "pickup_no"
  | "ready_at"
  | "customer_name"
  | "customer_phone"
  | "remarks"
  | "payment_status"
  | "payment_method"
  | "delivery_fee"
  | "delivery_address"
  | "delivery_lat"
  | "delivery_lng"
  | "delivery_km"
  | "delivery_pref"
  | "prep_minutes"
  | "travel_minutes"
  | "eta_min_minutes"
  | "eta_max_minutes"
  | "eta_from"
  | "eta_to"
  | "delivery_simulated"
  | "rider_name"
  | "rider_plate"
  | "status_changed_at"
  | "rating_order"
  | "rating_delivery"
  | "review_comment"
  | "paid_at"
  | "completed_at"
  | "cancelled_at"
  | "refunded_at"
  | "refunded_sen"
  | "cancel_reason"
  | "payment_expires_at"
  | "points_multiplier"
  | "fee_discount"
  | "coupon_id"
  | "branch_snapshot"
>;

const addressSchema = z.object({
  label: z.enum(ADDRESS_LABELS).catch("other"),
  line: z.string(),
  building: z.string().catch(""),
  unit: z.string().catch(""),
  postcode: z.string().catch(""),
  city: z.string().catch(""),
  state: z.string().catch(""),
});

const at = (time: string | null): number | null => (time ? new Date(time).getTime() : null);

function toDelivery(row: OrderRow): Order["delivery"] {
  const address = addressSchema.safeParse(row.delivery_address);
  if (!address.success || row.delivery_lat === null || row.delivery_lng === null) return null;
  const etaMin = row.eta_min_minutes ?? 30;
  return {
    address: address.data,
    lat: row.delivery_lat,
    lng: row.delivery_lng,
    km: Number(row.delivery_km ?? 0),
    pref: DELIVERY_PREFS.find((p) => p === row.delivery_pref) ?? "hand",
    etaMinutes: { min: etaMin, max: row.eta_max_minutes ?? etaMin + 10 },
    etaFrom: at(row.eta_from),
    etaTo: at(row.eta_to),
    prepMinutes: row.prep_minutes ?? 15,
    travelMinutes: row.travel_minutes ?? 10,
    simulated: row.delivery_simulated,
    rider:
      row.rider_name && row.rider_plate ? { name: row.rider_name, plate: row.rider_plate } : null,
    stageAt: new Date(row.status_changed_at).getTime(),
    trouble: null,
  };
}

const troubleSchema = z.object({
  state: z.enum(TROUBLES),
  backAt: z.number().nullable(),
  until: z.number().nullable(),
  over: z.boolean(),
  reason: textSchema.nullable(),
}) satisfies z.ZodType<Trouble>;
/**
 * Adds to a customer's deliveries what became of those that did not reach them. Only this server may ask the database
 * for that, so the orders have to be that customer's own already.
 */
export async function withTroubles(orders: Order[]): Promise<Order[]> {
  const ids = orders.flatMap(({ id, delivery }) => (delivery ? [id] : []));
  if (ids.length === 0) return orders;
  const { data, error } = await supabaseAdmin
    .from("orders")
    .select("id, delivery_trouble")
    .in("id", ids);
  if (error) {
    console.error("Reading what became of deliveries failed", error);
    throw new Error("Could not load your orders");
  }
  const troubles = new Map(
    data.map(({ id, delivery_trouble }) => [id, troubleSchema.safeParse(delivery_trouble).data]),
  );
  return orders.map(({ delivery, ...order }) => ({
    ...order,
    delivery: delivery && { ...delivery, trouble: troubles.get(order.id) ?? null },
  }));
}

type BillRow = Pick<
  Tables<"dining_sessions">,
  "id" | "table_code" | "payment_status" | "access_expires_at" | "coupon_id"
>;

export function toBill(row: BillRow): Bill {
  return {
    id: row.id,
    table: row.table_code,
    paid: row.payment_status === "paid",
    accessExpiresAt: new Date(row.access_expires_at).getTime(),
    couponUsed: row.coupon_id !== null,
  };
}

export function toOrder(row: OrderRow): Order {
  const lines = z.array(lineSchema).safeParse(row.lines);
  const was = branchSchema.safeParse(row.branch_snapshot);
  return {
    id: row.id,
    orderNo: row.order_no,
    placedAt: new Date(row.created_at).getTime(),
    mode: toMode(row.mode),
    when: WHENS.find((w) => w === row.pickup_when) ?? "asap",
    tableNo: row.table_no,
    status: STATUSES.find((s) => s === row.status) ?? "preparing",
    lines: lines.success ? lines.data : [],
    subtotal: row.subtotal,
    discount: row.discount,
    total: row.total,
    pointsEarned: row.points_earned,
    pointsPending: row.points_status === "pending",
    sessionId: row.dining_session_id,
    branchId: row.branch_id,
    collectAt: row.collect_at ? new Date(row.collect_at).getTime() : null,
    pickupNo: row.pickup_no,
    readyAt: row.ready_at ? new Date(row.ready_at).getTime() : null,
    customerName: row.customer_name,
    customerPhone: row.customer_phone,
    remarks: row.remarks,
    payment: PAYMENT_STATUSES.find((p) => p === row.payment_status) ?? "offline",
    paymentMethod: PAID_WITH.find((m) => m === row.payment_method) ?? null,
    deliveryFee: row.delivery_fee,
    delivery: row.mode === "delivery" ? toDelivery(row) : null,
    review:
      row.rating_order !== null && row.rating_delivery !== null
        ? { order: row.rating_order, delivery: row.rating_delivery, comment: row.review_comment }
        : null,
    paidAt: at(row.paid_at),
    completedAt: at(row.completed_at),
    cancelledAt: at(row.cancelled_at),
    refundedAt: at(row.refunded_at),
    refundedSen: row.refunded_sen,
    cancelReason:
      row.cancel_reason === "payment_expired"
        ? "payment_expired"
        : (CANCEL_REASONS.find((r) => r === row.cancel_reason) ?? null),
    payBy: row.status === "awaiting_payment" ? at(row.payment_expires_at) : null,
    pointsMultiplier: Number(row.points_multiplier ?? 1),
    feeDiscount: row.fee_discount ?? 0,
    hasCoupon: row.coupon_id !== null,
    branchWas: was.success
      ? {
          name: { en: was.data.name_en, zh: was.data.name_zh },
          address: { en: was.data.address_en, zh: was.data.address_zh },
        }
      : null,
  };
}

/** What the database refuses an order for, as the customer should hear it. */
export const REFUSALS = [
  "coupon_not_usable",
  "session_coupon_used",
  "table_not_available",
  "bill_being_paid",
  "branch_not_available",
  "branch_closed",
  "slot_not_available",
  "item_unavailable",
  "contact_required",
  "address_required",
  "out_of_range",
  "below_minimum",
] as const;

/**
 * Prices the cart from the menu, then saves a dine-in order. Members may use a coupon and earn points; guests do neither.
 * Dine-in needs a table that exists and is switched on. Pick-up has its own path below and delivery its own in delivery.server.ts.
 * The same requestId always gives back the same order, so a retry never places a second one.
 */
export async function saveOrder(input: {
  userId: string | null;
  guestToken: string | null;
  /** The code in the table's QR link. */
  table: string | null;
  cart: Cart;
  mode: "dinein";
  when: DeliveryWhen;
  couponId: string | null;
  requestId: string;
}): Promise<PlaceOrderResult> {
  const priced = priceCart(input.cart, allDishes);
  if (!priced) return { ok: false, error: "invalid_cart" };
  if (priced.lines.length === 0 || priced.subtotal <= 0) return { ok: false, error: "empty_order" };
  if (!toTable(input.table)) return { ok: false, error: "table_not_available" };

  // The generated types mark every argument as required; the database function accepts null for these four.
  const { data: row, error } = await supabaseAdmin.rpc("place_order", {
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_table_no: input.table as string,
    p_mode: input.mode,
    p_pickup_when: "asap",
    p_lines: pricedRewardLines(priced.lines),
    p_subtotal: priced.subtotal,
    p_coupon_id: input.couponId as string,
    p_request_id: input.requestId,
  });
  if (error || !row) {
    const refusal = REFUSALS.find((r) => error?.message.includes(r));
    if (refusal) return { ok: false, error: refusal };
    console.error("place_order failed", error);
    return { ok: false, error: "failed" };
  }
  let accessExpiresAt: number | null = null;
  if (row.dining_session_id) {
    const { data: session } = await supabaseAdmin
      .from("dining_sessions")
      .select("access_expires_at")
      .eq("id", row.dining_session_id)
      .maybeSingle();
    if (session) accessExpiresAt = new Date(session.access_expires_at).getTime();
  }
  return { ok: true, order: toOrder(row), accessExpiresAt };
}

/**
 * Prices the cart and saves a pick-up order that waits for payment. Nothing is spent yet: the coupon
 * is only checked and no points are given. The database checks the branch, its menu and the time.
 */
export async function savePickupOrder(input: {
  userId: string | null;
  guestToken: string | null;
  cart: Cart;
  pickup: PickupDetails;
  couponId: string | null;
  requestId: string;
}): Promise<PlaceOrderResult> {
  const priced = priceCart(input.cart, allDishes);
  if (!priced) return { ok: false, error: "invalid_cart" };
  if (priced.lines.length === 0 || priced.subtotal <= 0) return { ok: false, error: "empty_order" };
  const phone = toMyMobile(input.pickup.phone);
  const name = input.pickup.name.trim();
  if (!phone || !name) return { ok: false, error: "contact_required" };
  const scheduled = input.pickup.when === "scheduled";
  if (scheduled && input.pickup.collectAt === null) {
    return { ok: false, error: "slot_not_available" };
  }

  // The generated types mark every argument as required; the database function accepts null for these.
  const { data: row, error } = await supabaseAdmin.rpc("place_pickup_order", {
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_branch_id: input.pickup.branchId,
    p_when: input.pickup.when,
    p_collect_at: (scheduled && input.pickup.collectAt !== null
      ? new Date(input.pickup.collectAt).toISOString()
      : null) as string,
    p_lines: pricedRewardLines(priced.lines),
    p_subtotal: priced.subtotal,
    p_coupon_id: input.couponId as string,
    p_request_id: input.requestId,
    p_name: name,
    p_phone: phone,
    p_remarks: input.pickup.remarks,
  });
  if (error || !row) {
    const refusal = REFUSALS.find((r) => error?.message.includes(r));
    if (refusal) return { ok: false, error: refusal };
    console.error("place_pickup_order failed", error);
    return { ok: false, error: "failed" };
  }
  return { ok: true, order: toOrder(row), accessExpiresAt: null };
}

export async function readOrder(id: string): Promise<Order | null> {
  const { data, error } = await supabaseAdmin
    .from("orders")
    .select(ORDER_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) console.error("readOrder failed", error);
  return data ? toOrder(data) : null;
}

export const PAY_REFUSALS = [
  "payment_failed",
  "coupon_not_usable",
  "slot_not_available",
  "branch_closed",
  "not_payable",
  "expired",
] as const;

/**
 * Pays a waiting pick-up order with a simulated (demo) payment; `succeed` is the pretend answer of
 * the payment provider. Only the order's own member or guest can pay it, and paying twice does nothing.
 */
export async function payPickupOrder(input: {
  orderId: string;
  userId: string | null;
  guestToken: string | null;
  method: PaymentMethod;
  succeed: boolean;
}): Promise<PayResult> {
  if (input.userId) await evaluateMember(input.userId);
  const { data, error } = await supabaseAdmin.rpc("pay_pickup_order", {
    p_order_id: input.orderId,
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_method: input.method,
    p_succeed: input.succeed,
  });
  if (error) {
    console.error("pay_pickup_order failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "paid" || data === "already_paid") {
    const order = await readOrder(input.orderId);
    return order ? { ok: true, order } : { ok: false, error: "failed" };
  }
  return { ok: false, error: PAY_REFUSALS.find((r) => r === data) ?? "failed" };
}

/** Why an order could not be cancelled, when the database would not even look at that. */
export function cancelRefused(error: { message: string }): CancelResult {
  if (error.message.includes("refund_by_staff")) return { ok: false, error: "refunding" };
  console.error("Cancelling an order failed", error);
  return { ok: false, error: "failed" };
}

/** Cancels the caller's own pick-up order before preparing starts; a paid one gets a demo refund. */
export async function cancelPickupOrder(input: {
  orderId: string;
  userId: string | null;
  guestToken: string | null;
  reason: string | null;
}): Promise<CancelResult> {
  const { data, error } = await supabaseAdmin.rpc("cancel_pickup_order", {
    p_order_id: input.orderId,
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_reason: input.reason as string,
  });
  if (error) return cancelRefused(error);
  if (data === "cancelled" || data === "already_cancelled") {
    const order = await readOrder(input.orderId);
    return order ? { ok: true, order } : { ok: false, error: "failed" };
  }
  return { ok: false, error: data === "too_late" ? "too_late" : "failed" };
}

/** Whether a scanned table exists and is switched on, and how long ordering at it stays open on a device. */
export async function tableAccess(code: string): Promise<TableCheck> {
  const table = toTable(code)?.toUpperCase();
  if (!table) return { ok: false };
  const [found, settings] = await Promise.all([
    supabaseAdmin
      .from("cafe_tables")
      .select("code, table_no, branch_id")
      .eq("code", table)
      .eq("active", true)
      .maybeSingle(),
    supabaseAdmin.from("cafe_settings").select("dining_access_minutes").maybeSingle(),
  ]);
  if (found.error || settings.error) {
    console.error("tableAccess failed", found.error ?? settings.error);
    throw new Error("Could not check the table");
  }
  if (!found.data) return { ok: false };
  return {
    ok: true,
    table: found.data.code,
    tableNo: found.data.table_no,
    branchId: found.data.branch_id,
    minutes: settings.data?.dining_access_minutes ?? 180,
  };
}

/**
 * Cancels the caller's unpaid pick-up and delivery orders whose time to pay has run out. The
 * database decides, on its own clock, under the same lock a payment takes; dine-in is never touched.
 */
export async function expireUnpaid(owner: {
  userId: string | null;
  guestToken: string | null;
}): Promise<void> {
  const { error } = await supabaseAdmin.rpc("expire_unpaid_orders", {
    p_user_id: owner.userId as string,
    p_guest_token: owner.guestToken as string,
  });
  if (error) console.error("expire_unpaid_orders failed", error);
}

/** A guest's orders and open bills, found by the private code kept in their browser. */
export async function guestData(token: string): Promise<GuestData> {
  await expireUnpaid({ userId: null, guestToken: token });
  const [orders, bills] = await Promise.all([
    supabaseAdmin
      .from("orders")
      .select(ORDER_COLUMNS)
      .eq("guest_token", token)
      .is("user_id", null)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(30),
    supabaseAdmin
      .from("dining_sessions")
      .select(BILL_COLUMNS)
      .eq("guest_token", token)
      .is("user_id", null)
      .eq("status", "open")
      .gt("access_expires_at", new Date().toISOString())
      .order("created_at", { ascending: false })
      .order("id")
      .limit(5),
  ]);
  if (orders.error || bills.error) {
    console.error("guestData failed", orders.error ?? bills.error);
    throw new Error("Could not load your orders");
  }
  return {
    orders: await withTroubles(orders.data.map(toOrder)),
    bills: bills.data.map(toBill),
  };
}

/**
 * The bills a guest ordered at a table and still has to pay, newest first, for asking after sign-in
 * whether they belong in the account. Only the browser's private code finds them, never the table.
 */
export async function guestBills(token: string): Promise<GuestBill[]> {
  const unavailable = (error: unknown) => {
    console.error("guestBills failed", error);
    return new Error("Could not load your bill");
  };
  const bills = await supabaseAdmin
    .from("dining_sessions")
    .select(BILL_COLUMNS)
    .eq("guest_token", token)
    .is("user_id", null)
    .eq("status", "open")
    .eq("payment_status", "unpaid")
    .gt("access_expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .order("id")
    .limit(5);
  if (bills.error) throw unavailable(bills.error);
  if (bills.data.length === 0) return [];
  const rounds = await supabaseAdmin
    .from("orders")
    .select(ORDER_COLUMNS)
    .in(
      "dining_session_id",
      bills.data.map((bill) => bill.id),
    )
    .eq("guest_token", token)
    .is("user_id", null)
    .neq("status", "cancelled")
    .order("created_at")
    .order("id");
  if (rounds.error) throw unavailable(rounds.error);
  const orders = rounds.data.map(toOrder);
  return bills.data.flatMap((bill) => {
    const rounds = billRounds(orders, bill.id);
    const tableNo = rounds[0]?.tableNo;
    return tableNo ? [{ ...toBill(bill), tableNo, rounds }] : [];
  });
}

/**
 * Moves a guest's open bill into the member's account, with everything about it. The database checks
 * that the private code owns the bill and does it in one step, so a refusal or an error changes nothing.
 */
export async function linkBill(input: {
  userId: string;
  guestToken: string;
  billId: string;
}): Promise<LinkBillResult> {
  const { data, error } = await supabaseAdmin.rpc("link_guest_bill", {
    p_user_id: input.userId,
    p_guest_token: input.guestToken,
    p_session_id: input.billId,
  });
  if (error) console.error("link_guest_bill failed", error);
  if (data === "linked") return { ok: true };
  if (data === "paid" || data === "paying" || data === "expired" || data === "not_found") {
    return { ok: false, error: data };
  }
  return { ok: false, error: "failed" };
}
