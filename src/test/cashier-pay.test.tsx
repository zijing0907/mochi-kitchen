import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { newOrder, type CounterInfo, type CounterOrder } from "@/lib/counter";
import type { CounterPayment, OpenTable } from "@/lib/counter-pay";

import {
  fake,
  holdTheClock,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  worksAs,
} from "./app";
import { openBank, settle as bankSays, update } from "./counter-bank";
import { JIA_HUI, makeBilled, makeCounterBill, makeOpenTable, makePayment } from "./counter-data";
import { ago, startOver } from "./staff-data";

const CASHIER = "/staff/cashier";
const BILLS = "/staff/cashier/bills";
const PAY = "/staff/cashier/pay";
const TILL = `mochi-till-${klcc.id}-${MEMBER}`;
const LATTE = "latte|shot:single|sugar:100";
const DELETE = "Delete the last digit";

let a03: OpenTable;
let a04: OpenTable;
beforeEach(() => {
  startOver();
  worksAs(staffAt([klcc, "cashier"]));
  a03 = makeOpenTable("A03", [
    makeCounterBill(1, [makeBilled({ curry: 1 }, { placedAt: ago(40) })], {
      member: { id: OTHER_MEMBER, name: "Jia Hui" },
    }),
  ]);
  a04 = makeOpenTable("A04", [
    makeCounterBill(1, [makeBilled({ [LATTE]: 1, roll: 1 }, { placedAt: ago(30) })]),
    makeCounterBill(2, [makeBilled({ roll: 2 }, { placedAt: ago(22) })]),
  ]);
  fake.openTables = [a03, a04];
  openBank();
});

const ids = (table: OpenTable) => table.bills.map(({ id }) => id);
const details = () => within(screen.getByTestId("staff-details"));
const desk = () => within(screen.getByTestId("pay-desk"));
const due = () => screen.getByTestId("due");
const amount = () => screen.getByTestId("amount-due").textContent;
const dialog = () => screen.getByRole("dialog");
const tapIn = (name: string | RegExp) =>
  fireEvent.click(within(dialog()).getByRole("button", { name }));
const bill = (no: number) => details().getByRole("checkbox", { name: new RegExp(`^Bill ${no} `) });
const typeCash = (keys: string) => {
  for (const key of keys.split(" ")) fireEvent.click(desk().getByRole("button", { name: key }));
};
const said = (label: string) => desk().getByRole("status", { name: label }).textContent;
const requests = () =>
  fake.startPayment.mock.calls.map(([request]) => (request as { data: object }).data);
const pickMethod = (name: string) => fireEvent.click(desk().getByRole("radio", { name }));
/** A round that somebody at the table sends from their phone. */
const orderMore = (table: OpenTable, no: number, lines: Record<string, number>) => {
  fake.openTables = (fake.openTables as OpenTable[]).map((one) =>
    one.id !== table.id
      ? one
      : {
          ...one,
          bills: one.bills.map((bill) =>
            bill.no === no
              ? makeCounterBill(no, [...bill.orders, makeBilled(lines, { placedAt: ago(0) })], {
                  id: bill.id,
                })
              : bill,
          ),
        },
  );
};
const openHere = (lines: Record<string, number>, over: Partial<CounterOrder> = {}) => {
  const order = { ...newOrder(), lines, ...over };
  window.localStorage.setItem(TILL, JSON.stringify(order));
  return order;
};
const opened = () => JSON.parse(window.localStorage.getItem(TILL) ?? "null") as CounterOrder | null;

describe("finding a bill", () => {
  it("lists the tables, and finds one by its number or an order on it", async () => {
    await open(BILLS);
    const rows = () => screen.queryAllByTestId("open-table").map((row) => row.textContent);
    expect(rows()).toHaveLength(2);
    expect(rows()[1]).toContain("RM 58.00");
    const search = screen.getByRole("searchbox", { name: "Search table or order number" });
    fireEvent.change(search, { target: { value: "a03" } });
    expect(rows()).toHaveLength(1);
    const orderNo = a04.bills[1]!.orders[0]!.orderNo;
    fireEvent.change(search, { target: { value: `#${orderNo}` } });
    expect(rows()).toHaveLength(1);
    expect(rows()[0]).toContain("Table A04");
    fireEvent.change(search, { target: { value: "Z9" } });
    expect(screen.getByText("No open table or order goes by that number.")).toBeVisible();
  });

  it("chooses nothing where there are several bills, and says what stays unpaid", async () => {
    const page = await open(`${BILLS}?table=${a04.id}`);
    expect(bill(1)).not.toBeChecked();
    expect(bill(2)).not.toBeChecked();
    expect(details().getByRole("button", { name: "Select a bill" })).toBeDisabled();
    fireEvent.click(bill(1));
    expect(screen.getByTestId("bills-total")).toHaveTextContent("RM 34.00");
    expect(details().getByText("Bill 2, RM 24.00, stays unpaid.")).toBeVisible();
    tap("Select all");
    expect(screen.getByTestId("bills-total")).toHaveTextContent("RM 58.00");
    fireEvent.click(bill(1));
    tap("Continue to payment");
    await settle();
    expect(page.url()).toContain(PAY);
    expect(amount()).toBe("RM 24.00");
    expect(due()).toHaveTextContent("Bill 1, RM 34.00, stays unpaid.");
  });

  it("chooses the only bill of a table by itself, and says whose it is", async () => {
    await open(`${BILLS}?table=${a03.id}`);
    expect(bill(1)).toBeChecked();
    expect(details().getByText(/Jia Hui/)).toBeVisible();
  });

  it("asks before it goes on with a bill that is not the same any more", async () => {
    const page = await open(`${BILLS}?table=${a03.id}`);
    // Nothing rang, so this page does not know.
    orderMore(a03, 1, { toast: 1 });
    tap("Continue to payment");
    await settle();
    expect(dialog()).toHaveAccessibleName("Bill 1 has changed");
    expect(dialog()).toHaveTextContent("1× Honey Milk Toast+RM 18.00");
    expect(dialog()).toHaveTextContent("Total beforeRM 28.00");
    tapIn("Continue with RM 46.00");
    await settle();
    expect(page.url()).toContain(PAY);
    expect(amount()).toBe("RM 46.00");
  });

  it("shows a bill that somebody else is taking money for, and leaves it alone", async () => {
    const payment = makePayment({ cashier: "Jia Wei", bills: [ids(a04)[1]!], amount: 2400 });
    fake.payments.set(payment.id, payment);
    a04.bills[1]!.payment = { id: payment.id, cashier: "Jia Wei", mine: false };
    const page = await open(`${BILLS}?table=${a04.id}`);
    expect(details().getAllByRole("checkbox")).toHaveLength(1);
    expect(details().queryByRole("button", { name: "Select all" })).toBeNull();
    expect(details().getByText("Jia Wei is taking the payment")).toBeVisible();
    fireEvent.click(details().getByRole("link", { name: "Open payment" }));
    await settle();
    expect(page.url()).toContain(payment.id);
    expect(desk().getByText("Waiting for card")).toBeVisible();
  });

  it("adds the open items to one of the bills, as that customer's", async () => {
    openHere({ toast: 1 });
    a04.bills[0]!.member = { id: OTHER_MEMBER, name: "Jia Hui" };
    fake.counterMembers.set("0123334821", [{ ...JIA_HUI, id: OTHER_MEMBER }]);
    const page = await open(`${BILLS}?table=${a04.id}&add=true`);
    fireEvent.click(details().getByRole("radio", { name: /^Bill 1 / }));
    tap("Add items to Bill 1");
    await settle();
    expect(page.url()).toBe(CASHIER);
    expect(opened()).toMatchObject({
      mode: "dinein",
      lines: { toast: 1 },
      bill: { id: ids(a04)[0], tableNo: "A04", guest: false },
      memberId: OTHER_MEMBER,
    });
  });

  it("is only for whoever takes payments", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    await open(BILLS);
    expect(screen.getByText(/isn't part of your role/)).toBeVisible();
    expect(fake.asked.get("bills")).toBeUndefined();
  });
});

describe("cash", () => {
  const payFor = (table: OpenTable, count = 1) =>
    open(`${PAY}?bills=${encodeURIComponent(JSON.stringify(ids(table).slice(0, count)))}`);

  it("is typed like at every till, and says what is missing or comes back", async () => {
    await payFor(a04);
    const confirm = () => desk().getAllByRole("button").at(-1)!;
    expect(confirm()).toBeDisabled();
    typeCash("3 0 00");
    expect(said("Cash received")).toBe("RM 30.00");
    expect(said("Still needed")).toBe("RM 4.00");
    expect(confirm()).toHaveTextContent("RM 4.00 short");
    for (let turn = 0; turn < 4; turn++) tap(DELETE);
    typeCash("1 5 0 00 0");
    expect(said("Change due")).toBe("RM 1466.00");
    tap("RM 50");
    expect(said("Change due")).toBe("RM 16.00");
    tap("Exact");
    expect(said("Change due")).toBe("RM 0.00");
    expect(confirm()).toBeEnabled();
    // An amount that was tapped as a whole goes as a whole.
    tap(DELETE);
    expect(said("Cash received")).toBe("RM 0.00");
    // Real keys do the same.
    for (const key of ["4", "0", "0", "0"]) fireEvent.keyDown(window, { key });
    expect(said("Change due")).toBe("RM 6.00");
  });

  it("pays one bill, says how much to give back, and goes on with the table", async () => {
    const page = await payFor(a04);
    tap("RM 50");
    tap("Confirm cash payment");
    await settle();
    expect(requests()).toEqual([
      {
        branchId: klcc.id,
        requestId: expect.any(String),
        method: "cash",
        expected: 3400,
        received: 5000,
        what: { bills: [ids(a04)[0]] },
      },
    ]);
    expect(screen.getByTestId("give-change")).toHaveTextContent("RM 16.00");
    expect(desk().getByText("Received RM 50.00 cash for RM 34.00")).toBeVisible();
    expect(due()).toHaveTextContent("Bill 2, RM 24.00, is still unpaid.");
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    tap("Done");
    await settle();
    expect(page.url()).toBe(`${BILLS}?table=${a04.id}`);
    expect(details().getByText("Bill 1 is paid. Table A04 stays open for the rest.")).toBeVisible();
    expect(bill(2)).not.toBeChecked();
  });

  it("goes back to the cashier's page once the whole table has paid", async () => {
    const page = await payFor(a04, 2);
    expect(amount()).toBe("RM 58.00");
    tap("Exact");
    tap("Confirm cash payment");
    await settle();
    expect(screen.queryByTestId("give-change")).toBeNull();
    tap("Done");
    await settle();
    expect(page.url()).toBe(CASHIER);
  });

  it("asks again when the amount changed just before, and only then takes the money", async () => {
    await payFor(a03);
    fake.startPayment.mockImplementationOnce(async () => {
      orderMore(a03, 1, { toast: 1 });
      return { result: "changed", amount: 4600 };
    });
    tap("RM 50");
    tap("Confirm cash payment");
    await settle();
    expect(dialog()).toHaveAccessibleName("Bill 1 has changed");
    tapIn("Continue with RM 46.00");
    // What the customer gave is counted again.
    expect(said("Cash received")).toBe("RM 0.00");
    tap("RM 100");
    tap("Confirm cash payment");
    await settle();
    const [first, second] = requests() as { requestId: string; expected: number }[];
    expect(second).toMatchObject({ expected: 4600, received: 10000 });
    expect(second!.requestId).not.toBe(first!.requestId);
    expect(screen.getByTestId("give-change")).toHaveTextContent("RM 54.00");
  });

  it("tells when another cashier was faster", async () => {
    const page = await payFor(a03);
    fake.startPayment.mockImplementationOnce(async () => {
      fake.openTables = [a04];
      return { result: "paid" };
    });
    tap("Exact");
    tap("Confirm cash payment");
    await settle();
    expect(page.url()).toBe(BILLS);
    expect(await screen.findByText(/^This bill isn't open any more/)).toBeVisible();
  });
});

describe("a card or DuitNow QR", () => {
  const payFor = (table: OpenTable) =>
    open(`${PAY}?bills=${encodeURIComponent(JSON.stringify([ids(table)[0]]))}`);

  it("waits for the terminal, and is paid when the server says so", async () => {
    openBank({ points: 28 });
    await payFor(a03);
    pickMethod("Card");
    await settle();
    expect(requests()).toMatchObject([{ method: "card", expected: 2800, received: null }]);
    expect(desk().getByText("Waiting for card")).toBeVisible();
    expect(desk().getByText("RM 28.00 sent to the terminal")).toBeVisible();
    // No other way of paying before this one is over.
    expect(desk().getByRole("radio", { name: "Cash" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.click(within(screen.getByTestId("demo-answers")).getByText("Approve"));
    await settle();
    expect(desk().getByText("Payment complete")).toBeVisible();
    expect(screen.getByTestId("earned")).toHaveTextContent("Jia Hui earned points");
    expect(screen.getByTestId("earned")).toHaveTextContent("Balance is now 148 points");
    expect(fake.startPayment).toHaveBeenCalledTimes(1);
  });

  it("offers another try or another way after the bank said no", async () => {
    await payFor(a03);
    pickMethod("Card");
    await settle();
    tap("Decline");
    await settle();
    expect(desk().getByText("Card declined")).toBeVisible();
    expect(desk().getByText("No money was taken.")).toBeVisible();
    tap("Try card again");
    await settle();
    expect(desk().getByText("Waiting for card")).toBeVisible();
    tap("Decline");
    await settle();
    tap("Pay by cash");
    await settle();
    tap("Exact");
    tap("Confirm cash payment");
    await settle();
    expect(desk().getByText("Payment complete")).toBeVisible();
    const sent = requests() as { requestId: string; method: string }[];
    expect(sent.map(({ method }) => method)).toEqual(["card", "card", "cash"]);
    expect(new Set(sent.map(({ requestId }) => requestId)).size).toBe(3);
  });

  it("can be called off, and then it can be paid in any way", async () => {
    const page = await payFor(a03);
    pickMethod("DuitNow QR");
    await settle();
    expect(desk().getByText("Scan to pay RM 28.00")).toBeVisible();
    tap("Cancel payment");
    await settle();
    expect(await screen.findByText("The payment is cancelled. No money was taken.")).toBeVisible();
    expect(page.url()).toContain("bills=");
    expect(said("Cash received")).toBe("RM 0.00");
    expect(desk().getByRole("radio", { name: "Card" })).toBeEnabled();
  });

  it("counts down until the QR code is over", async () => {
    holdTheClock();
    await payFor(a03);
    pickMethod("DuitNow QR");
    await pass(100);
    expect(desk().getByText(/expires in 2:00/)).toBeVisible();
    await pass(61_000);
    expect(desk().getByText(/expires in 0:5\d/)).toBeVisible();
    const [payment] = [...fake.payments.values()] as CounterPayment[];
    update(payment!, { state: "expired" });
    // The page asks by itself, also when nothing rings.
    await pass(3_000);
    expect(desk().getByText("This QR code has expired")).toBeVisible();
    expect(desk().getByRole("button", { name: "Show a new QR code" })).toBeEnabled();
  });

  it("is only looked at while nobody knows whether it worked, also after a refresh", async () => {
    let page = await payFor(a03);
    pickMethod("Card");
    await settle();
    tap(/Lose signal, then approve/);
    await settle();
    const nothingToCharge = () => {
      expect(desk().getByText("We're checking this payment")).toBeVisible();
      expect(desk().getByText("Don't charge the customer again yet.")).toBeVisible();
      expect(desk().queryByRole("radio")).toBeNull();
      expect(screen.queryByRole("button", { name: /Back|Cancel/ })).toBeNull();
    };
    nothingToCharge();
    page = await open(page.url());
    nothingToCharge();
    // The bill itself leads here too.
    page = await payFor(a03);
    nothingToCharge();
    expect(page.url()).toContain("payment=");
    expect(fake.startPayment).toHaveBeenCalledTimes(1);

    tap("Ask a manager");
    const [payment] = [...fake.payments.values()] as CounterPayment[];
    expect(dialog()).toHaveTextContent("RM 28.00");
    expect(dialog()).toHaveTextContent(payment!.id.slice(0, 8).toUpperCase());
    fireEvent.click(within(dialog()).getByText("Close"));
    bankSays(payment!);
    tap("Check now");
    await settle();
    expect(desk().getByText("Payment complete")).toBeVisible();
  });
});

it("sends a payment again under the same number when the answer got lost", async () => {
  holdTheClock();
  await open(`${PAY}?bills=${encodeURIComponent(JSON.stringify(ids(a03)))}`);
  const arrives = fake.startPayment.getMockImplementation()!;
  let result: unknown;
  // It arrived, but nobody here got to know.
  fake.startPayment.mockImplementationOnce(async (request) => {
    result = await arrives(request);
    throw new Error("No connection");
  });
  fake.startPayment.mockImplementationOnce(async () => {
    throw new Error("No connection");
  });
  fake.startPayment.mockImplementation(async () => result);
  tap("RM 30");
  tap("Confirm cash payment");
  await pass(100);
  expect(desk().getByText("Don't charge the customer again yet.")).toBeVisible();
  expect(desk().queryByRole("button", { name: "Confirm cash payment" })).toBeNull();
  await pass(9_500);
  await pass(9_500);
  expect(desk().getByText("Payment complete")).toBeVisible();
  expect(screen.getByTestId("give-change")).toHaveTextContent("RM 2.00");
  const sent = requests() as { requestId: string }[];
  expect(sent).toHaveLength(3);
  expect(new Set(sent.map(({ requestId }) => requestId)).size).toBe(1);
});

describe("a takeaway order", () => {
  const RM_75 = { bun: 1, cookies: 1, toast: 2 };
  const jiahui = () => {
    fake.counterMembers.set("0123334821", [JIA_HUI]);
    return openHere(RM_75, { memberId: JIA_HUI.id, couponId: JIA_HUI.coupons[0]!.id });
  };

  it("costs RM 70 with a RM 5 coupon, and makes room for the next one", async () => {
    openBank({ points: 70 });
    const order = jiahui();
    const page = await open(CASHIER);
    fireEvent.click(await screen.findByRole("button", { name: /^Charge RM 70.00/ }));
    await settle();
    expect(page.url()).toBe(PAY);
    expect(due()).toHaveTextContent("Subtotal");
    expect(due()).toHaveTextContent("−RM 5.00");
    tap("RM 100");
    expect(said("Change due")).toBe("RM 30.00");
    tap("Confirm cash payment");
    await settle();
    expect(requests()).toMatchObject([
      { expected: 7000, received: 10000, what: { order: { id: order.id, lines: RM_75 } } },
    ]);
    expect(screen.getByTestId("earned")).toHaveTextContent("Balance is now 190 points");
    expect(opened()).toMatchObject({ lines: {}, memberId: null, couponId: null });
    tap("Done");
    await settle();
    expect(page.url()).toBe(CASHIER);
  });

  it("cannot be changed or charged twice while it is being paid", async () => {
    const order = jiahui();
    await open(PAY);
    pickMethod("Card");
    await settle();
    const [payment] = [...fake.payments.values()] as CounterPayment[];
    (fake.counter as CounterInfo).payments = [
      {
        id: payment!.id,
        state: "waiting",
        method: "card",
        amount: 7000,
        cashier: "Mei Lin",
        cartId: order.id,
      } as CounterInfo["payments"][number],
    ];
    let page = await open(CASHIER);
    const here = within(screen.getByTestId("open-order"));
    expect(here.queryByRole("button", { name: /^(Charge|Hold$)/ })).toBeNull();
    fireEvent.click(here.getByRole("button", { name: "Add: Mochi Red Bean Bun" }));
    expect(await screen.findByText("This order is being paid for.", { selector: "[data-title]" }));
    expect(opened()!.lines).toEqual(RM_75);
    fireEvent.click(here.getByRole("link", { name: "Open payment" }));
    await settle();
    expect(page.url()).toBe(`${PAY}?payment=${payment!.id}`);
    // The address of a new payment leads to the one that is running.
    page = await open(PAY);
    expect(page.url()).toBe(`${PAY}?payment=${payment!.id}`);
    expect(fake.startPayment).toHaveBeenCalledTimes(1);
  });

  it("goes back to the order when the server cannot sell it like that", async () => {
    openHere({ toast: 1 });
    fake.startPayment.mockResolvedValue({ result: "unsold", dishes: ["toast"] });
    const page = await open(PAY);
    tap("Exact");
    tap("Confirm cash payment");
    await settle();
    expect(page.url()).toBe(CASHIER);
    expect(opened()!.lines).toEqual({ toast: 1 });
  });
});

it("points to payments that somebody left before they were over", async () => {
  const payment = makePayment({ state: "checking", method: "duitnow", amount: 2400 });
  fake.payments.set(payment.id, payment);
  (fake.counter as CounterInfo).payments = [
    { ...payment, cashier: "Jia Wei" } as unknown as CounterInfo["payments"][number],
  ];
  const page = await open(CASHIER);
  const note = screen.getByTestId("open-payment");
  expect(note).toHaveTextContent("RM 24.00 is still being checked. Don't charge it again.");
  expect(note).toHaveTextContent("Jia Wei");
  fireEvent.click(note);
  await settle();
  expect(page.url()).toContain(payment.id);
  // It is over at the server, which rings.
  update(payment, { state: "declined" });
  await ringBell();
  expect(desk().getByText("Payment declined")).toBeVisible();
});
