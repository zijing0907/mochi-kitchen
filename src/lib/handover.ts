import { UNDO_MS, type KitchenLine } from "./kitchen";
import type { StaffRole } from "./staff";
import { goesBy, TYPED_MAX, toNumber } from "./staff-list";
import { timingOf, type Limits, type Timing } from "./staff-watch";

// Handing over what was ordered online: pickups to their customers, deliveries to their riders, and what becomes of
// one that did not arrive. Everything here only arranges what the server said; `0025_pickup_delivery_handover.sql`
// decides.

export const HANDOVER_MODES = ["pickup", "delivery"] as const;
export type HandoverMode = (typeof HANDOVER_MODES)[number];

export type HandoverLine = Omit<KitchenLine, "station" | "crossed"> & {
  /** Its station is finished with it. */
  made: boolean;
};
/** The rider who is to take an order now, or has it. Whoever was asked before is not valid any more. */
export type Rider = {
  /** Of this rider for this order. The server hands it over only to the one that the page showed. */
  id: string;
  name: string;
  plate: string;
  assignedAt: number;
  /** When they are expected at the branch. */
  dueAt: number | null;
  arrivedAt: number | null;
  handedAt: number | null;
  /** When they are expected at the customer's. */
  doorAt: number | null;
};

/** What can become of an order that did not reach its customer, in the order the pages show it. */
export const CHOICES = ["retry", "hold", "remake", "refund", "closed"] as const;
export type Choice = (typeof CHOICES)[number];
/** Why it is closed without a refund. The customer is told. */
export const CLOSE_REASONS = ["no_answer", "wrong_address", "refused", "other"] as const;
export type CloseReason = (typeof CLOSE_REASONS)[number];
export const MAX_CLOSE_NOTE = 200;
export const MAX_MEETING_NOTE = 120;

/** Something that was done a moment ago and can still be undone. Until then nobody was told of it. */
export type Step = {
  id: string;
  kind: "collected" | "handed" | "retry" | "hold";
  at: number;
  by: string;
  device: string | null;
  /** Done by whoever asks. Nobody else can undo it. */
  mine: boolean;
  rider?: string;
  /** The customer answered the phone, so nobody had to decide. */
  answered?: boolean;
  /** When the rider is there again, or back. */
  eta?: number | null;
  backAt?: number | null;
  decidedName?: string;
  decidedRole?: StaffRole;
};

/** An order that its rider could not hand over. */
export type Failure = {
  id: string;
  at: number;
  riderName: string | null;
  riderCalls: number;
  staffCalls: number;
  customer: "unknown" | "answered" | "no_answer" | "called_back";
  customerAt: number | null;
  /** Where the customer waits, as they said on the phone. */
  note: string | null;
  /** When a manager was asked to decide, and who, if there is only one. */
  askedAt: number | null;
  askedName: string | null;
  /** Near the customer with the order, on the way back with it, or back with it. */
  rider: "waiting" | "returning" | "back";
  /** When the rider is back at the branch, and when they could be at the customer's again. */
  backAt: number;
  retryAt: number;
  /** When staff had it in their hands again, and until when it is kept from then on. */
  returnedAt: number | null;
  holdUntil: number | null;
  decision: Choice | null;
  decidedAt: number | null;
  decidedBy: string | null;
  decidedRole: StaffRole | null;
  reason: CloseReason | null;
  reasonNote: string | null;
  /** What can be decided about it now. Empty once somebody did. */
  options: Choice[];
  /** What would be given back, in sen: what was paid and not given back yet, without the delivery. */
  refundSen: number;
  ended: boolean;
  refund: { amount: number; by: string; at: number } | null;
};

/** What happened to an order on its way, and when. */
export type HandoverEvent = {
  id: number;
  kind:
    | "called"
    | "collected"
    | "rider_found"
    | "rider_here"
    | "rider_replaced"
    | "handed"
    | "arrived"
    | "delivered"
    | "failed"
    | "answered"
    | "no_answer"
    | "called_back"
    | "decided"
    | "returned";
  at: number;
  /** Who did it, of the staff. */
  by: string | null;
  rider?: string | null;
  calls?: number;
  choice?: Choice;
  /** Who decided, which may be somebody else than who was at the tablet. */
  name?: string;
  amount?: number;
};

/** A pickup or a delivery with everything there is to know about handing it over. */
export type HandoverOrder = {
  id: string;
  branchId: string;
  mode: HandoverMode;
  orderNo: string;
  pickupNo: string | null;
  status: string;
  paidAt: number;
  /** The time a pickup is booked for. */
  collectAt: number | null;
  /** When its time in the kitchen begins. */
  prepStartAt: number;
  startedAt: number | null;
  readyAt: number | null;
  /** When the kitchen got it once more, because it did not arrive. */
  remadeAt: number | null;
  changedAt: number;
  /** When the customer was told that it will be there. */
  etaTo: number | null;
  name: string | null;
  phone: string | null;
  street: string | null;
  /** In RM; what was given back of it is in sen. */
  total: number;
  fee: number;
  refundedSen: number;
  payment: string;
  lines: HandoverLine[];
  rider: Rider | null;
  step: Step | null;
  failure: Failure | null;
  events: HandoverEvent[];
};
/** All of them, and what time it was at the server. From `limits` on, in minutes, something has waited too long. */
export type HandoverBoard = {
  at: number;
  limits: Limits;
  /** For how many minutes a delivery that came back is kept. */
  holdMinutes: number;
  orders: HandoverOrder[];
};

// ----- What the server answers -----

/** Who did it before, when and where. */
export type Before = {
  by: string | null;
  at: number;
  device: string | null;
  rider: string | null;
};
type Trouble = "gone" | "forbidden" | "failed" | "offline";
export type FindResult =
  | { result: "found"; number: string; orderId: string }
  | { result: "elsewhere"; number: string; branchId: string }
  | ({ result: "collected"; number: string } & Before)
  | { result: "cancelled"; number: string }
  | { result: "none" | Exclude<Trouble, "gone"> };
/** "closed": it was cancelled or paid back. "replaced": another rider is to take it now. */
export type HandResult =
  | { result: "done"; step: Step }
  | ({ result: "already" } & Before)
  | { result: "closed" | "not_ready" | "replaced" | "not_here" | Trouble };
export type ReplaceResult =
  | { result: "done" }
  | ({ result: "already" } & Before)
  | { result: "replaced" | "too_early" | Trouble };
export type UndoResult = "undone" | "too_late" | Trouble;
export type CallResult = "noted" | "changed" | Trouble;
export type ReturnResult = "done" | "changed" | "not_back" | Trouble;
/** Somebody decided already, and that stays. */
export type Decided = {
  result: "decided";
  by?: string | null;
  role?: StaffRole | null;
  choice?: Choice | null;
  at?: number | null;
};
export type CustomerResult =
  { result: "done"; step?: Step } | Decided | { result: "changed" | Trouble };
/** What became of a PIN that was typed. "none": they have none yet. "paused": there were too many wrong ones. */
type PinTrouble = { result: "wrong"; left: number } | { result: "paused" | "none" };
export type ApproveDecisionResult =
  | { result: "approved"; approval: string; name: string; role: StaffRole }
  | Decided
  | PinTrouble
  | { result: Trouble };
/** "expired": the manager has to type their PIN again. "refunding": another refund of it is under way. */
export type DecideResult =
  | { result: "done"; step?: Step }
  | Decided
  | PinTrouble
  | { result: "changed"; amount?: number }
  | { result: "expired" | "refunding" | Trouble };

/** How many digits a pickup number has after its P. */
export const PICKUP_DIGITS = 3;

// ----- Where an order stands -----

/** The groups of the list, in their order. */
export const GROUPS = ["attention", "ready", "kitchen", "out", "scheduled"] as const;
export type Group = (typeof GROUPS)[number];

/** What stands next to an order in the list. */
export type Sign =
  | { kind: "waiting"; minutes: number }
  /** Booked for then, ordered then, there or back about then, or kept until then. */
  | { kind: "for" | "ordered" | "about" | "back" | "until"; at: number }
  | { kind: "notStarted" | "atDoor" | "failed" | "askManager" | "isBack" };
export type Placed = {
  order: HandoverOrder;
  group: Group;
  sign: Sign;
  tone: Timing["tone"];
  /** Its place in the group: whoever waits longest comes first. */
  moment: number;
};

const OUT = ["picked_up", "on_the_way", "arrived"];
const isReady = ({ status }: HandoverOrder) => status === "ready" || status === "rider_assigned";
/** Whether its rider has it. */
export const isOut = ({ status }: Pick<HandoverOrder, "status">): boolean => OUT.includes(status);

/** Whether it left the list: handed over, also while that can still be undone, or ended another way. */
export const isOver = ({ status, step }: Pick<HandoverOrder, "status" | "step">): boolean =>
  step?.kind === "collected" ||
  step?.kind === "handed" ||
  ["done", "cancelled", "delivery_failed"].includes(status);

/** From when on a finished order waits: nobody is late before the time they were told. */
export const waitsSince = ({ readyAt, changedAt, collectAt }: HandoverOrder): number =>
  Math.max(readyAt ?? changedAt, collectAt ?? 0);

/** Where an order stands in the list, or null once it has left it. */
export function placeOf(order: HandoverOrder, limits: Limits, now: number): Placed | null {
  const { step, failure } = order;
  const place = (
    group: Group,
    sign: Sign,
    moment: number,
    tone: Placed["tone"] = "calm",
  ): Placed => ({ order, group, sign, moment, tone });
  if (isOver(order)) return null;

  if (failure && !failure.ended) {
    if (step?.kind === "retry") {
      const at = step.eta ?? failure.retryAt;
      return place("out", { kind: "about", at }, at);
    }
    if (step?.kind === "hold") {
      const at = step.backAt ?? failure.backAt;
      return place("out", { kind: "back", at }, at);
    }
    if (failure.decision === "hold") {
      const { returnedAt, holdUntil, backAt, rider } = failure;
      if (returnedAt === null)
        return rider === "back"
          ? place("attention", { kind: "isBack" }, backAt, "warn")
          : place("out", { kind: "back", at: backAt }, backAt);
      return holdUntil !== null && holdUntil <= now
        ? place("attention", { kind: "askManager" }, holdUntil, "warn")
        : place("ready", { kind: "until", at: holdUntil ?? now }, returnedAt);
    }
    return failure.customer === "unknown"
      ? place("attention", { kind: "failed" }, failure.at, "urgent")
      : place("attention", { kind: "askManager" }, failure.at, "warn");
  }

  if (isOut(order)) {
    const at = order.rider?.doorAt ?? order.etaTo ?? order.changedAt;
    return order.status === "arrived"
      ? place("out", { kind: "atDoor" }, at)
      : place("out", { kind: "about", at }, at);
  }
  const booked = order.collectAt;
  if (isReady(order)) {
    const since = waitsSince(order);
    if (booked !== null && since > now) return place("ready", { kind: "for", at: booked }, since);
    const { minutes, tone } = timingOf(since, limits, now);
    return place("ready", { kind: "waiting", minutes }, since, tone);
  }
  const waits = order.status !== "preparing";
  if (waits && booked !== null && order.prepStartAt > now)
    return place("scheduled", { kind: "for", at: booked }, booked);
  if (booked !== null) return place("kitchen", { kind: "for", at: booked }, order.prepStartAt);
  return waits
    ? place("kitchen", { kind: "notStarted" }, order.prepStartAt)
    : place("kitchen", { kind: "ordered", at: order.paidAt }, order.prepStartAt);
}

const byMoment = (a: Placed, b: Placed) =>
  a.moment - b.moment ||
  a.order.orderNo.localeCompare(b.order.orderNo) ||
  a.order.id.localeCompare(b.order.id);

/** Which orders the page shows; it stands in the address, so a link or a new visit leads to the same. */
export type HandoverListed = {
  show?: HandoverMode | undefined;
  /** What somebody typed to find an order. */
  q?: string | undefined;
};
/** The same words: a name as somebody types it. */
const plain = (text: string) => text.normalize("NFKC").trim().toLowerCase();

/** Whether an order is for somebody of that name, or goes by that number. */
export function isMeant(
  { name, ...order }: Pick<HandoverOrder, "mode" | "orderNo" | "pickupNo" | "name">,
  typed: string | undefined,
): boolean {
  const number = toNumber(typed);
  if (number === null) return true;
  return (
    goesBy({ ...order, tableNo: null }, number) ||
    (name !== null && plain(name).includes(plain(typed!)))
  );
}

/** The list in its groups, and how many there are under each tab: the same ones that opening it would show. */
export function listHandover(
  orders: readonly HandoverOrder[],
  { show, q }: HandoverListed,
  limits: Limits,
  now: number,
) {
  const found = orders
    .filter((order) => isMeant(order, q))
    .flatMap((order) => placeOf(order, limits, now) ?? [])
    .sort(byMoment);
  const of = (mode: HandoverMode) => found.filter(({ order }) => order.mode === mode);
  const rows = show ? of(show) : found;
  return {
    groups: GROUPS.map((group) => ({
      group,
      rows: rows.filter((one) => one.group === group),
    })).filter((group) => group.rows.length > 0),
    counts: { all: found.length, pickup: of("pickup").length, delivery: of("delivery").length },
  };
}

export type Listed = ReturnType<typeof listHandover>;

/** What stands in the address of the page: the list, and which order is open. */
export type HandoverSearch = HandoverListed & { at?: string | undefined };
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Always names all of them: the router keeps whatever is left out here just as it stands in the address. */
export const readHandoverSearch = ({ show, q, at }: Record<string, unknown>): HandoverSearch => ({
  show: HANDOVER_MODES.find((known) => known === show),
  // The router reads a number that somebody typed into the address as one.
  q:
    (typeof q === "string" || typeof q === "number") && `${q}`.trim()
      ? `${q}`.slice(0, TYPED_MAX)
      : undefined,
  at: typeof at === "string" && UUID.test(at) ? at : undefined,
});

// ----- Riders -----

/**
 * How long a finished order has waited for the rider who is to take it, as a tone. From "warn" on another one can be
 * asked for. Nobody is late for what the kitchen has not finished, and a new rider starts again.
 */
export function riderDelay(order: HandoverOrder, limits: Limits, now: number): Timing["tone"] {
  const { rider, readyAt } = order;
  if (!rider || rider.arrivedAt !== null || readyAt === null || !isReady(order)) return "calm";
  return timingOf(Math.max(readyAt, rider.assignedAt), limits, now).tone;
}

/** How many of the dishes are finished, and how many there are. */
export const progressOf = ({ lines }: Pick<HandoverOrder, "lines">) => ({
  made: lines.filter(({ made }) => made).reduce((sum, { qty }) => sum + qty, 0),
  all: lines.reduce((sum, { qty }) => sum + qty, 0),
});

// ----- What did not arrive -----

/** Whether a manager has to decide about it: nobody answered, or nobody came for it in time. */
export const needsManager = ({ failure, step }: Pick<HandoverOrder, "failure" | "step">): boolean =>
  failure !== null &&
  !failure.ended &&
  step === null &&
  failure.options.length > 0 &&
  (failure.customer !== "unknown" || failure.decision === "hold");

/** Something that staff have to hear of at once: one that did not arrive, came back, or needs a manager. */
export type HandoverNews = {
  id: string;
  order: HandoverOrder;
  kind: "failed" | "askManager" | "isBack";
};
export function handoverNews(placed: readonly Placed[]): HandoverNews[] {
  return placed.flatMap(({ order, sign: { kind } }): HandoverNews[] =>
    order.failure && (kind === "failed" || kind === "askManager" || kind === "isBack")
      ? [{ id: `${order.failure.id} ${kind} ${order.failure.holdUntil ?? ""}`, order, kind }]
      : [],
  );
}

// ----- Undo -----

/** For how many ms something can still be undone; 0 once it cannot. */
export const undoLeft = ({ at }: Pick<Step, "at">, now: number): number =>
  Math.max(0, at + UNDO_MS - now);

/** How often to look while riders are on their way: nothing else tells when one is there. */
export const RIDERS_MS = 15_000;
/** When to ask the server again, in ms, for what changes without a word. */
export function asksAgainIn({ at, orders }: HandoverBoard): number | false {
  const undo = orders.flatMap(({ step }) => (step ? [undoLeft(step, at) + 300] : []));
  const riders = orders.some(({ mode }) => mode === "delivery") ? [RIDERS_MS] : [];
  const next = Math.min(...undo, ...riders);
  return Number.isFinite(next) ? Math.max(1_000, next) : false;
}
