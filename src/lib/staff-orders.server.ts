import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { ORDER_COLUMNS, toOrder, type OrderRow } from "./orders.server";
import type { Actor, MoveResult, StaffOrder } from "./staff";
import { by } from "./staff-actor.server";

export const STAFF_ORDER_COLUMNS = `${ORDER_COLUMNS}, started_at, remade_at` as const;
export type StaffOrderRow = OrderRow & {
  user_id: string | null;
  started_at: string | null;
  remade_at: string | null;
};

/** A round at a table is "preparing" from the start, so its status alone does not say whether anybody is on it. */
export const isNew = ({
  mode,
  status,
  started_at,
}: Pick<StaffOrderRow, "mode" | "status" | "started_at">) =>
  status === "scheduled" ||
  status === "confirmed" ||
  (mode === "dinein" && status === "preparing" && started_at === null);

/**
 * Names what a staff page gets, so nothing else about an order can reach it by accident. `billPaid` is
 * null for an order that is not on a table's bill.
 */
export function toStaffOrder(
  row: StaffOrderRow,
  atDesk: boolean,
  billPaid: boolean | null,
): StaffOrder {
  const o = toOrder(row);
  // A demo delivery that got here by itself has only its status to go by.
  const started = row.started_at ?? (row.status === "preparing" ? row.status_changed_at : null);
  const remadeAt = row.remade_at ? Date.parse(row.remade_at) : null;
  return {
    id: o.id,
    orderNo: o.orderNo,
    placedAt: o.placedAt,
    mode: o.mode,
    when: o.when,
    tableNo: o.tableNo,
    branchId: o.branchId,
    status: o.status,
    isNew: isNew(row),
    since: remadeAt ?? o.paidAt ?? o.placedAt,
    remadeAt,
    startedAt: isNew(row) || !started ? null : new Date(started).getTime(),
    readyAt: o.readyAt,
    collectAt: o.collectAt,
    pickupNo: o.pickupNo,
    // With a delivery they are for the rider, about the address.
    remarks: atDesk || o.mode !== "delivery" ? o.remarks : null,
    lines: o.lines.map(({ unitPrice: _, ...line }) => line),
    desk: atDesk
      ? {
          total: o.total,
          payment: o.payment,
          refundedSen: o.refundedSen,
          billPaid,
          guest: row.user_id === null,
          customerName: o.customerName,
          customerPhone: o.customerPhone,
          address: o.delivery?.address ?? null,
          pref: o.delivery?.pref ?? null,
        }
      : null,
  };
}

/** What the database says when an order is further than the step it was asked for. */
const FURTHER = /status_backwards|order_closed/;

/** Moves an order along, when the database lets `actor` do that at the order's branch. */
export async function moveOrder(actor: Actor, id: string, status: string): Promise<MoveResult> {
  const { data, error } = await supabaseAdmin.rpc("staff_move_order", {
    ...by(actor),
    p_order_id: id,
    p_status: status,
  });
  if (!error) return data as MoveResult;
  if (FURTHER.test(error.message)) return "changed";
  console.error("staff_move_order failed", error.message);
  return "failed";
}
