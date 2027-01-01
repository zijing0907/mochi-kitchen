import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { PaymentEntry, Visit } from "@/lib/order-history";
import type { Order } from "@/lib/order-types";

import {
  detailOf,
  fake,
  klcc,
  makeAccount,
  MEMBER,
  open,
  settle,
  signedInAs,
  sitAt,
  tap,
} from "./app";
import { makeOrder } from "./order-fixture";

// What customers see of what was sold at the counter, and of money that the staff gave back to them.

const ORDER = "33333333-3333-4333-8333-333333333333";
const PAID_AT = Date.parse("2026-06-15T11:30:00+08:00");
const line = (dishId: string, unitPrice: number) => ({
  key: dishId,
  dishId,
  choices: {},
  qty: 1,
  unitPrice,
});
const takeaway = (over: Partial<Order> = {}): Order =>
  makeOrder({
    id: ORDER,
    orderNo: "260615-0007",
    mode: "takeaway",
    tableNo: null,
    sessionId: null,
    branchId: klcc.id,
    status: "preparing",
    payment: "paid",
    paymentMethod: "cash",
    paidAt: PAID_AT,
    placedAt: PAID_AT,
    lines: [line("cookies", 24), line("toast", 18)],
    subtotal: 42,
    total: 42,
    ...over,
  });
const visit: Visit = { id: "s1", paid: true, paidAt: PAID_AT, startedAt: PAID_AT, review: null };
const entry = (over: Partial<PaymentEntry> = {}): PaymentEntry => ({
  orderId: ORDER,
  method: "cash",
  outcome: "paid",
  amount: 4_200,
  reference: null,
  at: PAID_AT,
  demo: false,
  ...over,
});
const card = { method: "card", reference: "DEMO-1", demo: true };
const back = (amount: number, over: Partial<PaymentEntry> = {}) =>
  entry({ outcome: "refunded", amount, at: PAID_AT + 600_000, ...over });

/** The customer's pages about this order. Without a visit it is a takeaway. */
const has = (orders: Order[], payments: PaymentEntry[], seat: Visit | null = null) => {
  const detail = { ...detailOf(orders[0]!, seat), payments };
  detail.group.orders = orders;
  fake.history = { groups: [detail.group], more: false };
  for (const { id } of orders) fake.details.set(id, detail);
};
const says = (id: string) => screen.getByTestId(id).textContent;

beforeEach(() => signedInAs(MEMBER, makeAccount()));

describe("a takeaway order", () => {
  it("is in the history, by its own kind, with how far it is", async () => {
    has([takeaway()], [entry()]);
    await open("/orders");
    expect(says("order-place")).toMatch(/^Takeaway · .*KLCC/);
    expect(says("order-status")).toBe("Preparing");
    expect(screen.getByTestId("order-card")).toHaveTextContent("Paid at counter");
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "2");
    expect(screen.queryByText("Track order")).toBeNull();
  });

  it("was paid in cash, which is no demo", async () => {
    has([takeaway({ status: "done", completedAt: PAID_AT + 60_000 })], [entry()]);
    await open(`/order/${ORDER}`);
    // Nobody picks it up somewhere: it was bought there.
    expect(screen.getByTestId("detail-branch").previousSibling).toHaveTextContent(/^Branch$/);
    expect(says("detail-payment")).toBe("Paid at counter");
    expect(says("payment-history")).toMatch(/Paid15 Jun 2026, 11:30RM 42\.00$/);
    expect(screen.queryByText(/Demo/)).toBeNull();
    fireEvent.click(screen.getByTestId("view-receipt"));
    await settle();
    expect(says("receipt-kind")).toBe("Receipt");
    expect(says("receipt")).toMatch(/Payment methodCashPaymentPaid at counter/);
    expect(screen.queryByTestId("receipt-demo-note")).toBeNull();
  });

  it("was only a demo when it was paid by card", async () => {
    has([takeaway({ paymentMethod: "card" })], [entry(card)]);
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-kind")).toBe("Demo receipt");
    expect(says("receipt")).toMatch(/Credit \/ Debit Card · DemoPaymentPaid · DemoReferenceDEMO-1/);
    expect(screen.getByTestId("receipt-demo-note")).toBeVisible();
  });

  it("is cancelled when it was refunded before it was ready", async () => {
    const over = { status: "cancelled", payment: "refunded", refundedSen: 4_200 } as const;
    has([takeaway(over)], [entry(), back(4_200)]);
    await open(`/order/${ORDER}`);
    expect(says("detail-payment")).toBe("Refunded");
    expect(says("cancelled-note")).toBe("This order was cancelled and the money was returned.");
    expect(says("refund-info")).toMatch(/Refunded amountRM 42\.00.*Cash$/);
    expect(screen.getByTestId("view-receipt")).toBeVisible();
  });
});

describe("a visit at a table", () => {
  const round = (id: string, over: Partial<Order> = {}) =>
    makeOrder({
      id,
      branchId: klcc.id,
      status: "done",
      lines: [line("cookies", 24)],
      subtotal: 24,
      total: 24,
      ...over,
    });

  it("says how it was paid", async () => {
    has([round(ORDER)], [entry({ amount: 2_400 })], visit);
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-kind")).toBe("Receipt");
    expect(says("receipt")).toMatch(/Payment methodCashPaymentPaid at counter/);
  });

  it("was only a demo when it was paid by card", async () => {
    has([round(ORDER)], [entry({ ...card, amount: 2_400 })], visit);
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-kind")).toBe("Demo receipt");
  });

  it("says as much as before when nobody kept how it was paid", async () => {
    has([round(ORDER)], [], visit);
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-kind")).toBe("Receipt");
    expect(says("receipt")).toMatch(/Payment methodPay at counterPaymentPaid at counter/);
  });

  it("still adds up when one of its rounds was refunded", async () => {
    const other = round("44444444-4444-4444-8444-444444444444", {
      status: "cancelled",
      payment: "refunded",
      refundedSen: 2_400,
    });
    const unpaid = round("55555555-5555-4555-8555-555555555555", { status: "cancelled" });
    has(
      [round(ORDER), unpaid, other],
      [entry({ amount: 4_800 }), back(2_400, { orderId: other.id })],
      visit,
    );
    await open("/orders?tab=completed");
    expect(screen.getByTestId("order-card")).toHaveTextContent("Partly refunded");
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-total")).toBe("RM 48.00");
    expect(says("receipt-refund")).toBe("−RM 24.00");
    expect(says("receipt-net")).toBe("RM 24.00");
  });
});

describe("a part that was given back", () => {
  const order = takeaway({ status: "done", refundedSen: 2_775 });
  const payments = [entry(), back(1_775), back(1_000, { at: PAID_AT + 1_200_000 })];

  it("is shown with its sen, each time apart", async () => {
    has([order], payments);
    await open(`/order/${ORDER}`);
    expect(says("detail-payment")).toBe("Partly refunded");
    const parts = screen.getAllByTestId("refund-amount").map((one) => one.textContent);
    expect(parts).toEqual(["RM 17.75", "RM 10.00"]);
  });

  it("is added up on the receipt, which stays that of a paid order", async () => {
    has([order], payments);
    await open(`/receipt/${ORDER}`);
    expect(says("receipt-kind")).toBe("Receipt");
    expect(says("receipt-total")).toBe("RM 42.00");
    expect(says("receipt-refund")).toBe("−RM 27.75");
    expect(says("receipt-net")).toBe("RM 14.25");
  });
});

describe("what the counter is doing just now", () => {
  it("is said to a customer who wants to cancel an order that is being refunded", async () => {
    const pickup = takeaway({ mode: "pickup", status: "confirmed", paymentMethod: "tng" });
    has([pickup], [entry({ method: "tng", demo: true })]);
    fake.cancelPickup.mockResolvedValue({ ok: false, error: "refunding" });
    await open(`/order/${ORDER}`);
    tap("Cancel order");
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name: "Cancel order" }));
    expect(await screen.findByText("The café is already refunding this order.")).toBeVisible();
  });

  it("is said to a customer who orders while their bill is being paid", async () => {
    sitAt("A01", 60);
    fake.placeRound.mockResolvedValue({ ok: false, error: "bill_being_paid" });
    await open("/menu");
    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    tap("Place order");
    expect(await screen.findByText(/^Your bill is being paid at the counter/)).toBeVisible();
    // It is all still there to be sent a moment later.
    expect(screen.getByRole("dialog")).toHaveTextContent("Honey Milk Toast");
  });
});
