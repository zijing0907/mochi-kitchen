import { pricedRewardLines, evaluateMember } from "./membership.server";
import { supabaseAdmin } from "@/integrations/supabase/client.server";
import type { Tables } from "@/integrations/supabase/types";

import type { Cart } from "./cart";
import {
  ADDRESS_LABELS,
  type DeliveryDetails,
  type DeliveryPlace,
  type DemoTrouble,
} from "./delivery";
import { allDishes, type PaymentMethod } from "./menu";
import type {
  CancelResult,
  PayResult,
  PlaceOrderResult,
  ReviewResult,
  SaveAddressResult,
  SyncResult,
} from "./order-types";
import { cancelRefused, readOrder, REFUSALS, toOrder } from "./orders.server";
import { toMyMobile } from "./pickup";
import { priceCart } from "./pricing";

export const ADDRESS_COLUMNS =
  "id, label, recipient_name, phone, line, building, unit, postcode, city, state, note, lat, lng, is_default" as const;

type AddressRow = Pick<
  Tables<"delivery_addresses">,
  | "id"
  | "label"
  | "recipient_name"
  | "phone"
  | "line"
  | "building"
  | "unit"
  | "postcode"
  | "city"
  | "state"
  | "note"
  | "lat"
  | "lng"
  | "is_default"
>;

export function toSavedPlace(row: AddressRow): DeliveryPlace {
  return {
    id: row.id,
    label: ADDRESS_LABELS.find((l) => l === row.label) ?? "other",
    name: row.recipient_name,
    phone: row.phone,
    line: row.line,
    building: row.building,
    unit: row.unit,
    postcode: row.postcode,
    city: row.city,
    state: row.state,
    note: row.note,
    lat: row.lat,
    lng: row.lng,
    isDefault: row.is_default,
  };
}

/**
 * Prices the cart and saves a delivery order that waits for payment. Only the map position, the
 * address and the cart come from the customer: the database picks the branch and works out the
 * distance, the fee, free delivery, the minimum spend and the total.
 */
export async function saveDeliveryOrder(input: {
  userId: string | null;
  guestToken: string | null;
  cart: Cart;
  delivery: DeliveryDetails;
  couponId: string | null;
  requestId: string;
}): Promise<PlaceOrderResult> {
  const priced = priceCart(input.cart, allDishes);
  if (!priced) return { ok: false, error: "invalid_cart" };
  if (priced.lines.length === 0 || priced.subtotal <= 0) return { ok: false, error: "empty_order" };
  const { place } = input.delivery;
  const phone = toMyMobile(place.phone);
  const name = place.name.trim();
  if (!phone || !name) return { ok: false, error: "contact_required" };

  // The generated types mark every argument as required; the database function accepts null for these.
  const { data: row, error } = await supabaseAdmin.rpc("place_delivery_order", {
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_lines: pricedRewardLines(priced.lines),
    p_subtotal: priced.subtotal,
    p_coupon_id: input.couponId as string,
    p_request_id: input.requestId,
    p_name: name,
    p_phone: phone,
    p_address: {
      label: place.label,
      line: place.line,
      building: place.building,
      unit: place.unit,
      postcode: place.postcode,
      city: place.city,
      state: place.state,
    },
    p_lat: place.lat,
    p_lng: place.lng,
    p_pref: input.delivery.pref,
    p_remarks: input.delivery.remarks,
  });
  if (error || !row) {
    const refusal = REFUSALS.find((r) => error?.message.includes(r));
    if (refusal) return { ok: false, error: refusal };
    console.error("place_delivery_order failed", error);
    return { ok: false, error: "failed" };
  }
  if (input.userId && place.id) {
    // Keeps the member's most recently used address near the top; not worth failing an order over.
    const { error: touch } = await supabaseAdmin
      .from("delivery_addresses")
      .update({ last_used_at: new Date().toISOString() })
      .eq("id", place.id)
      .eq("user_id", input.userId);
    if (touch) console.error("address last_used_at failed", touch);
  }
  return { ok: true, order: toOrder(row), accessExpiresAt: null };
}

const PAY_REFUSALS = [
  "payment_failed",
  "coupon_not_usable",
  "branch_closed",
  "not_payable",
  "expired",
] as const;

/**
 * Pays a waiting delivery order with a simulated (demo) payment; `succeed` is the pretend answer of
 * the payment provider. Only the order's own member or guest can pay it, and paying twice does nothing.
 */
export async function payDeliveryOrder(input: {
  orderId: string;
  userId: string | null;
  guestToken: string | null;
  method: PaymentMethod;
  succeed: boolean;
}): Promise<PayResult> {
  if (input.userId) await evaluateMember(input.userId);
  const { data, error } = await supabaseAdmin.rpc("pay_delivery_order", {
    p_order_id: input.orderId,
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_method: input.method,
    p_succeed: input.succeed,
  });
  if (error) {
    console.error("pay_delivery_order failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "paid" || data === "already_paid") {
    const order = await readOrder(input.orderId);
    return order ? { ok: true, order } : { ok: false, error: "failed" };
  }
  return { ok: false, error: PAY_REFUSALS.find((r) => r === data) ?? "failed" };
}

/** Cancels the caller's own delivery order before preparing starts; a paid one gets a full demo refund. */
export async function cancelDeliveryOrder(input: {
  orderId: string;
  userId: string | null;
  guestToken: string | null;
  reason: string | null;
}): Promise<CancelResult> {
  const { data, error } = await supabaseAdmin.rpc("cancel_delivery_order", {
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

/**
 * Brings the caller's simulated deliveries up to date on the database's clock. `advance` is the demo
 * control: that order moves one step now, or what `demo` says goes wrong with it instead. The database
 * refuses anything that is not the caller's own simulated, paid delivery, so calling this again and
 * again only ever does what time allows.
 */
export async function advanceDeliveries(input: {
  userId: string | null;
  guestToken: string | null;
  advance: string | null;
  demo?: DemoTrouble | null;
}): Promise<SyncResult> {
  const whose = { p_user_id: input.userId as string, p_guest_token: input.guestToken as string };
  const { data, error } =
    input.advance && input.demo
      ? await supabaseAdmin.rpc("demo_delivery", {
          ...whose,
          p_order_id: input.advance,
          p_what: input.demo,
        })
      : await supabaseAdmin.rpc("advance_delivery_orders", {
          ...whose,
          p_force_order_id: input.advance as string,
        });
  if (error) {
    console.error("advance_delivery_orders failed", error);
    throw new Error("Could not update the delivery");
  }
  return { changed: Number(data ?? 0), now: Date.now() };
}

/** Saves the customer's rating of a delivered order; an order is rated once. */
export async function reviewDeliveredOrder(input: {
  orderId: string;
  userId: string | null;
  guestToken: string | null;
  order: number;
  delivery: number;
  comment: string;
}): Promise<ReviewResult> {
  const { data, error } = await supabaseAdmin.rpc("review_order", {
    p_order_id: input.orderId,
    p_user_id: input.userId as string,
    p_guest_token: input.guestToken as string,
    p_rating_order: input.order,
    p_rating_delivery: input.delivery,
    p_comment: input.comment,
  });
  if (error) {
    console.error("review_order failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "saved") return { ok: true };
  return { ok: false, error: data === "already" ? "already" : "not_allowed" };
}

const ADDRESS_REFUSALS = ["contact_required", "address_required", "too_many_addresses"] as const;

/** Adds one of a member's saved addresses, or changes it when it has an id. */
export async function saveMemberAddress(
  userId: string,
  place: DeliveryPlace,
): Promise<SaveAddressResult> {
  const phone = toMyMobile(place.phone);
  if (!phone || !place.name.trim()) return { ok: false, error: "contact_required" };
  // The generated types mark every argument as required; the database function accepts a null id.
  const { data: id, error } = await supabaseAdmin.rpc("save_delivery_address", {
    p_user_id: userId,
    p_id: place.id as string,
    p_label: place.label,
    p_name: place.name,
    p_phone: phone,
    p_line: place.line,
    p_building: place.building,
    p_unit: place.unit,
    p_postcode: place.postcode,
    p_city: place.city,
    p_state: place.state,
    p_note: place.note,
    p_lat: place.lat,
    p_lng: place.lng,
    p_default: place.isDefault,
  });
  if (error || !id) {
    const refusal = ADDRESS_REFUSALS.find((r) => error?.message.includes(r));
    if (!refusal) console.error("save_delivery_address failed", error);
    return { ok: false, error: refusal ?? "failed" };
  }
  const { data: row } = await supabaseAdmin
    .from("delivery_addresses")
    .select(ADDRESS_COLUMNS)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  return row ? { ok: true, place: toSavedPlace(row) } : { ok: false, error: "failed" };
}

export async function deleteMemberAddress(userId: string, id: string): Promise<boolean> {
  const { error } = await supabaseAdmin
    .from("delivery_addresses")
    .delete()
    .eq("id", id)
    .eq("user_id", userId);
  if (error) console.error("deleteMemberAddress failed", error);
  return !error;
}
