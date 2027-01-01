import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { maskEmail } from "./counter";
import type { Receipt } from "./counter-pay";
import { BILLED_COLUMNS, toBilledOrder } from "./counter-pay.server";
import { loaded, MEMBER_COLUMNS, toFace } from "./counter.server";
import { PAID_WITH } from "./menu";
import { branchSchema } from "./orders.server";
import { paymentOf } from "./payment-of.server";
import type { ReceiptCopy, ReceiptInfo, ReceiptOf, ReceiptWay, RefundReceipt } from "./receipt";
import type { Actor } from "./staff";
import { by, may } from "./staff-actor.server";

// Receipts. Reading or handing one out never touches the payment. The printer and the email are pretend ones: the
// demo says when they fail, nothing is sent to anybody, and only the hidden form of an address is kept.

/** A receipt, and what its copies are noted for. */
type Found = {
  branchId: string | null;
  of: { p_payment_id: string } | { p_order_id: string } | { p_refund_id: string };
  paper: ReceiptInfo["paper"];
};

async function ofPayment(id: string): Promise<Found | null> {
  const [row] = loaded(
    "Reading a receipt",
    await supabaseAdmin
      .from("counter_payments")
      .select("branch_id, receipt")
      .eq("id", id)
      .eq("state", "paid"),
  );
  return row
    ? {
        branchId: row.branch_id,
        of: { p_payment_id: id },
        paper: { kind: "paid", paid: row.receipt as unknown as Receipt },
      }
    : null;
}

async function ofRefund(id: string): Promise<Found | null> {
  const [row] = loaded(
    "Reading a refund's receipt",
    await supabaseAdmin
      .from("order_refunds")
      .select("branch_id, receipt")
      .eq("id", id)
      .eq("state", "completed"),
  );
  return row
    ? {
        branchId: row.branch_id,
        of: { p_refund_id: id },
        paper: { kind: "refund", refund: row.receipt as unknown as RefundReceipt },
      }
    : null;
}

const PAID_ORDER =
  `${BILLED_COLUMNS}, branch_id, table_no, payment_status, payment_method, paid_at, points_earned, points_status, branch_snapshot, dining_session_id, dining_sessions(payment_status, paid_at, cafe_tables(branch_id))` as const;

/** What was paid for at the counter has a receipt of its own. What was paid for online kept what one says. */
async function ofOrder(id: string): Promise<Found | null> {
  const [row] = loaded(
    "Reading an order",
    await supabaseAdmin.from("orders").select(PAID_ORDER).eq("id", id),
  );
  if (!row) return null;
  const visit = row.dining_sessions;
  const payment = await paymentOf(row);
  if (payment) {
    const found = await ofPayment(payment.id);
    // A round that was cancelled before the bill was paid is not on it.
    const isOnIt =
      found?.paper.kind === "paid" &&
      found.paper.paid.bills.some(({ orders }) => orders.some((order) => order.id === id));
    return isOnIt ? found : null;
  }
  const isPaid = visit
    ? visit.payment_status === "paid" && row.status !== "cancelled"
    : row.payment_status === "paid" || row.payment_status === "refunded";
  if (!isPaid) return null;

  const branchId = row.branch_id ?? visit?.cafe_tables?.branch_id ?? null;
  const rounds = row.dining_session_id
    ? loaded(
        "Reading the bill",
        await supabaseAdmin
          .from("orders")
          .select(PAID_ORDER)
          .eq("dining_session_id", row.dining_session_id)
          .neq("status", "cancelled")
          .order("created_at")
          .order("id"),
      )
    : [row];
  const was = branchSchema.safeParse(row.branch_snapshot);
  const [now] = was.success
    ? [was.data]
    : loaded(
        "Reading the branch",
        await supabaseAdmin
          .from("branches")
          .select("name_en, name_zh, address_en, address_zh")
          .eq("id", branchId ?? ""),
      );
  if (!now) return null;
  const awarded = rounds.filter(({ points_status }) => points_status === "awarded");
  const paidAt = visit?.paid_at ?? row.paid_at ?? row.created_at;
  const total = rounds.reduce((sum, order) => sum + order.total, 0);
  return {
    branchId,
    of: { p_order_id: id },
    paper: {
      kind: "paid",
      paid: {
        branch: {
          name: { en: now.name_en, zh: now.name_zh },
          address: { en: now.address_en, zh: now.address_zh },
        },
        cashier: null,
        paidAt: Date.parse(paidAt),
        method: PAID_WITH.find((known) => known === row.payment_method) ?? null,
        amount: total * 100,
        received: null,
        change: null,
        bills: [
          {
            tableNo: row.table_no,
            points: awarded.length
              ? {
                  earned: awarded.reduce((sum, order) => sum + order.points_earned, 0),
                  balance: null,
                }
              : null,
            orders: rounds.map(toBilledOrder),
          },
        ],
      },
    },
  };
}

/** Null when there is none, or it is not for this person to see. */
async function find(actor: Actor, what: ReceiptOf): Promise<Found | null> {
  const found = await ("paymentId" in what
    ? ofPayment(what.paymentId)
    : "refundId" in what
      ? ofRefund(what.refundId)
      : ofOrder(what.orderId));
  return found && (await may(actor, found.branchId, "payments")) ? found : null;
}

/** Whose orders are on it, in the order of its bills. */
async function readOwners({ paper, of }: Found) {
  let firsts: { id: string; points: Receipt["bills"][number]["points"] }[];
  if (paper.kind === "paid") {
    firsts = paper.paid.bills.flatMap(({ orders, points }) =>
      orders[0] ? [{ id: orders[0].id, points }] : [],
    );
  } else {
    const [refund] = loaded(
      "Reading a refund",
      await supabaseAdmin
        .from("order_refunds")
        .select("order_id")
        .eq("id", "p_refund_id" in of ? of.p_refund_id : ""),
    );
    firsts = refund ? [{ id: refund.order_id, points: null }] : [];
  }
  const orders = loaded(
    "Reading whose orders they are",
    await supabaseAdmin
      .from("orders")
      .select("id, user_id")
      .in(
        "id",
        firsts.map(({ id }) => id),
      ),
  );
  const ids = orders.flatMap(({ user_id }) => user_id ?? []);
  const members = ids.length
    ? loaded(
        "Reading the members",
        await supabaseAdmin
          .from("profiles")
          .select(MEMBER_COLUMNS)
          .in("id", ids)
          .is("erased_at", null),
      )
    : [];
  return firsts.map(({ id, points }) => {
    const owner = orders.find((order) => order.id === id)?.user_id;
    return { member: members.find((one) => one.id === owner) ?? null, points };
  });
}

/** The address that goes with a receipt: only when it is all about one member. */
async function readEmail(owners: Awaited<ReturnType<typeof readOwners>>): Promise<string | null> {
  const [only] = owners;
  if (owners.length !== 1 || !only?.member) return null;
  const { data, error } = await supabaseAdmin.auth.admin.getUserById(only.member.id);
  if (error) console.error("Reading a member's email failed", error.message);
  return data.user?.email ?? null;
}

export async function readReceipt(actor: Actor, what: ReceiptOf): Promise<ReceiptInfo | null> {
  const found = await find(actor, what);
  if (!found) return null;
  const { of } = found;
  const copies = supabaseAdmin.from("receipt_copies").select("way").eq("worked", true);
  const [owners, copied] = await Promise.all([
    readOwners(found),
    "p_payment_id" in of
      ? copies.eq("payment_id", of.p_payment_id)
      : "p_order_id" in of
        ? copies.eq("order_id", of.p_order_id)
        : copies.eq("refund_id", of.p_refund_id),
  ]);
  const email = await readEmail(owners);
  const ways = loaded("Reading earlier copies", copied).map(({ way }) => way);
  return {
    paper: found.paper,
    members: owners.flatMap(({ member, points }) => {
      if (!member) return [];
      const { name, avatar, tier } = toFace(member);
      return [{ name, avatar, tier: tier.name, points }];
    }),
    email: email && maskEmail(email),
    copied: { print: ways.includes("print"), email: ways.includes("email") },
  };
}

export type CopyRequest = {
  requestId: string;
  way: ReceiptWay;
  /** An address that was typed for this one receipt. Without it, it goes to the member's own. */
  to: string | null;
  /** From the order history, so it cannot be the first one. */
  later: boolean;
  /** The demo's printer has no paper, or its email cannot be sent. */
  fails: boolean;
};
/** Prints or sends a copy, or says what became of it when this request was here before. */
export async function copyReceipt(
  actor: Actor,
  what: ReceiptOf,
  { requestId, way, to, later, fails }: CopyRequest,
): Promise<ReceiptCopy | null> {
  const found = await find(actor, what);
  if (!found) return null;
  const address = way === "print" ? null : (to ?? (await readEmail(await readOwners(found))));
  if (way === "email" && !address) return null;
  const sentTo = address && maskEmail(address);
  const nobody = { p_payment_id: null, p_order_id: null, p_refund_id: null };
  const { data, error } = await supabaseAdmin.rpc("note_receipt_copy", {
    ...by(actor),
    ...(nobody as unknown as { p_payment_id: string; p_order_id: string; p_refund_id: string }),
    ...found.of,
    p_request_id: requestId,
    p_way: way,
    p_worked: !fails,
    p_sent_to: sentTo as string,
    p_later: later || "orderId" in what,
  });
  if (error) {
    console.error("note_receipt_copy failed", error.message);
    throw new Error("Could not hand out the receipt");
  }
  const copy = data as unknown as Omit<ReceiptCopy, "sentTo"> | null;
  return copy && { ...copy, sentTo };
}
