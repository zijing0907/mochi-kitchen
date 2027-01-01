import type { CounterMethod, CounterOrder } from "@/lib/counter";
import {
  unpaid,
  type CounterPayment,
  type OpenTable,
  type PaymentAction,
  type StartResult,
} from "@/lib/counter-pay";
import { allDishes } from "@/lib/menu";
import { priceCart } from "@/lib/pricing";

import { fake } from "./app";
import { makeBilled, makePayment } from "./counter-data";

type Start = {
  data: {
    requestId: string;
    method: CounterMethod;
    expected: number;
    received: number | null;
    what: { bills: string[] } | { order: CounterOrder };
  };
};

const tables = () => fake.openTables as OpenTable[];
/** Changes a payment at the server, and says what the page would be told. */
export const update = (payment: CounterPayment, over: Partial<CounterPayment>): CounterPayment => {
  const next = { ...payment, ...over, now: makePayment().now };
  fake.payments.set(next.id, next);
  return next;
};
const changeBills = (ids: string[], over: Partial<OpenTable["bills"][number]>) => {
  fake.openTables = tables()
    .map((table) => ({
      ...table,
      bills: table.bills.map((bill) => (ids.includes(bill.id) ? { ...bill, ...over } : bill)),
    }))
    .filter(({ bills }) => unpaid(bills).length > 0);
};

/** The money is there: bills are closed, a takeaway order goes to the kitchen, and there is a receipt. */
export function settle(payment: CounterPayment, points = 0): CounterPayment {
  const { id, bills: ids, takeaway, method, amount, received, change, cashier } = payment;
  const now = Date.now();
  const bills = takeaway
    ? [{ tableNo: null, orders: [makeBilled({}, { ...takeaway, total: amount / 100 })] }]
    : tables().flatMap(({ tableNo, bills }) =>
        bills.filter((bill) => ids.includes(bill.id)).map(({ orders }) => ({ tableNo, orders })),
      );
  const first = bills[0]!.orders[0]!;
  changeBills(ids, { paidAt: now, payment: { id, cashier, mine: true } });
  return update(payment, {
    state: "paid",
    settledAt: now,
    orderId: takeaway && first.id,
    receipt: {
      branch: { name: { en: "KLCC", zh: "KLCC 店" }, address: { en: "Suria", zh: "阳光广场" } },
      cashier,
      paidAt: now,
      method,
      amount,
      received,
      change,
      bills: bills.map((bill) => ({
        ...bill,
        points: points > 0 ? { earned: points, balance: 120 + points } : null,
      })),
    },
    members: points > 0 ? { [first.id]: "Jia Hui" } : {},
  });
}

/** Lets payments start and end the way the database does it. */
export function openBank({ points = 0 } = {}): void {
  fake.startPayment.mockImplementation(async ({ data }: Start): Promise<StartResult> => {
    const { method, expected: amount, received, what } = data;
    const cart = "order" in what ? priceCart(what.order.lines, allDishes) : null;
    const payment = makePayment({
      method,
      amount,
      received,
      change: received === null ? null : received - amount,
      endsAt: Date.now() + (method === "card" ? 180_000 : 120_000),
      ...("bills" in what
        ? { bills: what.bills }
        : {
            cartId: what.order.id,
            takeaway: { ...cart!, discount: cart!.subtotal - amount / 100 },
          }),
    });
    changeBills(payment.bills, { payment: { id: payment.id, cashier: "Mei Lin", mine: true } });
    return {
      result: "started",
      payment: method === "cash" ? settle(payment, points) : update(payment, {}),
    };
  });
  type Act = { data: { id: string; action: PaymentAction } };
  fake.actOnPayment.mockImplementation(async ({ data: { id, action } }: Act) => {
    const payment = fake.payments.get(id) as CounterPayment;
    if (payment.state !== "waiting") return payment;
    if (action === "approve") return settle(payment, points);
    if (action === "cancel" || action === "decline") {
      changeBills(payment.bills, { payment: null });
      return update(payment, { state: action === "cancel" ? "cancelled" : "declined" });
    }
    return update(payment, { state: "checking" });
  });
}
