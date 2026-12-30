import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { ORDER_COLUMNS, toOrder, type OrderRow } from "./orders.server";
import { roleAt, roleCan, type MoveResult, type StaffMe, type StaffOrder } from "./staff";

export const STAFF_ORDER_COLUMNS = `${ORDER_COLUMNS}, started_at` as const;
export type StaffOrderRow = OrderRow & { user_id: string | null; started_at: string | null };

/** A round at a table is "preparing" from the start, so its status alone does not say whether anybody is on it. */
export const isNew = ({
  mode,
  status,
  started_at,
}: Pick<StaffOrderRow, "mode" | "status" | "started_at">) =>
  status === "scheduled" ||
  status === "confirmed" ||
  (mode === "dinein" && status === "preparing" && started_at === null);

/** Names what a staff page gets, so nothing else about an order can reach it by accident. */
export function toStaffOrder(row: StaffOrderRow, atDesk: boolean): StaffOrder {
  const o = toOrder(row);
  // A demo delivery that got here by itself has only its status to go by.
  const started = row.started_at ?? (row.status === "preparing" ? row.status_changed_at : null);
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
    since: o.paidAt ?? o.placedAt,
    startedAt: isNew(row) || !started ? null : new Date(started).getTime(),
    readyAt: o.readyAt,
    prepMinutes: row.prep_minutes,
    collectAt: o.collectAt,
    pickupNo: o.pickupNo,
    // With a delivery they are for the rider, about the address.
    remarks: atDesk || o.mode !== "delivery" ? o.remarks : null,
    lines: o.lines.map(({ unitPrice: _, ...line }) => line),
    guest: row.user_id === null,
    desk: atDesk
      ? {
          total: o.total,
          payment: o.payment,
          customerName: o.customerName,
          customerPhone: o.customerPhone,
          address: o.delivery?.address ?? null,
          pref: o.delivery?.pref ?? null,
        }
      : null,
  };
}

/** A branch's newest orders, or (null) those of the whole café. The answer is null for anyone who may not see them. */
export async function readStaffOrders(
  actor: string,
  me: StaffMe | null,
  branchId: string | null,
): Promise<StaffOrder[] | null> {
  const role = me && roleAt(me, branchId);
  const atDesk = roleCan(role, "orders");
  if (!atDesk && !roleCan(role, "kitchen")) return null;
  const { data, error } = await supabaseAdmin
    .rpc("staff_orders", { p_actor: actor, ...(branchId && { p_branch_id: branchId }) })
    .select(STAFF_ORDER_COLUMNS);
  if (error) {
    console.error("staff_orders failed", error);
    throw new Error("Could not load orders");
  }
  return data.map((row) => toStaffOrder(row, atDesk));
}

/** What the database says when an order is further than the step it was asked for. */
const FURTHER = /status_backwards|order_closed/;

/** Moves an order along, when the database lets `actor` do that at the order's branch. */
export async function moveOrder(actor: string, id: string, status: string): Promise<MoveResult> {
  const { data, error } = await supabaseAdmin.rpc("staff_move_order", {
    p_actor: actor,
    p_order_id: id,
    p_status: status,
  });
  if (!error) return data as MoveResult;
  if (FURTHER.test(error.message)) return "changed";
  console.error("staff_move_order failed", error.message);
  return "failed";
}
