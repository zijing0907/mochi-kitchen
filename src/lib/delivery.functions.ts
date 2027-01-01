import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { readDeliveryRules } from "./branches.server";
import { cartSchema } from "./cart-schema";
import {
  ADDRESS_LABELS,
  DELIVERY_PREFS,
  DEMO_TROUBLES,
  type DeliveryRules,
  type FoundPlace,
} from "./delivery";
import {
  advanceDeliveries,
  cancelDeliveryOrder,
  deleteMemberAddress,
  payDeliveryOrder,
  reviewDeliveredOrder,
  saveDeliveryOrder,
  saveMemberAddress,
} from "./delivery.server";
import { reversePlace, searchPlaces } from "./geocode.server";
import { limited } from "./guest-limits.server";
import { PAYMENT_METHODS } from "./menu";
import { CANCEL_REASONS } from "./order-types";
import type {
  CancelResult,
  PayResult,
  PlaceOrderResult,
  ReviewResult,
  SaveAddressResult,
  SyncResult,
} from "./order-types";

/** Minimum spend, free delivery, how far the café delivers and the fee for each distance. Open to anyone. */
export const getDeliveryRules = createServerFn({ method: "GET" }).handler(
  (): Promise<DeliveryRules> => readDeliveryRules(),
);

/** Runs a map search unless this network asks too often; then, as when the map is down, there is no answer. */
async function mapSearch<T>(run: () => Promise<T | null>): Promise<T | null> {
  const found = await limited("address", { guestToken: null }, async () => ({
    ok: true,
    answer: await run(),
  }));
  return "answer" in found ? found.answer : null;
}

/**
 * Address suggestions for what the customer typed. Open to anyone; only the typed text is passed on
 * to the map search. `places` is null when the search is unavailable, so the form still works by hand.
 */
export const searchAddress = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ query: z.string().trim().min(3).max(80) }).parse(d))
  .handler(async ({ data }): Promise<{ places: FoundPlace[] | null }> => ({
    places: await mapSearch(() => searchPlaces(data.query)),
  }));

/** The address nearest a map position. Open to anyone; only the position is passed on. */
export const lookUpPosition = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ lat: z.number().min(0.8).max(7.5), lng: z.number().min(99).max(105) }).parse(d),
  )
  .handler(async ({ data }): Promise<{ place: FoundPlace | null }> => ({
    place: await mapSearch(() => reversePlace(data.lat, data.lng)),
  }));

const placeSchema = z.object({
  id: z.string().uuid().nullable(),
  label: z.enum(ADDRESS_LABELS),
  name: z.string().trim().min(1).max(60),
  phone: z.string().trim().min(9).max(20),
  line: z.string().trim().min(3).max(120),
  building: z.string().trim().max(80),
  unit: z.string().trim().max(40),
  postcode: z.string().regex(/^(\d{5})?$/),
  city: z.string().trim().max(60),
  state: z.string().trim().max(60),
  note: z.string().trim().max(200),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  isDefault: z.boolean(),
});

/** A member adds or changes one of their saved addresses. */
export const saveAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ place: placeSchema }).parse(d))
  .handler(({ data, context }): Promise<SaveAddressResult> =>
    saveMemberAddress(context.userId, data.place),
  );

/** A member removes one of their saved addresses. Past orders keep their own copy of the address. */
export const deleteAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => ({
    ok: await deleteMemberAddress(context.userId, data.id),
  }));

// No branch, fee or total here: the server works those out from the map position and the cart.
const deliveryFields = {
  cart: cartSchema,
  requestId: z.string().uuid(),
  delivery: z.object({
    place: placeSchema,
    pref: z.enum(DELIVERY_PREFS),
    remarks: z.string().trim().max(200),
  }),
};
const memberDeliveryInput = z.object({ ...deliveryFields, couponId: z.string().uuid().nullable() });
const guestDeliveryInput = z.object({ ...deliveryFields, guestToken: z.string().uuid() });

/** A member's delivery order, saved waiting for payment. The coupon and points only count once it is paid. */
export const placeDeliveryOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberDeliveryInput.parse(d))
  .handler(({ data, context }): Promise<PlaceOrderResult> =>
    saveDeliveryOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest's delivery order, saved waiting for payment. Open to anyone. */
export const placeGuestDeliveryOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => guestDeliveryInput.parse(d))
  .handler(({ data }): Promise<PlaceOrderResult> =>
    limited("order", data, () => saveDeliveryOrder({ ...data, userId: null, couponId: null })),
  );

// A demo payment: `succeed` stands in for the answer a real payment provider would send.
const payFields = {
  orderId: z.string().uuid(),
  method: z.enum(PAYMENT_METHODS),
  succeed: z.boolean(),
};
const guestPayInput = z.object({ ...payFields, guestToken: z.string().uuid() });

/** A member pays their own waiting delivery order (simulated). */
export const payDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(payFields).parse(d))
  .handler(({ data, context }): Promise<PayResult> =>
    payDeliveryOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest pays the waiting delivery order placed from their browser (simulated). Needs the browser's private code. */
export const payGuestDelivery = createServerFn({ method: "POST" })
  .inputValidator((d) => guestPayInput.parse(d))
  .handler(({ data }): Promise<PayResult> => payDeliveryOrder({ ...data, userId: null }));

const cancelFields = { orderId: z.string().uuid(), reason: z.enum(CANCEL_REASONS).nullable() };
const orderInput = z.object(cancelFields);
const guestOrderInput = z.object({ ...cancelFields, guestToken: z.string().uuid() });

/** A member cancels their own delivery order before preparing starts. */
export const cancelDelivery = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderInput.parse(d))
  .handler(({ data, context }): Promise<CancelResult> =>
    cancelDeliveryOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest cancels the delivery order placed from their browser. Needs the browser's private code. */
export const cancelGuestDelivery = createServerFn({ method: "POST" })
  .inputValidator((d) => guestOrderInput.parse(d))
  .handler(({ data }): Promise<CancelResult> => cancelDeliveryOrder({ ...data, userId: null }));

// `advance` names an order for the demo controls; the database only moves the caller's own simulated order.
const syncInput = z.object({
  advance: z.string().uuid().nullable(),
  // Left out by a page that was opened before there was such a thing.
  demo: z.enum(DEMO_TROUBLES).nullable().default(null),
});

/** Brings a member's simulated deliveries up to date on the server's clock. */
export const syncDeliveries = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => syncInput.parse(d))
  .handler(({ data, context }): Promise<SyncResult> =>
    advanceDeliveries({ ...data, userId: context.userId, guestToken: null }),
  );

/** Brings a guest's simulated deliveries up to date. Needs the browser's private code. */
export const syncGuestDeliveries = createServerFn({ method: "POST" })
  .inputValidator((d) => syncInput.extend({ guestToken: z.string().uuid() }).parse(d))
  .handler(({ data }): Promise<SyncResult> => advanceDeliveries({ ...data, userId: null }));

const reviewFields = {
  orderId: z.string().uuid(),
  order: z.number().int().min(1).max(5),
  delivery: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500),
};

/** A member rates their own delivered order, once. */
export const reviewOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(reviewFields).parse(d))
  .handler(({ data, context }): Promise<ReviewResult> =>
    reviewDeliveredOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest rates the delivered order placed from their browser, once. Needs the browser's private code. */
export const reviewGuestOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...reviewFields, guestToken: z.string().uuid() }).parse(d))
  .handler(({ data }): Promise<ReviewResult> => reviewDeliveredOrder({ ...data, userId: null }));
