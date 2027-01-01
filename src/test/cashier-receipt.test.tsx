import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OpenTable } from "@/lib/counter-pay";
import type { CopyRequest } from "@/lib/receipt.server";

import { fake, klcc, open, settle, staffAt, tap, worksAs } from "./app";
import { openBank } from "./counter-bank";
import { makeBilled, makeCounterBill, makeOpenTable, makeReceipt } from "./counter-data";
import { ago, startOver } from "./staff-data";

const PAID = "f0000000-0000-4000-8000-000000000001";
const RECEIPT = `/staff/cashier/receipt/${PAID}`;
const LATTE = "latte|shot:single|sugar:100";
const PEACH = "peach|ice:less|sugar:70|topping:none";
const NO_PAPER = "The printer has no paper";
const NO_EMAIL = "The email can't be sent";

const print = vi.fn();
let printed: string[] = [];
beforeEach(() => {
  startOver();
  worksAs(staffAt([klcc, "cashier"]));
  openBank();
  printed = [];
  print.mockReset();
  print.mockImplementation(() => {
    printed.push(document.querySelector("[data-print-sheet]")?.textContent ?? "nothing");
  });
  vi.stubGlobal("print", print);
  fake.receipts.set(
    PAID,
    makeReceipt(
      [
        {
          points: 70,
          orders: [
            makeBilled(
              { [LATTE]: 2, roll: 1, [PEACH]: 1 },
              {
                less: 5,
                mode: "takeaway",
                orderNo: "260615-0049",
                coupon: { title: null, amountOff: 5, source: "welcome" },
              },
            ),
          ],
        },
      ],
      { member: "Jia Hui", received: 10_000, change: 3000 },
    ),
  );
});

const desk = () => within(screen.getByTestId("receipt-desk"));
/** The one on the page; what is printed stands after it. */
const paper = () => screen.getAllByTestId("paper")[0]!.textContent;
const box = (name: string) => fireEvent.click(desk().getByRole("checkbox", { name }));
const button = (name: string) => desk().getByRole("button", { name });
const requests = () => fake.copies.map(({ request }) => request as CopyRequest);

describe("the receipt of a payment", () => {
  it("shows the paper with everything that was paid for", async () => {
    await open(RECEIPT);
    expect(paper()).toBe(
      "Mochi's Little KitchenKLCC, TakeawayT049" +
        "#260615-004915 Jun 2026, 12:00 PMCashier: Mei Lin" +
        "2×Little Bear Latte100% sugar · Single shotRM 44.00" +
        "1×Sea Salt Butter RollRM 12.001×Peach OolongLess ice · 70% sugar · No toppingRM 19.00" +
        "SubtotalRM 75.00Welcome RM 5 off−RM 5.00Total paidRM 70.00" +
        "Cash receivedRM 100.00ChangeRM 30.00Points earned70" +
        "Thank you for visiting!Demo receipt",
    );
    expect(desk().getByTestId("receipt-member").textContent).toBe(
      "Jia HuiLittle Bear+70 points, now 190",
    );
    expect(desk().getByText("j•••@example.com")).toBeTruthy();
    expect(desk().getByText("Ready")).toBeTruthy();
  });

  it("prints only the paper, and marks every copy after the first", async () => {
    await open(RECEIPT);
    await tap("Print receipt");
    await settle();
    expect(print).toHaveBeenCalledTimes(1);
    expect(printed[0]).toBe(paper());
    expect(printed[0]).not.toContain("REPRINT");
    expect(desk().getByText("Printed at 12:00 PM.")).toBeTruthy();
    await tap("Print copy");
    await settle();
    expect(print).toHaveBeenCalledTimes(2);
    expect(printed[1]).toContain("REPRINT, 15 Jun 2026, 12:00 PM");
    expect(paper()).toContain("REPRINT");
    expect(requests().map(({ way, later }) => [way, later])).toEqual([
      ["print", false],
      ["print", false],
    ]);
  });

  it("can be printed again when there was no paper, and never touches the payment", async () => {
    await open(RECEIPT);
    box(NO_PAPER);
    await tap("Print receipt");
    await settle();
    expect(print).not.toHaveBeenCalled();
    const alert = desk().getByRole("alert").textContent;
    expect(alert).toContain("Payment is complete, but the receipt didn't print");
    expect(alert).toContain("Don't charge again.");
    expect(desk().getByText("Out of paper")).toBeTruthy();
    // The email has nothing to do with the printer.
    await tap("Send receipt");
    await settle();
    expect(desk().getByText("Sent to j•••@example.com.")).toBeTruthy();
    box(NO_PAPER);
    await tap("Try printing again");
    await settle();
    expect(print).toHaveBeenCalledTimes(1);
    expect(desk().queryByRole("alert")).toBeNull();
    expect(printed[0]).not.toContain("REPRINT");
    expect(fake.startPayment).not.toHaveBeenCalled();
    expect(fake.actOnPayment).not.toHaveBeenCalled();
  });

  it("asks for the same copy again when the answer to it got lost", async () => {
    await open(RECEIPT);
    fake.trouble.set("copy", "fails");
    await tap("Print receipt");
    await settle();
    expect(screen.getByText(/No answer from the server/)).toBeTruthy();
    expect(print).not.toHaveBeenCalled();
    fake.trouble.clear();
    await tap("Print receipt");
    await settle();
    await tap("Print copy");
    await settle();
    const [first, second] = requests();
    expect(requests()).toHaveLength(2);
    expect(first!.requestId).not.toBe(second!.requestId);
  });

  it("sends it to another address, and says when that did not work", async () => {
    await open(RECEIPT);
    fireEvent.click(button("Edit"));
    const field = desk().getByLabelText("Customer's email");
    expect(button("Enter an email to send")).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: "wrong" } });
    expect(button("Enter an email to send")).toHaveProperty("disabled", true);
    fireEvent.change(field, { target: { value: " Somebody@Example.com " } });
    box(NO_EMAIL);
    await tap("Send receipt");
    await settle();
    expect(desk().getByRole("alert").textContent).toBe(
      "Email not sent. Check the address, then try again.",
    );
    expect(desk().getByText("Ready")).toBeTruthy();
    box(NO_EMAIL);
    await tap("Try sending again");
    await settle();
    expect(desk().queryByRole("alert")).toBeNull();
    expect(desk().getByText("Sent to S•••@Example.com.")).toBeTruthy();
    // Back to the member's own, which this page only knows in its hidden form.
    fireEvent.click(button("Use the member's email"));
    await tap("Send receipt");
    await settle();
    expect(requests().map(({ to }) => to)).toEqual([
      "Somebody@Example.com",
      "Somebody@Example.com",
      null,
    ]);
    expect(print).not.toHaveBeenCalled();
  });

  it("asks a guest for an address, and says what it is for", async () => {
    fake.receipts.set(PAID, makeReceipt([{ orders: [makeBilled({ roll: 1 })], tableNo: "A04" }]));
    await open(`${RECEIPT}?way=email`);
    expect(desk().queryByTestId("receipt-member")).toBeNull();
    expect(desk().getByText("Used only to send this receipt.")).toBeTruthy();
    expect(document.activeElement).toBe(desk().getByLabelText("Customer's email"));
    expect(paper()).toContain("KLCC, Table A04");
    expect(paper()).not.toContain("Points earned");
  });

  it("lists every round of a bill with its own number, and what the delivery cost", async () => {
    const rounds = [
      makeBilled({ roll: 1 }, { orderNo: "260615-0011", placedAt: ago(30) }),
      makeBilled({ bun: 2 }, { orderNo: "260615-0012", placedAt: ago(10) }),
    ];
    fake.receipts.set(PAID, makeReceipt([{ orders: rounds, tableNo: "A04" }], { method: "card" }));
    await open(RECEIPT);
    expect(paper()).toContain("2 rounds15 Jun 2026");
    expect(paper()).toContain("#260615-0011 · 11:30 AM1×Sea Salt Butter RollRM 12.00");
    expect(paper()).toContain("#260615-0012 · 11:50 AM2×Mochi Red Bean BunRM 30.00");
    expect(paper()).toContain("Total paidRM 42.00");
    expect(paper()).toContain("Payment methodCredit / Debit Card");
  });

  it("goes on with the table when somebody there still has to pay", async () => {
    const payment = { id: PAID, cashier: "Mei Lin", mine: true };
    const table: OpenTable = makeOpenTable("A04", [
      makeCounterBill(1, [makeBilled({ roll: 1 })], { paidAt: ago(0), payment }),
      makeCounterBill(2, [makeBilled({ roll: 2 })]),
    ]);
    fake.openTables = [table];
    const page = await open(RECEIPT);
    await tap("Done");
    await settle();
    expect(page.url()).toBe(`/staff/cashier/bills?table=${table.id}`);
  });

  it("goes back to the cashier's page when nobody has to", async () => {
    const page = await open(RECEIPT);
    await tap("Done");
    await settle();
    expect(page.url()).toBe("/staff/cashier");
  });

  it("says so when there is none, or it cannot be loaded", async () => {
    await open("/staff/cashier/receipt/f0000000-0000-4000-8000-0000000000ff");
    expect(screen.getByText("There is no receipt for this.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Print receipt" })).toBeNull();
  });
});

describe("a receipt from the order history", () => {
  const ORDER = "f0000000-0000-4000-8000-000000000002";
  beforeEach(() => {
    const online = makeBilled({ roll: 1 }, { mode: "delivery", orderNo: "260614-0007" });
    fake.receipts.set(
      ORDER,
      makeReceipt([{ orders: [{ ...online, total: 17 }] }], {
        cashier: null,
        method: "tng",
        received: null,
        change: null,
      }),
    );
  });

  it("is marked as a reprint from the start", async () => {
    const page = await open(`/staff/orders/${ORDER}/receipt`);
    expect(desk().getByText("Opened from order history")).toBeTruthy();
    expect(desk().getByText("This copy will be marked as a reprint.")).toBeTruthy();
    expect(paper()).toContain("REPRINT, 15 Jun 2026, 12:00 PM");
    expect(paper()).toContain("SubtotalRM 12.00Delivery feeRM 5.00Total paidRM 17.00");
    expect(paper()).toContain("Payment methodTouch 'n Go eWallet");
    expect(paper()).not.toContain("Cashier");
    await tap("Print copy");
    await settle();
    expect(printed[0]).toContain("REPRINT");
    expect(requests()).toMatchObject([{ way: "print", later: true }]);
    await tap("Done");
    await settle();
    expect(page.url()).toBe(`/staff/orders?state=history&order=${ORDER}`);
  });

  it("is not for the kitchen", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    await open(`/staff/orders/${ORDER}/receipt`);
    expect(screen.queryByTestId("paper")).toBeNull();
    expect(fake.asked.get("receipt")).toBeUndefined();
  });

  it("speaks Chinese", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    await open(`/staff/orders/${ORDER}/receipt`);
    expect(paper()).toContain("麻薯的小小厨房KLCC 店 · 外送重印，2026年6月15日 下午12:00");
    expect(desk().getByRole("button", { name: "打印副本" })).toBeTruthy();
  });
});
