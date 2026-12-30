import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { membershipSnapshot, COUPON_COLUMNS, toCoupon } from "./membership.server";

import { listBranches } from "./branches.server";
import { ADDRESS_COLUMNS, toSavedPlace } from "./delivery.server";
import { limited } from "./guest-limits.server";
import { joinNow } from "./member.server";
import { DELIVERY_WHENS, PAYMENT_METHODS, PICKUP_WHENS } from "./menu";
import { CANCEL_REASONS } from "./order-types";
import type {
  Account,
  CancelResult,
  GuestBill,
  GuestData,
  LinkBillResult,
  PayResult,
  PlaceOrderResult,
  TableCheck,
} from "./order-types";
import {
  BILL_COLUMNS,
  cancelPickupOrder,
  expireUnpaid,
  guestBills,
  guestData,
  linkBill,
  ORDER_COLUMNS,
  payPickupOrder,
  saveOrder,
  savePickupOrder,
  tableAccess,
  toBill,
  toOrder,
} from "./orders.server";
import { isOnTeam } from "./staff-access.server";

/** The signed-in member's points, coupons and orders, newest order first. */
export const getAccount = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<Account> => {
    const { supabase, userId, claims } = context;
    // Unpaid online orders past their time to pay are cancelled before anything is read.
    await expireUnpaid({ userId, guestToken: null });
    const readProfile = () =>
      supabase
        .from("profiles")
        .select("display_name, phone, points")
        .eq("id", userId)
        .maybeSingle();
    const readCoupons = () =>
      supabase
        .from("coupons")
        .select(COUPON_COLUMNS)
        .eq("user_id", userId)
        .order("min_spend")
        .order("id");
    // eslint-disable-next-line prefer-const -- three of the four are read again below
    let [profile, coupons, orders, bills, addresses, isStaff] = await Promise.all([
      readProfile(),
      readCoupons(),
      supabase
        .from("orders")
        .select(ORDER_COLUMNS)
        .eq("user_id", userId)
        .order("created_at", { ascending: false })
        .order("id")
        .limit(50),
      // Read as the member: the database only lets them see their own dining sessions.
      supabase
        .from("dining_sessions")
        .select(BILL_COLUMNS)
        .eq("user_id", userId)
        .eq("status", "open")
        .gt("access_expires_at", new Date().toISOString())
        .order("created_at", { ascending: false })
        .order("id")
        .limit(5),
      // Read as the member: the database only lets them see their own addresses.
      supabase
        .from("delivery_addresses")
        .select(ADDRESS_COLUMNS)
        .eq("user_id", userId)
        .order("is_default", { ascending: false })
        .order("last_used_at", { ascending: false, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id")
        .limit(10),
      isOnTeam(supabase),
    ]);
    if (!profile.error && !profile.data) {
      // Someone whose sign-in began before the welcome step existed: run it now, then read again.
      await joinNow(userId, claims);
      [profile, coupons, isStaff] = await Promise.all([
        readProfile(),
        readCoupons(),
        isOnTeam(supabase),
      ]);
    }
    const failed = profile.error ?? coupons.error ?? orders.error ?? bills.error ?? addresses.error;
    if (failed) {
      console.error("getAccount failed", failed);
      throw new Error("Could not load your account");
    }
    // Keep the missing-profile repair above, then evaluate membership and re-read balances and coupons.
    const membership = await membershipSnapshot(userId);
    [profile, coupons] = await Promise.all([readProfile(), readCoupons()]);
    if (profile.error || coupons.error) throw new Error("Could not load your account");
    return {
      displayName: profile.data?.display_name ?? null,
      phone: profile.data?.phone ?? null,
      points: profile.data?.points ?? 0,
      membership,
      coupons: (coupons.data ?? []).map(toCoupon),
      orders: (orders.data ?? []).map(toOrder),
      bills: (bills.data ?? []).map(toBill),
      addresses: (addresses.data ?? []).map(toSavedPlace),
      isStaff,
    };
  });

const cartSchema = z
  .record(z.string().max(200), z.number().int().min(1).max(99))
  .refine((cart) => Object.keys(cart).length <= 60, "Too many lines");
// Dine-in only. Express is retired; pick-up orders go through placePickupOrder and delivery orders
// through placeDeliveryOrder, which also need a branch or an address, and payment.
const orderFields = {
  cart: cartSchema,
  mode: z.literal("dinein"),
  when: z.enum(DELIVERY_WHENS),
  /** The code in the table's QR link. */
  table: z.string().max(8).nullable(),
  /** Made once per checkout in the browser; the same id never places a second order. */
  requestId: z.string().uuid(),
};

const memberOrderInput = z.object({ ...orderFields, couponId: z.string().uuid().nullable() });

/** A member's order: priced on the server, may use one of their coupons, earns points. */
export const placeOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberOrderInput.parse(d))
  .handler(({ data, context }): Promise<PlaceOrderResult> =>
    saveOrder({ ...data, userId: context.userId, guestToken: null }),
  );

const guestOrderInput = z.object({ ...orderFields, guestToken: z.string().uuid() });

/** A guest's order, with no account: priced on the server, no coupon and no points. Open to anyone. */
export const placeGuestOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => guestOrderInput.parse(d))
  .handler(({ data }): Promise<PlaceOrderResult> =>
    limited("order", data, () => saveOrder({ ...data, userId: null, couponId: null })),
  );

/** The orders and open bills of this browser's guest. Open to anyone who holds the browser's private code. */
export const getGuestOrders = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ guestToken: z.string().uuid() }).parse(d))
  .handler(({ data }): Promise<GuestData> => guestData(data.guestToken));

/** The unpaid table bills of this browser's guest, to ask someone who signed in about. Needs the browser's private code. */
export const getGuestBills = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ guestToken: z.string().uuid() }).parse(d))
  .handler(({ data }): Promise<GuestBill[]> => guestBills(data.guestToken));

/** Takes such a bill into the signed-in member's account, once they said yes. Safe to send twice. */
export const linkGuestBill = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ billId: z.string().uuid(), guestToken: z.string().uuid() }).parse(d),
  )
  .handler(({ data, context }): Promise<LinkBillResult> =>
    linkBill({ ...data, userId: context.userId }),
  );

/** Whether a scanned table code is one of the café's tables and is switched on. Open to anyone. */
export const checkTable = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ table: z.string().max(64) }).parse(d))
  .handler(({ data }): Promise<TableCheck> => tableAccess(data.table));

/** The pick-up branches, their hours and what each does not sell. Open to anyone. */
export const getBranches = createServerFn({ method: "GET" }).handler(() => listBranches());

const pickupFields = {
  cart: cartSchema,
  requestId: z.string().uuid(),
  pickup: z.object({
    branchId: z.string().uuid(),
    when: z.enum(PICKUP_WHENS),
    collectAt: z.number().int().positive().nullable(),
    name: z.string().trim().min(1).max(60),
    phone: z.string().trim().min(9).max(20),
    remarks: z.string().trim().max(200),
  }),
};
const memberPickupInput = z.object({ ...pickupFields, couponId: z.string().uuid().nullable() });
const guestPickupInput = z.object({ ...pickupFields, guestToken: z.string().uuid() });

/** A member's pick-up order, saved waiting for payment. The coupon and points only count once it is paid. */
export const placePickupOrder = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberPickupInput.parse(d))
  .handler(({ data, context }): Promise<PlaceOrderResult> =>
    savePickupOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest's pick-up order, saved waiting for payment. Open to anyone. */
export const placeGuestPickupOrder = createServerFn({ method: "POST" })
  .inputValidator((d) => guestPickupInput.parse(d))
  .handler(({ data }): Promise<PlaceOrderResult> =>
    limited("order", data, () => savePickupOrder({ ...data, userId: null, couponId: null })),
  );

// A demo payment: `succeed` stands in for the answer a real payment provider would send.
const payFields = {
  orderId: z.string().uuid(),
  method: z.enum(PAYMENT_METHODS),
  succeed: z.boolean(),
};
const memberPayInput = z.object(payFields);
const guestPayInput = z.object({ ...payFields, guestToken: z.string().uuid() });

/** A member pays their own waiting pick-up order (simulated). */
export const payPickup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberPayInput.parse(d))
  .handler(({ data, context }): Promise<PayResult> =>
    payPickupOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest pays the waiting pick-up order placed from their browser (simulated). Needs the browser's private code. */
export const payGuestPickup = createServerFn({ method: "POST" })
  .inputValidator((d) => guestPayInput.parse(d))
  .handler(({ data }): Promise<PayResult> => payPickupOrder({ ...data, userId: null }));

const cancelFields = { orderId: z.string().uuid(), reason: z.enum(CANCEL_REASONS).nullable() };
const memberCancelInput = z.object(cancelFields);
const guestCancelInput = z.object({ ...cancelFields, guestToken: z.string().uuid() });

/** A member cancels their own pick-up order before preparing starts. */
export const cancelPickup = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberCancelInput.parse(d))
  .handler(({ data, context }): Promise<CancelResult> =>
    cancelPickupOrder({ ...data, userId: context.userId, guestToken: null }),
  );

/** A guest cancels the pick-up order placed from their browser. Needs the browser's private code. */
export const cancelGuestPickup = createServerFn({ method: "POST" })
  .inputValidator((d) => guestCancelInput.parse(d))
  .handler(({ data }): Promise<CancelResult> => cancelPickupOrder({ ...data, userId: null }));
