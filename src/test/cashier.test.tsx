import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { CounterInfo, CounterOrder } from "@/lib/counter";
import type { StaffTable } from "@/lib/staff";

import {
  ADMIN,
  fake,
  isAtTablet,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  worksAs,
} from "./app";
import { JIA_HUI, makeCoupon, WELCOME_10, WELCOME_5 } from "./counter-data";
import { makeRound, makeTable, startOver } from "./staff-data";

const PAGE = "/staff/cashier";
const LATTE = "latte|shot:single|sugar:100";

const panel = () => within(screen.getByTestId("open-order"));
/** What is in it, also behind a dialog: "2 Little Bear Latte, 50% sugar · Double shot". */
const lines = () =>
  screen.queryAllByTestId("counter-line").map((line) => {
    const count = line.querySelector('[role="group"]')!;
    const options = line.querySelector('[aria-label^="Change"]')?.getAttribute("aria-label");
    const name = `${count.querySelector("span")!.textContent} ${count.getAttribute("aria-label")}`;
    return options ? `${name}, ${options.split(": ")[1]}` : name;
  });
const total = () => screen.getByTestId("counter-total").textContent;
const dish = (name: string) => screen.getByRole("button", { name: new RegExp(`^${name}`) });
const dishes = () =>
  within(screen.getByRole("region", { name: "Cashier" }))
    .getAllByRole("listitem")
    .map((item) => item.querySelector(".font-extrabold")!.textContent);
const choose = (name: string | RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
/** The dialog on top. */
const dialog = () => screen.getByRole("dialog");
const dialogTitle = () => within(dialog()).getByRole("heading", { level: 2 }).textContent;
const tapIn = (name: string | RegExp) =>
  fireEvent.click(within(dialog()).getByRole("button", { name }));
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const search = (value: string) => type("Search menu", value);
const kept = (who = MEMBER, branch = klcc) =>
  JSON.parse(
    window.localStorage.getItem(`mochi-till-${branch.id}-${who}`) ?? "null",
  ) as CounterOrder | null;

let table: StaffTable;
beforeEach(() => {
  startOver();
  worksAs(staffAt([klcc, "cashier"]));
  fake.branches = [klcc, ttdi];
  table = makeTable("A01");
  fake.staffTables = [table, makeTable("A02")];
  fake.counterMembers.set("0123334821", [JIA_HUI]);
  fake.counterMembers.set(JIA_HUI.code, [JIA_HUI]);
});

describe("the menu at the counter", () => {
  it("starts with what sells best, and shows what is sold out", async () => {
    fake.counter = {
      unsold: ["curry"],
      popular: ["cookies", "curry"],
      held: 0,
      payments: [],
    } satisfies CounterInfo;
    await open(PAGE);
    expect(dishes()).toHaveLength(9);
    expect(dishes().slice(0, 2)).toEqual(["Bear Butter Cookies", "Curry Chicken Rice"]);
    const curry = dish("Curry Chicken Rice");
    expect(curry).toBeDisabled();
    expect(curry).toHaveTextContent("Sold out");
    tap("All");
    expect(dishes()).toHaveLength(12);
    tap("Tea");
    expect(dishes()).toEqual(["Peach Oolong", "Brown Sugar Boba Milk"]);
  });

  it("finds a dish by its name in either language, on the whole menu", async () => {
    await open(PAGE);
    tap("Tea");
    search("latte");
    expect(dishes()).toEqual(["Little Bear Latte"]);
    search("红豆");
    expect(dishes()).toEqual(["Mochi Red Bean Bun"]);
    search("pizza");
    expect(screen.getByText("Nothing on the menu goes by that name.")).toBeVisible();
    tap("Tea");
    expect(screen.getByLabelText("Search menu")).toHaveValue("");
    expect(dishes()).toHaveLength(2);
  });

  it("still sells while the best sellers cannot be loaded, and says so", async () => {
    fake.trouble.set("counter", "fails");
    await open(PAGE);
    expect(await screen.findByTestId("load-problem")).toHaveTextContent("couldn't load");
    expect(dishes()).toHaveLength(9);
    fireEvent.click(dish("Honey Milk Toast"));
    expect(total()).toBe("RM 18.00");
  });
});

describe("the open order", () => {
  it("adds a simple dish with one tap, and counts it on its card", async () => {
    await open(PAGE);
    expect(panel().getByText("Tap a dish to start an order.")).toBeVisible();
    expect(panel().getByRole("button", { name: "Hold" })).toBeDisabled();
    expect(panel().getByRole("button", { name: /^Charge/ })).toBeDisabled();
    fireEvent.click(dish("Honey Milk Toast"));
    fireEvent.click(dish("Honey Milk Toast"));
    expect(lines()).toEqual(["2 Honey Milk Toast"]);
    expect(dish("Honey Milk Toast")).toHaveAccessibleName(/2 in this order/);
    expect(total()).toBe("RM 36.00");
    expect(panel().getByRole("button", { name: "Charge RM 36.00" })).toBeEnabled();
    expect(panel().getByText("2 items")).toBeVisible();
  });

  it("asks how a drink is wanted, and keeps different ones on lines of their own", async () => {
    await open(PAGE);
    fireEvent.click(dish("Little Bear Latte"));
    expect(dialogTitle()).toBe("Little Bear Latte");
    choose("50% sugar");
    choose(/^Double shot/);
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add: How many" }));
    tapIn("Add to order, RM 52.00");
    fireEvent.click(dish("Little Bear Latte"));
    tapIn("Add to order, RM 22.00");
    fireEvent.click(dish("Little Bear Latte"));
    tapIn("Add to order, RM 22.00");
    expect(lines()).toEqual([
      "2 Little Bear Latte, 50% sugar · Double shot",
      "2 Little Bear Latte, 100% sugar · Single shot",
    ]);
    expect(dish("Little Bear Latte")).toHaveAccessibleName(/4 in this order/);
    expect(total()).toBe("RM 96.00");
  });

  it("changes a line, and makes one of two that become the same", async () => {
    await open(PAGE);
    for (const sugar of ["100% sugar", "No sugar"]) {
      fireEvent.click(dish("Little Bear Latte"));
      choose(sugar);
      tapIn("Add to order, RM 22.00");
    }
    fireEvent.click(panel().getAllByRole("button", { name: /^Change Little Bear Latte/ })[1]!);
    expect(within(dialog()).getByRole("radio", { name: "No sugar" })).toBeChecked();
    choose("100% sugar");
    fireEvent.click(within(dialog()).getByRole("button", { name: "Add: How many" }));
    tapIn("Update order, RM 44.00");
    expect(lines()).toEqual(["3 Little Bear Latte, 100% sugar · Single shot"]);
  });

  it("takes a line out with its last one", async () => {
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    fireEvent.click(dish("Sea Salt Butter Roll"));
    fireEvent.click(panel().getByRole("button", { name: "Add: Honey Milk Toast" }));
    fireEvent.click(panel().getByRole("button", { name: "Remove: Honey Milk Toast" }));
    fireEvent.click(
      panel().getByRole("button", { name: "Take Honey Milk Toast out of this order" }),
    );
    expect(lines()).toEqual(["1 Sea Salt Butter Roll"]);
  });

  it("has a note for the kitchen", async () => {
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    fireEvent.click(panel().getByRole("button", { name: "Add note" }));
    type("Note for the kitchen", "  Cut in four  ");
    tapIn("Save note");
    expect(panel().getByRole("button", { name: "Edit note: Cut in four" })).toBeVisible();
    expect(kept()?.note).toBe("Cut in four");
  });

  it("stays in this browser for this person, at this branch only", async () => {
    worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    const before = kept()!;
    await open(PAGE);
    expect(lines()).toEqual(["1 Honey Milk Toast"]);
    expect(kept()!.id).toBe(before.id);
    expect(kept(MEMBER, ttdi)).toBeNull();
    worksAs(staffAt([klcc, "cashier"]), OTHER_MEMBER);
    await open(PAGE);
    expect(lines()).toEqual([]);
  });

  it("stays on a shared tablet for whoever works there next", async () => {
    isAtTablet(staffAt([klcc, "cashier"]));
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    isAtTablet({ ...staffAt([klcc, "cashier"]), name: "Jia Wei" }, {}, OTHER_MEMBER);
    await open(PAGE);
    expect(lines()).toEqual(["1 Honey Milk Toast"]);
  });

  it("cannot be sold with something that is sold out by now", async () => {
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    fireEvent.click(dish("Sea Salt Butter Roll"));
    fake.counter = { unsold: ["toast"], popular: [], held: 0, payments: [] } satisfies CounterInfo;
    await ringBell();
    expect(panel().getByText("Take out what is sold out to go on.")).toBeVisible();
    expect(panel().getByRole("button", { name: /^Charge/ })).toBeDisabled();
    expect(panel().getByRole("button", { name: "Add: Honey Milk Toast" })).toBeDisabled();
    fireEvent.click(
      panel().getByRole("button", { name: "Take Honey Milk Toast out of this order" }),
    );
    expect(panel().getByRole("button", { name: "Charge RM 12.00" })).toBeEnabled();
  });
});

describe("an order for a table", () => {
  const sitDown = async () => {
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    fireEvent.click(panel().getByRole("radio", { name: "Dine-in" }));
    await settle();
  };

  it("needs a free table before it goes to the kitchen", async () => {
    const taken = makeTable("A03", {
      bills: [{ id: "f0000000-0000-4000-8000-000000000001", guest: true, orders: ["x"] }],
    });
    fake.staffTables = [table, taken, makeTable("A09", { active: false })];
    fake.staffOrders = [makeRound(taken)];
    await sitDown();
    expect(dialogTitle()).toBe("Choose a table");
    expect(
      within(dialog())
        .getAllByRole("radio")
        .map((one) => `${one.textContent}${(one as HTMLButtonElement).disabled ? " -" : ""}`),
    ).toEqual(["A01Free", "A03In use -"]);
    expect(within(dialog()).getByRole("button", { name: "Choose a table" })).toBeDisabled();
    choose("A01 Free");
    tapIn("Use table A01");
    expect(panel().getByRole("button", { name: "Table A01" })).toBeVisible();

    fake.sendToKitchen.mockResolvedValue({
      result: "sent",
      orderId: "o1",
      orderNo: "260615-0007",
      billId: "f0000000-0000-4000-8000-000000000002",
    });
    const { id } = kept()!;
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    await settle();
    expect(fake.sendToKitchen).toHaveBeenCalledTimes(1);
    expect(fake.sendToKitchen.mock.calls[0]![0].data).toMatchObject({
      branchId: klcc.id,
      expected: 1800,
      order: { id, mode: "dinein", table: { id: table.id, tableNo: "A01" }, lines: { toast: 1 } },
    });
    expect(await screen.findByText("Order 260615-0007 is with the kitchen.")).toBeVisible();
    expect(lines()).toEqual([]);
    expect(kept()!.id).not.toBe(id);
  });

  it("asks for the table when it is sent without one", async () => {
    await sitDown();
    tapIn("Close");
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    await settle();
    expect(dialogTitle()).toBe("Choose a table");
    expect(fake.sendToKitchen).not.toHaveBeenCalled();
  });

  it("goes out once however often it is tapped, and again with the same id when no answer came", async () => {
    await sitDown();
    choose("A01 Free");
    tapIn("Use table A01");
    fake.sendToKitchen.mockRejectedValueOnce(new Error("No connection"));
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    fireEvent.click(panel().getByRole("button", { name: "Sending…" }));
    await settle();
    expect(await screen.findByText(/nothing is done twice/)).toBeVisible();
    expect(lines()).toEqual(["1 Honey Milk Toast"]);
    fake.sendToKitchen.mockResolvedValue({
      result: "sent",
      orderId: "o1",
      orderNo: "260615-0007",
      billId: "b1",
    });
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    await settle();
    const ids = fake.sendToKitchen.mock.calls.map(([{ data }]) => data.order.id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it("says when somebody sat down there first, and offers the tables again", async () => {
    await sitDown();
    choose("A01 Free");
    tapIn("Use table A01");
    fake.sendToKitchen.mockResolvedValue({ result: "table_used" });
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    await settle();
    expect(await screen.findByText(/Table A01 has just been taken/)).toBeVisible();
    expect(dialogTitle()).toBe("Choose a table");
    expect(lines()).toEqual(["1 Honey Milk Toast"]);
  });

  it("says when an earlier version of it is in the kitchen already", async () => {
    await sitDown();
    choose("A01 Free");
    tapIn("Use table A01");
    fake.sendToKitchen.mockResolvedValue({
      result: "other",
      orderId: "o1",
      orderNo: "260615-0007",
      billId: "b1",
    });
    fireEvent.click(panel().getByRole("button", { name: "Send to kitchen" }));
    await settle();
    expect(screen.getByRole("alertdialog")).toHaveTextContent("It went out as 260615-0007");
    fireEvent.click(screen.getByRole("button", { name: "Start a new order" }));
    expect(lines()).toEqual([]);
  });

  it("sends the round first when it is charged, and then goes to its bill", async () => {
    await sitDown();
    choose("A01 Free");
    tapIn("Use table A01");
    fake.sendToKitchen.mockResolvedValue({
      result: "sent",
      orderId: "o1",
      orderNo: "260615-0007",
      billId: "f0000000-0000-4000-8000-000000000002",
    });
    fireEvent.click(panel().getByRole("button", { name: "Charge RM 18.00" }));
    await settle();
    expect(fake.sendToKitchen).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId("open-order")).toBeNull();
  });
});

describe("a member at the counter", () => {
  const find = async (typed: string) => {
    fireEvent.click(panel().getByRole("button", { name: "Add member" }));
    for (const digit of typed) tapIn(digit);
    tapIn("Find member");
    await settle();
  };

  it("is found by phone number, and shown without the middle of it", async () => {
    await open(PAGE);
    fireEvent.click(panel().getByRole("button", { name: "Add member" }));
    for (const digit of "012333") tapIn(digit);
    expect(screen.getByLabelText("Phone number or member code")).toHaveValue("012 333");
    expect(
      within(dialog()).getByRole("button", { name: "Enter the full phone number" }),
    ).toBeDisabled();
    for (const digit of "4821") tapIn(digit);
    tapIn("Find member");
    await settle();
    const card = within(dialog()).getByTestId("found-member");
    expect(card).toHaveTextContent("Jia Hui");
    expect(card).toHaveTextContent("Little Bear");
    expect(card).toHaveTextContent("120 points");
    expect(card).toHaveTextContent("2 usable coupons");
    expect(screen.getByLabelText("Phone number or member code")).toHaveValue("012 ••• 4821");
    tapIn("Add to order");
    expect(panel().getByText("Jia Hui")).toBeVisible();
    // Only their id stays in this browser.
    expect(kept()).toMatchObject({ memberId: JIA_HUI.id });
    expect(window.localStorage.getItem(`mochi-till-${klcc.id}-${MEMBER}`)).not.toContain("Jia");
  });

  it("is found by the code on their card, typed or read by a scanner", async () => {
    await open(PAGE);
    fireEvent.click(panel().getByRole("button", { name: "Add member" }));
    type("Phone number or member code", "mlk-k7p3-w82n");
    fireEvent.submit(screen.getByLabelText("Phone number or member code"));
    await settle();
    expect(within(dialog()).getByTestId("found-member")).toHaveTextContent("MLK-K7P3-W82N");
  });

  it("is chosen by name when several use the number", async () => {
    const other = { ...JIA_HUI, id: "e0000000-0000-4000-8000-000000000002", name: "Jia Min" };
    fake.counterMembers.set("0123334821", [JIA_HUI, other]);
    await open(PAGE);
    await find("0123334821");
    expect(within(dialog()).getByText("2 members use this number")).toBeVisible();
    expect(within(dialog()).getByRole("button", { name: "Add to order" })).toBeDisabled();
    fireEvent.click(within(dialog()).getByRole("radio", { name: /Jia Min/ }));
    tapIn("Add to order");
    expect(kept()?.memberId).toBe(other.id);
  });

  it("can be signed up, looked for again or left out when nobody is found", async () => {
    await open(PAGE);
    await find("0199998888");
    expect(within(dialog()).getByRole("alert")).toHaveTextContent("No member found");
    tapIn("Edit number");
    expect(screen.getByLabelText("Phone number or member code")).toHaveValue("019 999 8888");
    tapIn("Find member");
    await settle();
    tapIn("Sign up member");
    expect(await screen.findByRole("img", { name: "Sign up member" })).toBeVisible();
    tapIn("Look for them again");
    tapIn("Close");
    expect(kept()?.memberId).toBeNull();
  });

  it("keeps what was typed when there is no answer", async () => {
    await open(PAGE);
    fake.trouble.set("member", "fails");
    await find("0123334821");
    expect(await screen.findByText(/No answer from the server/)).toBeVisible();
    expect(screen.getByLabelText("Phone number or member code")).toHaveValue("012 333 4821");
  });

  it("is taken out of the order when their account is deleted", async () => {
    await open(PAGE);
    fireEvent.click(dish("Honey Milk Toast"));
    await find("0123334821");
    tapIn("Add to order");
    await settle();
    fake.counterMembers.clear();
    await ringBell();
    expect(await screen.findByText(/deleted their account/)).toBeVisible();
    expect(panel().getByRole("button", { name: "Add member" })).toBeVisible();
    expect(kept()).toMatchObject({ memberId: null, couponId: null, lines: { toast: 1 } });
  });
});

describe("a coupon at the counter", () => {
  /** RM 75: two lattes, a roll and a peach tea. */
  const EXAMPLE = { [LATTE]: 2, roll: 1, "peach|ice:less|sugar:70|topping:none": 1 };
  const startWith = async (over: Partial<CounterOrder> = {}) => {
    const order: CounterOrder = {
      id: window.crypto.randomUUID(),
      mode: "takeaway",
      table: null,
      bill: null,
      lines: EXAMPLE,
      memberId: JIA_HUI.id,
      couponId: null,
      name: "",
      note: "",
      ...over,
    };
    window.localStorage.setItem(`mochi-till-${klcc.id}-${MEMBER}`, JSON.stringify(order));
    await open(PAGE);
  };
  const less = (name: string) =>
    fireEvent.click(panel().getByRole("button", { name: `Remove: ${name}` }));
  const out = (name: string) =>
    fireEvent.click(panel().getByRole("button", { name: `Take ${name} out of this order` }));

  it("takes RM 5 off RM 75, and says what that earns", async () => {
    await startWith();
    expect(total()).toBe("RM 75.00");
    fireEvent.click(panel().getByRole("button", { name: "Add coupon" }));
    // The one that takes most off is chosen already.
    expect(within(dialog()).getByRole("radio", { checked: true })).toHaveTextContent(
      "Welcome RM 10 offMin. spend RM 60",
    );
    fireEvent.click(within(dialog()).getByRole("radio", { name: /Welcome RM 5 off/ }));
    expect(dialog()).toHaveTextContent("New totalRM 70.00");
    expect(dialog()).toHaveTextContent("Points earned after payment70");
    tapIn("Apply Welcome RM 5 off");
    expect(total()).toBe("RM 70.00");
    expect(panel().getByText("−RM 5.00")).toBeVisible();
    expect(kept()?.couponId).toBe(WELCOME_5.id);
    // It is this member's, so it goes with them.
    fireEvent.click(panel().getByRole("button", { name: "Take Jia Hui out of this order" }));
    expect(total()).toBe("RM 75.00");
    expect(kept()).toMatchObject({ memberId: null, couponId: null });
  });

  it("explains the ones that cannot be used", async () => {
    const ids = ["1", "2", "3"].map((n) => `c0000000-0000-4000-8000-00000000009${n}`);
    const member = {
      ...JIA_HUI,
      coupons: [
        WELCOME_5,
        WELCOME_10,
        makeCoupon({
          id: ids[0]!,
          kind: "free_delivery",
          source: "redeemed",
          minSpend: 0,
          modes: ["delivery"],
          title: { en: "Free delivery", zh: "免配送费" },
        }),
        makeCoupon({ id: ids[1]!, usedAt: "2026-06-01T00:00:00Z", amountOff: 7 }),
        makeCoupon({
          id: ids[2]!,
          source: "redeemed",
          minSpend: 0,
          amountOff: 3,
          title: { en: "RM 3 off", zh: "减 RM 3" },
          expiresAt: "2026-06-19T12:30:00+08:00",
        }),
      ],
    };
    fake.counterMembers.set("0123334821", [member]);
    await startWith({ lines: { toast: 1 } });
    fireEvent.click(panel().getByRole("button", { name: "Add coupon" }));
    expect(
      within(dialog())
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["RM 3 offRedeemed with points · No minimum · Expires in 4 days"]);
    expect(
      within(dialog())
        .getAllByRole("listitem")
        .map((one) => one.textContent),
    ).toEqual([
      "Welcome RM 5 offSpend RM 12.00 more to use it",
      "Welcome RM 10 offSpend RM 42.00 more to use it",
      "Free deliveryOnly for: Delivery",
    ]);
  });

  it("asks for the member first, because it belongs to somebody", async () => {
    await startWith({ memberId: null });
    fireEvent.click(panel().getByRole("button", { name: "Add coupon" }));
    expect(dialogTitle()).toBe("Add member");
    for (const digit of "0123334821") tapIn(digit);
    tapIn("Find member");
    await settle();
    tapIn("Add to order");
    expect(dialogTitle()).toBe("Apply coupon");
  });

  it("explains when it no longer applies, and offers another one", async () => {
    await startWith({ couponId: WELCOME_10.id });
    expect(total()).toBe("RM 65.00");
    less("Little Bear Latte");
    expect(dialogTitle()).toBe("Coupon no longer applies");
    expect(within(dialog()).getByRole("alert")).toHaveTextContent(
      "Welcome RM 10 off needs a RM 60 order. This order is now RM 53.00, so it's RM 7.00 short.",
    );
    expect(dialog()).toHaveTextContent("Total beforeRM 65.00");
    expect(dialog()).toHaveTextContent("Little Bear Latte changed−RM 22.00");
    expect(dialog()).toHaveTextContent("Welcome RM 10 off removed+RM 10.00");
    expect(dialog()).toHaveTextContent("New totalRM 53.00");
    tapIn("Use Welcome RM 5 off");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(total()).toBe("RM 48.00");
  });

  it("waits while more is ordered, and comes back by itself", async () => {
    await startWith({ couponId: WELCOME_10.id });
    out("Peach Oolong");
    tapIn("Add more items");
    expect(panel().getByText("Not used yet")).toBeVisible();
    expect(total()).toBe("RM 56.00");
    // Going on without an answer to that is not possible.
    fireEvent.click(panel().getByRole("button", { name: "Charge RM 56.00" }));
    expect(dialogTitle()).toBe("Coupon no longer applies");
    tapIn("Add more items");
    fireEvent.click(dish("Honey Milk Toast"));
    expect(total()).toBe("RM 64.00");
    expect(kept()?.couponId).toBe(WELCOME_10.id);
  });

  it("goes when the order goes on without it", async () => {
    await startWith({ couponId: WELCOME_5.id, lines: { toast: 2 } });
    less("Honey Milk Toast");
    tapIn("Continue without coupon");
    expect(kept()?.couponId).toBeNull();
    expect(total()).toBe("RM 18.00");
  });

  it("is lost when it was used at another counter in the meantime", async () => {
    await startWith({ couponId: WELCOME_10.id });
    fake.counterMembers.set("0123334821", [{ ...JIA_HUI, coupons: [WELCOME_5] }]);
    fake.counterMembers.delete(JIA_HUI.code);
    await ringBell();
    expect(within(dialog()).getByRole("alert")).toHaveTextContent(
      "Welcome RM 10 off has been used or has expired.",
    );
    expect(within(dialog()).queryByRole("button", { name: "Add more items" })).toBeNull();
    tapIn("Use Welcome RM 5 off");
    expect(total()).toBe("RM 70.00");
  });
});

describe("who may sell", () => {
  it("is not the kitchen", async () => {
    worksAs(staffAt([klcc, "kitchen"]));
    await open(PAGE);
    expect(screen.queryByTestId("open-order")).toBeNull();
    expect(screen.getByText(/isn't part of your role/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Cashier" })).toBeNull();
  });

  it("is an admin once they say at which branch", async () => {
    worksAs(ADMIN);
    await open(PAGE);
    expect(screen.queryByTestId("open-order")).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "TTDI" }));
    await waitFor(() => expect(screen.getByTestId("open-order")).toBeVisible());
    fireEvent.click(dish("Honey Milk Toast"));
    expect(kept(MEMBER, ttdi)?.lines).toEqual({ toast: 1 });
  });
});
