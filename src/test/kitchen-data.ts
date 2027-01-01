import type { KitchenLine, KitchenOrder, Station } from "@/lib/kitchen";

import { ago, nextId } from "./staff-data";

const MADE_AT: Record<string, Station> = {
  latte: "drinks",
  macchiato: "drinks",
  peach: "drinks",
  toast: "bakery",
  bun: "bakery",
  roll: "bakery",
  curry: "hot",
};
/** A dish as the kitchen gets it, at the station that makes it. */
export const item = (
  dishId: string,
  qty = 1,
  choices: KitchenLine["choices"] = {},
): KitchenLine => ({
  key: [dishId, ...Object.entries(choices).map((choice) => choice.join(":"))].join("|"),
  dishId,
  qty,
  choices,
  station: MADE_AT[dishId]!,
  crossed: false,
});

/** An order as the kitchen gets it: a pickup that was paid for two minutes ago. */
export const makeTicket = (over: Partial<KitchenOrder> = {}): KitchenOrder => {
  const id = nextId();
  const paidAt = over.paidAt ?? ago(2);
  return {
    id,
    mode: "pickup",
    status: over.startedAt ? "preparing" : "confirmed",
    orderNo: `260615-${id.slice(-4)}`,
    pickupNo: over.mode && over.mode !== "pickup" ? null : "P051",
    tableNo: null,
    round: null,
    note: null,
    again: false,
    paidAt,
    prepStartAt: paidAt,
    collectAt: null,
    startedAt: null,
    readyAt: null,
    lines: [item("latte", 2)],
    ready: [],
    notices: [],
    ...over,
  };
};
/** A round at a table: "preparing" from the beginning, and started on only then. */
export const makeRoundTicket = (tableNo: string, over: Partial<KitchenOrder> = {}): KitchenOrder =>
  makeTicket({ mode: "dinein", status: "preparing", tableNo, round: 1, ...over });
