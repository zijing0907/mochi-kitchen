import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { OrderDetails } from "@/lib/staff";

import {
  ADMIN,
  fake,
  holdTheClock,
  klcc,
  MEMBER,
  open,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { makeDelivery, makeOrder, makeRound, makeTable, startOver } from "./staff-data";

const STAFF = "/staff/orders";
const BRANCH_KEY = "mochi-staff-branch";
const order = makeOrder;

const menu = () => within(screen.getByRole("navigation", { name: "Staff pages" }));
const branch = () => screen.getByTestId("staff-branch");
const orders = () => screen.queryAllByTestId("staff-order").map((o) => o.textContent);
const openBranches = async () => {
  fireEvent.keyDown(branch(), { key: "Enter" });
  return screen.findAllByRole("menuitemradio");
};
const chooseBranch = async (name: string) => {
  await openBranches();
  fireEvent.click(screen.getByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await settle();
};

beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
});

describe("the staff menu", () => {
  it.each([
    ["a cashier", staffAt([klcc, "cashier"]), ["Overview", "Orders"]],
    ["the kitchen", staffAt([klcc, "kitchen"]), ["Overview", "Orders"]],
    ["a manager", staffAt([klcc, "manager"]), ["Overview", "Orders", "Team"]],
    ["an admin", ADMIN, ["Overview", "Orders", "Team"]],
  ])("shows %s the pages that are theirs, and none that is not there yet", async (_, me, parts) => {
    worksAs(me);
    await open("/staff");
    const items = menu().getAllByRole("listitem");
    expect(items.map((item) => item.textContent)).toEqual(parts);
    expect(menu().getAllByRole("link")).toHaveLength(parts.length);
    expect(menu().getByRole("link", { name: "Overview" })).toHaveAttribute("aria-current", "page");
    expect(menu().getByRole("link", { name: "Orders" })).not.toHaveAttribute("aria-current");
  });

  it("can be made wider, and stays like that on this device", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    await open("/staff");
    tap("Expand");
    expect(screen.getByRole("button", { name: "Collapse" })).toBeVisible();
    await open("/staff");
    tap("Collapse");
    await open("/staff");
    expect(screen.getByRole("button", { name: "Expand" })).toBeVisible();
  });

  it("opens over the page on a phone, and closes once something is picked", async () => {
    worksAs(staffAt([klcc, "manager"]));
    const page = await open(STAFF);
    tap("Open menu");
    const drawer = within(await screen.findByRole("dialog", { name: "Staff pages" }));
    fireEvent.click(drawer.getByRole("link", { name: "Team" }));
    await settle();
    expect(page.url()).toBe("/staff/team");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the bar on top", () => {
  it("shows the branch, the time in Malaysia and that changes come in by themselves", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    await open(STAFF);
    expect(branch()).toHaveTextContent("KLCC");
    expect(screen.getByTitle("Malaysia time")).toHaveTextContent("12:00 PM");
    expect(screen.getByTitle("Live")).toBeVisible();
  });

  it("says when they do not, and asks on a timer instead", async () => {
    holdTheClock();
    fake.live = false;
    fake.staffOrders = [order()];
    worksAs(staffAt([klcc, "cashier"]));
    await open(STAFF);
    // Getting connected takes a moment, which is not worth a word.
    expect(screen.getByTitle("Reconnecting")).toHaveClass("invisible");
    await pass(3_000);
    expect(screen.getByTitle("Reconnecting")).not.toHaveClass("invisible");
    fake.staffOrders = [order(), order()];
    await pass(20_000);
    expect(orders()).toHaveLength(2);
  });

  it("counts the orders nobody has started on, and lists them", async () => {
    // Every round at a table is an order of its own; the last one is being made already.
    const table = makeTable("A01");
    fake.staffOrders = [
      order(),
      makeDelivery(),
      makeRound(table),
      makeRound(table, { round: 2 }),
      makeRound(table, { startedAt: Date.now() }),
    ];
    worksAs(staffAt([klcc, "manager"]));
    const page = await open("/staff/team");
    tap("4 new orders");
    const list = within(await screen.findByRole("dialog"));
    expect(list.getAllByRole("listitem")).toHaveLength(4);
    expect(list.getAllByText("Table A01")).toHaveLength(2);
    fireEvent.click(list.getByRole("link", { name: "View all 4" }));
    await settle();
    expect(page.url()).toBe("/staff/orders?state=new");
    expect(orders()).toHaveLength(4);
  });

  it("speaks Chinese too", async () => {
    worksAs(staffAt([klcc, "manager"]));
    await open(STAFF);
    tap("Switch language");
    const nav = within(screen.getByRole("navigation", { name: "员工页面" }));
    expect(nav.getAllByRole("link").map((link) => link.textContent)).toEqual([
      "概览",
      "订单",
      "团队",
    ]);
    expect(screen.getByTestId("staff-account")).toHaveTextContent("经理");
    expect(screen.getByTitle("实时")).toBeVisible();
  });
});

describe("the branch someone works at", () => {
  const both = staffAt([klcc, "cashier"], [ttdi, "kitchen"]);
  beforeEach(() => {
    fake.staffOrders = [
      order(),
      order({ branchId: ttdi.id }),
      makeRound(makeTable("Z9", { branchId: null })),
    ];
  });

  it("is chosen by itself when there is only one, with nothing to switch", async () => {
    worksAs(staffAt([ttdi, "cashier"]));
    window.localStorage.setItem(BRANCH_KEY, klcc.id);
    await open(STAFF);
    expect(branch()).toHaveTextContent("TTDI");
    expect(branch().tagName).not.toBe("BUTTON");
    expect(orders()).toEqual([expect.stringContaining("#260615-0002")]);
  });

  it("can be switched between their own ones only, each with its own role", async () => {
    worksAs(both);
    await open(STAFF);
    expect((await openBranches()).map((item) => item.textContent)).toEqual([
      "KLCCCashier",
      "TTDIKitchen staff",
    ]);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /^TTDI/ }));
    await settle();
    expect(branch()).toHaveTextContent("TTDI");
    expect(orders()).toEqual([expect.stringContaining("#260615-0002")]);
    expect(screen.getByTestId("staff-account")).toHaveTextContent("Kitchen staff");
    // The tablet stays where it was set up.
    await open(STAFF);
    expect(branch()).toHaveTextContent("TTDI");
  });

  it("does not show one branch's orders while another's are on their way", async () => {
    worksAs(both);
    await open(STAFF);
    expect(orders()).toEqual([expect.stringContaining("#260615-0001")]);
    fake.trouble.set("openOrders", "silent");
    await chooseBranch("TTDI");
    expect(orders()).toEqual([]);
    expect(screen.getByText("Loading…")).toBeVisible();
  });

  it("is the whole café for an admin, who can look at each", async () => {
    worksAs(ADMIN);
    await open(STAFF);
    expect(branch()).toHaveTextContent("All branches");
    expect(orders()).toHaveLength(3);
    await chooseBranch("KLCC");
    expect(orders()).toHaveLength(1);
    await chooseBranch("All branches");
    expect(orders()).toHaveLength(3);
  });

  it("is named with a table in the whole café's orders, because each may have an A01", async () => {
    const places = () => orders().map((text) => /^Table A01( · [A-Z]+)?/.exec(text)?.[0]);
    worksAs(ADMIN);
    fake.staffOrders = [klcc, ttdi].map(({ id }) => makeRound(makeTable("A01", { branchId: id })));
    await open(STAFF);
    expect(places()).toEqual(["Table A01 · KLCC", "Table A01 · TTDI"]);
    await chooseBranch("TTDI");
    expect(places()).toEqual(["Table A01"]);
  });

  it("has to be given by an admin first, and then opens by itself", async () => {
    worksAs(staffAt());
    await open(STAFF);
    expect(screen.getByRole("heading", { name: "You're not at a branch yet" })).toBeVisible();
    expect(screen.queryByTestId("staff-branch")).toBeNull();
    expect(menu().queryAllByRole("listitem")).toEqual([]);
    expect(orders()).toEqual([]);
    fake.staff.set(MEMBER, staffAt([ttdi, "cashier"]));
    await ringBell();
    expect(branch()).toHaveTextContent("TTDI");
    expect(orders()).toHaveLength(1);
  });
});

describe("when someone's access changes while they work", () => {
  beforeEach(() => {
    fake.staffOrders = [order(), order({ branchId: ttdi.id })];
  });

  it("closes a branch they were taken off, and what was loaded there", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
    await open(STAFF);
    expect(orders()).toEqual([expect.stringContaining("#260615-0001")]);
    fake.staff.set(MEMBER, staffAt([ttdi, "cashier"]));
    await ringBell();
    expect(branch()).toHaveTextContent("TTDI");
    expect(orders()).toEqual([expect.stringContaining("#260615-0002")]);

    // Back again: nothing from before is shown until the server has answered.
    fake.trouble.set("openOrders", "silent");
    fake.staff.set(MEMBER, staffAt([klcc, "cashier"]));
    await ringBell();
    expect(branch()).toHaveTextContent("KLCC");
    expect(orders()).toEqual([]);
    expect(screen.getByText("Loading…")).toBeVisible();
  });

  it("takes money and customers off the screen with the role that needs them", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    await open(STAFF);
    expect(orders()[0]).toMatch(/Gina Guest \+60123456789.*RM 44\.00/);
    fake.staff.set(MEMBER, staffAt([klcc, "kitchen"]));
    await ringBell();
    expect(orders()[0]).toMatch(/2×Little Bear Latte/);
    expect(document.body.textContent).not.toMatch(/Gina|60123456789|RM /);
  });

  it("closes the team page with the manager's role", async () => {
    worksAs(staffAt([klcc, "manager"]));
    await open("/staff/team");
    expect(screen.getByRole("heading", { name: "Staff roles" })).toBeVisible();
    fake.staff.set(MEMBER, staffAt([klcc, "cashier"]));
    await ringBell();
    expect(screen.getByText("This page isn't part of your role at this branch.")).toBeVisible();
    expect(menu().queryByRole("link", { name: "Team" })).toBeNull();
  });
});

describe("the orders page", () => {
  beforeEach(() => {
    worksAs(staffAt([klcc, "kitchen"]));
    fake.staffOrders = [order()];
  });

  it("moves an order along, and shows it", async () => {
    await open(STAFF);
    const [first] = fake.staffOrders as OrderDetails[];
    fake.moveOrder.mockImplementation(async () => {
      fake.staffOrders = [{ ...first!, status: "preparing", isNew: false, startedAt: Date.now() }];
      return "moved";
    });
    tap("Start");
    await settle();
    expect(orders()[0]).toMatch(/Preparing.*In prep <1 min/);
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: first!.id, status: "preparing" },
    });
  });

  it("tells a new round at a table from one that is being made, until somebody starts on it", async () => {
    const table = makeTable("A01");
    const made = makeRound(table, { startedAt: Date.now() });
    const round = makeRound(table, { round: 2 });
    fake.staffOrders = [made, round];
    fake.moveOrder.mockImplementation(async () => {
      fake.staffOrders = [made, { ...round, isNew: false, startedAt: Date.now() }];
      return "moved";
    });
    await open(STAFF);
    const shown = () => screen.getAllByTestId("staff-order").map((o) => within(o));
    expect(shown()[0]!.getByText("New")).toBeVisible();
    expect(shown()[0]!.getByText("Round 2")).toBeVisible();
    expect(shown()[1]!.getByText("Preparing")).toBeVisible();
    expect(shown()[1]!.getByRole("button", { name: "Mark ready" })).toBeVisible();
    expect(screen.getByRole("button", { name: "1 new order" })).toBeVisible();

    tap("Start");
    await settle();
    expect(shown()[0]!.getByText("Preparing")).toBeVisible();
    expect(fake.moveOrder).toHaveBeenCalledWith({ data: { id: round.id, status: "preparing" } });
    expect(screen.queryByText("New")).toBeNull();
    expect(screen.getByRole("button", { name: "New orders" })).toBeVisible();
  });

  it("lists what is still to do first, and below it what is finished", async () => {
    worksAs(staffAt([klcc, "cashier"]));
    fake.staffOrders = [
      order({ pickupNo: "P003", status: "done", completedAt: Date.now() }),
      order({ pickupNo: "P002", status: "preparing", startedAt: Date.now() }),
      order({ pickupNo: "P001" }),
      makeDelivery({ status: "done", completedAt: Date.now() }),
    ];
    await open(STAFF);
    const names = () => orders().map((text) => /P00\d|Delivery/.exec(text)?.[0]);
    expect(names()).toEqual(["P001", "P002", "P003", "Delivery"]);
    expect(screen.getByRole("heading", { name: "Finished" })).toBeVisible();
    expect(within(screen.getAllByTestId("staff-order")[2]!).queryByRole("button")).toBeNull();
    tap("Pickup");
    await settle();
    expect(names()).toEqual(["P001", "P002", "P003"]);
    // Only those that are still to be made: a finished one is none of them.
    await open(`${STAFF}?state=preparing`);
    expect(names()).toEqual(["P002"]);
    expect(screen.queryByRole("heading", { name: "Finished" })).toBeNull();
    tap("Show more than “Preparing”");
    await settle();
    expect(names()).toEqual(["P001", "P002", "P003", "Delivery"]);
  });

  it.each([
    ["the kitchen", "kitchen" as const, 0],
    ["the desk", "cashier" as const, 1],
  ])("lets the desk hand an order over: %s", async (_, role, buttons) => {
    worksAs(staffAt([klcc, role]));
    // A rider hands over a delivery.
    fake.staffOrders = [
      order({ status: "ready", readyAt: Date.now() }),
      makeDelivery({ status: "ready", readyAt: Date.now() }),
    ];
    await open(STAFF);
    expect(orders()).toHaveLength(2);
    expect(screen.queryAllByRole("button", { name: "Collected" })).toHaveLength(buttons);
    expect(screen.queryAllByRole("button", { name: /Start|Mark|Served|Collected/ })).toHaveLength(
      buttons,
    );
  });

  it.each([
    ["changed", "Someone was faster: this order has already moved on."],
    ["forbidden", "Your role doesn't allow this."],
    ["not_found", "That didn't work. The order may have changed in the meantime."],
    ["failed", "That didn't work. The order may have changed in the meantime."],
  ])("says when it did not move: %s", async (result, says) => {
    fake.moveOrder.mockResolvedValue(result);
    await open(STAFF);
    tap("Start");
    expect(await screen.findByText(says)).toBeInTheDocument();
    // And it can be tried again.
    await settle();
    expect(screen.getByRole("button", { name: "Start" })).toHaveAttribute("aria-disabled", "false");
  });

  it("says when the orders could not be loaded, instead of that there are none", async () => {
    fake.trouble.set("openOrders", "fails");
    await open(STAFF);
    expect(await screen.findByRole("alert")).toHaveTextContent("Mochi couldn't load the orders.");
    expect(screen.queryByText("No orders yet")).toBeNull();
    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(orders()).toHaveLength(1));
  });

  it("shows what is still to do also when the finished ones could not be loaded", async () => {
    fake.trouble.set("staffOrders", "fails");
    await open(STAFF);
    expect(orders()).toHaveLength(1);
    expect(screen.getByRole("alert")).toHaveTextContent("Mochi couldn't load the orders.");
  });

  it("prints a table's code only for an admin", async () => {
    await open(STAFF);
    expect(screen.queryByLabelText("Table number")).toBeNull();
    worksAs(ADMIN);
    await open(STAFF);
    expect(screen.getByLabelText("Table number")).toHaveValue("A01");
  });
});
