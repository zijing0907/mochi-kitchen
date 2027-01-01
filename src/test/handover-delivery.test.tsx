import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { Failure, HandoverEvent, HandoverOrder } from "@/lib/handover";

import { ADMIN, fake, klcc, open, settle, staffAt, tap, ttdi, worksAs } from "./app";
import { makeFailed, makeHandover, makeRider, makeStep } from "./handover-data";
import { ago, startOver } from "./staff-data";

const PAGE = "/staff/orders/handover";
const PIN = "580316";
const details = () => within(screen.getByTestId("staff-details"));
const button = (name: string | RegExp) => details().getByRole("button", { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await settle();
};
const state = () => details().getByTestId("handover-state").textContent;
const textsOf = (testId: string) => screen.queryAllByTestId(testId).map((one) => one.textContent);
const banners = () => textsOf("handover-banner");
const buttons = () =>
  details()
    .getAllByRole("button")
    .map((one) => one.textContent)
    .filter((name) => !["Back to the list", "Show number"].includes(name));
const question = () => within(screen.getByRole("alertdialog"));
const answer = async (name: string) => {
  fireEvent.click(question().getByRole("button", { name }));
  await settle();
};
const dialog = () => within(screen.getByRole("dialog"));
const typePin = async (pin: string) => {
  for (const digit of pin) fireEvent.click(dialog().getByRole("button", { name: digit }));
  await settle();
};
const choices = () =>
  screen.queryAllByTestId(/^choice-/).map((one) => one.getAttribute("data-testid")!.slice(7));
const choose = async (choice: string) => {
  fireEvent.click(screen.getByTestId(`choice-${choice}`));
  await settle();
};
const events = () =>
  within(screen.getByTestId("handover-events"))
    .getAllByRole("listitem")
    .map((one) => one.textContent);
const setOrders = (...orders: HandoverOrder[]) => {
  fake.handover = orders;
};
const delivery = (over: Partial<HandoverOrder> = {}) =>
  makeHandover({ mode: "delivery", orderNo: "260615-0043", name: "Farah", ...over });
/** What a server function of these got, of the only time it was asked. */
const sent = (what: { mock: { calls: { data: object }[][] } }) => {
  expect(what.mock.calls).toHaveLength(1);
  return what.mock.calls[0]![0]!.data;
};

beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"]));
});

describe("a delivery that waits for its rider", () => {
  const here = makeRider({ id: "here", arrivedAt: ago(2) });

  it("shows both numbers to compare, and is out with its rider, which can be undone", async () => {
    const order = delivery({ rider: here, fee: 5, total: 49 });
    const step = makeStep("handed", { rider: "Hafiz" });
    setOrders(order);
    fake.giveToRider.mockImplementation(async () => {
      setOrders({ ...order, step });
      return { result: "done", step };
    });
    await open(PAGE);
    expect(state()).toBe("Rider is here");
    expect(details().getByText("Order number").nextSibling).toHaveTextContent("#0043");
    expect(details().getByText("Plate number").nextSibling).toHaveTextContent("WXY 1234");
    expect(details().getByText("Includes RM 5.00 delivery")).toBeVisible();
    expect(
      details().getByText("Check both numbers with the rider before you hand it over."),
    ).toBeVisible();
    await press("Hand to rider");
    expect(sent(fake.giveToRider)).toEqual({
      orderId: order.id,
      assignmentId: "here",
      here: false,
      requestId: expect.any(String),
    });
    expect(screen.getByTestId("handover-result")).toHaveTextContent(
      "#0043 is out for deliveryHafiz has the order. Choose the next one from the list.",
    );
    fireEvent.click(screen.getByTestId("handover-undo"));
    await settle();
    expect(sent(fake.undoHandover)).toEqual({ stepId: step.id });
  });

  it("is handed over early only when somebody sees the rider", async () => {
    const order = delivery({ rider: makeRider({ id: "coming" }) });
    setOrders(order);
    await open(PAGE);
    expect(state()).toBe("On the way");
    expect(details().getByText("Hafiz, about 2 min")).toBeVisible();
    await press("Hand to rider");
    expect(question().getByRole("heading")).toHaveTextContent("Is Hafiz here?");
    await answer("Not yet");
    expect(fake.giveToRider).not.toHaveBeenCalled();
    await press("Hand to rider");
    await answer("Hand to rider");
    expect(sent(fake.giveToRider)).toMatchObject({ assignmentId: "coming", here: true });
  });

  it("stays here when the numbers do not match, or gets another rider", async () => {
    const order = delivery({ rider: here });
    setOrders(order);
    await open(PAGE);
    await press("Doesn't match");
    expect(question().getByRole("heading")).toHaveTextContent("Keep the order here");
    await answer("Check again");
    expect(fake.newRider).not.toHaveBeenCalled();
    await press("Doesn't match");
    fake.newRider.mockImplementation(async () => {
      setOrders({ ...order, rider: null });
      return { result: "done" };
    });
    await answer("Ask for a new rider");
    expect(sent(fake.newRider)).toEqual({
      orderId: order.id,
      assignmentId: "here",
      reason: "mismatch",
      requestId: expect.any(String),
    });
    expect(
      await screen.findByText("Looking for a new rider. Hafiz can't take the order any more."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(banners()).toEqual(["Looking for a rider. The name and plate number will show here."]);
    expect(button("No rider yet")).toBeDisabled();
    expect(details().queryByText("WXY 1234")).toBeNull();
  });

  it("can have another rider 15 minutes late, and should have one after 30", async () => {
    const order = delivery({
      readyAt: ago(15),
      rider: makeRider({ id: "late", assignedAt: ago(20) }),
    });
    setOrders(order);
    await open(PAGE);
    expect(banners()).toEqual(["Hafiz hasn't arrived yet. You can wait, or ask for a new rider."]);
    expect(buttons()).toEqual(["Ask for a new rider", "Hand to rider"]);
    expect(details().getByTestId("handover-phone")).toHaveTextContent("•••");

    setOrders({ ...order, readyAt: ago(30), rider: { ...order.rider!, assignedAt: ago(31) } });
    await open(PAGE);
    expect(state()).toBe("Waiting 30 min");
    expect(banners()).toEqual([
      "Hafiz hasn't arrived. Ask for a new rider, and tell Farah the order will be late.",
    ]);
    // Whoever tells them needs the whole number.
    expect(details().getByTestId("handover-phone")).toHaveTextContent("012-345 6789");
    await press("I've called");
    expect(sent(fake.noteCall)).toMatchObject({ orderId: order.id });
    await press("Ask for a new rider");
    expect(sent(fake.newRider)).toMatchObject({ assignmentId: "late", reason: "late" });
  });

  it.each([
    ["has not begun", {}, "The kitchen hasn't started this yet. Ask the rider to wait."],
    [
      "is still at it",
      { startedAt: ago(3) },
      "The kitchen is still making this. Ask the rider to wait.",
    ],
  ])("is not handed over while the kitchen %s", async (_, over, says) => {
    const status = "startedAt" in over ? "preparing" : "confirmed";
    setOrders(delivery({ rider: here, status, ...over }));
    await open(PAGE);
    expect(state()).toBe("Rider is here");
    expect(banners()).toEqual([says]);
    expect(buttons()).toEqual(["Not ready yet"]);
    expect(button("Not ready yet")).toBeDisabled();
  });

  it("says when another rider is to take it now, and when it was handed over before", async () => {
    setOrders(delivery({ rider: here }));
    await open(PAGE);
    fake.giveToRider.mockResolvedValueOnce({ result: "replaced" });
    await press("Hand to rider");
    expect(
      await screen.findByText(
        "Another rider is taking this order now. Please check both numbers again.",
      ),
    ).toBeInTheDocument();
    fake.giveToRider.mockResolvedValueOnce({
      result: "already",
      by: "Hana",
      at: ago(1),
      device: "KLCC Counter 02",
      rider: "Hafiz",
    });
    await press("Hand to rider");
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "#0043 was already handed overHana gave it to Hafiz at 11:59 AM on KLCC Counter 02. Don't hand over a second order.",
    );
  });

  it("is followed on its way, and only looked at", async () => {
    const event = (kind: HandoverEvent["kind"], minutes: number, id: number): HandoverEvent => ({
      id,
      kind,
      at: ago(minutes),
      by: kind === "handed" ? "Mei Lin" : null,
      rider: "Hafiz",
    });
    setOrders(
      delivery({
        status: "on_the_way",
        readyAt: ago(12),
        rider: makeRider({ arrivedAt: ago(10), handedAt: ago(8), doorAt: ago(-12) }),
        events: [event("rider_here", 10, 1), event("handed", 8, 2)],
      }),
    );
    await open(PAGE);
    expect(state()).toBe("Out for delivery");
    expect(details().getByText("Arrives about 12:12 PM")).toBeVisible();
    expect(events()).toEqual(["Ready11:48 AM", "Handed over by Mei Lin11:52 AM"]);
    expect(
      details().getByText("This updates by itself. Delivered orders move to History."),
    ).toBeVisible();
    expect(buttons()).toEqual([]);
  });
});

describe("a delivery that did not arrive, at the counter", () => {
  it("asks somebody to call first, and a manager when nobody answers", async () => {
    const order = makeFailed({}, { orderNo: "260615-0043" });
    setOrders(order);
    await open(PAGE);
    expect(state()).toBe("Delivery failed");
    expect(banners()).toEqual([
      "Hafiz couldn't reach Farah, and is waiting near the address with the order.",
    ]);
    // The number to call is there as a whole.
    expect(details().getByTestId("handover-phone")).toHaveTextContent("012-345 6789");
    expect(details().getByText("No refund yet")).toBeVisible();
    expect(details().getByText("Did Farah answer?")).toBeVisible();
    fake.noteAnswer.mockImplementation(async () => {
      const failure: Failure = {
        ...order.failure!,
        customer: "no_answer",
        staffCalls: 1,
        askedAt: ago(0),
        askedName: "Aisha",
        rider: "returning",
      };
      setOrders({ ...order, failure });
      return { result: "done" };
    });
    await press("No answer");
    expect(sent(fake.noteAnswer)).toEqual({
      failureId: order.failure!.id,
      what: "no_answer",
      note: "",
      requestId: expect.any(String),
    });
    expect(state()).toBe("Waiting for a manager");
    expect(details().getByText("Aisha was asked at 12:00 PM")).toBeVisible();
    expect(banners()).toEqual([
      "Hafiz is bringing the order back, about 12:08 PM. Aisha needs to decide what happens next.",
    ]);
    expect(buttons()).toEqual(["Farah called back", "Enter manager PIN"]);
  });

  it("goes once more with the same rider when they answer, which can be undone", async () => {
    const order = makeFailed({}, { orderNo: "260615-0043" });
    const step = makeStep("retry", { answered: true, eta: ago(-6) });
    setOrders(order);
    fake.noteAnswer.mockImplementation(async () => {
      setOrders({ ...order, step });
      return { result: "done", step };
    });
    await open(PAGE);
    await press("Farah answered");
    expect(sent(fake.noteAnswer)).toMatchObject({ what: "answered" });
    expect(state()).toBe("Out for delivery");
    expect(details().getByText("Arrives about 12:06 PM")).toBeVisible();
    expect(banners()).toEqual(["Farah answered. Hafiz is trying again."]);
    expect(details().getByText("No refund needed")).toBeVisible();
    await press("Undo");
    expect(sent(fake.undoHandover)).toEqual({ stepId: step.id });
  });

  it("notes where a customer who called back will wait", async () => {
    const order = makeFailed({ customer: "no_answer", rider: "returning" });
    setOrders(order);
    await open(PAGE);
    await press("Farah called back");
    expect(dialog().getByText("Where will Farah wait for the rider?")).toBeVisible();
    fireEvent.change(dialog().getByRole("textbox"), { target: { value: " Lobby A " } });
    fake.noteAnswer.mockImplementation(async () => {
      const failure: Failure = {
        ...order.failure!,
        customer: "called_back",
        customerAt: ago(0),
        note: "Lobby A",
      };
      setOrders({ ...order, failure });
      return { result: "done" };
    });
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await settle();
    expect(sent(fake.noteAnswer)).toMatchObject({ what: "called_back", note: "Lobby A" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(banners()[0]).toBe("Farah called back at 12:00 PM. Meeting point: Lobby A");
  });

  it("is decided by a manager with their PIN, and nobody is signed out", async () => {
    const order = makeFailed(
      { customer: "no_answer", rider: "returning", options: ["hold", "refund", "closed"] },
      { orderNo: "260615-0043" },
    );
    setOrders(order);
    await open(PAGE);
    await press("Enter manager PIN");
    expect(choices()).toEqual([]);
    fake.approveDecision.mockResolvedValueOnce({ result: "wrong", left: 4 });
    await typePin("111111");
    fireEvent.click(dialog().getByRole("button", { name: "Continue" }));
    await settle();
    expect(dialog().getByTestId("pin-message")).toHaveTextContent("Wrong PIN. 4 tries left.");

    fake.approveDecision.mockResolvedValueOnce({
      result: "approved",
      approval: "approval-1",
      name: "Aisha",
      role: "manager",
    });
    await typePin(PIN);
    fireEvent.click(dialog().getByRole("button", { name: "Continue" }));
    await settle();
    expect(fake.approveDecision).toHaveBeenLastCalledWith({
      data: { failureId: order.failure!.id, pin: PIN },
    });
    expect(question().getByRole("heading", { level: 2 })).toHaveTextContent(
      "What should happen to #0043?",
    );
    expect(question().getByText("Aisha, branch manager")).toBeVisible();
    expect(choices()).toEqual(["hold", "refund", "closed"]);
    expect(screen.getByTestId("choice-hold")).toHaveTextContent(
      "Keep it at KLCC for pickupFor 1 hour, until about 1:08 PM. Farah gets a message.",
    );
    expect(screen.getByTestId("choice-refund")).toHaveTextContent(
      "Refund RM 72.00The RM 5.00 delivery fee isn't refunded.",
    );
    await choose("refund");
    await answer("Confirm");
    expect(sent(fake.decide)).toEqual({
      failureId: order.failure!.id,
      choice: "refund",
      reason: null,
      note: "",
      expected: 7200,
      approval: "approval-1",
      // It was entered before, and counts once.
      pin: null,
      requestId: expect.any(String),
    });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("asks for the PIN again when it was entered too long ago", async () => {
    setOrders(makeFailed({ customer: "no_answer" }));
    fake.approveDecision.mockResolvedValue({
      result: "approved",
      approval: "approval-1",
      name: "Aisha",
      role: "manager",
    });
    fake.decide.mockResolvedValue({ result: "expired" });
    await open(PAGE);
    await press("Enter manager PIN");
    await typePin(PIN);
    fireEvent.click(dialog().getByRole("button", { name: "Continue" }));
    await settle();
    await answer("Confirm");
    expect(await screen.findByText("Please enter the manager PIN again.")).toBeInTheDocument();
    expect(dialog().getByTestId("pin-dots")).toBeVisible();
  });

  it("says what somebody else decided first", async () => {
    const order = makeFailed({ customer: "no_answer" }, { orderNo: "260615-0043" });
    setOrders(order);
    fake.noteAnswer.mockResolvedValue({
      result: "decided",
      by: "Hana",
      role: "manager",
      choice: "refund",
      at: ago(1),
    });
    await open(PAGE);
    await press("Farah called back");
    fireEvent.click(dialog().getByRole("button", { name: "Save" }));
    await settle();
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "#0043 was already decidedHana, branch manager, refunded RM 72.00 at 11:59 AM. Your choice wasn't saved.",
    );
    await answer("See the order");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("is kept for its customer only once somebody has it back", async () => {
    const order = makeFailed(
      { customer: "called_back", decision: "hold", rider: "returning", options: [] },
      { orderNo: "260615-0043" },
    );
    setOrders(order);
    await open(`${PAGE}?at=${order.id}`);
    expect(state()).toBe("Coming back to KLCC");
    expect(buttons()).toEqual(["Not back yet"]);
    expect(button("Not back yet")).toBeDisabled();

    const isBack = { ...order, failure: { ...order.failure!, rider: "back" as const } };
    setOrders(isBack);
    await open(`${PAGE}?at=${order.id}`);
    expect(state()).toBe("Back here");
    expect(banners()).toEqual([
      "Hafiz is back. Confirm once you have the order. Then Farah gets a message, and 1 hour to collect it.",
    ]);
    fake.confirmBack.mockImplementation(async () => {
      const failure = { ...isBack.failure, returnedAt: ago(0), holdUntil: ago(-60) };
      setOrders({ ...isBack, failure });
      return "done";
    });
    await press("It's back here");
    expect(sent(fake.confirmBack)).toEqual({
      failureId: order.failure!.id,
      requestId: expect.any(String),
    });
    expect(state()).toBe("Kept for pickup");
    expect(details().getByText("Kept until 1:00 PM")).toBeVisible();
    await press("Collected");
    expect(sent(fake.collectPickup)).toMatchObject({ orderId: order.id, scan: null });
  });

  it("needs a manager again when nobody came for it in time", async () => {
    setOrders(
      makeFailed({
        customer: "no_answer",
        decision: "hold",
        rider: "back",
        returnedAt: ago(61),
        holdUntil: ago(1),
        options: ["refund", "closed"],
      }),
    );
    await open(PAGE);
    expect(state()).toBe("Not collected");
    expect(banners()).toEqual([
      "Farah didn't come by 11:59 AM, so a manager needs to decide what happens next.",
    ]);
    // They may still come.
    expect(buttons()).toEqual(["Collected", "Enter manager PIN"]);
  });
});

describe("the manager's page for it", () => {
  const openPage = async (order: HandoverOrder) => {
    setOrders(order);
    return open(`/staff/orders/${order.id}/failed`);
  };
  const go = () =>
    within(screen.getByTestId("failed-decision"))
      .getAllByRole("button")
      .filter((one) => one.getAttribute("role") !== "radio")
      .at(-1)!;
  const unreached = (over: Partial<Failure> = {}) =>
    makeFailed(
      {
        customer: "no_answer",
        staffCalls: 1,
        rider: "returning",
        options: ["hold", "refund", "closed"],
        ...over,
      },
      { orderNo: "260615-0043" },
    );
  const reached = (over: Partial<Failure> = {}) =>
    unreached({
      customer: "called_back",
      customerAt: ago(1),
      note: "Lobby A",
      options: ["retry", "hold", "remake", "refund"],
      ...over,
    });
  beforeEach(() => worksAs(staffAt([klcc, "manager"])));

  it("is only for managers", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    await openPage(unreached());
    expect(screen.getByText("This page isn't part of your role at this branch.")).toBeVisible();
    expect(screen.queryByTestId("failed-decision")).toBeNull();
  });

  it.each([
    ["managers of the branch", () => staffAt([klcc, "manager"])],
    ["admins", () => ADMIN],
  ])("is where %s go from the list, without a PIN for what costs nothing", async (_, who) => {
    worksAs(who());
    const order = unreached();
    setOrders(order);
    const page = await open(`${PAGE}?at=${order.id}`);
    if (screen.queryByRole("heading", { name: "Which branch are you at?" })) {
      tap("KLCC");
      await settle();
    }
    await press("Choose what happens");
    expect(page.url()).toBe(`/staff/orders/${order.id}/failed`);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Failed delivery");
  });

  it("says what was tried, and offers what can be done without the customer", async () => {
    await openPage(unreached());
    expect(banners()).toEqual([
      "No one could reach Farah. The rider called twice, and somebody called once.",
      "Hafiz has the food, and will be back at about 12:08 PM.",
    ]);
    expect(choices()).toEqual(["hold", "refund", "closed"]);
    expect(go()).toHaveTextContent("Keep for pickup");
  });

  it("offers a customer who called back everything else", async () => {
    await openPage(reached());
    expect(banners()[0]).toBe("Farah called back at 11:59 AM. Meeting point: Lobby A");
    expect(choices()).toEqual(["retry", "hold", "remake", "refund"]);
    expect(screen.getByTestId("choice-retry")).toHaveTextContent(
      "Try again with HafizMeets Farah at about 12:06 PM. Meeting point: Lobby A",
    );
    expect(screen.getByTestId("choice-hold")).toHaveTextContent(
      "Farah collects it at KLCCIt's back here at about 12:08 PM.",
    );
    expect(screen.getByTestId("choice-remake")).toHaveTextContent(
      "Make it again and sendNew food and a new rider. Farah doesn't pay again.",
    );
    expect(screen.getByTestId("choice-refund")).toHaveTextContent(
      "Refund RM 72.00Not the RM 5.00 delivery fee. Needs your PIN.",
    );
  });

  it("sends the same rider once more, which can be undone", async () => {
    const order = reached();
    const step = makeStep("retry", { eta: ago(-6), decidedName: "Aisha", decidedRole: "manager" });
    await openPage(order);
    fake.decide.mockImplementation(async () => {
      setOrders({ ...order, step, failure: { ...order.failure!, options: [] } });
      return { result: "done", step };
    });
    fireEvent.click(go());
    await settle();
    expect(sent(fake.decide)).toMatchObject({ choice: "retry", approval: null, pin: null });
    expect(screen.getByTestId("handover-result")).toHaveTextContent(
      "Hafiz is going backHafiz meets Farah at about 12:06 PM.",
    );
    fireEvent.click(screen.getByTestId("handover-undo"));
    await settle();
    expect(sent(fake.undoHandover)).toEqual({ stepId: step.id });
  });

  it("gives back what was paid without the delivery, with the manager's own PIN", async () => {
    const order = reached();
    await openPage(order);
    await choose("refund");
    expect(go()).toHaveTextContent("Refund RM 72.00");
    fireEvent.click(go());
    await settle();
    // Nothing goes back before the PIN.
    expect(fake.decide).not.toHaveBeenCalled();
    const text = screen.getByRole("dialog").textContent;
    expect(text).toMatch(/Refund for #0043RM 72\.00/);
    expect(text).toMatch(/Paid onlineRM 77\.00.*Delivery fee keptRM 5\.00.*Goes toHow Farah paid/);
    await typePin("111111");
    fake.decide.mockResolvedValueOnce({ result: "wrong", left: 2 });
    fireEvent.click(dialog().getByRole("button", { name: "Approve RM 72.00" }));
    await settle();
    expect(dialog().getByTestId("pin-message")).toHaveTextContent("Wrong PIN. 2 tries left.");

    fake.decide.mockImplementation(async () => {
      const failure: Failure = {
        ...order.failure!,
        decision: "refund",
        decidedAt: ago(0),
        decidedBy: "Aisha",
        ended: true,
        options: [],
        refundSen: 0,
        refund: { amount: 7200, by: "Aisha", at: ago(0) },
      };
      setOrders({ ...order, status: "delivery_failed", failure });
      return { result: "done" };
    });
    await typePin(PIN);
    fireEvent.click(dialog().getByRole("button", { name: "Approve RM 72.00" }));
    await settle();
    expect(fake.decide).toHaveBeenLastCalledWith({
      data: expect.objectContaining({ choice: "refund", expected: 7200, pin: PIN, approval: null }),
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.getByTestId("handover-result")).toHaveTextContent(
      /RM 72\.00 refunded.*Paid onlineRM 77\.00Delivery fee keptRM 5\.00Approved byAisha, 12:00 PM/,
    );
  });

  it("does not give back another amount than the one that was shown", async () => {
    await openPage(reached());
    await choose("refund");
    fireEvent.click(go());
    await settle();
    await typePin(PIN);
    fake.decide.mockResolvedValue({ result: "changed", amount: 5200 });
    fireEvent.click(dialog().getByRole("button", { name: "Approve RM 72.00" }));
    await settle();
    expect(
      await screen.findByText("The amount has changed to RM 52.00. Please check it again."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("handover-result")).toBeNull();
  });

  it("closes it without a refund only with a reason, which the customer reads", async () => {
    await openPage(unreached());
    await choose("closed");
    expect(go()).toHaveTextContent("Why is it closed?");
    expect(go()).toBeDisabled();
    const reason = (name: string) => screen.getByRole("radio", { name });
    fireEvent.click(reason("Something else"));
    expect(go()).toHaveTextContent("Enter the reason");
    expect(go()).toBeDisabled();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: " Left at the lobby " } });
    expect(go()).toBeEnabled();
    fireEvent.click(go());
    await settle();
    expect(sent(fake.decide)).toMatchObject({
      choice: "closed",
      reason: "other",
      note: "Left at the lobby",
      pin: null,
    });
  });

  it("asks first whether the customer answers when nobody called them yet", async () => {
    const order = makeFailed({}, { orderNo: "260615-0043" });
    await openPage(order);
    expect(choices()).toEqual([]);
    const part = within(screen.getByTestId("failed-decision"));
    expect(part.getByTestId("handover-phone")).toHaveTextContent("012-345 6789");
    fireEvent.click(part.getByRole("button", { name: "No answer" }));
    await settle();
    expect(sent(fake.noteAnswer)).toMatchObject({ what: "no_answer" });
  });

  it("says what another manager decided in the meantime", async () => {
    await openPage(reached());
    fake.decide.mockResolvedValue({
      result: "decided",
      by: "Hana",
      role: "admin",
      choice: "remake",
      at: ago(0),
    });
    fireEvent.click(go());
    await settle();
    await waitFor(() =>
      expect(screen.getByRole("alertdialog")).toHaveTextContent(
        /^#0043 was already decidedHana, .* chose to make it again at 12:00 PM\. Your choice wasn't saved\./,
      ),
    );
  });
});
