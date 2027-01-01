import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { RefundOrder } from "@/lib/refund";
import type { AskRequest } from "@/lib/refund.server";

import {
  fake,
  holdTheClock,
  klcc,
  open,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { LATTE, makeRefundOrder, MANAGERS_PIN, openRefunds, PEACH, update } from "./refund-desk";
import { startOver } from "./staff-data";

let first: RefundOrder;
let page: string;
beforeEach(() => {
  startOver();
  worksAs(staffAt([klcc, "cashier"]));
  first = makeRefundOrder();
  page = `/staff/orders/${first.id}/refund`;
  openRefunds(first);
  vi.stubGlobal("print", vi.fn());
});

const desk = () => within(screen.getByTestId("refund-desk"));
const button = (name: string) => screen.getByRole("button", { name });
const press = async (name: string) => {
  tap(name);
  await settle();
};
const because = (reason: string) =>
  fireEvent.change(desk().getByLabelText("Reason"), { target: { value: reason } });
const some = () => fireEvent.click(desk().getByRole("radio", { name: "Partial refund" }));
const item = (name: RegExp) => fireEvent.click(desk().getByRole("checkbox", { name }));
const amount = () => screen.getByTestId("to-refund").textContent;
/** What a list says, line by line: "Points: 190 to 120". */
const facts = (where: HTMLElement) =>
  [...where.querySelectorAll("dl > div")].map(
    (row) => `${row.querySelector("dt")?.textContent}: ${row.querySelector("dd")?.textContent}`,
  );
const asked = (): AskRequest[] => fake.askRefund.mock.calls.map(([{ data }]) => data);
const type = (pin: string) => {
  for (const digit of pin) tap(digit);
};
const approve = async (pin = MANAGERS_PIN, sum = "RM 70.00") => {
  type(pin);
  await press(`Approve ${sum}`);
};
/** Asks for all of it back, up to the manager's PIN. */
const request = async (reason = "quality") => {
  because(reason);
  await press("Request manager approval");
};

describe("a full refund in cash", () => {
  it("shows what was paid for, and what it will change", async () => {
    await open(page);
    const order = screen.getByTestId("refund-order");
    expect(order.textContent).toContain("Takeaway #260615-0049");
    expect(order.textContent).toContain("15 Jun 2026, 11:40 AM, by Mei Lin");
    expect(order.textContent).toContain("Jia HuiLittle Bear190 points");
    expect(order.textContent).toContain("Paid by cashRM 70.00");
    expect(within(order).getAllByTestId("refund-line")).toHaveLength(3);
    expect(facts(screen.getByTestId("refund-desk"))).toEqual([
      "Refund method: Cash, same as payment",
      "Jia Hui's points: 190 to 120",
      "Welcome RM 5 off: Returned to Jia Hui",
    ]);
    expect(amount()).toBe("RM 70.00");
    // It says what is missing instead of doing nothing.
    expect(button("Choose a reason")).toHaveProperty("disabled", true);
    // Only a delivery can fail to arrive.
    expect(desk().queryByRole("option", { name: "Order not delivered" })).toBeNull();
  });

  it("needs a manager's PIN and then the cash, and ends with a receipt", async () => {
    await open(page);
    await request();
    expect(asked()).toMatchObject([
      { branchId: klcc.id, items: null, reason: "quality", expected: 7000 },
    ]);
    const dialog = screen.getByRole("dialog", { name: "Manager approval" });
    expect(dialog.textContent).toContain("Full refundRM 70.00");
    expect(facts(dialog)).toEqual([
      "Order: #260615-0049",
      "Requested by: Mei Lin",
      "Reason: Quality problem",
      "Refund method: Cash",
      "Jia Hui's points: 190 to 120",
      "Welcome RM 5 off: Returned to Jia Hui",
    ]);
    expect(within(dialog).getByRole("button", { name: "Enter manager PIN" })).toHaveProperty(
      "disabled",
      true,
    );
    await approve();
    const cash = screen.getByRole("alertdialog", { name: "Return the cash" });
    expect(cash.textContent).toContain("Approved by Hana at 12:00 PM");
    expect(cash.textContent).toContain("Give Jia HuiRM 70.00");
    // Nothing has changed yet.
    expect((fake.refundOrder as RefundOrder).member?.points).toBe(190);
    expect(screen.queryByText("Refund complete")).toBeNull();

    await press("Cash returned");
    expect(screen.getByRole("heading", { name: "Refund complete" })).toBeTruthy();
    expect(screen.getByText("RM 70.00 returned in cash")).toBeTruthy();
    expect(facts(screen.getByTestId("receipt-desk"))).toEqual([
      "Order #260615-0049: Refunded",
      "Jia Hui's points: 120",
      "Welcome RM 5 off: Ready to use",
      "Approved by: Hana",
    ]);
    expect(screen.getByTestId("paper").textContent).toContain("Cash refundedRM 70.00");
    await press("Print receipt");
    expect(screen.getByText("Printed at 12:00 PM.")).toBeTruthy();
    expect(fake.copies).toMatchObject([{ request: { way: "print", later: false } }]);
  });

  it("sends the receipt by email, and says so when it could not be printed", async () => {
    await open(page);
    await request();
    await approve();
    await press("Cash returned");
    fireEvent.click(screen.getByRole("checkbox", { name: "The printer has no paper" }));
    await press("Print receipt");
    expect(screen.getByRole("alert").textContent).toContain("receipt didn't print");
    expect(button("Try printing again")).toBeTruthy();
    await press("Email receipt");
    fireEvent.change(screen.getByLabelText("Customer's email"), {
      target: { value: "someone@example.com" },
    });
    await press("Send receipt");
    expect(screen.getByText("Sent to s•••@example.com.")).toBeTruthy();
  });

  it("gives a guest the money and speaks of no points", async () => {
    openRefunds(makeRefundOrder({ member: null, coupon: null, discount: 0 }));
    await open(page);
    expect(facts(screen.getByTestId("refund-desk"))).toEqual([
      "Refund method: Cash, same as payment",
    ]);
    await request();
    await approve();
    expect(screen.getByRole("alertdialog").textContent).toContain("Give the customer");
  });

  it("leaves points alone that were never given", async () => {
    openRefunds(
      makeRefundOrder({ member: { ...makeRefundOrder().member!, points: 120, earned: "pending" } }),
    );
    await open(page);
    expect(facts(screen.getByTestId("refund-desk"))[1]).toBe("Jia Hui's points: 70 won't be added");
  });
});

describe("a partial refund", () => {
  it("takes the share of the coupon off, and rounds cash to 5 sen", async () => {
    await open(page);
    some();
    expect(amount()).toBe("RM 0.00");
    expect(button("Choose items")).toHaveProperty("disabled", true);
    item(/^Peach Oolong/);
    because("wrong_item");
    expect(facts(screen.getByTestId("refund-desk"))).toEqual([
      "Peach Oolong: RM 19.00",
      "Share of the coupon: −RM 1.27",
      "Cash rounding: +RM 0.02",
      "Jia Hui's points: 190 to 172",
      "Welcome RM 5 off: Stays used",
    ]);
    expect(amount()).toBe("RM 17.75");
    await press("Request manager approval");
    expect(asked()).toMatchObject([
      { items: { [PEACH]: 1 }, reason: "wrong_item", expected: 1775 },
    ]);
    expect(facts(screen.getByRole("dialog"))).toContain("Items: 1× Peach Oolong");
    await approve(MANAGERS_PIN, "RM 17.75");
    await press("Cash returned");
    expect(facts(screen.getByTestId("receipt-desk"))).toEqual([
      "Order #260615-0049: Partly refunded",
      "Jia Hui's points: 172",
      "Welcome RM 5 off: Stays used",
      "Approved by: Hana",
    ]);
  });

  it("counts how many of an item, never more than there are", async () => {
    await open(page);
    some();
    item(/^Little Bear Latte/);
    const several = within(desk().getByRole("group", { name: "Little Bear Latte" }));
    expect(amount()).toBe("RM 20.55");
    fireEvent.click(several.getByRole("button", { name: "Add: Little Bear Latte" }));
    expect(amount()).toBe("RM 41.05");
    expect(several.getByRole("button", { name: "Add: Little Bear Latte" })).toHaveProperty(
      "disabled",
      true,
    );
    because("quality");
    await press("Request manager approval");
    expect(asked()).toMatchObject([{ items: { [LATTE]: 2 } }]);
  });

  it("gives the coupon back once everything is chosen", async () => {
    await open(page);
    some();
    item(/^Peach Oolong/);
    item(/^Sea Salt Butter Roll/);
    item(/^Little Bear Latte/);
    expect(facts(screen.getByTestId("refund-desk"))).toContain("Welcome RM 5 off: Stays used");
    fireEvent.click(desk().getByRole("button", { name: "Add: Little Bear Latte" }));
    expect(facts(screen.getByTestId("refund-desk"))).toContain(
      "Welcome RM 5 off: Returned to Jia Hui",
    );
    expect(amount()).toBe("RM 70.00");
  });

  it("lists what was given back before, and offers only what is left", async () => {
    const { ask, complete } = openRefunds(first);
    const before = ask({
      ...{ items: { [PEACH]: 1 }, reason: "wrong_item", otherOrderNo: "", note: "" },
      ...{ expected: 1775, requestId: "f1000000-0000-4000-8000-000000000001", orderId: first.id },
    });
    if (before.result !== "asked") throw new Error(before.result);
    complete({ ...before.refund, approvedBy: "Hana" });
    await open(page);
    const order = within(screen.getByTestId("refund-order"));
    expect(order.getByText("Partly refunded")).toBeTruthy();
    expect(order.getByTestId("refund-before").textContent).toBe(
      "Refunded 15 Jun 2026, 12:00 PM−RM 17.75",
    );
    expect(order.getByRole("link").getAttribute("href")).toBe(
      `/staff/orders/${first.id}/receipt?refund=${before.refund.id}`,
    );
    expect(order.getByTestId("left-to-refund").textContent).toBe("RM 52.25");
    expect(amount()).toBe("RM 52.25");
    some();
    expect(desk().getByRole("checkbox", { name: /^Peach Oolong/ })).toHaveProperty(
      "disabled",
      true,
    );
  });
});

describe("why it is given back", () => {
  it("names the other order when it was ordered twice", async () => {
    await open(page);
    because("duplicate");
    const other = () => desk().getByLabelText("Other order") as HTMLInputElement;
    // The day is there already.
    expect(other().value).toBe("260615-");
    expect(button("Enter the other order")).toHaveProperty("disabled", true);
    fireEvent.change(other(), { target: { value: "260615-9999" } });
    await press("Request manager approval");
    expect(desk().getByRole("alert").textContent).toBe("There's no such order at this branch.");
    fireEvent.change(other(), { target: { value: "260615-0050" } });
    expect(desk().queryByRole("alert")).toBeNull();
    await press("Request manager approval");
    expect(facts(screen.getByRole("dialog"))).toContain("Reason: Duplicate of #260615-0050");
  });

  it("can have a note for anything else", async () => {
    await open(page);
    because("other");
    fireEvent.change(desk().getByLabelText("Note (optional)"), {
      target: { value: "  The bag broke " },
    });
    await press("Request manager approval");
    expect(asked()).toMatchObject([{ reason: "other", note: "The bag broke" }]);
    expect(facts(screen.getByRole("dialog"))).toContain("ReasonThe bag broke: Something else");
  });
});

describe("the manager's PIN", () => {
  beforeEach(async () => {
    await open(page);
    await request();
  });
  const message = () => screen.getByTestId("pin-message").textContent;
  const dots = () => screen.getByTestId("pin-dots").getAttribute("aria-label");

  it("says how many tries are left, and takes none after the last", async () => {
    expect(message()).toBe("Approves this refund only.");
    for (const left of ["4 tries", "3 tries", "2 tries", "1 try"]) {
      await approve("000000");
      expect(message()).toBe(`Wrong PIN. ${left} left.`);
      expect(dots()).toBe("0 of 6 digits entered");
    }
    await approve("000000");
    expect(message()).toBe("Too many wrong PINs. Try again in 15 minutes.");
    fireEvent.keyDown(window, { key: "1" });
    expect(dots()).toBe("0 of 6 digits entered");
    expect(button("1")).toHaveProperty("disabled", true);
  });

  it("is typed on a keyboard too, and can be put right", async () => {
    for (const key of ["5", "8", "0", "3", "1", "9"]) fireEvent.keyDown(window, { key });
    expect(document.activeElement?.textContent).toBe("Approve RM 70.00");
    fireEvent.keyDown(window, { key: "Backspace" });
    expect(dots()).toBe("5 of 6 digits entered");
    tap("6");
    await press("Approve RM 70.00");
    expect(screen.getByRole("alertdialog", { name: "Return the cash" })).toBeTruthy();
  });

  it("is forgotten after 15 seconds, and when the window is closed", async () => {
    holdTheClock();
    type("580");
    await pass(14_000);
    expect(dots()).toBe("3 of 6 digits entered");
    await pass(1_500);
    expect(dots()).toBe("0 of 6 digits entered");
    type("5803");
    tap("Close");
    tap("Enter manager PIN");
    expect(dots()).toBe("0 of 6 digits entered");
  });

  it("is asked for again when the answer got lost, and nothing was approved", async () => {
    fake.approveRefund.mockRejectedValueOnce(new Error("offline"));
    await approve();
    expect(screen.getByText(/No answer from the server/)).toBeTruthy();
    expect(message()).toBe("Approves this refund only.");
    expect(dots()).toBe("0 of 6 digits entered");
    await approve();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
  });
});

describe("a refund that is not over", () => {
  it("cannot be approved by whoever asked for it", async () => {
    openRefunds(first, { asker: "Hana" });
    await open(page);
    await request();
    await approve();
    expect(screen.getByTestId("pin-message").textContent).toBe(
      "Whoever asked for a refund can't approve it. Another manager has to.",
    );
  });

  it("goes back to what was chosen when the request is cancelled", async () => {
    await open(page);
    some();
    item(/^Peach Oolong/);
    because("quality");
    await press("Request manager approval");
    tap("Close");
    expect(screen.getByTestId("refund-state").textContent).toBe("Waiting for approval");
    await press("Cancel request");
    expect(amount()).toBe("RM 17.75");
    await press("Request manager approval");
    // Another request, although nothing about it is different.
    const [one, two] = asked();
    expect(two).toEqual({ ...one, requestId: expect.any(String) });
    expect(two!.requestId).not.toBe(one!.requestId);
  });

  it("gives nothing back when it is cancelled after it was approved", async () => {
    await open(page);
    await request();
    await approve();
    await press("Cancel refund");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByText("Refund cancelled. Nothing was given back.")).toBeTruthy();
    expect(button("Request manager approval")).toBeTruthy();
    expect((fake.refundOrder as RefundOrder).member?.points).toBe(190);
  });

  it("can be gone on with by another cashier, also later", async () => {
    const { ask } = openRefunds(first, { asker: "Jia Wei" });
    ask({
      ...{ items: null, reason: "sold_out", otherOrderNo: "", note: "", expected: 7000 },
      ...{ requestId: "f1000000-0000-4000-8000-000000000002", orderId: first.id },
    });
    await open(page);
    // No window opens by itself for what somebody else is doing.
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(facts(screen.getByTestId("refund-desk"))).toContain("Requested by: Jia Wei");
    tap("Enter manager PIN");
    await approve();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.getByTestId("refund-state").textContent).toBe("Approved by Hana at 12:00 PM");
    tap("Return the cash");
    await press("Cash returned");
    expect(screen.getByText("Refund complete")).toBeTruthy();
  });

  it("appears when somebody else asked at the same moment", async () => {
    await open(page);
    const { ask } = openRefunds(fake.refundOrder as RefundOrder, { asker: "Jia Wei" });
    ask({
      ...{ items: null, reason: "quality", otherOrderNo: "", note: "", expected: 7000 },
      ...{ requestId: "f1000000-0000-4000-8000-000000000003", orderId: first.id },
    });
    await request();
    expect(screen.getByText("Somebody asked for a refund of this order already.")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(facts(screen.getByTestId("refund-desk"))).toContain("Requested by: Jia Wei");
  });

  it("ends here too when it was finished on another device", async () => {
    await open(page);
    await request();
    const { complete } = openRefunds(fake.refundOrder as RefundOrder);
    complete({ ...(fake.refundOrder as RefundOrder).refunds[0]!, approvedBy: "Hana" });
    await ringBell();
    expect(screen.getByText("Refund complete")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks once when the answer got lost", async () => {
    await open(page);
    fake.askRefund.mockRejectedValueOnce(new Error("offline"));
    await request();
    expect(screen.getByText(/No answer from the server/)).toBeTruthy();
    await press("Request manager approval");
    const [one, two] = asked();
    expect(two!.requestId).toBe(one!.requestId);
  });

  it("shows the new amount when it changed meanwhile", async () => {
    await open(page);
    fake.refundOrder = {
      ...first,
      base: { ...first.base!, refunded: 1775, done: { [PEACH]: 1 } },
    };
    await request();
    expect(
      screen.getByText("What can be refunded has changed. Please check it again."),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(amount()).toBe("RM 52.25");
  });
});

describe("back to a card", () => {
  beforeEach(() => {
    openRefunds(makeRefundOrder({ base: { ...first.base!, method: "card" } }));
  });

  it("waits for the bank, and tries again when it refused", async () => {
    await open(page);
    expect(facts(screen.getByTestId("refund-desk"))[0]).toBe(
      "Refund method: Card, same as payment",
    );
    await request();
    await approve();
    // There is no cash to hand over.
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(desk().getByRole("heading").textContent).toBe("Refunding RM 70.00");
    expect(screen.getByTestId("demo-answers").textContent).toContain("Demo:");
    await press("Decline");
    expect(desk().getByRole("heading").textContent).toBe("The refund didn't go through");
    expect((fake.refundOrder as RefundOrder).member?.points).toBe(190);
    await press("Try again");
    await press("Approve");
    expect(screen.getByText("RM 70.00 returned to the card")).toBeTruthy();
    expect(fake.approveRefund).toHaveBeenCalledTimes(1);
  });

  it("offers nothing else while nobody knows what the bank did", async () => {
    holdTheClock();
    await open(page);
    await request();
    await approve();
    await press("Lose signal, then approve");
    expect(desk().getByRole("heading").textContent).toBe("We're checking this refund");
    expect(desk().getByText("Don't give the money back another way yet.")).toBeTruthy();
    expect(desk().getAllByRole("button")).toHaveLength(1);
    const { complete } = openRefunds(fake.refundOrder as RefundOrder);
    complete({ ...(fake.refundOrder as RefundOrder).refunds[0]!, silentUntil: null });
    await pass(11_000);
    expect(screen.getByText("Refund complete")).toBeTruthy();
  });

  it("rounds nothing", async () => {
    await open(page);
    some();
    item(/^Peach Oolong/);
    expect(amount()).toBe("RM 17.73");
  });
});

describe("whom and what it is for", () => {
  it("says so when everything was given back, or nothing was paid", async () => {
    openRefunds(makeRefundOrder({ base: null, isRefunded: true }));
    await open(page);
    expect(screen.getByRole("heading", { name: "Already refunded" })).toBeTruthy();
    expect(screen.queryByTestId("refund-desk")).toBeNull();
    fake.refundOrder = makeRefundOrder({ base: null });
    await ringBell();
    expect(screen.getByRole("heading", { name: "Nothing to refund" })).toBeTruthy();
  });

  it("is not for the kitchen, or another branch", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    await open(page);
    expect(screen.queryByText("Refund order")).toBeNull();
    expect(fake.asked.get("refund") ?? 0).toBe(0);
    worksAs(staffAt([ttdi, "cashier"]));
    await open(page);
    expect(screen.getByText("This order can't be refunded here.")).toBeTruthy();
  });

  it("speaks Chinese", async () => {
    localStorage.setItem("mochi-lang", "zh");
    await open(page);
    expect(facts(screen.getByTestId("refund-desk"))).toEqual([
      "退款方式: 现金（与付款方式相同）",
      "Jia Hui 的积分: 190 变为 120",
      "迎新减 RM 5: 退还给 Jia Hui",
    ]);
    update(
      {
        ...(
          openRefunds(first).ask({
            ...{ items: null, reason: "quality", otherOrderNo: "", note: "", expected: 7000 },
            ...{ requestId: "f1000000-0000-4000-8000-000000000004", orderId: first.id },
          }) as { refund: Parameters<typeof update>[0] }
        ).refund,
      },
      { state: "approved", approvedBy: "Hana", approvedAt: Date.now() },
    );
    await ringBell();
    expect(screen.getByTestId("refund-state").textContent).toBe("Hana 已于 下午12:00 批准");
  });
});
