import type { Failure, HandoverLine, HandoverOrder, Rider, Step } from "@/lib/handover";
import type { OrderDetails } from "@/lib/staff";

import { ago, KLCC, nextId } from "./staff-data";

const line = (dishId: string, qty: number, made: boolean): HandoverLine => ({
  key: dishId,
  dishId,
  qty,
  choices: {},
  made,
});

/** Somebody who was asked to take an order, and is not there yet. */
export const makeRider = (over: Partial<Rider> = {}): Rider => ({
  id: nextId(),
  name: "Hafiz",
  plate: "WXY 1234",
  assignedAt: ago(6),
  dueAt: ago(-2),
  arrivedAt: null,
  handedAt: null,
  doorAt: null,
  ...over,
});

/** A pickup that was paid for ten minutes ago, is ready, and waits for its customer. */
export const makeHandover = (over: Partial<HandoverOrder> = {}): HandoverOrder => {
  const id = nextId();
  const status = over.status ?? "ready";
  const isMade = !["confirmed", "scheduled", "preparing"].includes(status);
  const paidAt = over.paidAt ?? ago(10);
  return {
    id,
    branchId: KLCC,
    mode: "pickup",
    orderNo: `260615-${id.slice(-4)}`,
    pickupNo: over.mode === "delivery" ? null : `P${id.slice(-3)}`,
    status,
    paidAt,
    collectAt: null,
    prepStartAt: paidAt,
    startedAt: status === "confirmed" || status === "scheduled" ? null : ago(8),
    readyAt: isMade ? ago(2) : null,
    remadeAt: null,
    changedAt: isMade ? ago(2) : paidAt,
    etaTo: over.mode === "delivery" ? ago(-25) : null,
    name: "Marcus Lee",
    phone: "+60123456789",
    street: over.mode === "delivery" ? "Jalan Ampang" : null,
    total: 44,
    fee: 0,
    refundedSen: 0,
    payment: "paid",
    lines: [line("latte", 2, isMade)],
    rider: null,
    step: null,
    failure: null,
    events: [],
    ...over,
  };
};

/** A delivery whose customer did not open the door two minutes ago: RM 77.00, of which RM 5.00 were for bringing it. */
export const makeFailed = (
  failure: Partial<Failure> = {},
  over: Partial<HandoverOrder> = {},
): HandoverOrder =>
  makeHandover({
    mode: "delivery",
    status: "arrived",
    name: "Farah",
    total: 77,
    fee: 5,
    readyAt: ago(30),
    changedAt: ago(4),
    rider: makeRider({ arrivedAt: ago(28), handedAt: ago(25), doorAt: ago(4) }),
    failure: {
      id: nextId(),
      at: ago(2),
      riderName: "Hafiz",
      riderCalls: 2,
      staffCalls: 0,
      customer: "unknown",
      customerAt: null,
      note: null,
      askedAt: null,
      askedName: null,
      rider: "waiting",
      backAt: ago(-8),
      retryAt: ago(-6),
      returnedAt: null,
      holdUntil: null,
      decision: null,
      decidedAt: null,
      decidedBy: null,
      decidedRole: null,
      reason: null,
      reasonNote: null,
      options: ["retry", "hold", "remake", "refund"],
      refundSen: 7200,
      ended: false,
      refund: null,
      ...failure,
    },
    ...over,
  });

/** Something that somebody at this tablet did just now, and can still undo. */
export const makeStep = (kind: Step["kind"], over: Partial<Step> = {}): Step => ({
  id: nextId(),
  kind,
  at: Date.now(),
  by: "Mei Lin",
  device: "KLCC Counter 01",
  mine: true,
  ...over,
});

/** An order as the page for pickups and deliveries gets it. */
export const asHandover = ({ desk, money, rider, ...order }: OrderDetails): HandoverOrder =>
  makeHandover({
    id: order.id,
    branchId: order.branchId ?? KLCC,
    mode: order.mode === "delivery" ? "delivery" : "pickup",
    orderNo: order.orderNo,
    pickupNo: order.pickupNo,
    status: order.status,
    paidAt: order.placedAt,
    collectAt: order.when === "scheduled" ? order.collectAt : null,
    prepStartAt: order.since,
    startedAt: order.startedAt,
    readyAt: order.readyAt,
    remadeAt: order.remadeAt,
    changedAt: order.readyAt ?? order.startedAt ?? order.placedAt,
    name: desk?.customerName ?? null,
    phone: desk?.customerPhone ?? null,
    total: desk?.total ?? 0,
    fee: money?.deliveryFee ?? 0,
    payment: desk?.payment ?? "paid",
    lines: order.lines.map(({ key, dishId, qty, choices }) => ({
      key,
      dishId,
      qty,
      choices,
      made: order.readyAt !== null,
    })),
    rider: rider ? makeRider({ name: rider.name, plate: rider.plate }) : null,
  });
