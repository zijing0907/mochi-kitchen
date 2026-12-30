import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OrderDetails, StaffTable } from "@/lib/staff";

import {
  fake,
  holdTheClock,
  home,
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
import {
  ago,
  makeBill,
  makeDelivery,
  makeOrder,
  makeRound,
  makeTable,
  startOver,
} from "./staff-data";

const STAFF = "/staff";
const drawer = () => screen.queryByTestId("order-details");
const inside = () => within(screen.getByTestId("order-details"));
const button = (name: string) => inside().queryByRole("button", { name });
const press = async (name: string) => {
  fireEvent.click(inside().getByRole("button", { name }));
  await settle();
};
const row = (name: string) =>
  screen.getAllByTestId("live-order").find((one) => one.textContent.includes(name))!;
const openFrom = async (name: string) => {
  const link = within(row(name)).getByRole("link");
  link.focus();
  fireEvent.click(link);
  await settle();
};
const lines = () =>
  inside()
    .getAllByTestId("staff-line")
    .map((line) => line.textContent);
const answer = async (name: string) => {
  fireEvent.click(within(screen.getByRole("alertdialog")).getByRole("button", { name }));
  await settle();
};
const more = async () => {
  fireEvent.keyDown(inside().getByRole("button", { name: "More actions" }), { key: "Enter" });
  return screen.findAllByRole("menuitem");
};
const setOrders = (...orders: OrderDetails[]) => {
  fake.staffOrders = orders;
};

let a01: StaffTable;
beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"]));
  a01 = makeTable("A01");
  fake.staffTables = [a01];
});

const latte = { key: "l", dishId: "latte", choices: { shot: "double" }, qty: 2 };
const cookies = { key: "c", dishId: "cookies", choices: {}, qty: 1 };
const money = {
  subtotal: 40,
  discount: 0,
  deliveryFee: 0,
  total: 40,
  prices: { l: 14, c: 12 },
  method: null,
} as const;

describe("a round at a table", () => {
  const round = (over: Partial<OrderDetails> = {}) =>
    makeRound(a01, {
      placedAt: ago(8),
      round: 2,
      remarks: "Please serve the drinks first.",
      lines: [latte, cookies],
      money,
      ...over,
    });

  it("shows everything about it", async () => {
    setOrders(round());
    await open(STAFF);
    await openFrom("A01");
    const text = drawer()!.textContent;
    expect(inside().getByRole("heading", { name: "Table A01" })).toBeVisible();
    expect(text).toMatch(/Dine-in, Round 2 · KLCC/);
    expect(text).toMatch(/Order #260615-\d{4}/);
    expect(inside().getByTestId("order-state")).toHaveTextContent("New");
    expect(inside().getByTestId("order-pace")).toHaveTextContent("Waiting 8 minPlaced 11:52 AM");
    expect(lines()).toEqual([
      "2×Little Bear LatteDouble shotRM 28.00RM 14.00 each",
      "1×Bear Butter CookiesRM 12.00",
    ]);
    // The note comes before what it is about.
    expect(text.indexOf("Please serve the drinks first.")).toBeLessThan(text.indexOf("Items"));
    expect(text).toMatch(/Items3/);
    expect(text).toMatch(/Round totalRM 40\.00Pay at counterUnpaid/);
    expect(button("View bill")).toBeVisible();
    expect(button("Start preparing")).toBeVisible();
  });

  it("is taken along from there, and the page below follows", async () => {
    holdTheClock();
    const one = round();
    setOrders(one);
    fake.moveOrder.mockImplementation(async () => {
      setOrders({ ...one, isNew: false, startedAt: Date.now() });
      return "moved";
    });
    await open(STAFF);
    await openFrom("A01");
    fireEvent.click(button("Start preparing")!);
    fireEvent.click(button("Start preparing")!);
    await settle();
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: one.id, status: "preparing" },
    });
    expect(button("Started")).toHaveAttribute("aria-disabled", "true");
    expect(row("A01")).toHaveTextContent("Preparing");
    await pass(1_500);
    expect(button("Mark ready")).toBeVisible();
    expect(inside().getByTestId("order-state")).toHaveTextContent("Preparing");
  });

  it("closes by itself once it is served", async () => {
    holdTheClock();
    const one = round({ status: "ready", readyAt: ago(1) });
    setOrders(one);
    fake.moveOrder.mockImplementation(async () => {
      setOrders({ ...one, status: "done", completedAt: Date.now() });
      return "moved";
    });
    const page = await open(STAFF);
    await openFrom("A01");
    await press("Mark as served");
    expect(button("Served")).toBeVisible();
    await pass(1_200);
    expect(page.url()).toBe(STAFF);
    expect(drawer()).toBeNull();
  });

  it("follows what others do with it", async () => {
    const one = round();
    setOrders(one);
    await open(STAFF);
    await openFrom("A01");
    setOrders({ ...one, isNew: false, startedAt: ago(4) });
    await ringBell();
    expect(inside().getByTestId("order-pace")).toHaveTextContent("In prep 4 min");
    expect(button("Mark ready")).toBeVisible();
    setOrders({ ...one, isNew: false, status: "cancelled", cancelledAt: ago(0) });
    await ringBell();
    expect(inside().getByTestId("order-state")).toHaveTextContent("Cancelled");
    expect(inside().getByTestId("order-pace")).toHaveTextContent("Cancelled 12:00 PM");
    expect(button("Mark ready")).toBeNull();
  });
});

describe("the page below", () => {
  beforeEach(() => {
    setOrders(makeRound(a01), makeOrder({ pickupNo: "P052" }));
  });
  const back = async (way: string, page: { back: () => void }) => {
    if (way === "the close button") await press("Close");
    else if (way === "Escape") fireEvent.keyDown(drawer()!, { key: "Escape" });
    else page.back();
    await settle();
  };

  it.each(["the close button", "Escape", "the browser's back button"])(
    "is as it was after closing with %s",
    async (way) => {
      const page = await open("/staff?show=dinein");
      const main = screen.getByRole("main");
      main.scrollTop = 140;
      await openFrom("A01");
      expect(page.url()).toMatch(/^\/staff\?.*order=/);
      expect(page.url()).toMatch(/show=dinein/);
      expect(drawer()).toHaveFocus();
      await back(way, page);
      expect(drawer()).toBeNull();
      expect(page.url()).toBe("/staff?show=dinein");
      expect(screen.getByRole("main")).toBe(main);
      expect(main.scrollTop).toBe(140);
      expect(within(row("A01")).getByRole("link")).toHaveFocus();
    },
  );

  it("is there also when the order was opened from its address", async () => {
    const [round] = fake.staffOrders as OrderDetails[];
    const page = await open(`/staff?order=${round!.id}`);
    expect(inside().getByRole("heading", { name: "Table A01" })).toBeVisible();
    await press("Close");
    expect(page.url()).toBe(STAFF);
    expect(screen.getAllByTestId("live-order")).toHaveLength(2);
  });

  it("is not left when an order is closed by hand while it closes by itself", async () => {
    holdTheClock();
    const [round] = fake.staffOrders as OrderDetails[];
    setOrders({ ...round!, isNew: false, status: "ready", readyAt: ago(1) });
    const page = await open("/staff/orders");
    fireEvent.click(screen.getByRole("link", { name: "Overview" }));
    await settle();
    await openFrom("A01");
    await press("Mark as served");
    await pass(1_000);
    fireEvent.click(button("Close")!);
    fireEvent.click(button("Close")!);
    await pass(2_000);
    expect(page.url()).toBe(STAFF);
  });

  it("ignores an address that is no order, and says so for one that is not there", async () => {
    await open("/staff?order=latest");
    expect(drawer()).toBeNull();
    await open("/staff?order=12345678-1234-4123-8123-123456789012");
    expect(drawer()).toHaveTextContent(
      "This order isn't here any more, or it belongs to another branch.",
    );
    expect(button("More actions")).toBeNull();
  });
});

describe("a pickup", () => {
  const pickup = (over: Partial<OrderDetails> = {}) =>
    makeOrder({
      pickupNo: "P052",
      placedAt: ago(40),
      status: "ready",
      readyAt: ago(10),
      collectAt: ago(5),
      lines: [latte],
      money: { ...money, subtotal: 28, discount: 5, total: 23, method: "tng" },
      ...over,
    });

  it("says who collects it and when, and that it is paid", async () => {
    setOrders(pickup());
    await open(STAFF);
    await openFrom("P052");
    const text = drawer()!.textContent;
    expect(text).toMatch(/Pickup P052Pickup · KLCC/);
    expect(text).toMatch(/Collect: 11:55 AMGina Guest\+60123456789/);
    expect(text).toMatch(/SubtotalRM 28\.00.*−RM 5\.00TotalRM 23\.00/);
    expect(text).toMatch(/Touch 'n Go eWalletPaid · Demo/);
    expect(button("View bill")).toBeNull();
  });

  it("asks before it is handed over, and stays open when it is not", async () => {
    const order = pickup();
    setOrders(order);
    const page = await open(STAFF);
    await openFrom("P052");
    await press("Confirm collection");
    await answer("Not yet");
    expect(fake.moveOrder).not.toHaveBeenCalled();
    expect(drawer()).toBeVisible();
    await press("Confirm collection");
    await answer("Confirm collection");
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({
      data: { id: order.id, status: "done" },
    });
    expect(page.url()).toMatch(/order=/);
  });

  it("that is booked says when to start, and asks before that", async () => {
    setOrders(
      pickup({ status: "scheduled", when: "scheduled", readyAt: null, collectAt: ago(-120) }),
    );
    await open("/staff/orders?state=scheduled");
    fireEvent.click(within(screen.getByTestId("staff-order")).getByRole("link"));
    await settle();
    expect(inside().getByTestId("order-state")).toHaveTextContent("Scheduled");
    expect(inside().getByTestId("order-pace")).toHaveTextContent("Start 1:45 PM");
    await press("Start preparing");
    expect(screen.getByRole("alertdialog")).toHaveTextContent("Start preparing Pickup P052 now?");
  });

  it("that is finished only says how it ended", async () => {
    setOrders(pickup({ status: "done", completedAt: ago(1) }));
    await open("/staff/orders?state=history");
    fireEvent.click(within(screen.getByTestId("staff-order")).getByRole("link"));
    await settle();
    expect(inside().getByTestId("order-pace")).toHaveTextContent("Completed 11:59 AM");
    expect(button("Confirm collection")).toBeNull();
    expect(inside().getByRole("contentinfo")).toBeEmptyDOMElement();
  });
});

it("a delivery says where it goes and who takes it, and leaves the handing over to the rider", async () => {
  const delivery = makeDelivery({
    status: "ready",
    readyAt: ago(12),
    lines: [latte],
    rider: { name: "Azlan", plate: "WXY 1234" },
    money: { ...money, subtotal: 28, deliveryFee: 4, total: 32, method: "card" },
  });
  delivery.desk = { ...delivery.desk!, address: home, pref: "door" };
  setOrders(delivery);
  await open(STAFF);
  await openFrom("Delivery");
  const text = drawer()!.textContent;
  expect(text).toMatch(/1-1, Bear Tower, Jalan Ampang, 50088 Kuala Lumpur/);
  expect(text).toMatch(/Azlan.*WXY 1234/);
  expect(text).toMatch(/SubtotalRM 28\.00Delivery feeRM 4\.00TotalRM 32\.00/);
  expect(inside().getByTestId("order-pace")).toHaveTextContent("No rider 12 min");
  expect(inside().getByText("Waiting for a rider to take it.")).toBeVisible();
  // No button that would do nothing.
  expect(
    inside()
      .queryAllByRole("button")
      .map((one) => one.getAttribute("aria-label")),
  ).toEqual(["More actions", "Close"]);
});

describe("a customer's bill", () => {
  const visit = () => {
    const rounds = [
      makeRound(a01, {
        status: "done",
        completedAt: ago(30),
        lines: [latte],
        money: { ...money, subtotal: 28, discount: 5, total: 23 },
      }),
      makeRound(a01, {
        round: 2,
        status: "cancelled",
        lines: [cookies],
        money: { ...money, subtotal: 12, total: 12 },
      }),
      makeRound(a01, { round: 3, since: ago(1), lines: [latte, cookies], money }),
    ];
    return rounds;
  };
  const bill = (rounds: OrderDetails[], over = {}) => {
    const made = makeBill(a01, rounds, over);
    for (const { id } of rounds) fake.customerBills.set(id, made);
  };

  it("has every round of theirs, and what is really to pay", async () => {
    const rounds = visit();
    // Somebody else at that table.
    setOrders(...rounds, makeRound(a01, { startedAt: ago(1) }));
    bill(rounds);
    await open(STAFF);
    await openFrom("New");
    expect(drawer()).toHaveTextContent(/Round totalRM 40\.00/);
    await press("View bill");
    expect(screen.getByRole("dialog", { name: "Customer's bill" })).toBeVisible();
    const shown = inside()
      .getAllByTestId("bill-round")
      .map((round) => round.textContent);
    expect(shown).toEqual([
      expect.stringMatching(/^Round 1.*Served.*Little Bear Latte.*Round totalRM 23\.00$/),
      expect.stringMatching(/^Round 2.*Cancelled.*Cookies.*Round totalRM 12\.00$/),
      expect.stringMatching(/^Round 3.*New.*Latte.*Cookies.*Round totalRM 40\.00$/),
    ]);
    const text = inside().getByTestId("customer-bill").textContent;
    expect(text).toMatch(/Table A01Guest · 3 roundsUnpaid/);
    expect(text).toMatch(/Others at the table have their own bills\./);
    // The cancelled round is not in it, and the first one's coupon is.
    expect(text).toMatch(/SubtotalRM 68\.00.*−RM 5\.00Bill totalRM 63\.00$/);
    await press("Back to the order");
    expect(screen.getByRole("dialog", { name: "Order details" })).toBeVisible();
    expect(button("Start preparing")).toBeVisible();
  });

  it("is up to date when they order again, and once it is paid", async () => {
    const rounds = visit();
    setOrders(...rounds);
    bill(rounds.slice(0, 1));
    await open(STAFF);
    await openFrom("A01");
    bill(rounds);
    fake.customerBills.set(rounds[2]!.id, makeBill(a01, rounds.slice(0, 1)));
    await press("View bill");
    expect(inside().getByTestId("order-total")).toHaveTextContent("RM 23.00");
    bill(rounds);
    await ringBell();
    expect(inside().getByTestId("order-total")).toHaveTextContent("RM 63.00");
    bill(rounds, { paid: true });
    await ringBell();
    expect(inside().getByText("Paid")).toBeVisible();
    expect(inside().queryByText("Unpaid")).toBeNull();
  });

  it("says when it could not be loaded, and can be tried again", async () => {
    const rounds = visit();
    setOrders(...rounds);
    bill(rounds);
    fake.trouble.set("customerBill", "fails");
    await open(STAFF);
    await openFrom("A01");
    await press("View bill");
    expect(inside().getByRole("alert")).toHaveTextContent("Mochi couldn't load this bill.");
    fake.trouble.clear();
    await press("Try again");
    expect(inside().getByTestId("order-total")).toHaveTextContent("RM 63.00");
  });
});

describe("what a role may see", () => {
  const secret = /Gina|60123456789|RM |Unpaid|Paid|Total|total|Touch|Jalan|Azlan/;

  it("is no money and no customer in the kitchen", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    const pickup = makeOrder({ pickupNo: "P052", remarks: "No nuts, please." });
    const delivery = makeDelivery({ rider: { name: "Azlan", plate: "WXY 1234" } });
    delivery.desk = { ...delivery.desk!, address: home };
    setOrders(makeRound(a01), pickup, delivery);
    await open(STAFF);
    for (const name of ["A01", "P052", "Delivery"]) {
      await openFrom(name);
      expect(lines()).toEqual(["2×Little Bear Latte"]);
      expect(drawer()!.textContent).not.toMatch(secret);
      expect(button("View bill")).toBeNull();
      expect(button("Start preparing")).toBeVisible();
      if (name === "P052") expect(drawer()).toHaveTextContent("No nuts, please.");
      expect((await more()).map((item) => item.textContent)).toEqual(["Copy order number"]);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      await settle();
      await press("Close");
    }
    expect(fake.asked.has("customerBill")).toBe(false);
  });

  it("goes as soon as the role does", async () => {
    setOrders(makeOrder({ pickupNo: "P052" }));
    await open(STAFF);
    await openFrom("P052");
    expect(drawer()!.textContent).toMatch(/Gina Guest.*RM 44\.00/);
    fake.staff.set(MEMBER, staffAt([klcc, "kitchen"]));
    await ringBell();
    expect(drawer()).toBeNull();
    expect(document.body.textContent).not.toMatch(secret);
  });

  it("goes with the branch, and the address with it", async () => {
    setOrders(makeOrder({ pickupNo: "P052" }), makeOrder({ pickupNo: "P777", branchId: ttdi.id }));
    const page = await open(STAFF);
    await openFrom("P052");
    fake.staff.set(MEMBER, staffAt([ttdi, "cashier"]));
    await ringBell();
    expect(drawer()).toBeNull();
    expect(page.url()).toBe(STAFF);
    expect(document.body.textContent).not.toMatch(/P052/);
    expect(row("P777")).toBeVisible();
  });
});

describe("while the server does not answer", () => {
  beforeEach(() => {
    setOrders(makeRound(a01, { lines: [cookies], money }));
  });

  it("shows what the list knows already", async () => {
    fake.trouble.set("staffOrder", "silent");
    await open(STAFF);
    await openFrom("A01");
    expect(lines()).toEqual(["1×Bear Butter Cookies"]);
    expect(button("Start preparing")).toBeVisible();
    expect(drawer()).not.toHaveTextContent("RM");
  });

  it("offers to try again for the rest", async () => {
    fake.trouble.set("staffOrder", "fails");
    await open(STAFF);
    await openFrom("A01");
    expect(inside().getByRole("alert")).toHaveTextContent("Mochi couldn't load this order.");
    fake.trouble.clear();
    await press("Try again");
    expect(inside().getByTestId("order-total")).toHaveTextContent("RM 40.00");
  });
});

it("copies the order number, and calls the customer", async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  setOrders(makeOrder({ pickupNo: "P052", orderNo: "260615-0042" }));
  await open(STAFF);
  await openFrom("P052");
  const [copy, call] = await more();
  expect(call).toHaveAttribute("href", "tel:+60123456789");
  fireEvent.click(copy!);
  await settle();
  expect(writeText).toHaveBeenCalledWith("260615-0042");
  expect(screen.getByText("Copied")).toBeInTheDocument();
  Reflect.deleteProperty(navigator, "clipboard");
});

it("opens from the bell on any page, without leaving it", async () => {
  worksAs(staffAt([klcc, "manager"]));
  setOrders(makeRound(a01));
  const page = await open("/staff/team");
  tap("1 new order");
  fireEvent.click(within(await screen.findByRole("dialog")).getByRole("link", { name: /A01/ }));
  await settle();
  expect(page.url()).toMatch(/^\/staff\/team\?order=/);
  expect(inside().getByRole("heading", { name: "Table A01" })).toBeVisible();
  await press("Close");
  expect(page.url()).toBe("/staff/team");
});

it("speaks Chinese too", async () => {
  window.localStorage.setItem("mochi-lang", "zh");
  const round = makeRound(a01, { placedAt: ago(8), round: 2, lines: [latte, cookies], money });
  setOrders(round);
  fake.customerBills.set(round.id, makeBill(a01, [round]));
  await open(STAFF);
  await openFrom("A01");
  const text = drawer()!.textContent;
  expect(text).toMatch(/^订单详情A01 号桌堂食/);
  expect(text).toMatch(/等待 8 分钟下单 上午11:52/);
  expect(lines()[0]).toBe("2×小熊拿铁双份浓缩RM 28.00单价 RM 14.00");
  expect(button("开始制作")).toBeVisible();
  await press("查看账单");
  expect(inside().getByTestId("customer-bill")).toHaveTextContent(/未付款/);
  expect(drawer()!.textContent).not.toMatch(/Round|Table|total|Unpaid/);
});
