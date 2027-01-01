import { onlineManager } from "@tanstack/react-query";
import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { OrderDetails, StaffTable } from "@/lib/staff";

import {
  ADMIN,
  fake,
  holdTheClock,
  klcc,
  MEMBER,
  open,
  pass,
  ringBell,
  sessionBecomes,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { makeFailed } from "./handover-data";
import { ago, makeDelivery, makeOrder, makeRound, makeTable, sits, startOver } from "./staff-data";

const STAFF = "/staff";
const cards = () => screen.getAllByTestId("summary-card").map((card) => card.textContent);
const press = async (card: string) => {
  fireEvent.click(screen.getByRole("button", { name: new RegExp(`^${card}`) }));
  await settle();
};
const rows = () => screen.queryAllByTestId("live-order");
const rowOf = (name: string) => rows().find((row) => row.textContent.includes(name))!;
const names = () => rows().map((row) => row.querySelector(".font-bold")?.textContent);
const buttonIn = (name: string) => within(rowOf(name)).queryByRole("button");
const show = async (mode: string) => {
  const tabs = within(screen.getByRole("group", { name: "Live orders" }));
  fireEvent.click(tabs.getByRole("button", { name: mode }));
  await settle();
};
const alerts = () => within(screen.getByTestId("attention"));
const reasons = () =>
  alerts()
    .queryAllByRole("link")
    .map((link) => [...link.querySelectorAll(".block")].map((line) => line.textContent).join(": "));
const tables = () =>
  screen.queryAllByTestId("table").map((table) => [
    // Its number, and what else it says.
    table.textContent.replace(/(Free|In use|Unavailable|Needs attention.*)$/, ""),
    table.dataset["state"],
  ]);
const question = () => within(screen.getByRole("alertdialog"));
const answer = async (name: string) => {
  fireEvent.click(question().getByRole("button", { name }));
  await settle();
};
const chooseBranch = async (name: string) => {
  fireEvent.keyDown(screen.getByTestId("staff-branch"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await settle();
};
const setOrders = (...orders: OrderDetails[]) => {
  fake.staffOrders = orders;
};
/** What the server does when an order is moved along. */
const movesOn = (order: OrderDetails, over: Partial<OrderDetails>) =>
  fake.moveOrder.mockImplementation(async () => {
    fake.staffOrders = (fake.staffOrders as OrderDetails[]).map((one) =>
      one.id === order.id ? { ...one, isNew: false, ...over } : one,
    );
    return "moved";
  });

let a01: StaffTable;
let a02: StaffTable;
beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"]));
  a01 = makeTable("A01");
  a02 = makeTable("A02");
  fake.staffTables = [a01, a02];
});
afterEach(() => {
  onlineManager.setOnline(true);
});

describe("the four numbers", () => {
  it("say how the branch is doing, and the bell agrees", async () => {
    setOrders(
      // Two rounds of one customer are two orders to make.
      makeRound(a01, { since: ago(8) }),
      makeRound(a01, { since: ago(2), round: 2 }),
      makeDelivery({ since: ago(3) }),
      makeRound(a02, { startedAt: ago(19) }),
      makeOrder({ status: "preparing", startedAt: ago(4) }),
      makeOrder({ status: "ready", readyAt: ago(1) }),
      makeDelivery({ status: "ready", readyAt: ago(1) }),
      makeOrder({ status: "done", completedAt: ago(1) }),
      makeOrder({ branchId: ttdi.id }),
    );
    await open(STAFF);
    expect(cards()).toEqual([
      "New orders3Oldest 8 min",
      "Preparing21 overdue",
      "Ready21 for pickup",
      "Tables in use2/20 free",
    ]);
    expect(screen.getByRole("button", { name: "3 new orders" })).toBeVisible();
    // What the list below shows does not change them.
    await show("Delivery");
    expect(rows()).toHaveLength(2);
    expect(cards()[0]).toBe("New orders3Oldest 8 min");
  });

  it("count every order, not only those there is room for", async () => {
    setOrders(
      ...Array.from({ length: 23 }, () => makeRound(a01)),
      ...Array.from({ length: 12 }, () => makeOrder({ status: "ready", readyAt: ago(1) })),
    );
    await open(STAFF);
    expect(cards().slice(0, 3)).toEqual([
      "New orders23Oldest <1 min",
      "Preparing0",
      "Ready1212 for pickup",
    ]);
    expect(rows()).toHaveLength(5);
    expect(screen.getByRole("link", { name: "View all 35" })).toHaveAttribute(
      "href",
      "/staff/orders",
    );
  });

  it("show only what they count when they are pressed, and everything when pressed again", async () => {
    setOrders(
      makeOrder({ pickupNo: "P001" }),
      makeOrder({ pickupNo: "P002", status: "preparing", startedAt: ago(1) }),
      makeRound(a01, { startedAt: ago(2) }),
      makeOrder({ pickupNo: "P003", status: "ready", readyAt: ago(1) }),
    );
    const page = await open(STAFF);
    await press("Preparing");
    expect(names()).toEqual(["Table A01", "Pickup P002"]);
    expect(page.url()).toBe("/staff?state=preparing");
    expect(screen.getByRole("button", { name: /^Preparing 2/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await show("Pickup");
    expect(names()).toEqual(["Pickup P002"]);
    expect(page.url()).toBe("/staff?show=pickup&state=preparing");
    expect(screen.getByRole("link", { name: "View all 1" })).toHaveAttribute(
      "href",
      "/staff/orders?show=pickup&state=preparing",
    );
    await press("Preparing");
    expect(names()).toEqual(["Pickup P001", "Pickup P002", "Pickup P003"]);
  });

  it("show the tables that are in use", async () => {
    sits(a02, [makeRound(a02, { status: "done" })]);
    const page = await open(STAFF);
    expect(tables()).toEqual([
      ["A01", "free"],
      ["A02", "inUse"],
    ]);
    await press("Tables in use");
    expect(tables()).toEqual([["A02", "inUse"]]);
    expect(page.url()).toBe("/staff?tables=used");
    await press("Tables in use");
    expect(tables()).toHaveLength(2);
  });
});

describe("the live orders", () => {
  it("say what each order is, how it is doing and what to do next", async () => {
    const dish = (dishId: string, qty = 1) => ({ key: dishId, dishId, choices: {}, qty });
    setOrders(
      makeRound(a01, {
        since: ago(8),
        round: 2,
        lines: [dish("latte", 2), dish("cookies")],
      }),
      makeRound(a02, {
        startedAt: ago(18),
        lines: [dish("curry"), dish("latte"), dish("cookies"), dish("toast")],
      }),
      makeOrder({ pickupNo: "P052", status: "ready", readyAt: ago(20), collectAt: ago(15) }),
      makeDelivery({ orderNo: "260615-0048", since: ago(2) }),
      makeRound(a02, { status: "ready", readyAt: ago(3) }),
    );
    await open(STAFF);
    expect(rows().map((row) => row.textContent)).toEqual([
      "Table A02Curry Chicken Rice+3 more3 min overduePreparingMark ready",
      "Pickup P0522× Little Bear LatteUncollected 20 minReadyCollected",
      "Table A01Round 22× Little Bear Latte, Bear Butter CookiesWaiting 8 minNewStart preparing",
      "Delivery #00482× Little Bear LatteWaiting 2 minNewStart preparing",
      "Table A022× Little Bear LatteReady 3 minReadyServed",
    ]);
    // The colour only repeats what the words say.
    const red = rows().map((row) => row.classList.contains("bg-alert-soft"));
    expect(red).toEqual([true, false, false, false, false]);
  });

  it("keep the filter in the address, and ignore one that does not exist", async () => {
    setOrders(makeRound(a01), makeOrder(), makeDelivery());
    const page = await open(STAFF);
    expect(rows()).toHaveLength(3);
    await show("Dine-in");
    expect(names()).toEqual(["Table A01"]);
    expect(page.url()).toBe("/staff?show=dinein");
    await open(page.url());
    expect(names()).toEqual(["Table A01"]);
    await open("/staff?show=drone&state=lost");
    expect(rows()).toHaveLength(3);
  });

  it("say when there are none like that, with a way back to all", async () => {
    setOrders(makeOrder());
    await open("/staff?show=delivery");
    expect(screen.getByText("No orders like this right now.")).toBeVisible();
    tap("Show all orders");
    await settle();
    expect(rows()).toHaveLength(1);
  });

  it("say when there is nothing to do", async () => {
    await open(STAFF);
    expect(screen.getByText("All caught up. New orders appear here by themselves.")).toBeVisible();
    expect(cards()[0]).toBe("New orders0");
    expect(alerts().getByText("Nothing needs attention right now.")).toBeVisible();
    expect(screen.queryByRole("link", { name: /^View all/ })).toBeNull();
  });

  it("get older by themselves, without asking the server", async () => {
    holdTheClock();
    setOrders(makeRound(a01, { since: ago(6) }));
    await open(STAFF);
    expect(rowOf("A01")).toHaveTextContent("Waiting 6 min");
    expect(reasons()).toEqual([]);
    await pass(2 * 60_000);
    expect(rowOf("A01")).toHaveTextContent("Waiting 8 min");
    expect(reasons()).toEqual(["Table A01: Waiting 8 min"]);
    expect(tables()[0]).toEqual(["A018 min", "attention"]);
    // The bell, the cards, the list and the sound all go by one answer.
    expect(fake.asked.get("openOrders")).toBe(1);
    expect(fake.asked.get("staffTables")).toBe(1);
  });

  it("go by the server's clock when the tablet's is wrong", async () => {
    // For this tablet the order comes from the future.
    fake.clockAhead = 10 * 60_000;
    setOrders(makeRound(a01, { since: ago(-7) }));
    await open(STAFF);
    expect(rowOf("A01")).toHaveTextContent("Waiting 3 min");
  });

  it("change as soon as something happens at the branch", async () => {
    const round = makeRound(a01);
    setOrders(round);
    await open(STAFF);
    // Somebody at another tablet starts on it, and a new order comes in.
    setOrders({ ...round, isNew: false, startedAt: Date.now() }, makeRound(a02));
    await ringBell();
    expect(names()).toEqual(["Table A02", "Table A01"]);
    expect(rowOf("A01")).toHaveTextContent("PreparingMark ready");
    expect(cards().slice(0, 2)).toEqual(["New orders1Oldest <1 min", "Preparing1On time"]);
    expect(screen.getByRole("button", { name: "1 new order" })).toBeVisible();
  });
});

describe("the next step", () => {
  it("is taken once, however often it is tapped, and says that it worked", async () => {
    holdTheClock();
    const round = makeRound(a01);
    setOrders(round);
    movesOn(round, { startedAt: Date.now() });
    await open(STAFF);
    const button = buttonIn("A01")!;
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    expect(buttonIn("A01")).toHaveTextContent("Started");
    // This tap is too late for "Start preparing", and too early for "Mark ready".
    fireEvent.click(buttonIn("A01")!);
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: round.id, status: "preparing" },
    });
    await pass(1_500);
    expect(buttonIn("A01")).toHaveTextContent("Mark ready");
    fireEvent.click(buttonIn("A01")!);
    await settle();
    expect(fake.moveOrder).toHaveBeenLastCalledWith({ data: { id: round.id, status: "ready" } });
  });

  it("serves a round right away", async () => {
    const round = makeRound(a01, { status: "ready", readyAt: ago(1) });
    setOrders(round);
    movesOn(round, { status: "done", completedAt: Date.now() });
    await open(STAFF);
    fireEvent.click(buttonIn("A01")!);
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledWith({ data: { id: round.id, status: "done" } });
    expect(await screen.findByText("Table A01 served")).toBeInTheDocument();
    expect(cards()[2]).toBe("Ready0");
  });

  it("asks before a pickup is handed over, and says who it is for", async () => {
    const order = makeOrder({ pickupNo: "P052", status: "ready", readyAt: ago(1) });
    setOrders(order);
    await open(STAFF);
    fireEvent.click(buttonIn("P052")!);
    expect(question().getByRole("heading")).toHaveTextContent("Pickup P052 collected?");
    expect(question().getByText("Gina Guest")).toBeVisible();
    await answer("Not yet");
    expect(fake.collectPickup).not.toHaveBeenCalled();
    fireEvent.click(buttonIn("P052")!);
    await answer("Confirm collection");
    expect(fake.collectPickup).toHaveBeenCalledExactlyOnceWith({
      data: { orderId: order.id, scan: null, requestId: expect.any(String) },
    });
    expect(await screen.findByText("Pickup P052 collected")).toBeInTheDocument();
  });

  it("leaves an order for later alone until it is time, and says where it is", async () => {
    setOrders(
      makeOrder({ pickupNo: "P052", when: "scheduled", collectAt: ago(-120) }),
      makeRound(a01),
    );
    const page = await open(STAFF);
    expect(cards()[0]).toBe("New orders1Oldest <1 min");
    expect(names()).toEqual(["Table A01"]);
    expect(reasons()).toEqual([]);
    // The bell agrees with the card, and leads to it as well.
    tap("1 new order");
    const bell = within(await screen.findByRole("dialog"));
    expect(bell.getAllByRole("listitem")).toHaveLength(1);
    expect(bell.getByRole("link", { name: "1 for later" })).toHaveAttribute(
      "href",
      "/staff/orders?state=scheduled",
    );
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await settle();
    fireEvent.click(screen.getByRole("link", { name: "1 for later" }));
    await settle();
    expect(page.url()).toBe("/staff/orders?state=scheduled");
  });

  it("leads to the riders once a delivery is ready", async () => {
    const order = makeDelivery({ status: "ready", readyAt: ago(1) });
    setOrders(order);
    const page = await open(STAFF);
    expect(buttonIn("Delivery")).toBeNull();
    fireEvent.click(within(rowOf("Delivery")).getByRole("link", { name: /^Hand to rider/ }));
    await settle();
    expect(page.url()).toBe(`/staff/orders/handover?at=${order.id}`);
  });

  it("says when somebody else was faster, and shows where the order is now", async () => {
    const round = makeRound(a01);
    setOrders(round);
    await open(STAFF);
    fake.moveOrder.mockImplementation(async () => {
      setOrders({ ...round, isNew: false, startedAt: ago(1), status: "ready", readyAt: ago(0) });
      return "changed";
    });
    fireEvent.click(buttonIn("A01")!);
    await settle();
    expect(
      screen.getByText("Someone was faster: this order has already moved on."),
    ).toBeInTheDocument();
    expect(rowOf("A01")).toHaveTextContent("ReadyServed");
  });

  it("says when there is no connection, and can be tried again", async () => {
    setOrders(makeRound(a01));
    await open(STAFF);
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    fake.moveOrder.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fireEvent.click(buttonIn("A01")!);
    await settle();
    Reflect.deleteProperty(navigator, "onLine");
    expect(screen.getByText("No connection. Check the Wi-Fi and try again.")).toBeInTheDocument();
    fireEvent.click(buttonIn("A01")!);
    await settle();
    expect(buttonIn("A01")).toHaveTextContent("Started");
  });
});

describe("the rows of the live orders", () => {
  const byHand = (button: HTMLElement) => fireEvent.click(button, { detail: 1 });

  it("do not move away under somebody's finger", async () => {
    holdTheClock();
    const quiet = makeRound(a01, { startedAt: ago(1) });
    const gone = makeOrder({ pickupNo: "P009", status: "ready", readyAt: ago(1) });
    setOrders(quiet, gone);
    await open(STAFF);
    expect(names()).toEqual(["Table A01", "Pickup P009"]);
    fireEvent.pointerDown(rowOf("A01"));
    const urgent = makeRound(a02, { since: ago(9) });
    setOrders(quiet, urgent);
    await ringBell();
    // The numbers are right at once; the rows wait, and what is gone cannot be tapped any more.
    expect(cards()[0]).toBe("New orders1Oldest 9 min");
    expect(names()).toEqual(["Table A01", "Pickup P009"]);
    expect(buttonIn("P009")).toBeNull();
    await pass(3_000);
    expect(names()).toEqual(["Table A02", "Table A01"]);
  });

  it("ignore a tap that was meant for the row that was there a moment ago", async () => {
    holdTheClock();
    const quiet = makeRound(a01, { startedAt: ago(1) });
    setOrders(quiet);
    await open(STAFF);
    await pass(1_000);
    setOrders(quiet, makeRound(a02, { since: ago(9) }));
    await ringBell();
    byHand(buttonIn("A02")!);
    await settle();
    expect(fake.moveOrder).not.toHaveBeenCalled();
    await pass(400);
    byHand(buttonIn("A02")!);
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledTimes(1);
  });
});

describe("what needs attention", () => {
  it("is each order that waits too long, once and with its reason, most pressing first", async () => {
    setOrders(
      makeRound(a01, { since: ago(13) }),
      makeRound(a02, { startedAt: ago(21) }),
      makeOrder({ pickupNo: "P052", status: "ready", readyAt: ago(20), collectAt: ago(19) }),
      makeOrder({ pickupNo: "P053", when: "scheduled", collectAt: ago(-4), since: ago(300) }),
      makeRound(a02, { status: "ready", readyAt: ago(7) }),
      makeDelivery({ orderNo: "260615-0048", status: "ready", readyAt: ago(31) }),
      makeRound(a02, { startedAt: ago(2) }),
    );
    await open(STAFF);
    expect(alerts().getByText("6")).toBeVisible();
    expect(reasons()).toHaveLength(3);
    tap("Show all 6");
    expect(reasons()).toEqual([
      "Table A02: Overdue by 6 min",
      "Delivery #0048: Waiting 31 min for a rider",
      "Table A01: Waiting 13 min",
      "Pickup P052: Uncollected for 20 min",
      "Pickup P053: Booked for 12:04 PM, start now",
      "Table A02: Ready for 7 min, not served",
    ]);
    tap("Show fewer");
    expect(reasons()).toHaveLength(3);
  });

  it("is also every delivery that did not arrive, where somebody can do something about it", async () => {
    const unreached = makeFailed({}, { orderNo: "260615-0050" });
    const unanswered = makeFailed({ customer: "no_answer" }, { orderNo: "260615-0051" });
    const isBack = makeFailed(
      { decision: "hold", rider: "back", options: [] },
      { orderNo: "260615-0052" },
    );
    fake.handover = [unanswered, isBack, unreached];
    await open(STAFF);
    expect(reasons()).toEqual([
      "Delivery #0050: The rider can't reach the customer",
      "Delivery #0051: A manager needs to decide",
      "Delivery #0052: Back from the rider, please confirm",
    ]);
    const leads = () =>
      alerts()
        .getAllByRole("link")
        .map((link) => link.getAttribute("href"));
    expect(leads()).toEqual(
      [unreached, unanswered, isBack].map(({ id }) => `/staff/orders/handover?at=${id}`),
    );
    // A manager can decide right away.
    worksAs(staffAt([klcc, "manager"]));
    await open(STAFF);
    expect(leads()[1]).toBe(`/staff/orders/${unanswered.id}/failed`);
  });

  it("opens the order it is about", async () => {
    const round = makeRound(a01, { since: ago(8) });
    setOrders(round);
    const page = await open(STAFF);
    fireEvent.click(alerts().getByRole("link"));
    await settle();
    expect(page.url()).toBe(`/staff?order=${round.id}`);
    expect(screen.getByRole("dialog", { name: "Order details" })).toBeVisible();
  });
});

describe("the tables", () => {
  it("show how each is doing, in words too", async () => {
    const [a03, a04, off] = ["A03", "A04", "A05"].map((no) => makeTable(no));
    off!.active = false;
    fake.staffTables = [a01, a02, a03, a04, off];
    const waiting = makeRound(a02, { since: ago(8) });
    const late = makeRound(a03!, { startedAt: ago(19) });
    const served = makeRound(a04!, { status: "done", completedAt: ago(200) });
    for (const order of [waiting, late, served])
      sits(
        (fake.staffTables as StaffTable[]).find(({ id }) => id === order.tableId)!,
        [order],
      );
    setOrders(waiting, late, served);
    await open(STAFF);
    expect(tables()).toEqual([
      ["A01", "free"],
      ["A028 min", "attention"],
      ["A03Late", "attention"],
      // Everything there was served hours ago; whether they paid is not for the clock to say.
      ["A04", "inUse"],
      ["A05", "off"],
    ]);
    expect(cards()[3]).toBe("Tables in use3/41 free");
    const legend = screen.getByTestId("tables").textContent;
    expect(legend).toMatch(/FreeIn useNeeds attentionUnavailable$/);
  });

  it("count once with several customers, whose orders stay apart", async () => {
    const mine = [makeRound(a01, { startedAt: ago(1) }), makeRound(a01, { round: 2 })];
    const theirs = [makeRound(a01, { status: "done" })];
    sits(a01, mine);
    sits(a01, theirs, false);
    setOrders(...mine, ...theirs);
    const page = await open(STAFF);
    expect(cards()[3]).toBe("Tables in use1/21 free");
    expect(tables()[0]).toEqual(["A012 bills", "inUse"]);
    const [tile] = screen.getAllByTestId("table");
    fireEvent.keyDown(within(tile!).getByRole("button"), { key: "Enter" });
    const customers = await screen.findAllByRole("menuitem");
    expect(customers.map((customer) => customer.textContent)).toEqual([
      "Guest · 2 roundsWaiting <1 min",
      "Member · 1 round",
      "Take payment",
    ]);
    fireEvent.click(customers[1]!);
    await settle();
    expect(page.url()).toBe(`/staff?order=${theirs[0]!.id}`);
  });

  it("lead to the bills of theirs that are to be paid", async () => {
    const [mine, theirs] = [makeRound(a01), makeRound(a01)];
    sits(a01, [mine]);
    sits(a01, [theirs]);
    setOrders(mine, theirs);
    const page = await open(STAFF);
    const [tile] = screen.getAllByTestId("table");
    fireEvent.keyDown(within(tile!).getByRole("button"), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Take payment" }));
    await settle();
    expect(page.url()).toBe(`/staff/cashier/bills?table=${a01.id}`);
  });

  it("are none at a branch that has none", async () => {
    fake.staffTables = [makeTable("A01", { branchId: ttdi.id })];
    await open(STAFF);
    expect(screen.getByText("This branch has no tables.")).toBeVisible();
    expect(cards()[3]).toBe("Tables in use0/0");
  });
});

describe("a new order", () => {
  it("is taken at the counter", async () => {
    const page = await open(STAFF);
    fireEvent.click(screen.getByRole("link", { name: "New order" }));
    await settle();
    expect(page.url()).toBe("/staff/cashier");
  });

  it("is not for the kitchen", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    await open(STAFF);
    expect(screen.queryByRole("link", { name: "New order" })).toBeNull();
  });
});

describe("the time limits", () => {
  const dialog = () => within(screen.getByRole("dialog", { name: "Time limits" }));
  const field = (name: string) => dialog().getByRole<HTMLInputElement>("textbox", { name });
  const fill = (name: string, value: string) =>
    fireEvent.change(field(name), { target: { value } });
  const save = () => dialog().getByRole("button", { name: "Save changes" });

  it("are set by a manager, for every page of the branch", async () => {
    worksAs(staffAt([klcc, "manager"]));
    fake.limits = { [klcc.id]: { warn: 8, late: 15 } };
    setOrders(makeRound(a01, { since: ago(6) }));
    await open(STAFF);
    expect(reasons()).toEqual([]);
    tap("Time limits");
    expect(field("Yellow after")).toHaveValue("8");
    expect(field("Late and red after")).toHaveValue("15");
    expect(dialog().getByText(/15 minutes before its time/)).toBeVisible();
    for (const [warn, late] of [
      ["15", "15"],
      ["0", "15"],
      ["8", "121"],
      ["", "15"],
      ["8", "x"],
    ]) {
      fill("Yellow after", warn!);
      fill("Late and red after", late!);
      expect(dialog().getByText("From 1 to 120 minutes, and red later than yellow.")).toBeVisible();
      expect(save()).toBeDisabled();
    }
    fill("Yellow after", "5");
    fill("Late and red after", "10");
    fake.saveLimits.mockImplementation(async () => {
      fake.limits = { [klcc.id]: { warn: 5, late: 10 } };
      return "saved";
    });
    fireEvent.click(save());
    expect(await screen.findByText("Time limits saved")).toBeVisible();
    expect(fake.saveLimits).toHaveBeenCalledExactlyOnceWith({
      data: { branchId: klcc.id, warn: 5, late: 10 },
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(reasons()).toEqual(["Table A01: Waiting 6 min"]);
  });

  it("stay open to try again when they could not be saved", async () => {
    worksAs(ADMIN);
    fake.limits = { [klcc.id]: { warn: 8, late: 15 } };
    await open(STAFF);
    // For one branch only, and an admin may look at all of them.
    expect(screen.queryByRole("button", { name: "Time limits" })).toBeNull();
    await chooseBranch("KLCC");
    tap("Time limits");
    fake.saveLimits.mockResolvedValue("failed");
    fill("Yellow after", "5");
    fireEvent.click(save());
    await settle();
    expect(field("Yellow after")).toHaveValue("5");
    expect(save()).toBeEnabled();
  });

  it("are not for others", async () => {
    for (const role of ["cashier", "kitchen"] as const) {
      worksAs(staffAt([klcc, role]));
      await open(STAFF);
      expect(screen.queryByRole("button", { name: "Time limits" })).toBeNull();
    }
  });
});

describe("what each role sees", () => {
  const busy = () => {
    const round = makeRound(a01, { since: ago(8), remarks: "No nuts, please." });
    sits(a01, [round]);
    setOrders(
      round,
      makeOrder({ status: "ready", readyAt: ago(20), collectAt: ago(20) }),
      makeDelivery({ status: "ready", readyAt: ago(20) }),
    );
  };

  it("is only what there is to make in the kitchen", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    busy();
    await open(STAFF);
    expect(cards().map((card) => /^\D+/.exec(card)?.[0])).toEqual([
      "New orders",
      "Preparing",
      "Ready",
    ]);
    expect(screen.queryByTestId("tables")).toBeNull();
    expect(fake.asked.has("staffTables")).toBe(false);
    // Handing over is for the desk, and so is whoever keeps it waiting.
    const steps = { name: /^(Start preparing|Collected|Served)$/ };
    expect(screen.getAllByRole("button", steps)).toHaveLength(1);
    expect(reasons()).toEqual(["Table A01: Waiting 8 min"]);
    expect(document.body.textContent).not.toMatch(/Gina|60123456789|RM /);
  });

  it.each([
    ["a manager", staffAt([klcc, "manager"])],
    ["an admin", ADMIN],
  ])("is everything about their branches for %s", async (_, me) => {
    worksAs(me);
    busy();
    fake.staffTables = [a01, a02, makeTable("A01", { branchId: ttdi.id })];
    (fake.staffOrders as OrderDetails[]).push(makeOrder({ branchId: ttdi.id }));
    await open(STAFF);
    const all = me.admin;
    expect(cards()).toEqual([
      all ? "New orders2Oldest 8 min" : "New orders1Oldest 8 min",
      "Preparing0",
      "Ready21 for pickup",
      all ? "Tables in use1/32 free" : "Tables in use1/21 free",
    ]);
    // Both branches have an A01.
    expect(names()).toContain(all ? "Table A01 · KLCC" : "Table A01");
    if (all) expect(screen.getByRole("heading", { name: "TTDI" })).toBeVisible();
  });
});

describe("when the branch or the access changes", () => {
  const two = () => {
    setOrders(
      makeRound(a01, { since: ago(8) }),
      makeOrder({ branchId: ttdi.id, pickupNo: "P777" }),
    );
    sits(a01, [(fake.staffOrders as OrderDetails[])[0]!]);
    fake.staffTables = [a01, makeTable("B07", { branchId: ttdi.id })];
  };

  it("shows nothing of the last branch, not even while the next one loads", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
    two();
    await open(STAFF);
    expect(names()).toEqual(["Table A01"]);
    fake.trouble.set("openOrders", "silent");
    fake.trouble.set("staffTables", "silent");
    await chooseBranch("TTDI");
    expect(rows()).toEqual([]);
    expect(tables()).toEqual([]);
    expect(cards()).toEqual(["New orders", "Preparing", "Ready", "Tables in use"]);
    expect(screen.getByTestId("staff-branch")).toHaveTextContent("TTDI");
    expect(document.body.textContent).not.toMatch(/A01|8 min/);
  });

  it("shows the other branch's own orders and tables", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "manager"]));
    two();
    await open(STAFF);
    await chooseBranch("TTDI");
    expect(names()).toEqual(["Pickup P777"]);
    expect(tables()).toEqual([["B07", "free"]]);
    expect(reasons()).toEqual([]);
  });

  it("is empty as soon as someone is taken off the branch", async () => {
    two();
    await open(STAFF);
    fake.staff.set(MEMBER, staffAt());
    await ringBell();
    expect(screen.getByRole("heading", { name: "You're not at a branch yet" })).toBeVisible();
    expect(document.body.textContent).not.toMatch(/A01|8 min/);
  });

  it("is gone as soon as nobody is signed in", async () => {
    two();
    const page = await open(STAFF);
    await sessionBecomes(null);
    expect(page.url()).toMatch(/^\/staff\/login/);
    expect(document.body.textContent).not.toMatch(/A01|8 min/);
  });
});

describe("when the server cannot be reached", () => {
  beforeEach(() => {
    setOrders(makeRound(a01));
  });

  it("says that the orders are not there, instead of that there are none", async () => {
    fake.trouble.set("openOrders", "fails");
    await open(STAFF);
    expect(screen.getByRole("alert")).toHaveTextContent("Mochi couldn't load the orders.");
    expect(screen.queryByText(/All caught up/)).toBeNull();
    expect(cards()[0]).toBe("New orders");
    fake.trouble.clear();
    tap("Try again");
    await settle();
    expect(names()).toEqual(["Table A01"]);
  });

  it("goes on with the orders when only the tables are missing", async () => {
    fake.trouble.set("staffTables", "fails");
    await open(STAFF);
    expect(names()).toEqual(["Table A01"]);
    const panel = within(screen.getByTestId("tables"));
    expect(panel.getByRole("alert")).toHaveTextContent("Mochi couldn't load the tables.");
    fake.trouble.clear();
    fireEvent.click(panel.getByRole("button", { name: "Try again" }));
    await settle();
    expect(tables()).toHaveLength(2);
  });

  it("keeps what it has when a refresh fails, says so, and catches up", async () => {
    await open(STAFF);
    fake.trouble.set("openOrders", "fails");
    setOrders(makeRound(a02));
    await ringBell();
    expect(names()).toEqual(["Table A01"]);
    const note = within(screen.getByTestId("load-stale"));
    fake.trouble.clear();
    fireEvent.click(note.getByRole("button", { name: "Try again" }));
    await settle();
    expect(names()).toEqual(["Table A02"]);
    expect(screen.queryByTestId("load-stale")).toBeNull();
  });

  it("waits for a connection, and then loads by itself", async () => {
    await open("/staff/team");
    onlineManager.setOnline(false);
    // Another role has nothing loaded yet.
    fake.staff.set(MEMBER, staffAt([ttdi, "cashier"]));
    setOrders(makeOrder({ branchId: ttdi.id, pickupNo: "P777" }));
    await ringBell();
    fireEvent.click(screen.getByRole("link", { name: "Overview" }));
    await settle();
    expect(
      screen.getAllByText("You're offline. This will load by itself once you're connected again."),
    ).toHaveLength(2);
    onlineManager.setOnline(true);
    await settle();
    expect(names()).toEqual(["Pickup P777"]);
  });
});

it("speaks Chinese too", async () => {
  window.localStorage.setItem("mochi-lang", "zh");
  setOrders(
    makeRound(a01, { since: ago(8), round: 2 }),
    makeRound(a02, { startedAt: ago(18) }),
    makeOrder({ pickupNo: "P052", status: "ready", readyAt: ago(20), collectAt: ago(15) }),
  );
  await open(STAFF);
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("概览");
  expect(cards().slice(0, 3)).toEqual(["新订单1最久 8 分钟", "制作中11 单超时", "已备好11 单待取"]);
  expect(rows().map((row) => row.textContent)).toEqual([
    "A02 号桌2× 小熊拿铁超时 3 分钟制作中制作完成",
    "自取 P0522× 小熊拿铁未取餐 20 分钟已备好已取餐",
    "A01 号桌第 2 轮2× 小熊拿铁等待 8 分钟新订单开始制作",
  ]);
  expect(document.body.textContent).not.toMatch(/Table|Waiting|Ready|Start/);
});
