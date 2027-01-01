import type { OpenOrder, StaffTable } from "./staff";

/**
 * How long something may take before it needs somebody, in minutes. The only place to change that: the
 * order list, the cards, the alerts and the tables all go by it.
 */
export const LIMITS = {
  /** A new order nobody has started on. A booked one counts from when it should be started. */
  waiting: 5,
  /** Past the time an order should have been ready. */
  overdue: 1,
  /** Ready for a table, and not served. */
  unserved: 5,
  /** Ready, and nobody came to collect it. */
  uncollected: 15,
  /** Ready, and no rider took it. */
  undispatched: 10,
} as const;

const MINUTE = 60_000;
/** Used only until the branch's own time is known. */
const USUAL_PREP = 15;

export type Stage =
  | "later"
  | "due"
  | "waiting"
  | "preparing"
  | "overdue"
  | "ready"
  | "unserved"
  | "uncollected"
  | "undispatched";
/** How an order is doing right now. */
export type Pace = {
  stage: Stage;
  /** For how long, in whole minutes. */
  minutes: number;
  /** "warn" and "urgent" need somebody. */
  tone: "calm" | "warn" | "urgent";
  /** When to start on a booked order. */
  startAt: number | null;
  /** Its place in the list: the most pressing rank first, and within one rank the earliest moment. */
  rank: number;
  moment: number;
};
export type Watched = { order: OpenOrder; pace: Pace };

const RANK = { urgent: 0, warn: 1, waiting: 2, serve: 3, preparing: 4, ready: 5, later: 6 };

/**
 * `usualPrep` is how long the branch takes for an order. The desk also looks after what is ready; for
 * the kitchen that is finished.
 */
export function paceOf(
  order: OpenOrder,
  usualPrep: number | undefined,
  atDesk: boolean,
  now: number,
): Pace {
  const prep = (order.prepMinutes ?? usualPrep ?? USUAL_PREP) * MINUTE;
  const minutes = (from: number) => Math.max(0, Math.floor((now - from) / MINUTE));
  const past = (from: number, limit: number) => from + limit * MINUTE;
  const pace = (stage: Stage, from: number, rank: number, moment: number, over?: Pace["tone"]) => ({
    stage,
    minutes: minutes(from),
    tone: over ?? "calm",
    startAt: null,
    rank: over && over !== "calm" ? RANK[over] : rank,
    moment,
  });

  if (order.isNew) {
    const booked = order.when === "scheduled" && order.collectAt !== null;
    if (booked) {
      const startAt = order.collectAt! - prep;
      if (now < startAt) return { ...pace("later", now, RANK.later, startAt), startAt };
      const due = Math.max(startAt, order.since);
      const limit = past(due, LIMITS.waiting);
      return { ...pace("due", due, RANK.warn, limit, now >= limit ? "urgent" : "warn"), startAt };
    }
    const limit = past(order.since, LIMITS.waiting);
    return now >= limit
      ? pace("waiting", order.since, RANK.urgent, limit, "urgent")
      : pace("waiting", order.since, RANK.waiting, order.since);
  }

  if (order.status === "preparing") {
    const started = order.startedAt ?? order.since;
    // A customer who collects was told a time. Everyone else gets it once it is made.
    const due = order.mode === "pickup" && order.collectAt ? order.collectAt : started + prep;
    const limit = past(due, LIMITS.overdue);
    return now >= limit
      ? pace("overdue", due, RANK.urgent, limit, "urgent")
      : pace("preparing", started, RANK.preparing, due);
  }

  const ready = order.readyAt ?? order.since;
  const atTable = order.mode === "dinein";
  if (atDesk) {
    const [stage, from]: [Exclude<keyof typeof LIMITS, "waiting" | "overdue">, number] = atTable
      ? ["unserved", ready]
      : order.mode === "delivery"
        ? ["undispatched", ready]
        : // Nobody is late before the time they were told.
          ["uncollected", Math.max(ready, order.collectAt ?? 0)];
    const limit = past(from, LIMITS[stage]);
    if (now >= limit) return pace(stage, from, RANK.warn, limit, "warn");
  }
  return pace("ready", ready, atTable && atDesk ? RANK.serve : RANK.ready, ready);
}

/** The orders with how each is doing, most pressing first. */
export function watch(
  orders: readonly OpenOrder[],
  prepAt: (branchId: string | null) => number | undefined,
  atDesk: boolean,
  now: number,
): Watched[] {
  return orders
    .map((order) => ({
      order,
      pace: paceOf(order, prepAt(order.branchId), atDesk, now),
    }))
    .sort(
      (a, b) =>
        a.pace.rank - b.pace.rank ||
        a.pace.moment - b.pace.moment ||
        a.order.placedAt - b.order.placedAt ||
        a.order.id.localeCompare(b.order.id),
    );
}

export const needsSomebody = ({ pace }: Watched): boolean => pace.tone !== "calm";

export const ORDER_STATES = ["new", "preparing", "ready", "scheduled"] as const;
export type OrderState = (typeof ORDER_STATES)[number];
/**
 * Every open order is in exactly one of these, so none is counted twice, on any page or device. "new" is
 * what the bell counts: a booked order is "scheduled" first, and joins them when it is time to start on it.
 */
export const stateOf = ({ order: { isNew, status }, pace: { stage } }: Watched): OrderState =>
  stage === "later" ? "scheduled" : isNew ? "new" : status === "ready" ? "ready" : "preparing";

export const SHOWN_MODES = ["dinein", "takeaway", "pickup", "delivery"] as const;
export type ShownMode = (typeof SHOWN_MODES)[number];
/** Which orders a page shows; it stands in the address. Without a state, all there is something to do for now. */
export type Shown = { show?: ShownMode | undefined; state?: OrderState | undefined };
/** Always names both: the router keeps whatever is left out here just as it stands in the address. */
export const readShown = ({ show, state }: Record<string, unknown>): Shown => ({
  show: SHOWN_MODES.find((known) => known === show),
  state: ORDER_STATES.find((known) => known === state),
});
export function isShown(watched: Watched, { show, state }: Shown): boolean {
  const own = stateOf(watched);
  return (!show || watched.order.mode === show) && (state ? own === state : own !== "scheduled");
}

export type Summary = {
  /** `later` are the booked ones that nobody has to start on yet; they are not in the count. */
  new: { count: number; oldest: number | null; late: boolean; later: number };
  preparing: { count: number; overdue: number };
  /** `collect` are those that somebody comes to the counter for. */
  ready: { count: number; collect: number; dinein: number };
};
export function summarise(watched: readonly Watched[]): Summary {
  const of = (state: OrderState) => watched.filter((one) => stateOf(one) === state);
  const [fresh, preparing, ready] = [of("new"), of("preparing"), of("ready")];
  const readyFor = (...modes: ShownMode[]) =>
    ready.filter(({ order }) => modes.some((mode) => mode === order.mode)).length;
  return {
    new: {
      count: fresh.length,
      oldest: fresh.length > 0 ? Math.max(...fresh.map(({ pace }) => pace.minutes)) : null,
      late: fresh.some(({ pace }) => pace.tone === "urgent"),
      later: of("scheduled").length,
    },
    preparing: {
      count: preparing.length,
      overdue: preparing.filter(({ pace }) => pace.stage === "overdue").length,
    },
    ready: {
      count: ready.length,
      collect: readyFor("pickup", "takeaway"),
      dinein: readyFor("dinein"),
    },
  };
}

export type TableState = "free" | "inUse" | "attention" | "off";
export type WatchedTable = {
  table: StaffTable;
  state: TableState;
  /** What is going on there, most pressing first. */
  rounds: Watched[];
};
/**
 * How a table is doing. It is in use while anybody there still has to pay or to be served, whatever
 * became of their time to order more: that running out says nothing about the bill.
 */
export function watchTable(table: StaffTable, watched: readonly Watched[]): WatchedTable {
  const rounds = watched.filter(({ order }) => order.tableId === table.id);
  const used = table.bills.length > 0 || rounds.length > 0;
  const state = rounds.some(needsSomebody)
    ? "attention"
    : used
      ? "inUse"
      : table.active
        ? "free"
        : "off";
  return { table, state, rounds };
}
/** Each table counts once, however many customers sit there; one that is off is no table to give away. */
export function countTables(tables: readonly WatchedTable[]) {
  const free = tables.filter(({ state }) => state === "free").length;
  const total = tables.filter(({ state }) => state !== "off").length;
  return { used: total - free, free, total };
}
