import type { AddressFields, DeliveryPlace, DeliveryPref } from "./delivery";
import type { Mode, PaidWith, When } from "./menu";
import type { Coupon, OrderLine } from "./pricing";

/**
 * Pick-up: awaiting_payment, then scheduled or confirmed, preparing, ready, done (shown as Completed);
 * cancelled at any point before preparing. Delivery: awaiting_payment, confirmed, preparing, ready
 * (for dispatch), rider_assigned, picked_up, on_the_way, arrived, done (shown as Delivered), or
 * delivery_failed. Dine-in starts at preparing.
 */
export const STATUSES = [
  "awaiting_payment",
  "scheduled",
  "confirmed",
  "preparing",
  "ready",
  "rider_assigned",
  "picked_up",
  "on_the_way",
  "arrived",
  "done",
  "cancelled",
  "delivery_failed",
] as const;
export type Status = (typeof STATUSES)[number];
/** The steps staff move an order to. */
export const STAFF_STATUSES = ["preparing", "ready", "done"] as const;
/** An order the kitchen still has work on, so its status is worth watching. */
export function inProgress(status: Status): boolean {
  return (
    status !== "done" &&
    status !== "cancelled" &&
    status !== "delivery_failed" &&
    status !== "awaiting_payment"
  );
}
/** The number an order is called by at the branch: "A03", "P052", "T012" from the counter, or "#0048". */
export function calledNo({
  mode,
  tableNo,
  pickupNo,
  orderNo,
}: Pick<Order, "mode" | "tableNo" | "pickupNo" | "orderNo">): string {
  const ofTheDay = orderNo.slice(orderNo.lastIndexOf("-") + 1);
  return (
    tableNo ??
    pickupNo ??
    (mode === "takeaway" ? `T${ofTheDay.replace(/^0(?=\d{3})/, "")}` : `#${ofTheDay}`)
  );
}
/** The number of something that was sold at the counter to take away; null for any other order. */
export const soldNo = ({ mode, orderNo }: Pick<Order, "mode" | "orderNo">): string | null =>
  mode === "takeaway" ? calledNo({ mode, orderNo, tableNo: null, pickupNo: null }) : null;
/** A pick-up or delivery order the customer may still cancel: nothing has been prepared yet. */
export function cancellable(
  order: Pick<Order, "mode" | "status" | "payment"> & Partial<Pick<Order, "delivery">>,
): boolean {
  // Orders paid outside the app (dine-in, older delivery orders) are not cancelled here.
  if (order.payment === "offline") return false;
  // It is made for the second time.
  if (order.delivery?.trouble) return false;
  if (order.mode === "pickup") {
    return (
      order.status === "awaiting_payment" ||
      order.status === "scheduled" ||
      order.status === "confirmed"
    );
  }
  return (
    order.mode === "delivery" &&
    (order.status === "awaiting_payment" || order.status === "confirmed")
  );
}
export const PAYMENT_STATUSES = ["offline", "pending", "paid", "refunded", "void"] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];
export type Order = {
  id: string;
  orderNo: string;
  placedAt: number;
  mode: Mode;
  when: When;
  tableNo: string | null;
  status: Status;
  lines: OrderLine[];
  subtotal: number;
  discount: number;
  total: number;
  pointsEarned: number;
  /** Dine-in points wait until the bill is paid at the counter. */
  pointsPending: boolean;
  /** The customer's dining session (personal bill) a dine-in order belongs to. */
  sessionId: string | null;
  /** Pick-up only: the branch, when it will be collected, and the number called at the counter. */
  branchId: string | null;
  collectAt: number | null;
  pickupNo: string | null;
  readyAt: number | null;
  customerName: string | null;
  customerPhone: string | null;
  remarks: string | null;
  /** "offline" for orders not paid through the app (dine-in, older orders). */
  payment: PaymentStatus;
  paymentMethod: PaidWith | null;
  /** Whole Ringgit, already part of `total`; 0 for anything that is not a delivery. */
  deliveryFee: number;
  /** Delivery only (null for older delivery orders placed before addresses existed). */
  delivery: OrderDelivery | null;
  /** The customer's rating once the order was collected or delivered. */
  review: { order: number; delivery: number; comment: string | null } | null;
  paidAt: number | null;
  completedAt: number | null;
  cancelledAt: number | null;
  refundedAt: number | null;
  /** How much of it was given back so far, in sen: part of an order can be. */
  refundedSen: number;
  /** Why it was cancelled: the customer's own choice, or "payment_expired" when the time to pay ran out. */
  cancelReason: CancelReason | "payment_expired" | null;
  /** Until when an unpaid pick-up or delivery order can still be paid; null for everything else. */
  payBy: number | null;
  /** The tier multiplier the points were worked out with when the order was placed. */
  pointsMultiplier: number;
  /** How much of the delivery fee a coupon covered. */
  feeDiscount: number;
  hasCoupon: boolean;
  /** The branch as it was named when the order was placed. */
  branchWas: { name: import("./i18n").Text; address: import("./i18n").Text } | null;
};

export const CANCEL_REASONS = ["changed_mind", "wrong_items", "long_wait", "by_mistake", "other"] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];

/** How it goes on with a delivery that its rider could not hand over. */
export const TROUBLES = [
  "unreached",
  "deciding",
  "coming_back",
  "hold",
  "hold_over",
  "retry",
  "remake",
  "refund",
  "closed",
] as const;
export type Trouble = {
  /** What was decided, or what its customer waits for until then. "hold": it is kept at the branch for them. */
  state: (typeof TROUBLES)[number];
  /** When it is back at the branch, and until when it is kept there. */
  backAt: number | null;
  until: number | null;
  /** That was done, so nobody waits for anything more. */
  over: boolean;
  /** Why it was closed without a refund. */
  reason: import("./i18n").Text | null;
};
/** Nobody is on the way to the door with it, and somebody has to do something about it first. */
export const isStuck = (
  trouble: Trouble | null | undefined,
): trouble is Trouble & { over: false } => trouble != null && !trouble.over;

export type OrderDelivery = {
  address: AddressFields;
  lat: number;
  lng: number;
  /** Straight-line distance from the branch. */
  km: number;
  pref: DeliveryPref;
  /** The estimate in minutes, shown before payment. */
  etaMinutes: { min: number; max: number };
  /** The arrival window, fixed when the order is paid. */
  etaFrom: number | null;
  etaTo: number | null;
  prepMinutes: number;
  travelMinutes: number;
  /** True when progress and the rider are simulated: there is no real rider. */
  simulated: boolean;
  rider: { name: string; plate: string } | null;
  /** When the current status began, on the server's clock. */
  stageAt: number;
  /** What became of it the last time that it did not reach its customer; null when that never happened. */
  trouble: Trouble | null;
};

/**
 * A customer's own bill for one visit at a table: only their rounds, paid at the counter.
 * It is not the whole table's bill; other customers at the table have their own.
 */
export type Bill = {
  id: string;
  /** The code in its table's QR link, which finds the bill again. People see `tableNo` instead. */
  table: string;
  paid: boolean;
  /** When this customer can no longer add rounds to it. The bill itself stays as it is. */
  accessExpiresAt: number;
  /** One coupon per dining session. */
  couponUsed: boolean;
};

export type Account = {
  membership: import("./membership").Membership;
  displayName: string | null;
  /** Saved from the member's last pick-up order, to fill in the next one. */
  phone: string | null;
  points: number;
  coupons: Coupon[];
  orders: Order[];
  /** Open bills the member can still add to. */
  bills: Bill[];
  /** Saved delivery addresses, the default first. */
  addresses: DeliveryPlace[];
  /** Works at the café, so their account leads to the staff pages too. */
  isStaff: boolean;
};

/** What a guest's browser gets back for its private code. */
export type GuestData = { orders: Order[]; bills: Bill[] };

/** An open table bill ordered from this browser before signing in, with its rounds, first round first. */
export type GuestBill = Bill & { tableNo: string; rounds: Order[] };

/** Whether that bill is in the member's account now, or why it can't be. Refused means unchanged. */
export type LinkBillResult =
  { ok: true } | { ok: false; error: "paid" | "paying" | "expired" | "not_found" | "failed" };

/** A guest asked too often from this phone, table or network; they may try again after this long. */
export type TooManyRequests = { ok: false; error: "too_many_requests"; minutes: number };

export type PlaceOrderResult =
  | { ok: true; order: Order; accessExpiresAt: number | null }
  | TooManyRequests
  | {
      ok: false;
      error:
        | "empty_order"
        | "invalid_cart"
        | "coupon_not_usable"
        | "session_coupon_used"
        | "table_not_available"
        | "bill_being_paid"
        | "branch_not_available"
        | "branch_closed"
        | "slot_not_available"
        | "item_unavailable"
        | "contact_required"
        | "address_required"
        | "out_of_range"
        | "below_minimum"
        | "failed";
    };

/** What the customer fills in for a pick-up order. `collectAt` is the chosen slot when scheduled. */
export type PickupDetails = {
  branchId: string;
  when: "asap" | "scheduled";
  collectAt: number | null;
  name: string;
  phone: string;
  remarks: string;
};

export type PayResult =
  | { ok: true; order: Order }
  | {
      ok: false;
      error:
        | "payment_failed"
        | "coupon_not_usable"
        | "slot_not_available"
        | "branch_closed"
        | "not_payable"
        | "expired"
        | "failed";
    };

/** What a check on simulated deliveries found: how many steps were taken, and the server's clock. */
export type SyncResult = { changed: number; now: number };

export type ReviewResult =
  { ok: true } | { ok: false; error: "already" | "not_allowed" | "failed" };

export type SaveAddressResult =
  | { ok: true; place: DeliveryPlace }
  | { ok: false; error: "contact_required" | "address_required" | "too_many_addresses" | "failed" };

/**
 * Whether an order is on the bill of its visit. One that was cancelled is not, unless it had been paid for:
 * then its money was given back.
 */
export const isBilled = ({ status, payment }: Pick<Order, "status" | "payment">): boolean =>
  status !== "cancelled" || payment === "refunded";

/** "refunding": staff are giving the money back already. */
export type CancelResult =
  { ok: true; order: Order } | { ok: false; error: "too_late" | "refunding" | "failed" };

export type TableCheck =
  | { ok: true; table: string; tableNo: string; branchId: string | null; minutes: number }
  | { ok: false };
