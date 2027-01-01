import type { Json } from "@/integrations/supabase/types";
import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { BILLED_COLUMNS, toBilledOrder } from "./counter-pay.server";
import { loaded, MEMBER_COLUMNS, said, toFace } from "./counter.server";
import { paymentOf } from "./payment-of.server";
import { pinCode } from "./pins.server";
import type {
  ApproveResult,
  AskResult,
  Refund,
  Refundable,
  RefundAction,
  RefundItems,
  RefundOrder,
  RefundReason,
} from "./refund";
import type { Actor } from "./staff";
import { by, may } from "./staff-actor.server";

// Refunds. The database decides all of it: what they come to, who may approve them, and when they are complete.

const ORDER =
  `${BILLED_COLUMNS}, user_id, branch_id, table_no, payment_status, paid_at, points_status, points_multiplier, delivery_fee, dining_session_id, dining_sessions(paid_at, cafe_tables(branch_id)), order_refunds(id, asked_at)` as const;

/** An order with what can be given back of it. Null when it is not for this person to do that. */
export async function readRefundOrder(actor: Actor, orderId: string): Promise<RefundOrder | null> {
  const [row] = loaded(
    "Reading an order",
    await supabaseAdmin.from("orders").select(ORDER).eq("id", orderId),
  );
  const branchId = row?.branch_id ?? row?.dining_sessions?.cafe_tables?.branch_id ?? null;
  if (!row || !branchId || !(await may(actor, branchId, "payments"))) return null;
  const { user_id: owner, points_status: points } = row;
  const [base, payment, members, refunds] = await Promise.all([
    supabaseAdmin.rpc("refund_base", { p_order_id: orderId }),
    paymentOf(row),
    owner
      ? supabaseAdmin.from("profiles").select(MEMBER_COLUMNS).eq("id", owner).is("erased_at", null)
      : { data: [], error: null },
    Promise.all(
      row.order_refunds
        .sort((a, b) => Date.parse(b.asked_at) - Date.parse(a.asked_at))
        .map(({ id }) => doRefund(actor, id, "look")),
    ),
  ]);
  if (base.error) throw new Error("Could not read what was paid");
  const [member] = loaded("Reading the member", members);
  const { placedAt, ...order } = toBilledOrder(row);
  const face = member && toFace(member);
  return {
    ...order,
    branchId,
    tableNo: row.table_no,
    deliveryFee: row.delivery_fee,
    paidAt: Date.parse(row.dining_sessions?.paid_at ?? row.paid_at ?? "") || placedAt,
    cashier: payment?.cashier_name ?? null,
    member:
      member && face
        ? {
            name: face.name,
            avatar: face.avatar,
            tier: face.tier.name,
            points: member.points,
            multiplier: Number(row.points_multiplier ?? 1),
            earned: points === "awarded" || points === "pending" ? points : "none",
          }
        : null,
    base: base.data as unknown as Refundable | null,
    isRefunded: row.payment_status === "refunded",
    refunds: refunds.filter((refund) => refund !== null),
  };
}

export type AskRequest = {
  requestId: string;
  orderId: string;
  /** Without it, everything that is left. */
  items: RefundItems | null;
  reason: RefundReason;
  otherOrderNo: string;
  note: string;
  /** What the page showed, in sen. */
  expected: number;
};
export async function askRefund(
  actor: Actor,
  branchId: string,
  { requestId, orderId, items, reason, otherOrderNo, note, expected }: AskRequest,
): Promise<AskResult> {
  return said<AskResult>(
    "ask_refund",
    await supabaseAdmin.rpc("ask_refund", {
      ...by(actor),
      p_branch_id: branchId,
      p_request_id: requestId,
      p_order_id: orderId,
      p_items: items as Json,
      p_reason: reason,
      p_other_order_no: otherOrderNo,
      p_note: note,
      p_expected_sen: expected,
    }),
  );
}

/** A manager's PIN for this refund. Whoever works at the counter stays signed in there. */
export async function approveRefund(
  actor: Actor,
  { id, amount, pin }: { id: string; amount: number; pin: string },
): Promise<ApproveResult> {
  return said<ApproveResult>(
    "approve_refund",
    await supabaseAdmin.rpc("approve_refund", {
      ...by(actor),
      p_refund_id: id,
      p_amount_sen: amount,
      p_pin: pinCode(pin),
    }),
  );
}

/** How a refund is doing, after whatever was done with it. Null when this person may not know. */
export async function doRefund(
  actor: Actor,
  id: string,
  action: RefundAction,
): Promise<Refund | null> {
  const { data, error } = await supabaseAdmin.rpc("order_refund", {
    ...by(actor),
    p_refund_id: id,
    p_do: action,
  });
  if (!error) return data as unknown as Refund | null;
  console.error("order_refund failed", error.message);
  throw new Error("Could not look at the refund");
}
