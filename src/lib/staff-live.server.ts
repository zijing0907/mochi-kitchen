import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { billTotals } from "./dining";
import { UNDO_MS, type Station } from "./kitchen";
import { PAID_WITH } from "./menu";
import { isBilled } from "./order-types";
import { toOrder } from "./orders.server";
import { paymentOf } from "./payment-of.server";
import {
  isOpen,
  OPEN_STATUSES,
  PAST_STATUSES,
  type Actor,
  type CustomerBill,
  type OpenOrder,
  type OpenOrders,
  type OrderDetails,
  type PastOrders,
  type StaffTable,
  type Wanted,
} from "./staff";
import { may } from "./staff-actor.server";
import {
  isNew,
  STAFF_ORDER_COLUMNS,
  toStaffOrder,
  type StaffOrderRow,
} from "./staff-orders.server";

// What the overview and the orders page show. Every read first asks the database what this person may do
// at that branch right now, and then takes only what belongs to it. (null) is the whole café, which only
// admins have.

/** null for whoever has nothing to do with the orders there. */
async function atOrders(actor: Actor, branchId: string | null): Promise<{ desk: boolean } | null> {
  const [desk, kitchen] = await Promise.all([
    may(actor, branchId, "orders"),
    may(actor, branchId, "kitchen"),
  ]);
  return desk || kitchen ? { desk } : null;
}

const VISIT = "table_id, payment_status, orders(id, created_at)";
const KITCHEN =
  "leaving_at, stations_left, lines_made, kitchen_stations(station, press_id, ready_at, settled)";
const ANYWHERE =
  `${STAFF_ORDER_COLUMNS}, ${KITCHEN}, dining_sessions(${VISIT}, cafe_tables(branch_id))` as const;
const AT_ITS_TABLES =
  `${STAFF_ORDER_COLUMNS}, ${KITCHEN}, dining_sessions!inner(${VISIT}, cafe_tables!inner(branch_id))` as const;

type Round = { id: string; created_at: string };
type Row = StaffOrderRow & {
  /** When it was handed over, while that can still be undone. */
  leaving_at: string | null;
  stations_left: string[] | null;
  lines_made: string[] | null;
  kitchen_stations: { station: string; press_id: string; ready_at: string; settled: boolean }[];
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
    billId: row.dining_session_id,
    round: visit ? visit.orders.sort(byTime).findIndex(({ id }) => id === row.id) + 1 : null,
    stations: row.kitchen_stations.map(({ station, press_id, ready_at, settled }) => ({
      station: station as Station,
      press: press_id,
      at: Date.parse(ready_at),
      settled,
    })),
    left: (row.stations_left ?? []) as Station[],
    made: row.lines_made ?? [],
  };
}

/**
 * Reads orders, and again when one of them was marked ready or handed over long enough ago: nobody can take
 * that back any more, so from now on it counts. Nothing in the database does this by itself, see
 * `settle_kitchen`.
 */
async function settled<T>(read: () => Promise<T>, rowsOf: (answer: T) => (Row | null)[]) {
  const answer = await read();
  const due = Date.now() - UNDO_MS;
  const waits = rowsOf(answer).some(
    (row) =>
      (row?.leaving_at && Date.parse(row.leaving_at) <= due) ||
      row?.kitchen_stations.some((one) => !one.settled && Date.parse(one.ready_at) <= due),
  );
  if (!waits) return answer;
  const { error } = await supabaseAdmin.rpc("settle_kitchen");
  if (!error) return read();
  console.error("settle_kitchen failed", error.message);
  return answer;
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
  actor: Actor,
  branchId: string | null,
): Promise<OpenOrders | null> {
  const role = await atOrders(actor, branchId);
  return role && openOrdersAt(branchId, role.desk);
}

/** The same without asking who wants to know: only for the server's own use. */
export async function openOrdersAt(branchId: string | null, atDesk: boolean): Promise<OpenOrders> {
  const open = (columns: typeof ANYWHERE | typeof AT_ITS_TABLES, from: number) =>
    supabaseAdmin
      .from("orders")
      .select(columns as typeof ANYWHERE, { count: "exact" })
      .in("status", OPEN_STATUSES)
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
  const read = async () => {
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
    return rows.flat();
  };
  const [rows, limits] = await Promise.all([
    settled(read, (answer) => answer),
    readLimits(branchId),
  ]);
  // Whoever it is for has it already, also while that can still be undone.
  const orders = rows
    .filter((row) => row.leaving_at === null)
    .map((row) => toOpenOrder(row, atDesk));
  return { at: Date.now(), orders: orders.sort((a, b) => b.placedAt - a.placedAt), limits };
}

/** How long an order may take at a branch, or (null) at each of them. How long it may wait then is the same everywhere. */
async function readLimits(branchId: string | null): Promise<OpenOrders["limits"]> {
  const all = supabaseAdmin.from("branches").select("id, warn_minutes, late_minutes");
  const [branches, cafe] = await Promise.all([
    branchId ? all.eq("id", branchId) : all,
    supabaseAdmin
      .from("cafe_settings")
      .select("handover_warn_minutes, handover_late_minutes")
      .single(),
  ]);
  if (branches.error || cafe.error) {
    console.error("Reading the time limits failed", branches.error ?? cafe.error);
    throw new Error("Could not load orders");
  }
  const handover = { warn: cafe.data.handover_warn_minutes, late: cafe.data.handover_late_minutes };
  return Object.fromEntries(
    branches.data.map(({ id, warn_minutes: warn, late_minutes: late }) => [
      id,
      { warn, late, handover },
    ]),
  );
}

/** The same as `goesBy`: the order's own number, its pickup number or its table. */
const byNumber = (number: string) =>
  [
    `order_no.like.${number}*`,
    `order_no.like.*-*${number}*`,
    `pickup_no.like.*${number}*`,
    `table_no.like.*${number}*`,
    // What the counter sold is called by the end of its own number, see `calledNo`.
    ...(/^T\d+$/.test(number)
      ? [`and(mode.eq.takeaway,order_no.like.*-*${number.slice(1)}*)`]
      : []),
  ].join();

/**
 * What the branch has nothing left to do for, for the desk: the kitchen is done with those. What changed
 * last comes first, unless the oldest are wanted first.
 */
export async function readPastOrders(
  actor: Actor,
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
  actor: Actor,
  branchId: string | null,
  orderId: string,
): Promise<OrderDetails | null> {
  const role = await atOrders(actor, branchId);
  const row =
    role &&
    (await settled(
      () => readRow(branchId, orderId),
      (found) => [found],
    ));
  if (!row || (!role.desk && !isOpen(row))) return null;
  const order = toOrder(row);
  // A table's rounds do not say how their bill was paid.
  const paidAtTable = role.desk && row.dining_sessions?.payment_status === "paid";
  const payment = paidAtTable ? await paymentOf(row) : null;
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
          method:
            order.paymentMethod ?? PAID_WITH.find((known) => known === payment?.method) ?? null,
        }
      : null,
  };
}

/** The whole bill of whoever ordered that round, with what it comes to right now. */
export async function readBillOf(
  actor: Actor,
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
  const billed = rounds.filter(isBilled);
  const { subtotal, discount, total } = billTotals(billed);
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
      payment: round.payment,
      isNew: round.isNew,
      lines: round.lines,
      total: round.total,
    })),
    subtotal,
    discount,
    total,
    refundedSen: billed.reduce((sum, round) => sum + round.refundedSen, 0),
  };
}

/**
 * The tables, each with the bills that are still to be paid there. A bill stays until it is paid: the
 * time to order more running out changes nothing about that.
 */
export async function readTables(
  actor: Actor,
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
