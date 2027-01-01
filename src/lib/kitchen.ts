import type { OrderLine } from "./pricing";
import type { Limits, ShownMode } from "./staff-watch";

// The kitchen display. One ticket is one order, and for a table that is one round: what is added later comes
// as a ticket of its own. Everything here only arranges what the server said; `0024_kitchen_display.sql` decides.

/** Where a dish is made, in the order the pages show them. Which dish is made where stands in `dish_stations`. */
export const STATIONS = ["drinks", "bakery", "hot"] as const;
export type Station = (typeof STATIONS)[number];
/** What one display is for: a station, or (null) all of them. */
export type AtStation = Station | null;

/** For how long "Ready" can be taken back. Nobody is told of it before that. The database has the same. */
export const UNDO_MS = 5_000;

export type KitchenLine = Omit<OrderLine, "unitPrice"> & {
  station: Station;
  /** Somebody crossed it off. That helps the cooks and decides nothing. */
  crossed: boolean;
};
/** A tap on Ready. One on all stations stands there for each of them, and is taken back as one. */
export type Press = { station: Station; press: string; at: number; settled: boolean };
/** Those that can still be taken back, each once. */
export const openPresses = (presses: readonly Press[]): string[] => [
  ...new Set(presses.filter(({ settled }) => !settled).map(({ press }) => press)),
];
/**
 * When to ask the server again, in ms: soon after the first of them cannot be taken back any more, because only
 * then, and only when somebody asks, does it count. Null when there is none.
 */
export function settlesIn(presses: readonly Press[], now: number): number | null {
  const open = presses.filter(({ settled }) => !settled);
  if (open.length === 0) return null;
  return Math.max(1_000, Math.min(...open.map(({ at }) => at)) + UNDO_MS - now + 300);
}
/** Something that was cancelled after it had reached the kitchen: these items, or (null) the whole order. */
export type Notice = {
  id: number;
  station: Station;
  items: Pick<OrderLine, "key" | "dishId" | "qty" | "name" | "options">[] | null;
};
/** An order as the kitchen gets it: no money, and nothing about who the customer is. */
export type KitchenOrder = {
  id: string;
  mode: ShownMode;
  status: string;
  orderNo: string;
  pickupNo: string | null;
  tableNo: string | null;
  round: number | null;
  note: string | null;
  /** It was made before, and did not reach its customer. */
  again: boolean;
  /** When it reached the café: paid for, ordered at a table, or sent back to be made again. */
  paidAt: number;
  /** When its time in the kitchen begins. For a booked pickup that is some minutes before its own time. */
  prepStartAt: number;
  /** The time a pickup is booked for. */
  collectAt: number | null;
  startedAt: number | null;
  readyAt: number | null;
  lines: KitchenLine[];
  ready: Press[];
  notices: Notice[];
};
/** Everything one branch's kitchen has to know, and what time it was at the server. */
export type KitchenBoard = { at: number; limits: Limits; orders: KitchenOrder[] };

/** "too_late": it cannot be taken back any more. "changed": somebody else did something with it first. */
export type KitchenResult =
  "done" | "too_late" | "changed" | "forbidden" | "not_found" | "failed" | "offline";

const isAt =
  (station: AtStation) =>
  (what: { station: Station }): boolean =>
    station === null || what.station === station;

export type TicketLine = KitchenLine & {
  /** Its station is finished with it; the others are not. */
  done: boolean;
};
export type Ticket = {
  order: KitchenOrder;
  /**
   * "make" is to be made, or something about it has to be seen first. "undo" was marked ready a moment ago.
   * "cancelled" stays until somebody has seen it.
   */
  state: "make" | "undo" | "cancelled";
  lines: TicketLine[];
  notices: Notice[];
  /** Somebody has started on it. */
  started: boolean;
  /** The taps on Ready that can be taken back, and until when. */
  undo: { presses: string[]; until: number } | null;
  /** When it joined the queue. The first one there comes first. */
  joinedAt: number;
};

/** A booked one joins when its time comes, or earlier when somebody started on it earlier. */
function joinedAt({ paidAt, prepStartAt, startedAt }: KitchenOrder): number {
  const due = Math.max(paidAt, prepStartAt);
  return startedAt === null ? due : Math.min(due, startedAt);
}

const isBeingMade = ({ status }: KitchenOrder) =>
  status === "scheduled" || status === "confirmed" || status === "preparing";

const byAge = (a: Ticket, b: Ticket) =>
  a.joinedAt - b.joinedAt ||
  a.order.orderNo.localeCompare(b.order.orderNo) ||
  a.order.id.localeCompare(b.order.id);

/** The tickets on a display right now, the oldest first. */
export function ticketsAt(
  orders: readonly KitchenOrder[],
  station: AtStation,
  now: number,
): Ticket[] {
  const mine = isAt(station);
  return orders
    .flatMap((order): Ticket[] => {
      const joined = joinedAt(order);
      const lines = order.lines.filter(mine).map((line) => ({
        ...line,
        done: order.ready.some((press) => press.station === line.station),
      }));
      const notices = order.notices.filter(mine);
      const ticket: Ticket = {
        order,
        state: "make",
        lines,
        notices,
        started: order.startedAt !== null,
        undo: null,
        joinedAt: joined,
      };
      if (order.status === "cancelled")
        return notices.length > 0 ? [{ ...ticket, state: "cancelled" }] : [];
      if (isBeingMade(order) && joined <= now) {
        if (lines.some(({ done }) => !done)) return [ticket];
        const open = order.ready.filter((press) => mine(press) && !press.settled);
        const until = Math.max(0, ...open.map(({ at }) => at)) + UNDO_MS;
        if (open.length > 0 && now < until)
          return [{ ...ticket, state: "undo", undo: { presses: openPresses(open), until } }];
      }
      // Nothing is left to make of it here, but what was cancelled still has to be seen.
      return notices.length > 0 ? [{ ...ticket, lines: [] }] : [];
    })
    .sort(byAge);
}

/** Whether there is something to make of a ticket. One that was just marked ready, or cancelled, does not count. */
export const isToMake = ({ state, lines }: Ticket): boolean =>
  state === "make" && lines.some(({ done }) => !done);

/** How many each of the other stations has to make for it. */
export const elsewhere = (
  { lines }: KitchenOrder,
  station: AtStation,
): { station: Station; qty: number }[] =>
  station === null
    ? []
    : STATIONS.filter((other) => other !== station)
        .map((other) => ({
          station: other,
          qty: lines.filter(isAt(other)).reduce((sum, { qty }) => sum + qty, 0),
        }))
        .filter(({ qty }) => qty > 0);

/** What is ready at a display and still in the café, the one that waits longest first. */
export type ReadyOrder = {
  order: KitchenOrder;
  lines: KitchenLine[];
  since: number;
  /** The taps on Ready that can still be taken back. */
  presses: string[];
};
export function readyAt(orders: readonly KitchenOrder[], station: AtStation): ReadyOrder[] {
  const mine = isAt(station);
  return orders
    .flatMap((order): ReadyOrder[] => {
      const lines = order.lines.filter(mine);
      const pressed = order.ready.filter(mine);
      const isReady =
        order.status === "ready" ||
        (order.status === "preparing" &&
          lines.every((line) => pressed.some((press) => press.station === line.station)));
      if (lines.length === 0 || !isReady) return [];
      const latest = Math.max(0, ...pressed.map(({ at }) => at));
      return [
        {
          order,
          lines,
          since: latest || (order.readyAt ?? order.paidAt),
          presses: openPresses(pressed),
        },
      ];
    })
    .sort((a, b) => a.since - b.since || a.order.orderNo.localeCompare(b.order.orderNo));
}

// ----- Pages -----

export const COLUMNS = 4;
/** Two rows of four. */
export const SLOTS = COLUMNS * 2;

export type Placed = {
  ticket: Ticket;
  /** From 1. A long one takes both rows. */
  column: number;
  row: 1 | 2;
  long: boolean;
};

/**
 * The tickets on pages of eight, the oldest first: left to right, then the row below. A long one takes a
 * whole column. The columns that the long ones of a page need are kept free for them, so the short ones
 * go to the second row a little sooner.
 */
export function pagesOf(
  tickets: readonly Ticket[],
  isLong: (ticket: Ticket) => boolean,
): Placed[][] {
  const pages: { ticket: Ticket; long: boolean }[][] = [];
  let room = 0;
  for (const ticket of tickets) {
    const long = isLong(ticket);
    const size = long ? 2 : 1;
    if (size > room) {
      pages.push([]);
      room = SLOTS;
    }
    pages.at(-1)!.push({ ticket, long });
    room -= size;
  }
  return pages.map((page) => {
    let longLeft = page.filter(({ long }) => long).length;
    let top = 1;
    const below: number[] = [];
    return page.map(({ ticket, long }): Placed => {
      if (long) longLeft -= 1;
      if (long || COLUMNS - top + 1 > longLeft) {
        const column = top++;
        if (!long) below.push(column);
        return { ticket, long, column, row: 1 };
      }
      return { ticket, long, column: below.shift()!, row: 2 };
    });
  });
}

// ----- What there is to make altogether -----

/** How one line reads: its name and its options, in the language of the display. */
export type LineText = { name: string; options: string };
/** The same dish with the same options, for customers who asked for the same. */
export type Kind = { options: string; note: string | null; qty: number };
export type Total = {
  station: Station;
  /** Each dish with how many of it, and how many of each kind. */
  dishes: { name: string; qty: number; kinds: Kind[] }[];
};

/** Everything that is still to be made, on all pages. What reads the same is the same. */
export function totalsOf(
  tickets: readonly Ticket[],
  station: AtStation,
  textOf: (line: KitchenLine) => LineText,
): Total[] {
  const lines = tickets
    .filter(isToMake)
    .flatMap(({ lines, order: { note } }) => lines.map((line) => ({ ...line, note })))
    .filter(({ done, crossed }) => !done && !crossed);
  return STATIONS.filter((one) => station === null || one === station).map((one) => {
    const dishes = new Map<string, Map<string, Kind>>();
    for (const line of lines.filter(isAt(one))) {
      const { name, options } = textOf(line);
      const kinds = dishes.get(name) ?? new Map<string, Kind>();
      dishes.set(name, kinds);
      const what = JSON.stringify([options, line.note]);
      const qty = (kinds.get(what)?.qty ?? 0) + line.qty;
      kinds.set(what, { options, note: line.note, qty });
    }
    const most = (a: { qty: number }, b: { qty: number }) => b.qty - a.qty;
    return {
      station: one,
      dishes: [...dishes]
        .map(([name, kinds]) => ({
          name,
          qty: [...kinds.values()].reduce((sum, { qty }) => sum + qty, 0),
          kinds: [...kinds.values()].sort(most),
        }))
        .sort(most),
    };
  });
}

// ----- What was tapped here -----

/** Something that was done at this display, which the last answer of the server may not show yet. */
export type Tap = { orderId: string } & (
  | { did: "start"; at: number }
  | { did: "ready"; station: AtStation; press: string; at: number }
  | { did: "undo"; presses: readonly string[] }
  | { did: "putBack"; station: AtStation }
  | { did: "seen"; ids: readonly number[] }
);

function after(order: KitchenOrder, tap: Tap): KitchenOrder {
  switch (tap.did) {
    case "start":
      return isBeingMade(order) && order.startedAt === null
        ? { ...order, status: "preparing", startedAt: tap.at }
        : order;
    case "ready": {
      const { press, at } = tap;
      const known = order.ready.some((one) => one.press === press);
      if (known || order.status !== "preparing") return order;
      const left = STATIONS.filter(
        (station) =>
          isAt(tap.station)({ station }) &&
          order.lines.some((line) => line.station === station) &&
          !order.ready.some((one) => one.station === station),
      );
      const presses = left.map((station) => ({ station, press, at, settled: false }));
      return { ...order, ready: [...order.ready, ...presses] };
    }
    case "undo":
      return { ...order, ready: order.ready.filter(({ press }) => !tap.presses.includes(press)) };
    case "putBack":
      return {
        ...order,
        status: order.status === "ready" ? "preparing" : order.status,
        ready: order.ready.filter((press) => !isAt(tap.station)(press)),
      };
    case "seen":
      return { ...order, notices: order.notices.filter(({ id }) => !tap.ids.includes(id)) };
  }
}
/** The orders as they are once these have reached the server. What it said about a cancelled one stays. */
export const withTaps = (orders: readonly KitchenOrder[], taps: readonly Tap[]): KitchenOrder[] =>
  orders.map((order) =>
    taps.filter(({ orderId }) => orderId === order.id).reduce<KitchenOrder>(after, order),
  );

// ----- Crossing off, also without a connection -----

/** A tap on an item, and when that was at the server's time. */
export type Mark = { orderId: string; key: string; crossed: boolean; at: number };
const isSame = (a: Mark, b: Mark) => a.orderId === b.orderId && a.key === b.key;
/** Only the latest tap on an item counts. */
export const addMark = (marks: readonly Mark[], mark: Mark): Mark[] => [
  ...marks.filter((other) => !isSame(other, mark)),
  mark,
];
/** What is left once these have reached the server. */
export const dropMarks = (marks: readonly Mark[], sent: readonly Mark[]): Mark[] =>
  marks.filter((mark) => !sent.some((other) => isSame(other, mark) && other.at === mark.at));
/** The orders as somebody at this display sees them: with taps that the server does not know of yet. */
export const withMarks = (
  orders: readonly KitchenOrder[],
  marks: readonly Mark[],
): KitchenOrder[] =>
  orders.map((order) => {
    const own = marks.filter(({ orderId }) => orderId === order.id);
    if (own.length === 0) return order;
    return {
      ...order,
      lines: order.lines.map((line) => ({
        ...line,
        crossed: own.find(({ key }) => key === line.key)?.crossed ?? line.crossed,
      })),
    };
  });
