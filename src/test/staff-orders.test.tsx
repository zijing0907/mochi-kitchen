import { onlineManager } from "@tanstack/react-query";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { calledNo } from "@/lib/order-types";
import type { OrderDetails, StaffMe, StaffTable } from "@/lib/staff";

import {
  ADMIN,
  fake,
  holdTheClock,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  ringBell,
  sessionBecomes,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { makeStep } from "./handover-data";
import {
  ago,
  makeDelivery,
  makeOrder,
  makeRound,
  makeTable,
  makeTakeaway,
  startOver,
} from "./staff-data";

// The history in small parts, so a few orders are enough to come to its end.
vi.mock("@/lib/staff", async (load) => ({
  ...(await load<object>()),
  PAST_STEP: 6,
  PAST_MAX: 12,
}));

const PAGE = "/staff/orders";
const STEP = "5e5e5e5e-0000-4000-8000-000000000001";
type Layout = "list" | "grid";

const cards = () => screen.queryAllByTestId("staff-order");
const nameOf = (card: HTMLElement) => card.querySelector("a .font-extrabold")!.textContent;
const names = () => cards().map(nameOf);
const card = (name: string) => cards().find((one) => nameOf(one) === name)!;
const inside = (name: string, part: string) => within(card(name)).getByTestId(part);
const buttonIn = (name: string) => within(card(name)).queryByRole("button");
const layout = () => cards()[0]?.parentElement!.dataset["layout"];
const choose = async (which: Layout) => {
  tap(which === "list" ? "List view" : "Grid view");
  await settle();
};
/** Also while an order's details are on top of them. */
const tabs = () => within(screen.getByRole("group", { name: "Orders", hidden: true }));
const allTabs = () =>
  tabs()
    .getAllByRole("button", { hidden: true })
    .map((tab) => tab.textContent);
const openTab = async (name: string) => {
  fireEvent.click(tabs().getByRole("button", { name: new RegExp(`^${name}`) }));
  await settle();
};
const openNow = () => tabs().getByRole("button", { pressed: true }).textContent;
const pick = async (menu: string, option: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: new RegExp(`^${menu}`) }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: option }));
  await settle();
};
const search = () => screen.getByRole<HTMLInputElement>("searchbox");
const type = (words: string) => fireEvent.change(search(), { target: { value: words } });
const drawer = () => screen.queryByRole("dialog", { name: "Order details" });
const chooseBranch = async (name: string) => {
  fireEvent.keyDown(screen.getByTestId("staff-branch"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await settle();
};
const setOrders = (...orders: OrderDetails[]) => {
  fake.staffOrders = orders;
};
/** What stands in the address: the page, and what it shows. */
const address = ({ url }: { url: () => string }) =>
  Object.fromEntries(new URL(url(), "https://mochi.test").searchParams);
/** What the server does when an order is moved along. */
const movesOn = (order: OrderDetails, over: Partial<OrderDetails>) =>
  fake.moveOrder.mockImplementation(async () => {
    fake.staffOrders = (fake.staffOrders as OrderDetails[]).map((one) =>
      one.id === order.id ? { ...one, isNew: false, ...over } : one,
    );
    return "moved";
  });

const dish = (dishId: string, qty = 1, choices = {}) => ({ key: dishId, dishId, choices, qty });
let a01: StaffTable;
let a02: StaffTable;
beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"]));
  a01 = makeTable("A01");
  a02 = makeTable("A02");
});
afterEach(() => {
  onlineManager.setOnline(true);
});

/** One of every kind: late, on its way, waiting to be collected, new, and booked for later. */
const aBusyMoment = () => {
  const orders = {
    late: makeRound(a01, { since: ago(40), startedAt: ago(39) }),
    round: makeRound(a02, { since: ago(1), round: 2, remarks: "No straw, please" }),
    forgotten: makeOrder({
      pickupNo: "P052",
      since: ago(40),
      status: "ready",
      readyAt: ago(17),
      collectAt: ago(15),
    }),
    delivery: makeDelivery({ since: ago(3), status: "preparing", startedAt: ago(2) }),
    booked: makeOrder({
      pickupNo: "P060",
      since: ago(50),
      when: "scheduled",
      collectAt: ago(-120),
    }),
  };
  setOrders(...Object.values(orders));
  return orders;
};

describe("what a card says", () => {
  it("is the same in the list and in the grid, with the same button", async () => {
    const orders = aBusyMoment();
    orders.round.desk!.guest = false;
    const says = () =>
      cards().map((one) => [
        nameOf(one),
        within(one).getByTestId("order-state").textContent,
        within(one).getByTestId("order-pace").textContent,
        /RM \d+\.\d\d/.exec(one.textContent)?.[0],
        /Unpaid|Paid online|Paid/.exec(one.textContent)?.[0],
        within(one).queryByText("Note") ? "with a note" : "",
        within(one).getByRole("button").textContent,
      ]);
    const expected = [
      ["Table A01", "Preparing", "25 min overdue", "RM 44.00", "Unpaid", "", "Mark ready"],
      [
        "Pickup P052",
        "Ready",
        "Uncollected 17 min",
        "RM 44.00",
        "Paid online",
        "",
        "Mark collected",
      ],
      ["Table A02", "New", "Waiting 1 min", "RM 44.00", "Unpaid", "with a note", "Start preparing"],
      [
        "Delivery #0006",
        "Preparing",
        "In prep · 3 min",
        "RM 44.00",
        "Paid online",
        "",
        "Mark ready",
      ],
    ];
    await open(PAGE);
    expect(layout()).toBe("list");
    expect(says()).toEqual(expected);
    // Who ordered is in the list, which has a line for it.
    expect(card("Table A01").textContent).toContain("Dine-in, Guest#260615-0003");
    expect(card("Table A02").textContent).toContain("Round 2, Member#260615-0004");
    expect(card("Pickup P052").textContent).toContain("#260615-0005, Guest");
    await choose("grid");
    expect(layout()).toBe("grid");
    expect(says()).toEqual(expected);
    expect(card("Table A02")).toHaveTextContent("Round 2");
    for (const order of [orders.late, orders.round])
      expect(screen.getByText(`#${order.orderNo}`)).toBeVisible();
  });

  it.each(["list", "grid"] as const)(
    "shows in the %s what is late, and what waits",
    async (which) => {
      aBusyMoment();
      await open(PAGE);
      await choose(which);
      expect(card("Table A01")).toHaveClass("bg-alert-soft");
      expect(inside("Table A01", "order-pace")).toHaveClass("text-alert");
      expect(card("Pickup P052")).not.toHaveClass("bg-alert-soft");
      expect(inside("Pickup P052", "order-pace")).toHaveClass("text-warn");
      expect(inside("Table A02", "order-pace")).toHaveClass("text-foreground");
      // The state has its own colour, whatever the time says.
      expect(inside("Table A02", "order-state")).toHaveClass("bg-info-soft");
      expect(inside("Table A01", "order-state")).toHaveClass("bg-busy-soft");
      expect(inside("Pickup P052", "order-state")).toHaveClass("bg-good-soft");
    },
  );

  it("names the first dishes, and how many more there are", async () => {
    const dishes = [dish("latte", 2), dish("cookies"), dish("curry", 12), dish("bun")];
    setOrders(
      makeRound(a01, { lines: dishes }),
      makeRound(a02, { lines: dishes.slice(0, 3) }),
      makeOrder({ lines: dishes.slice(0, 2) }),
    );
    const said = (name: string) =>
      [...card(name).querySelectorAll("ul > li")].map((line) => line.textContent);
    await open(PAGE);
    expect(said("Table A01")).toEqual(["2×Little Bear Latte", "+3 more"]);
    expect(said("Table A02")).toEqual(["2×Little Bear Latte", "+2 more"]);
    expect(said("Pickup P001")).toEqual(["2×Little Bear Latte", "1×Bear Butter Cookies"]);
    await choose("grid");
    expect(said("Table A01")).toEqual(["2×Little Bear Latte", "1×Bear Butter Cookies", "+2 more"]);
    expect(said("Table A02")).toHaveLength(3);
    expect(said("Table A02")[2]).toMatch(/^12×/);
  });

  it("tells what is paid by what the server says, and never by anything else", async () => {
    const unknown = makeRound(a02);
    unknown.desk!.billPaid = null;
    const paid = makeRound(a01, { status: "ready", readyAt: ago(1) });
    paid.desk!.billPaid = true;
    setOrders(paid, unknown);
    await open(PAGE);
    expect(within(card("Table A01")).getByText("Paid")).toBeVisible();
    expect(within(card("Table A02")).getByText("Pay at counter")).toBeVisible();
  });

  it("says what was sold at the counter, that it is paid, and what was given back", async () => {
    const [paid, partly] = [makeTakeaway({ since: ago(3) }), makeTakeaway({ since: ago(2) })];
    partly.desk!.refundedSen = 1_775;
    const pickup = makeOrder({ status: "ready", readyAt: ago(1), collectAt: ago(1) });
    setOrders(paid, partly, pickup);
    await open(PAGE);
    const name = (order: OrderDetails) => `Takeaway ${calledNo(order)}`;
    expect(within(card(name(paid))).getByText("Paid")).toBeVisible();
    expect(within(card(name(partly))).getByText("Partly refunded")).toBeVisible();
    expect(within(card("Pickup P001")).getByText("Paid online")).toBeVisible();
    await pick("Order type", "Takeaway");
    expect(names()).toEqual([name(paid), name(partly)]);
    type(name(partly));
    await waitFor(() => expect(names()).toEqual([name(partly)]));
  });

  it("is nothing about money or customers in the kitchen, but how a dish is wanted", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    setOrders(
      makeRound(a01, {
        lines: [dish("latte", 2, { shot: "double" })],
        remarks: "No straw, please",
      }),
      makeOrder({ status: "ready", readyAt: ago(1) }),
      makeDelivery({ status: "ready", readyAt: ago(1) }),
    );
    await open(PAGE);
    for (const which of ["grid", "list"] as const) {
      await choose(which);
      expect(names()).toEqual(["Table A01", "Pickup P001", "Delivery #0005"]);
      expect(card("Table A01")).toHaveTextContent(/Little Bear Latte ?.*Double shot/);
      expect(within(card("Table A01")).getByText("Note")).toBeVisible();
      expect(document.body.textContent).not.toMatch(/RM |[Pp]aid|Pay at|Guest|Member|Gina|\+60/);
      // Handing over is up to the desk.
      expect(cards().map((one) => within(one).queryByRole("button")?.textContent)).toEqual([
        "Start preparing",
        undefined,
        undefined,
      ]);
    }
  });

  it("says which part of a table's round can be served already", async () => {
    const stations = [{ station: "drinks" as const, press: "p", at: ago(1), settled: true }];
    const over = { startedAt: ago(3), left: ["hot" as const], stations };
    setOrders(makeRound(a01, over), makeOrder({ status: "preparing", ...over }));
    await open(PAGE);
    expect(within(card("Table A01")).getByText("Drinks ready")).toBeVisible();
    expect(within(card("Pickup P001")).queryByText("Drinks ready")).toBeNull();
    await choose("grid");
    expect(within(card("Table A01")).getByText("Drinks ready")).toBeVisible();
  });

  it("speaks Chinese", async () => {
    aBusyMoment();
    await open(PAGE);
    tap("Switch language");
    expect(allTabsIn("订单")).toEqual([
      "进行中4",
      "新订单1",
      "制作中2",
      "已备好1",
      "已预约1",
      "历史订单",
    ]);
    expect(card("A01 号桌")).toHaveTextContent(
      /堂食，游客.*未付款.*制作中.*超时 25 分钟.*制作完成/,
    );
    expect(screen.getByRole("searchbox", { name: "搜索订单号或桌号" })).toBeVisible();
  });
});
const allTabsIn = (group: string) =>
  within(screen.getByRole("group", { name: group }))
    .getAllByRole("button")
    .map((tab) => tab.textContent);

describe("the tabs", () => {
  it("have each order in its place, and count them", async () => {
    aBusyMoment();
    const page = await open(PAGE);
    expect(allTabs()).toEqual(["Active4", "New1", "Preparing2", "Ready1", "Scheduled1", "History"]);
    expect(openNow()).toBe("Active4");
    await openTab("New");
    expect([page.url(), ...names()]).toEqual([`${PAGE}?state=new`, "Table A02"]);
    await openTab("Preparing");
    expect(names()).toEqual(["Table A01", "Delivery #0006"]);
    await openTab("Ready");
    expect(names()).toEqual(["Pickup P052"]);
    await openTab("Scheduled");
    expect(names()).toEqual(["Pickup P060"]);
    await openTab("Active");
    expect(page.url()).toBe(PAGE);
    expect(names()).toHaveLength(4);
    // Looking through them is one step back, not five.
    expect(screen.getByRole("button", { name: "1 new order" })).toBeVisible();
  });

  it("say so when nothing is in them", async () => {
    await open(PAGE);
    expect(allTabs()).toEqual(["Active0", "New0", "Preparing0", "Ready0", "Scheduled", "History"]);
    const says = async (tab: string) => {
      await openTab(tab);
      return screen.getByText(/^(No |Nothing |All caught up)/).textContent;
    };
    expect(await says("Active")).toBe("All caught up. New orders appear here by themselves.");
    expect(await says("New")).toBe("No orders like this right now.");
    expect(await says("Scheduled")).toBe("Nothing is booked for later.");
    expect(await says("History")).toBe("No finished orders yet.");
    expect(screen.queryByRole("button", { name: "Show all orders" })).toBeNull();
  });

  it("open from a link, and ignore what does not exist", async () => {
    aBusyMoment();
    await open(`${PAGE}?show=pickup&state=ready`);
    expect(names()).toEqual(["Pickup P052"]);
    await open(`${PAGE}?show=express&state=lost&sort=cheapest`);
    expect(openNow()).toBe("Active4");
    expect(names()).toHaveLength(4);
  });

  it("never have an order that is not paid for, and keep what is over to the history", async () => {
    aBusyMoment();
    (fake.staffOrders as OrderDetails[]).push(
      makeOrder({ pickupNo: "P070", status: "done", completedAt: ago(1) }),
      makeOrder({ pickupNo: null, status: "awaiting_payment" }),
    );
    await open(PAGE);
    expect(allTabs()[0]).toBe("Active4");
    await openTab("History");
    expect(names()).toEqual(["Pickup P070"]);
  });
});

describe("finding an order", () => {
  it.each([
    ["a table", "table a01", ["Table A01"]],
    ["a pickup number", "p05", ["Pickup P052"]],
    ["an order number", "0006", ["Delivery #0006"]],
    ["the end of one", "#6", ["Delivery #0006"]],
  ])("goes by %s, as it is typed", async (_, words, found) => {
    aBusyMoment();
    const page = await open(PAGE);
    type(words);
    // At once, before anything is asked or saved.
    expect(names()).toEqual(found);
    expect(screen.getByText("1 order")).toHaveAttribute("role", "status");
    await waitFor(() => expect(address(page)).toEqual({ q: words }));
    // A refresh finds it again.
    await open(page.url());
    expect(search()).toHaveValue(words);
    expect(names()).toEqual(found);
  });

  it("counts what was found in every tab, and can be cleared", async () => {
    aBusyMoment();
    await open(PAGE);
    type("p0");
    expect(allTabs()).toEqual(["Active1", "New0", "Preparing0", "Ready1", "Scheduled1", "History"]);
    tap("Clear search");
    expect(search()).toHaveValue("");
    expect(search()).toHaveFocus();
    expect(names()).toHaveLength(4);
  });

  it("offers to look further when there is nothing", async () => {
    aBusyMoment();
    (fake.staffOrders as OrderDetails[]).push(
      makeOrder({ pickupNo: "P099", status: "done", completedAt: ago(30) }),
    );
    const page = await open(PAGE);
    type("p099");
    await waitFor(() => expect(address(page)).toEqual({ q: "p099" }));
    expect(cards()).toEqual([]);
    tap("Look in History");
    await settle();
    expect(address(page)).toEqual({ q: "p099", state: "history" });
    expect(names()).toEqual(["Pickup P099"]);
    type("nothing");
    await waitFor(() => expect(cards()).toEqual([]));
    tap("Show all orders");
    await settle();
    expect(page.url()).toBe(`${PAGE}?state=history`);
    expect(search()).toHaveValue("");
    expect(names()).toEqual(["Pickup P099"]);
  });

  it("goes by the type too", async () => {
    aBusyMoment();
    const page = await open(PAGE);
    await pick("Order type", "Dine-in");
    expect(page.url()).toBe(`${PAGE}?show=dinein`);
    expect(names()).toEqual(["Table A01", "Table A02"]);
    expect(allTabs()).toEqual(["Active2", "New1", "Preparing1", "Ready0", "Scheduled", "History"]);
    await pick("Order type", "Delivery");
    expect(names()).toEqual(["Delivery #0006"]);
    await pick("Order type", "All types");
    expect(page.url()).toBe(PAGE);
    expect(names()).toHaveLength(4);
  });
});

describe("the order they are in", () => {
  it("is the most pressing first, or by when they came in", async () => {
    aBusyMoment();
    const page = await open(PAGE);
    expect(names()).toEqual(["Table A01", "Pickup P052", "Table A02", "Delivery #0006"]);
    await pick("Sort by", "Newest first");
    expect(address(page)).toEqual({ sort: "newest" });
    expect(names()).toEqual(["Table A02", "Delivery #0006", "Pickup P052", "Table A01"]);
    await pick("Sort by", "Oldest first");
    expect(names()).toEqual(["Table A01", "Pickup P052", "Delivery #0006", "Table A02"]);
    await pick("Sort by", "Most urgent first");
    expect(page.url()).toBe(PAGE);
  });

  it("starts anew in the history, where nothing is pressing", async () => {
    setOrders(
      makeOrder({ pickupNo: "P001", status: "done", completedAt: ago(30) }),
      makeOrder({ pickupNo: "P002", status: "done", completedAt: ago(10) }),
    );
    const page = await open(`${PAGE}?sort=oldest`);
    await openTab("History");
    expect(page.url()).toBe(`${PAGE}?state=history`);
    expect(names()).toEqual(["Pickup P002", "Pickup P001"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /^Sort by/ }), { key: "Enter" });
    expect((await screen.findAllByRole("menuitemradio")).map((one) => one.textContent)).toEqual([
      "Newest first",
      "Oldest first",
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Oldest first" }));
    await settle();
    expect(names()).toEqual(["Pickup P001", "Pickup P002"]);
    await openTab("Active");
    expect(page.url()).toBe(PAGE);
  });
});

describe("the times", () => {
  it.each(["list", "grid"] as const)("go on by themselves in the %s", async (which) => {
    holdTheClock();
    setOrders(
      makeRound(a01, { since: ago(14) }),
      makeOrder({ status: "ready", readyAt: ago(14), collectAt: ago(14) }),
    );
    await open(PAGE);
    await choose(which);
    const pace = (name: string) => inside(name, "order-pace").textContent;
    expect([pace("Table A01"), pace("Pickup P001")]).toEqual(["Waiting 14 min", "Ready 14 min"]);
    expect(card("Table A01")).not.toHaveClass("bg-alert-soft");
    const asked = fake.asked.get("openOrders");
    await pass(60_000);
    expect([pace("Table A01"), pace("Pickup P001")]).toEqual([
      "Waiting 15 min",
      "Uncollected 15 min",
    ]);
    expect(card("Table A01")).toHaveClass("bg-alert-soft");
    expect(fake.asked.get("openOrders")).toBe(asked);
  });

  it("go by the server's clock when the tablet's is wrong", async () => {
    fake.clockAhead = 10 * 60_000;
    setOrders(makeRound(a01, { startedAt: ago(0) }));
    await open(PAGE);
    expect(inside("Table A01", "order-pace")).toHaveTextContent("In prep · 10 min");
  });
});

describe("a booked order", () => {
  it("joins the others when it is time to start on it, and only then rings the bell", async () => {
    holdTheClock();
    setOrders(
      makeOrder({ pickupNo: "P060", when: "scheduled", collectAt: ago(-17), since: ago(60) }),
    );
    await open(PAGE);
    expect(allTabs().slice(0, 5)).toEqual([
      "Active0",
      "New0",
      "Preparing0",
      "Ready0",
      "Scheduled1",
    ]);
    expect(screen.getByRole("button", { name: "New orders" })).toBeVisible();
    await openTab("Scheduled");
    expect(inside("Pickup P060", "order-state")).toHaveTextContent("Scheduled");
    expect(inside("Pickup P060", "order-pace")).toHaveTextContent("Start 12:02 PM");
    expect(card("Pickup P060")).toHaveTextContent("Collect: 12:17 PM");
    await pass(3 * 60_000);
    expect(cards()).toEqual([]);
    expect(allTabs().slice(0, 5)).toEqual(["Active1", "New1", "Preparing0", "Ready0", "Scheduled"]);
    expect(screen.getByRole("button", { name: "1 new order" })).toBeVisible();
  });

  it("can be started early, after a question", async () => {
    const order = makeOrder({ pickupNo: "P060", when: "scheduled", collectAt: ago(-120) });
    setOrders(order);
    movesOn(order, { status: "preparing", startedAt: ago(0) });
    await open(`${PAGE}?state=scheduled`);
    fireEvent.click(buttonIn("Pickup P060")!);
    const question = within(screen.getByRole("alertdialog"));
    expect(question.getByText(/It is booked for 2:00 PM\. Starting at 1:45 PM/)).toBeVisible();
    expect(fake.moveOrder).not.toHaveBeenCalled();
    fireEvent.click(question.getByRole("button", { name: "Start preparing" }));
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: order.id, status: "preparing" },
    });
  });
});

describe.each(["list", "grid"] as const)("the button in the %s", (which) => {
  const openPage = async () => {
    window.localStorage.setItem(`mochi-staff-orders-${MEMBER}`, which);
    const page = await open(PAGE);
    expect(layout()).toBe(which);
    return page;
  };

  it.each([
    ["a new round", () => makeRound(a01), "Start preparing", "preparing"],
    ["one being made", () => makeRound(a01, { startedAt: ago(1) }), "Mark ready", "ready"],
    [
      "a round that is ready",
      () => makeRound(a01, { status: "ready", readyAt: ago(1) }),
      "Mark as served",
      "done",
    ],
  ] as const)("takes %s further, once, and does not open it", async (_, make, label, status) => {
    const order = make();
    setOrders(order);
    movesOn(order, { status, startedAt: ago(0) });
    const page = await openPage();
    const button = buttonIn("Table A01")!;
    expect(button).toHaveTextContent(label);
    fireEvent.click(button);
    fireEvent.click(button);
    await settle();
    fireEvent.click(button);
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({ data: { id: order.id, status } });
    expect(drawer()).toBeNull();
    expect(page.url()).toBe(PAGE);
  });

  it("asks before a pickup is handed over, which can be undone", async () => {
    const order = makeOrder({ status: "ready", readyAt: ago(1) });
    setOrders(order);
    fake.collectPickup.mockImplementation(async () => {
      setOrders();
      return { result: "done", step: makeStep("collected", { id: STEP }) };
    });
    fake.undoHandover.mockImplementation(async () => {
      setOrders(order);
      return "undone";
    });
    await openPage();
    fireEvent.click(buttonIn("Pickup P001")!);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: "Not yet" }),
    );
    await settle();
    expect(fake.collectPickup).not.toHaveBeenCalled();
    fireEvent.click(buttonIn("Pickup P001")!);
    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", { name: /^(Yes|Confirm|Hand)/ }),
    );
    await settle();
    expect(fake.collectPickup).toHaveBeenCalledExactlyOnceWith({
      data: { orderId: order.id, scan: null, requestId: expect.any(String) },
    });
    expect(fake.moveOrder).not.toHaveBeenCalled();
    expect(buttonIn("Pickup P001")).toHaveAttribute("aria-disabled", "true");
    expect(await screen.findByText("Pickup P001 collected")).toBeVisible();
    tap("Undo");
    await settle();
    expect(fake.undoHandover).toHaveBeenCalledExactlyOnceWith({ data: { stepId: STEP } });
    await waitFor(() => expect(buttonIn("Pickup P001")).toHaveTextContent("Mark collected"), {
      timeout: 3_000,
    });
  });

  it("leads to where a delivery is handed to its rider", async () => {
    const order = makeDelivery({ status: "ready", readyAt: ago(1) });
    setOrders(order);
    const page = await openPage();
    fireEvent.click(within(card("Delivery #0003")).getByRole("link", { name: /^Hand to rider/ }));
    await settle();
    expect(page.url()).toBe(`/staff/orders/handover?at=${order.id}`);
  });

  it("leaves out a tap that was meant for what the button said a moment ago", async () => {
    holdTheClock();
    const order = makeRound(a01);
    setOrders(order);
    await openPage();
    await pass(1_000);
    // Somebody else starts on it just as the finger comes down.
    setOrders({ ...order, isNew: false, startedAt: ago(0) });
    await ringBell();
    const button = buttonIn("Table A01")!;
    expect(button).toHaveTextContent("Mark ready");
    fireEvent.click(button, { detail: 1 });
    await settle();
    expect(fake.moveOrder).not.toHaveBeenCalled();
    await pass(400);
    fireEvent.click(button, { detail: 1 });
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: order.id, status: "ready" },
    });
  });

  it("lets Mark ready be taken back for a few seconds", async () => {
    holdTheClock();
    const round = makeRound(a01, { startedAt: ago(3) });
    setOrders(round);
    const press = crypto.randomUUID();
    const marked = () => ({
      left: [],
      stations: [{ station: "drinks" as const, press, at: Date.now(), settled: false }],
    });
    movesOn(round, marked());
    await open(PAGE);
    const button = () => buttonIn("Table A01");
    fireEvent.click(button()!);
    await pass(300);
    expect(button()).toHaveTextContent("Ready");
    await pass(700);
    expect(button()).toHaveTextContent("Undo");
    fake.undoReady.mockImplementation(async () => {
      setOrders({ ...round, isNew: false });
      return "done";
    });
    fireEvent.click(button()!);
    await pass(1_000);
    expect(fake.undoReady).toHaveBeenCalledExactlyOnceWith({ data: { orderId: round.id, press } });
    expect(button()).toHaveTextContent("Mark ready");
    // And when nobody takes it back, the page asks by itself what became of it.
    movesOn(round, marked());
    fireEvent.click(button()!);
    await pass(1_000);
    expect(button()).toHaveTextContent("Undo");
    setOrders({ ...round, isNew: false, status: "ready", readyAt: Date.now(), left: [] });
    await pass(5_500);
    expect(button()).toHaveTextContent("Mark as served");
  });

  it("says when it is too late to take it back", async () => {
    const round = makeRound(a01, {
      startedAt: ago(3),
      left: [],
      stations: [{ station: "drinks", press: "p", at: Date.now(), settled: false }],
    });
    setOrders(round);
    fake.undoReady.mockResolvedValue("too_late");
    await open(PAGE);
    fireEvent.click(buttonIn("Table A01")!);
    expect(await screen.findByText(/^Too late to undo/)).toBeVisible();
  });

  it("says when somebody else was faster, and shows where the order is now", async () => {
    const order = makeRound(a01);
    setOrders(order);
    fake.moveOrder.mockImplementation(async () => {
      setOrders({ ...order, isNew: false, startedAt: ago(1), status: "ready", readyAt: ago(0) });
      return "changed";
    });
    await openPage();
    fireEvent.click(buttonIn("Table A01")!);
    await settle();
    expect(
      screen.getByText("Someone was faster: this order has already moved on."),
    ).toBeInTheDocument();
    expect(inside("Table A01", "order-state")).toHaveTextContent("Ready");
    expect(buttonIn("Table A01")).toHaveTextContent("Mark as served");
  });

  it.each([
    ["forbidden", "Your role doesn't allow this."],
    ["not_found", "That didn't work. The order may have changed in the meantime."],
    ["failed", "That didn't work. The order may have changed in the meantime."],
  ])("can be tapped again when it did not work: %s", async (result, says) => {
    fake.moveOrder.mockResolvedValue(result);
    setOrders(makeRound(a01));
    await openPage();
    fireEvent.click(buttonIn("Table A01")!);
    expect(await screen.findByText(says)).toBeInTheDocument();
    await settle();
    expect(buttonIn("Table A01")).toHaveAttribute("aria-disabled", "false");
  });
});

describe("the history", () => {
  const over = () => {
    const refunded = makeOrder({ pickupNo: "P003", status: "cancelled", cancelledAt: ago(30) });
    refunded.desk!.payment = "refunded";
    const failed = makeDelivery({ status: "delivery_failed", since: ago(40) });
    const paid = makeRound(a01, { status: "done", completedAt: ago(20) });
    paid.desk!.billPaid = true;
    setOrders(
      makeDelivery({ status: "on_the_way", since: ago(5) }),
      makeRound(a02, { status: "done", completedAt: ago(10) }),
      paid,
      refunded,
      failed,
      makeOrder({ pickupNo: "P009", status: "done", completedAt: ago(50) }),
      makeOrder({ pickupNo: "P010", branchId: ttdi.id, status: "done", completedAt: ago(1) }),
    );
  };

  it("keeps served, collected, cancelled, refunded and failed apart, with nothing left to press", async () => {
    over();
    await open(`${PAGE}?state=history`);
    const says = () =>
      cards().map((one) => [
        nameOf(one),
        within(one).getByTestId("order-state").textContent,
        within(one).getByTestId("order-pace").textContent,
        /Unpaid|Paid online|Paid|Refunded|Not paid/.exec(one.textContent)?.[0],
      ]);
    const expected = [
      ["Table A02", "Served", "11:50 AM", "Unpaid"],
      ["Table A01", "Served", "11:40 AM", "Paid"],
      ["Pickup P003", "Cancelled", "11:30 AM", "Refunded"],
      ["Delivery #0004", "Delivery failed", "11:20 AM", "Paid online"],
      ["Pickup P009", "Completed", "11:10 AM", "Paid online"],
    ];
    expect(says()).toEqual(expected);
    await choose("grid");
    expect(says()).toEqual(expected);
    expect(cards().flatMap((one) => within(one).queryAllByRole("button"))).toEqual([]);
    expect(inside("Pickup P003", "order-state")).toHaveClass("text-alert");
    // Its details open like any other's.
    fireEvent.click(within(card("Pickup P003")).getByRole("link"));
    await settle();
    expect(within(drawer()!).getByTestId("order-state")).toHaveTextContent("Cancelled");
  });

  it("is only asked for when somebody looks at it", async () => {
    over();
    await open(PAGE);
    expect(fake.asked.get("pastOrders")).toBeUndefined();
    await openTab("History");
    expect(fake.asked.get("pastOrders")).toBe(1);
  });

  it("comes a part at a time, up to an end", async () => {
    setOrders(
      ...Array.from({ length: 14 }, (_, at) =>
        makeOrder({ status: "done", pickupNo: `P${100 + at}`, completedAt: ago(at + 1) }),
      ),
    );
    await open(`${PAGE}?state=history`);
    expect(names()).toHaveLength(6);
    tap("Load more");
    await settle();
    expect(names()).toHaveLength(12);
    expect(names()[11]).toBe("Pickup P111");
    expect(screen.queryByRole("button", { name: "Load more" })).toBeNull();
    expect(screen.getByText("Search by number to find older orders.")).toBeVisible();
    // Something else starts at its beginning again.
    await pick("Sort by", "Oldest first");
    expect(names()).toHaveLength(6);
    expect(names()[0]).toBe("Pickup P113");
  });

  it("is searched when somebody stops typing, and stays as it was until then", async () => {
    holdTheClock();
    over();
    await open(`${PAGE}?state=history`);
    const asked = fake.asked.get("pastOrders")!;
    for (const words of ["p", "p0", "p00", "p009"]) {
      type(words);
      await pass(100);
    }
    expect(fake.asked.get("pastOrders")).toBe(asked);
    expect(names()).toHaveLength(5);
    await pass(250);
    expect(fake.asked.get("pastOrders")).toBe(asked + 1);
    expect(names()).toEqual(["Pickup P009"]);
  });

  it("says when it could not be loaded, and goes on with the rest", async () => {
    over();
    fake.trouble.set("pastOrders", "fails");
    await open(`${PAGE}?state=history`);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mochi couldn't load the orders.");
    expect(screen.queryByText("No finished orders yet.")).toBeNull();
    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(names()).toHaveLength(5));
  });

  it("does not have what a rider has yet, which is found by its number all the same", async () => {
    over();
    const page = await open(`${PAGE}?q=0006`);
    const away = screen.getByTestId("away-order");
    expect(away).toHaveTextContent("#0006");
    fireEvent.click(away);
    await settle();
    expect(page.url()).toMatch(/^\/staff\/orders\/handover\?at=/);
  });

  it("is not for the kitchen, not even from its address", async () => {
    over();
    (fake.staffOrders as OrderDetails[]).push(makeRound(a01));
    worksAs(staffAt([klcc, "kitchen"]));
    await open(`${PAGE}?state=history&q=a0`);
    expect(allTabs()).toEqual(["Active1", "New1", "Preparing0", "Ready0", "Scheduled"]);
    expect(names()).toEqual(["Table A01"]);
    type("p009");
    expect(screen.queryByRole("button", { name: "Look in History" })).toBeNull();
    expect(fake.asked.get("pastOrders")).toBeUndefined();
  });
});

describe("the layout", () => {
  beforeEach(() => setOrders(makeRound(a01)));

  it.each<[string, StaffMe, Layout]>([
    ["a cashier", staffAt([klcc, "cashier"]), "list"],
    ["a manager", staffAt([klcc, "manager"]), "list"],
    ["an admin", ADMIN, "list"],
    ["the kitchen", staffAt([klcc, "kitchen"]), "grid"],
  ])("is at first the usual one for %s", async (_, me, usual) => {
    worksAs(me);
    await open(PAGE);
    expect(layout()).toBe(usual);
    expect(
      screen.getByRole("button", { name: usual === "list" ? "List view" : "Grid view" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("is remembered for each person on this device", async () => {
    await open(PAGE);
    await choose("grid");
    await open(PAGE);
    expect(layout()).toBe("grid");
    // Somebody else uses the same tablet.
    worksAs(staffAt([klcc, "cashier"]), OTHER_MEMBER);
    await open(PAGE);
    expect(layout()).toBe("list");
    worksAs(staffAt([klcc, "cashier"]));
    await open(PAGE);
    expect(layout()).toBe("grid");
    // On another device they start as usual.
    window.localStorage.clear();
    await open(PAGE);
    expect(layout()).toBe("list");
  });

  it("is the usual one when what was kept makes no sense", async () => {
    window.localStorage.setItem(`mochi-staff-orders-${MEMBER}`, "carousel");
    await open(PAGE);
    expect(layout()).toBe("list");
  });

  it("keeps the tab, the type, the search and the sorting", async () => {
    aBusyMoment();
    const from = `${PAGE}?show=dinein&state=preparing&q=a0&sort=oldest`;
    const page = await open(from);
    await choose("grid");
    expect(page.url()).toBe(from);
    expect(names()).toEqual(["Table A01"]);
    expect(search()).toHaveValue("a0");
  });
});

describe("the place in the list", () => {
  const main = () => screen.getByRole("main");
  /** jsdom lays nothing out: a bar that ends at 190, and rows of one or three cards. */
  const layOut = () =>
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      const box = (top: number, height: number) => ({ top, bottom: top + height }) as DOMRect;
      const at = cards().indexOf(this as HTMLElement);
      if (at < 0) return box(64, 126);
      const [across, high] = layout() === "grid" ? [3, 300] : [1, 100];
      return box(200 + Math.floor(at / across) * high - main().scrollTop, high - 10);
    });
  beforeEach(() => {
    setOrders(...Array.from({ length: 12 }, (_, at) => makeOrder({ pickupNo: `P${100 + at}` })));
  });

  it("is still there after the details were open", async () => {
    const from = `${PAGE}?show=pickup&state=new&sort=newest`;
    const page = await open(from);
    main().scrollTop = 450;
    fireEvent.click(within(cards()[4]!).getByRole("link"));
    await settle();
    expect(drawer()).toBeVisible();
    expect(names()).toHaveLength(12);
    page.back();
    await settle();
    expect(drawer()).toBeNull();
    expect(page.url()).toBe(from);
    expect(main().scrollTop).toBe(450);
  });

  it("has the same order on top in the other layout", async () => {
    await open(PAGE);
    layOut();
    main().scrollTop = 450;
    // The fifth is the first one below the bar. In a grid it is in the second row.
    await choose("grid");
    expect(main().scrollTop).toBe(300);
    // And at the start both begin at the start.
    main().scrollTop = 0;
    await choose("list");
    expect(main().scrollTop).toBe(0);
  });

  it("is the start for another tab, type, search or sorting", async () => {
    await open(PAGE);
    const starts = async (change: () => unknown) => {
      main().scrollTop = 450;
      await change();
      await settle();
      return main().scrollTop === 0;
    };
    expect(await starts(() => openTab("New"))).toBe(true);
    expect(await starts(() => pick("Order type", "Pickup"))).toBe(true);
    expect(await starts(() => pick("Sort by", "Newest first"))).toBe(true);
    expect(await starts(() => type("p10"))).toBe(true);
    // Not when only an order comes in.
    expect(
      await starts(async () => {
        (fake.staffOrders as OrderDetails[]).push(makeOrder({ pickupNo: "P109" }));
        await ringBell();
      }),
    ).toBe(false);
  });

  it.each(["list", "grid"] as const)(
    "does not move away under somebody's finger in the %s",
    async (which) => {
      holdTheClock();
      const first = makeRound(a01, { startedAt: ago(3) });
      setOrders(first, makeOrder({ pickupNo: "P009", status: "ready", readyAt: ago(1) }));
      await open(PAGE);
      await choose(which);
      fireEvent.pointerDown(cards()[0]!);
      // Somebody else hands the pickup over, and one that has waited for long comes in.
      setOrders(first, makeRound(a02, { since: ago(9) }));
      await ringBell();
      expect(names()).toEqual(["Table A01", "Pickup P009"]);
      expect(buttonIn("Pickup P009")).toBeNull();
      // The numbers are right at once.
      expect(allTabs().slice(0, 4)).toEqual(["Active2", "New1", "Preparing1", "Ready0"]);
      await pass(3_000);
      expect(names()).toEqual(["Table A02", "Table A01"]);
    },
  );
});

describe("what was touched a moment ago", () => {
  it("does not hold up another tab", async () => {
    setOrders(makeRound(a01, { startedAt: ago(3) }), makeRound(a02, { since: ago(1) }));
    await open(PAGE);
    fireEvent.pointerDown(cards()[0]!);
    await openTab("Preparing");
    expect(names()).toEqual(["Table A01"]);
  });
});

describe("when something changes elsewhere", () => {
  it("shows it at once, on the page, in the bell and in the open details", async () => {
    const order = makeRound(a01);
    setOrders(order);
    await open(PAGE);
    fireEvent.click(within(card("Table A01")).getByRole("link"));
    await settle();
    setOrders(
      { ...order, isNew: false, startedAt: ago(0) },
      makeOrder({ pickupNo: "P002", since: ago(1) }),
    );
    await ringBell();
    expect(allTabs().slice(0, 3)).toEqual(["Active2", "New1", "Preparing1"]);
    expect(within(drawer()!).getByTestId("order-state")).toHaveTextContent("Preparing");
    expect(screen.getByRole("button", { name: "1 new order", hidden: true })).toBeInTheDocument();
  });

  it("listens once, however many tabs and layouts were opened", async () => {
    aBusyMoment();
    await open(PAGE);
    const listening = fake.bells.size;
    await choose("grid");
    await openTab("New");
    await openTab("History");
    await openTab("Active");
    expect(fake.bells.size).toBe(listening);
    const before = fake.asked.get("openOrders")!;
    await ringBell();
    expect(fake.asked.get("openOrders")).toBe(before + 1);
  });

  it("asks on a timer while the live connection is gone", async () => {
    holdTheClock();
    fake.live = false;
    await open(PAGE);
    setOrders(makeRound(a01));
    await pass(20_000);
    expect(names()).toEqual(["Table A01"]);
  });

  it("brings the history up to date as well", async () => {
    const order = makeOrder({ status: "ready", readyAt: ago(1) });
    setOrders(order);
    await open(`${PAGE}?state=history`);
    expect(cards()).toEqual([]);
    setOrders({ ...order, status: "done", completedAt: ago(0) });
    await ringBell();
    expect(names()).toEqual(["Pickup P001"]);
  });
});

describe("another branch or role", () => {
  beforeEach(() => {
    setOrders(
      makeRound(a01),
      makeOrder({ pickupNo: "P001", status: "done", completedAt: ago(9) }),
      makeOrder({ pickupNo: "P002", branchId: ttdi.id }),
      makeOrder({ pickupNo: "P003", branchId: ttdi.id, status: "done", completedAt: ago(9) }),
    );
  });

  it("has its own orders and history, and shows none of the last one while they load", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
    await open(PAGE);
    expect(names()).toEqual(["Table A01"]);
    await chooseBranch("TTDI");
    expect(names()).toEqual(["Pickup P002"]);
    await openTab("History");
    expect(names()).toEqual(["Pickup P003"]);
    fake.trouble.set("pastOrders", "silent");
    await chooseBranch("KLCC");
    expect(cards()).toEqual([]);
    expect(screen.getByText("Loading…")).toBeVisible();
  });

  it("says at the whole café which branch it is", async () => {
    worksAs(ADMIN);
    await open(PAGE);
    expect(card("Table A01")).toHaveTextContent("KLCC, Dine-in, Guest");
    expect(card("Pickup P002")).toHaveTextContent("TTDI");
    await choose("grid");
    expect(within(card("Pickup P002")).getByText("TTDI")).toBeVisible();
    await chooseBranch("TTDI");
    expect(card("Pickup P002")).not.toHaveTextContent("TTDI");
  });

  it("takes the history and the money away with the role", async () => {
    await open(`${PAGE}?state=history`);
    expect(names()).toEqual(["Pickup P001"]);
    fake.staff.set(MEMBER, staffAt([klcc, "kitchen"]));
    await ringBell();
    expect(names()).toEqual(["Table A01"]);
    expect(allTabs()).not.toContain("History");
    expect(document.body.textContent).not.toMatch(/P001|RM |[Pp]aid/);
  });

  it("is gone as soon as nobody is signed in", async () => {
    await open(PAGE);
    await sessionBecomes(null);
    expect(cards()).toEqual([]);
    expect(document.body.textContent).not.toMatch(/A01|RM /);
  });
});

describe("when the server cannot be reached", () => {
  it("says so, instead of that there are no orders", async () => {
    setOrders(makeRound(a01));
    fake.trouble.set("openOrders", "fails");
    await open(PAGE);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mochi couldn't load the orders.");
    expect(screen.queryByText("All caught up. New orders appear here by themselves.")).toBeNull();
    // No number is better than a wrong one.
    expect(allTabs()[0]).toBe("Active");
    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(names()).toEqual(["Table A01"]));
  });

  it("keeps what it has when a refresh fails, says so, and catches up", async () => {
    setOrders(makeRound(a01));
    await open(PAGE);
    fake.trouble.set("openOrders", "fails");
    await ringBell();
    expect(names()).toEqual(["Table A01"]);
    expect(screen.getByText(/may be out of date/i)).toBeVisible();
    fake.trouble.clear();
    setOrders(makeRound(a01), makeRound(a02));
    await ringBell();
    expect(names()).toHaveLength(2);
    expect(screen.queryByText(/may be out of date/i)).toBeNull();
  });

  it("waits for a connection, and then loads by itself", async () => {
    setOrders(makeRound(a01));
    onlineManager.setOnline(false);
    await open(PAGE);
    expect(screen.getByRole("alert")).toHaveTextContent(/offline/i);
    onlineManager.setOnline(true);
    await waitFor(() => expect(names()).toEqual(["Table A01"]));
  });
});

it("prints a table's code only for an admin", async () => {
  await open(PAGE);
  expect(screen.queryByLabelText("Table number")).toBeNull();
  worksAs(ADMIN);
  await open(PAGE);
  expect(screen.getByLabelText("Table number")).toHaveValue("A01");
});
