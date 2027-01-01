import type { StaffOrder } from "./staff";
import {
  isShown,
  ORDER_STATES,
  SHOWN_MODES,
  stateOf,
  type OrderState,
  type ShownMode,
  type Watched,
} from "./staff-watch";

// What the orders page shows, and in which order. All of it stands in the address, so it is still there
// after an order was opened, and a link leads straight to it.

/** "active" is all there is something to do for now. "history" is what is over, or with a rider. */
export const TABS = ["active", ...ORDER_STATES, "history"] as const;
export type Tab = (typeof TABS)[number];

export const SORTS = ["urgent", "oldest", "newest"] as const;
export type Sort = (typeof SORTS)[number];

export type Listed = {
  show?: ShownMode | undefined;
  /** The tab; without one it is "active". */
  state?: OrderState | "history" | undefined;
  /** What somebody typed to find an order. */
  q?: string | undefined;
  sort?: Sort | undefined;
};

/** More than this is no order number. */
export const TYPED_MAX = 40;

/** Always names all of them: the router keeps whatever is left out here just as it stands in the address. */
export const readListed = ({ show, state, q, sort }: Record<string, unknown>): Listed => ({
  show: SHOWN_MODES.find((known) => known === show),
  state: ([...ORDER_STATES, "history"] as const).find((known) => known === state),
  // The router reads a number that somebody typed into the address as one.
  q:
    (typeof q === "string" || typeof q === "number") && `${q}`.trim()
      ? `${q}`.slice(0, TYPED_MAX)
      : undefined,
  sort: SORTS.find((known) => known === sort),
});

/** What is most pressing says nothing about orders that are over: there the newest come first. */
export const sortsFor = (state: Listed["state"]): readonly Sort[] =>
  state === "history" ? ["newest", "oldest"] : SORTS;
export function sortOf({ state, sort }: Pick<Listed, "state" | "sort">): Sort {
  const known = sortsFor(state);
  return known.find((one) => one === sort) ?? known[0]!;
}

/** Names that stand in front of a number on the screen, so somebody may type them too. */
const NAMES = /\b(TABLE|TAKEAWAY|PICKUP|DELIVERY|ORDER)\b/g;
/**
 * The number somebody means, the way numbers are written: "table a03" is A03, and "#0047" is 0047.
 * null while they have not typed any; empty when no order goes by what they typed.
 */
export function toNumber(typed: string | undefined): string | null {
  const rest = (typed ?? "").normalize("NFKC").toUpperCase().replace(NAMES, " ").trim();
  return rest ? rest.replace(/[^A-Z0-9-]/g, "") : null;
}

/**
 * Whether an order goes by that number: its own, its pickup number or its table. Order numbers start
 * with the day (261230-0047), which must not make "30" find all of that day. The history asks the
 * database for the same in `readPastOrders`.
 */
export function goesBy(
  {
    mode,
    orderNo,
    pickupNo,
    tableNo,
  }: Pick<StaffOrder, "mode" | "orderNo" | "pickupNo" | "tableNo">,
  number: string,
): boolean {
  if (!number) return false;
  const [, ofTheDay = ""] = orderNo.split("-");
  // What the counter sold is called by the end of its own number, see `calledNo`.
  const digits = mode === "takeaway" ? number.replace(/^T(?=\d+$)/, "") : number;
  return (
    orderNo.startsWith(number) ||
    ofTheDay.includes(digits) ||
    [pickupNo, tableNo].some((one) => one?.includes(number))
  );
}

/** The open orders for a tab, and how many there are under each: the same ones that opening it would show. */
export function listOrders(watched: readonly Watched[], listed: Listed) {
  const { show, state } = listed;
  const number = toNumber(listed.q);
  const found = watched.filter(
    ({ order }) => (!show || order.mode === show) && (number === null || goesBy(order, number)),
  );
  const counts: Record<Exclude<Tab, "history">, number> = {
    active: 0,
    new: 0,
    preparing: 0,
    ready: 0,
    scheduled: 0,
  };
  for (const one of found) {
    counts[stateOf(one)] += 1;
    if (isShown(one, {})) counts.active += 1;
  }
  const rows = state === "history" ? [] : found.filter((one) => isShown(one, { state }));
  const sort = sortOf(listed);
  // They come with the most pressing first.
  if (sort !== "urgent") {
    const way = sort === "oldest" ? 1 : -1;
    rows.sort(
      ({ order: a }, { order: b }) =>
        way * (a.since - b.since || a.orderNo.localeCompare(b.orderNo) || a.id.localeCompare(b.id)),
    );
  }
  return { rows, counts };
}
