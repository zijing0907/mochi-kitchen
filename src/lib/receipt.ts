import type { Receipt } from "./counter-pay";
import type { Text } from "./i18n";
import type { Mode, PaidWith } from "./menu";

// Receipts for the café's own printer and for a customer's email. What they say was kept when the money was taken
// or given back, so nothing that changes later changes them.

/** Which receipt: of a payment at the counter, of an order from the history, or of a refund. */
export type ReceiptOf = { paymentId: string } | { orderId: string } | { refundId: string };

/** Items that were given back. They say their own name, so the menu can change. */
export type RefundItem = {
  key: string;
  dishId: string;
  qty: number;
  /** For one of them, in Ringgit. */
  price: number;
  name: Text | null;
  options: Text[] | null;
};
/** What the receipt for a refund says. Amounts are in sen. */
export type RefundReceipt = {
  branch: Receipt["branch"];
  orderNo: string;
  mode: Mode;
  tableNo: string | null;
  refundedAt: number;
  cashier: string;
  approvedBy: string;
  method: PaidWith;
  full: boolean;
  items: RefundItem[];
  gross: number;
  /** The items' share of the coupon that was used. */
  coupon: number;
  used: Receipt["bills"][number]["orders"][number]["coupon"];
  fee: number;
  rounding: number;
  amount: number;
  points: number;
  couponBack: boolean;
};

export type ReceiptInfo = {
  paper: { kind: "paid"; paid: Receipt } | { kind: "refund"; refund: RefundReceipt };
  /** The members it is for, each with what they got. */
  members: {
    name: string | null;
    avatar: string;
    tier: Text;
    points: Receipt["bills"][number]["points"];
  }[];
  /** Where it goes unless somebody says otherwise: the member's own address, with most of it hidden. */
  email: string | null;
  /** Whether it was printed or sent before: from then on, every copy says that it is one. */
  copied: Record<ReceiptWay, boolean>;
};

export const RECEIPT_WAYS = ["print", "email"] as const;
export type ReceiptWay = (typeof RECEIPT_WAYS)[number];
/** What became of a copy, and what is marked on it. */
export type ReceiptCopy = {
  worked: boolean;
  reprint: boolean;
  at: number;
  /** With most of it hidden. */
  sentTo: string | null;
};
