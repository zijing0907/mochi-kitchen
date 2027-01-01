import type { Station } from "./kitchen";
import type { OpenOrder, StaffTable } from "./staff";

/**
 * How long an order may take until it is made, in minutes: from `warn` on it is yellow, from `late` on it is
 * late and red. Each branch has its own, and all pages go by them, the kitchen display too.
 */
export type Limits = { warn: number; late: number };
/** `handover`: how long what was ordered online may wait for its customer or rider once it is ready. */
export type BranchLimits = Limits & { handover?: Limits };
/** Used only until the branch's own are known. */
export const USUAL_LIMITS: Limits = { warn: 8, late: 15 };
export const MAX_LATE = 120;

/** How long something that is ready may wait before it needs somebody, in minutes. Only the desk looks after that. */
export const READY_LIMITS = {
  /** For a table, and not served. */
  unserved: 5,
  /** Nobody came to collect it. */
  uncollected: 15,
  /** No rider took it. */
  undispatched: 15,
} as const;
/** Used only until the café's own are known. */
const HANDOVER_LIMITS: Limits = { warn: READY_LIMITS.uncollected, late: 30 };

const MINUTE = 60_000;

/** How long an order has been in the kitchen's queue, against its branch's limits. */
export type Timing = {
  minutes: number;
  /** For how many minutes it has been late; null while it is not. */
  late: number | null;
  tone: "calm" | "warn" | "urgent";
};
export function timingOf(from: number, { warn, late }: Limits, now: number): Timing {
  const minutes = Math.max(0, Math.floor((now - from) / MINUTE));
  return {
    minutes,
    late: minutes >= late ? minutes - late : null,
    tone: minutes >= late ? "urgent" : minutes >= warn ? "warn" : "calm",
  };
}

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
 * Until an order is made, its time runs from when it came to the kitchen, whether somebody has started on it
 * or not. The desk also looks after what is ready; for the kitchen that is finished.
 */
export function paceOf(order: OpenOrder, limits: BranchLimits, atDesk: boolean, now: number): Pace {
  const past = (from: number, limit: number) => from + limit * MINUTE;
  const pace = (
    stage: Stage,
    minutes: number,
    rank: number,
    moment: number,
    tone: Pace["tone"] = "calm",
  ): Pace => ({
    stage,
    minutes,
    tone,
    startAt: null,
    rank: tone === "calm" ? rank : RANK[tone],
    moment,
  });

  if (order.isNew || order.status === "preparing") {
    const booked = order.when === "scheduled" && order.collectAt !== null;
    // A booked one comes to the kitchen just so early that it is late when its time has come.
    const from = booked ? past(order.collectAt!, -limits.late) : order.since;
    const startAt = booked ? from : null;
    if (booked && order.isNew && now < from)
      return { ...pace("later", 0, RANK.later, from), startAt };
    const { minutes, late, tone } = timingOf(from, limits, now);
    const moment =
      tone === "calm" ? from : past(from, tone === "urgent" ? limits.late : limits.warn);
    if (order.isNew)
      return booked
        ? { ...pace("due", late ?? minutes, RANK.waiting, moment, tone), startAt }
        : pace("waiting", minutes, RANK.waiting, moment, tone);
    return late === null
      ? pace("preparing", minutes, RANK.preparing, moment, tone)
      : pace("overdue", late, RANK.preparing, moment, tone);
  }

  const since = (from: number) => timingOf(from, limits, now).minutes;
  const ready = order.readyAt ?? order.since;
  const atTable = order.mode === "dinein";
  if (atDesk) {
    const stage = atTable ? "unserved" : order.mode === "delivery" ? "undispatched" : "uncollected";
    const online = order.mode === "pickup" || order.mode === "delivery";
    // Only for what was ordered online does somebody have to call the customer in the end.
    const { warn, late } = online
      ? (limits.handover ?? HANDOVER_LIMITS)
      : { warn: READY_LIMITS[stage], late: Infinity };
    // Nobody is late before the time that they booked.
    const from = order.when === "scheduled" ? Math.max(ready, order.collectAt ?? 0) : ready;
    const { minutes, tone } = timingOf(from, { warn, late }, now);
    if (tone !== "calm")
      return pace(stage, minutes, RANK[tone], past(from, tone === "urgent" ? late : warn), tone);
  }
  return pace("ready", since(ready), atTable && atDesk ? RANK.serve : RANK.ready, ready);
}

/** The orders with how each is doing, most pressing first. `limits` are those of each branch. */
export function watch(
  orders: readonly OpenOrder[],
  limits: Readonly<Record<string, BranchLimits>>,
  atDesk: boolean,
  now: number,
): Watched[] {
  return orders
    .map((order) => ({ order, pace: paceOf(order, limitsAt(limits, order), atDesk, now) }))
    .sort(
      (a, b) =>
        a.pace.rank - b.pace.rank ||
        a.pace.moment - b.pace.moment ||
        a.order.placedAt - b.order.placedAt ||
        a.order.id.localeCompare(b.order.id),
    );
}
export const limitsAt = (
  limits: Readonly<Record<string, BranchLimits>>,
  { branchId }: Pick<OpenOrder, "branchId">,
): BranchLimits => limits[branchId ?? ""] ?? USUAL_LIMITS;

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

/** Something that the kitchen finished: these stations' part of an order, or (null) all of it. */
export type ReadyNews = { id: string; order: OpenOrder; stations: Station[] | null };
/**
 * What there is to serve or hand over, for the desk to hear of: at a table each station by itself, and any other
 * order only as a whole. What can still be taken back is not among it.
 */
export function readyNews(orders: readonly OpenOrder[]): ReadyNews[] {
  return orders.flatMap((order): ReadyNews[] => {
    const whole = order.status === "ready";
    if (order.mode !== "dinein")
      return whole ? [{ id: `${order.id} ${order.readyAt}`, order, stations: null }] : [];
    const settled = order.stations.filter((press) => press.settled);
    const presses = [...new Set(settled.map(({ press }) => press))];
    return presses.map((id) => ({
      id,
      order,
      stations:
        whole && presses.length === 1
          ? null
          : settled.filter(({ press }) => press === id).map(({ station }) => station),
    }));
  });
}
/** The stations that have finished their part of a table's round while others are still busy with it. */
export const readyPart = ({ mode, left, stations }: OpenOrder): Station[] =>
  mode === "dinein" && left.length > 0
    ? stations.filter(({ settled }) => settled).map(({ station }) => station)
    : [];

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
