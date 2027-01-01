import { z } from "zod";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { CounterMethod } from "./counter";
import {
  sitting,
  type BilledOrder,
  type CounterBill,
  type CounterPayment,
  type OpenBills,
  type PaymentAction,
  type StartResult,
} from "./counter-pay";
import { loaded, NONE, said, settleLeftOvers, type SentOrder } from "./counter.server";
import { pricedRewardLines } from "./membership.server";
import { allDishes, toMode } from "./menu";
import { lineSchema } from "./orders.server";
import { priceCart } from "./pricing";
import type { Actor } from "./staff";
import { by, may } from "./staff-actor.server";

// Bills and payments at the counter. The database decides everything that is about money: whether a payment may
// start, whether it succeeded, and what follows from that.

/** What bills and receipts need to know about an order. */
export const BILLED_COLUMNS =
  "id, order_no, mode, created_at, status, lines, subtotal, discount, total, coupons(title_en, title_zh, amount_off, source)" as const;
type BilledRow = {
  id: string;
  order_no: string;
  mode: string;
  created_at: string;
  lines: unknown;
  subtotal: number;
  discount: number;
  total: number;
  coupons: {
    title_en: string | null;
    title_zh: string | null;
    amount_off: number;
    source: string;
  } | null;
};
export function toBilledOrder(row: BilledRow): BilledOrder {
  const { coupons: coupon } = row;
  return {
    id: row.id,
    orderNo: row.order_no,
    mode: toMode(row.mode),
    placedAt: Date.parse(row.created_at),
    lines: z.array(lineSchema).safeParse(row.lines).data ?? [],
    subtotal: row.subtotal,
    discount: row.discount,
    total: row.total,
    coupon: coupon && {
      title:
        coupon.title_en && coupon.title_zh ? { en: coupon.title_en, zh: coupon.title_zh } : null,
      amountOff: coupon.amount_off,
      source: coupon.source,
    },
  };
}

const BILL = `id, user_id, coupon_id, paid_at, cafe_tables!inner(id, table_no, branch_id),
  paying:counter_payments!dining_sessions_paying_id_fkey(id, cashier_id, cashier_name),
  counter_payment_bills(counter_payments!inner(id, cashier_id, cashier_name, state)),
  orders(${BILLED_COLUMNS})` as const;
/** Nobody sits longer than that with somebody whose bill is still open. */
const SAME_VISIT_MS = 12 * 60 * 60_000;

/** The tables of a branch that have a bill to be paid. Null for whoever does not take payments there. */
export async function readOpenBills(actor: Actor, branchId: string): Promise<OpenBills | null> {
  if (!(await may(actor, branchId, "payments"))) return null;
  await settleLeftOvers(branchId);
  const read = () =>
    supabaseAdmin
      .from("dining_sessions")
      .select(BILL)
      .eq("cafe_tables.branch_id", branchId)
      .is("merged_into", null)
      .neq("orders.status", "cancelled")
      .eq("counter_payment_bills.counter_payments.state", "paid");
  const open = loaded("Reading open bills", await read().eq("payment_status", "unpaid")).filter(
    ({ orders }) => orders.length > 0,
  );
  const tables = [...new Map(open.map(({ cafe_tables: table }) => [table.id, table.table_no]))].map(
    ([id, tableNo]) => ({ id, tableNo }),
  );
  if (tables.length === 0) return { at: Date.now(), tables: [] };
  const paid = loaded(
    "Reading paid bills",
    await read()
      .eq("payment_status", "paid")
      .in(
        "table_id",
        tables.map(({ id }) => id),
      )
      .gt("paid_at", new Date(Date.now() - SAME_VISIT_MS).toISOString()),
  ).filter(({ orders }) => orders.length > 0);

  const owners = [...open, ...paid].flatMap(({ user_id }) => user_id ?? []);
  const members = owners.length
    ? loaded(
        "Reading members",
        await supabaseAdmin.from("profiles").select("id, display_name").in("id", owners),
      )
    : [];
  const me = typeof actor === "string" ? actor : actor.userId;
  const toBill = (row: (typeof open)[number]): Omit<CounterBill, "no"> => {
    const orders = row.orders
      .map(toBilledOrder)
      .sort((a, b) => a.placedAt - b.placedAt || a.id.localeCompare(b.id));
    const sum = (of: "subtotal" | "discount" | "total") =>
      orders.reduce((all, order) => all + order[of], 0);
    const payment = row.paying ?? row.counter_payment_bills[0]?.counter_payments;
    return {
      id: row.id,
      member: row.user_id
        ? {
            id: row.user_id,
            name: members.find(({ id }) => id === row.user_id)?.display_name ?? null,
          }
        : null,
      hasCoupon: row.coupon_id !== null,
      orders,
      subtotal: sum("subtotal"),
      discount: sum("discount"),
      total: sum("total"),
      since: orders[0]!.placedAt,
      paidAt: row.paid_at === null ? null : Date.parse(row.paid_at),
      payment: payment
        ? { id: payment.id, cashier: payment.cashier_name, mine: payment.cashier_id === me }
        : null,
    };
  };
  return {
    at: Date.now(),
    tables: tables
      .map(({ id, tableNo }) => ({
        id,
        tableNo,
        bills: sitting(
          [...open, ...paid].filter(({ cafe_tables }) => cafe_tables.id === id).map(toBill),
        ).map((bill, at) => ({ ...bill, no: at + 1 })),
      }))
      .sort((a, b) => a.tableNo.localeCompare(b.tableNo, "en", { numeric: true })),
  };
}

export type PayRequest = {
  requestId: string;
  method: CounterMethod;
  /** What the page showed, in sen. */
  expected: number;
  /** The cash that was given. */
  received: number | null;
  /** Bills, or the open takeaway order. */
  what: { bills: string[] } | { order: SentOrder };
};
/** Starts a payment, or gives back the one that this request started before. Cash is taken at once. */
export async function startPayment(
  actor: Actor,
  branchId: string,
  { requestId, method, expected, received, what }: PayRequest,
): Promise<StartResult> {
  const order = "order" in what ? what.order : null;
  const priced = order && priceCart(order.lines, allDishes);
  if (order && !priced?.lines.length) return { result: "invalid" };
  return said<StartResult>(
    "start_counter_payment",
    await supabaseAdmin.rpc("start_counter_payment", {
      ...by(actor),
      p_branch_id: branchId,
      p_request_id: requestId,
      p_method: method,
      p_expected_sen: expected,
      p_received_sen: received ?? (null as unknown as number),
      p_bills: "bills" in what ? what.bills : (null as unknown as string[]),
      p_cart:
        order && priced
          ? {
              id: order.id,
              lines: pricedRewardLines(priced.lines),
              subtotal: priced.subtotal,
              memberId: order.memberId,
              couponId: order.couponId,
              note: order.note,
              name: order.name,
            }
          : NONE,
    }),
  );
}

/** How a payment is doing, after whatever was done with it. Null when this person may not know, or there is none. */
export async function lookAtPayment(
  actor: Actor,
  id: string,
  action: PaymentAction,
): Promise<CounterPayment | null> {
  const { data, error } = await supabaseAdmin.rpc("counter_payment", {
    ...by(actor),
    p_payment_id: id,
    p_do: action,
  });
  if (!error) return data as unknown as CounterPayment | null;
  console.error("counter_payment failed", error.message);
  throw new Error("Could not look at the payment");
}
