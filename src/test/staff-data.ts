import { isBilled } from "@/lib/order-types";
import type { CustomerBill, OpenOrder, OrderDetails, StaffTable } from "@/lib/staff";
import { isOpen } from "@/lib/staff";

/** The id of `klcc` in ./app, which would bring the whole app along. */
export const KLCC = "11111111-1111-4111-8111-111111111111";

let made = 0;
export const nextId = () => `00000000-0000-4000-8000-${String(++made).padStart(12, "0")}`;
const id = nextId;
/** Numbers start at 1 again. */
export const startOver = () => {
  made = 0;
};
/** The moment this many minutes ago; before zero, in the future. */
export const ago = (minutes: number) => Date.now() - minutes * 60_000;

/** An order as the branch gets it: a paid pickup for later today that nobody has started on. */
export const makeOrder = (over: Partial<OrderDetails> = {}): OrderDetails => {
  const own = id();
  const status = over.status ?? "scheduled";
  const lines = over.lines ?? [{ key: "latte", dishId: "latte", choices: {}, qty: 2 }];
  return {
    id: own,
    orderNo: `260615-${own.slice(-4)}`,
    placedAt: Date.now(),
    mode: "pickup",
    when: "asap",
    tableNo: null,
    tableId: null,
    billId: null,
    round: null,
    stations: [],
    left: status === "ready" || !isOpen({ status }) ? [] : ["drinks"],
    made: [],
    branchId: KLCC,
    status,
    isNew: status === "scheduled" || status === "confirmed",
    // One that is only said to have been started came in at that moment.
    since: over.placedAt ?? over.startedAt ?? Date.now(),
    remadeAt: null,
    startedAt: null,
    readyAt: null,
    collectAt: ago(-60),
    pickupNo: "P001",
    remarks: null,
    lines,
    desk: {
      total: 44,
      payment: "paid",
      refundedSen: 0,
      billPaid: null,
      guest: true,
      customerName: "Gina Guest",
      customerPhone: "+60123456789",
      address: null,
      pref: null,
    },
    completedAt: null,
    cancelledAt: null,
    rider: null,
    money: {
      subtotal: 44,
      discount: 0,
      deliveryFee: 0,
      total: 44,
      prices: Object.fromEntries(lines.map(({ key }) => [key, 22])),
      method: "tng",
    },
    ...over,
  };
};

export const makeTable = (no: string, over: Partial<StaffTable> = {}): StaffTable => ({
  id: id(),
  no,
  branchId: KLCC,
  active: true,
  bills: [],
  ...over,
});

/** A round at a table: new until it has been started. */
export const makeRound = (table: StaffTable, over: Partial<OrderDetails> = {}): OrderDetails => {
  const status = over.status ?? "preparing";
  const { desk, money, ...order } = makeOrder({ status, ...over });
  return {
    ...order,
    mode: "dinein",
    tableNo: table.no,
    tableId: table.id,
    billId: over.billId ?? `b${order.id.slice(1)}`,
    round: over.round ?? 1,
    branchId: table.branchId,
    collectAt: null,
    pickupNo: null,
    isNew: over.isNew ?? (status === "preparing" && !over.startedAt),
    desk: over.desk ?? {
      ...desk!,
      payment: "offline",
      billPaid: false,
      customerName: null,
      customerPhone: null,
    },
    money: over.money ?? { ...money!, method: null },
  };
};
/** Sold at the counter, and paid for there. */
export const makeTakeaway = (over: Partial<OrderDetails> = {}): OrderDetails =>
  makeOrder({
    mode: "takeaway",
    pickupNo: null,
    collectAt: null,
    status: "confirmed",
    ...over,
  });
export const makeDelivery = (over: Partial<OrderDetails> = {}): OrderDetails =>
  makeOrder({
    mode: "delivery",
    pickupNo: null,
    collectAt: null,
    status: "confirmed",
    ...over,
  });

/** The same as the branch's list has it. */
export const asOpen = ({ money: _, rider: __, ...order }: OrderDetails): OpenOrder => order;
/** A customer who sits there and has ordered these. */
export const sits = (table: StaffTable, rounds: readonly OrderDetails[], guest = true) => {
  table.bills.push({ id: id(), guest, orders: rounds.map((round) => round.id) });
  return rounds.filter(isOpen);
};

/** The bill of whoever ordered these. */
export const makeBill = (
  table: StaffTable,
  rounds: readonly OrderDetails[],
  over: Partial<CustomerBill> = {},
): CustomerBill => {
  const counted = rounds.filter(({ status, desk }) => isBilled({ status, ...desk! }));
  const sum = (what: "subtotal" | "discount" | "total") =>
    counted.reduce((all, { money }) => all + money![what], 0);
  return {
    id: id(),
    tableNo: table.no,
    paid: false,
    guest: true,
    rounds: rounds.map(({ lines, money, ...round }) => ({
      id: round.id,
      orderNo: round.orderNo,
      placedAt: round.placedAt,
      mode: round.mode,
      status: round.status,
      payment: round.desk!.payment,
      isNew: round.isNew,
      lines: lines.map((line) => ({ ...line, unitPrice: money!.prices[line.key]! })),
      total: money!.total,
    })),
    subtotal: sum("subtotal"),
    discount: sum("discount"),
    total: sum("total"),
    refundedSen: counted.reduce((all, { desk }) => all + desk!.refundedSen, 0),
    ...over,
  };
};
