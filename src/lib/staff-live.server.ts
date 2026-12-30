import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { billTotals } from "./dining";
import { toOrder } from "./orders.server";
import {
  isOpen,
  OPEN_STATUSES,
  PAST_STATUSES,
  type CustomerBill,
  type OpenOrder,
  type OpenOrders,
  type OrderDetails,
  type PastOrders,
  type Permission,
  type StaffTable,
  type Wanted,
} from "./staff";
import {
  isNew,
  STAFF_ORDER_COLUMNS,
  toStaffOrder,
  type StaffOrderRow,
} from "./staff-orders.server";

// What the overview and the orders page show. Every read first asks the database what this person may do
// at that branch right now, and then takes only what belongs to it. (null) is the whole café, which only
// admins have.

async function may(
  actor: string,
  branchId: string | null,
  permission: Permission,
): Promise<boolean> {
  const { data, error } = await supabaseAdmin.rpc("staff_can", {
    p_user_id: actor,
    p_permission: permission,
    ...(branchId && { p_branch_id: branchId }),
  });
  if (error) {
    console.error("staff_can failed", error);
    throw new Error("Could not check your role");
  }
  return data;
}

/** null for whoever has nothing to do with the orders there. */
async function atOrders(actor: string, branchId: string | null): Promise<{ desk: boolean } | null> {
  const [desk, kitchen] = await Promise.all([
    may(actor, branchId, "orders"),
    may(actor, branchId, "kitchen"),
  ]);
  return desk || kitchen ? { desk } : null;
}

const VISIT = "table_id, payment_status, orders(id, created_at)";
const ANYWHERE =
  `${STAFF_ORDER_COLUMNS}, dining_sessions(${VISIT}, cafe_tables(branch_id))` as const;
const AT_ITS_TABLES =
  `${STAFF_ORDER_COLUMNS}, dining_sessions!inner(${VISIT}, cafe_tables!inner(branch_id))` as const;

type Round = { id: string; created_at: string };
type Row = StaffOrderRow & {
  dining_sessions: {
    table_id: string;
    payment_status: string;
    orders: Round[];
    cafe_tables: { branch_id: string | null } | null;
  } | null;
};
const byTime = (a: Round, b: Round) =>
  Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id);

/** An order with a table has no branch of its own: it is where the table is. The same as `public.branch_of`. */
const branchOf = (row: Row) => row.branch_id ?? row.dining_sessions?.cafe_tables?.branch_id ?? null;

function toOpenOrder(row: Row, atDesk: boolean): OpenOrder {
  const visit = row.dining_sessions;
  return {
    ...toStaffOrder(row, atDesk, visit && visit.payment_status === "paid"),
    branchId: branchOf(row),
    tableId: visit?.table_id ?? null,
    round: visit ? visit.orders.sort(byTime).findIndex(({ id }) => id === row.id) + 1 : null,
  };
}

/** Everything that matches: the database hands out no more than a page of it at a time. */
async function all<T>(
  page: (from: number) => PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>,
): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const { data, count, error } = await page(rows.length);
    if (error || !data) {
      console.error("Reading the open orders failed", error);
      throw new Error("Could not load orders");
    }
    rows.push(...data);
    if (data.length === 0 || rows.length >= (count ?? 0)) return rows;
  }
}
const PAGE = 1000;

/** Every order the branch still has something to do for, newest first, however many there are. */
export async function readOpenOrders(
  actor: string,
  branchId: string | null,
): Promise<OpenOrders | null> {
  const role = await atOrders(actor, branchId);
  if (!role) return null;
  const open = (columns: typeof ANYWHERE | typeof AT_ITS_TABLES, from: number) =>
    supabaseAdmin
      .from("orders")
      .select(columns as typeof ANYWHERE, { count: "exact" })
      .in("status", OPEN_STATUSES)
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
  const rows = branchId
    ? await Promise.all([
        all<Row>((from) => open(ANYWHERE, from).eq("branch_id", branchId)),
        all<Row>((from) =>
          open(AT_ITS_TABLES, from)
            .is("branch_id", null)
            .eq("dining_sessions.cafe_tables.branch_id", branchId),
        ),
      ])
    : [await all<Row>((from) => open(ANYWHERE, from))];
  const orders = rows.flat().map((row) => toOpenOrder(row, role.desk));
  return { at: Date.now(), orders: orders.sort((a, b) => b.placedAt - a.placedAt) };
}

/** The same as `goesBy`: the order's own number, its pickup number or its table. */
const byNumber = (number: string) =>
  [
    `order_no.like.${number}*`,
    `order_no.like.*-*${number}*`,
    `pickup_no.like.*${number}*`,
    `table_no.like.*${number}*`,
  ].join();

/**
 * What the branch has nothing left to do for, for the desk: the kitchen is done with those. What changed
 * last comes first, unless the oldest are wanted first.
 */
export async function readPastOrders(
  actor: string,
  branchId: string | null,
  { show, number, oldestFirst, limit }: Wanted,
): Promise<PastOrders | null> {
  if (!(await may(actor, branchId, "orders"))) return null;
  // Nothing goes by a number that cannot be one.
  if (number === "") return { orders: [], more: false };
  const past = (columns: typeof ANYWHERE | typeof AT_ITS_TABLES) => {
    let orders = supabaseAdmin
      .from("orders")
      .select(columns as typeof ANYWHERE)
      .in("status", PAST_STATUSES);
    if (show) orders = orders.eq("mode", show);
    if (number) orders = orders.or(byNumber(number));
    return orders
      .order("status_changed_at", { ascending: oldestFirst })
      .order("id")
      .limit(limit + 1);
  };
  const answers = await Promise.all(
    branchId
      ? [
          past(ANYWHERE).eq("branch_id", branchId),
          past(AT_ITS_TABLES)
            .is("branch_id", null)
            .eq("dining_sessions.cafe_tables.branch_id", branchId),
        ]
      : [past(ANYWHERE)],
  );
  const rows = answers.flatMap(({ data, error }): Row[] => {
    if (!error) return data;
    console.error("Reading the order history failed", error);
    throw new Error("Could not load orders");
  });
  const orders = rows.map((row) => ({
    ...toOpenOrder(row, true),
    changedAt: Date.parse(row.status_changed_at),
  }));
  const way = oldestFirst ? 1 : -1;
  orders.sort((a, b) => way * (a.changedAt - b.changedAt) || a.id.localeCompare(b.id));
  return { orders: orders.slice(0, limit), more: orders.length > limit };
}

/** One order, if it is at that branch. */
async function readRow(branchId: string | null, orderId: string): Promise<Row | null> {
  const { data, error } = await supabaseAdmin
    .from("orders")
    .select(ANYWHERE)
    .eq("id", orderId)
    .neq("status", "awaiting_payment")
    .maybeSingle();
  if (error) {
    console.error("Reading an order failed", error);
    throw new Error("Could not load the order");
  }
  return data && (branchId === null || branchOf(data) === branchId) ? data : null;
}

/** A customer's own visit with every round of it. The rounds of others at that table are never in it. */
async function readVisit(id: string) {
  const { data, error } = await supabaseAdmin
    .from("dining_sessions")
    .select(`id, user_id, payment_status, orders(${STAFF_ORDER_COLUMNS})`)
    .eq("id", id)
    .single();
  if (error) {
    console.error("Reading a bill failed", error);
    throw new Error("Could not load the bill");
  }
  return data;
}

/** One order with everything its details show. The kitchen gets it while there is something to prepare. */
export async function readOrder(
  actor: string,
  branchId: string | null,
  orderId: string,
): Promise<OrderDetails | null> {
  const role = await atOrders(actor, branchId);
  const row = role && (await readRow(branchId, orderId));
  if (!row || (!role.desk && !isOpen(row))) return null;
  const order = toOrder(row);
  return {
    ...toOpenOrder(row, role.desk),
    completedAt: order.completedAt,
    cancelledAt: order.cancelledAt,
    rider: role.desk ? (order.delivery?.rider ?? null) : null,
    money: role.desk
      ? {
          prices: Object.fromEntries(order.lines.map(({ key, unitPrice }) => [key, unitPrice])),
          subtotal: order.subtotal,
          discount: order.discount,
          deliveryFee: order.deliveryFee,
          total: order.total,
          method: order.paymentMethod,
        }
      : null,
  };
}

/** The whole bill of whoever ordered that round, with what it comes to right now. */
export async function readBillOf(
  actor: string,
  branchId: string | null,
  orderId: string,
): Promise<CustomerBill | null> {
  if (!(await may(actor, branchId, "payments"))) return null;
  const row = await readRow(branchId, orderId);
  if (!row?.dining_session_id) return null;
  const visit = await readVisit(row.dining_session_id);
  const rounds = visit.orders
    .sort(byTime)
    .map((round) => ({ ...toOrder(round), isNew: isNew(round) }));
  const { subtotal, discount, total } = billTotals(
    rounds.filter(({ status }) => status !== "cancelled"),
  );
  return {
    id: visit.id,
    tableNo: row.table_no ?? "",
    paid: visit.payment_status === "paid",
    guest: visit.user_id === null,
    rounds: rounds.map((round) => ({
      id: round.id,
      orderNo: round.orderNo,
      placedAt: round.placedAt,
      mode: round.mode,
      status: round.status,
      isNew: round.isNew,
      lines: round.lines,
      total: round.total,
    })),
    subtotal,
    discount,
    total,
  };
}

/**
 * The tables, each with the bills that are still to be paid there. A bill stays until it is paid: the
 * time to order more running out changes nothing about that.
 */
export async function readTables(
  actor: string,
  branchId: string | null,
): Promise<StaffTable[] | null> {
  if (!(await may(actor, branchId, "tables"))) return null;
  const tables = supabaseAdmin
    .from("cafe_tables")
    .select(
      "id, table_no, branch_id, active, dining_sessions(id, user_id, orders(id, status, created_at))",
    )
    .eq("dining_sessions.payment_status", "unpaid")
    .is("dining_sessions.merged_into", null);
  const { data, error } = await (branchId ? tables.eq("branch_id", branchId) : tables);
  if (error) {
    console.error("Reading the tables failed", error);
    throw new Error("Could not load the tables");
  }
  return data
    .map((table) => ({
      id: table.id,
      no: table.table_no,
      branchId: table.branch_id,
      active: table.active,
      // Whoever ordered first comes first.
      bills: table.dining_sessions
        .map(({ id, user_id, orders }) => ({
          id,
          guest: user_id === null,
          rounds: orders.filter(({ status }) => status !== "cancelled").sort(byTime),
        }))
        .filter(({ rounds }) => rounds.length > 0)
        .sort((a, b) => byTime(a.rounds[0]!, b.rounds[0]!))
        .map(({ rounds, ...bill }) => ({ ...bill, orders: rounds.map(({ id }) => id) })),
    }))
    .sort((a, b) => a.no.localeCompare(b.no, "en", { numeric: true }));
}
