import { fireEvent, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import { checkHeld, newOrder, type CounterOrder, type HeldOrder } from "@/lib/counter";

import { fake, klcc, MEMBER, open, ringBell, settle, staffAt, tap, worksAs } from "./app";
import { JIA_HUI, makeHeld, WELCOME_5 } from "./counter-data";
import { ago, startOver } from "./staff-data";

const PAGE = "/staff/cashier/held";
const TILL = `mochi-till-${klcc.id}-${MEMBER}`;

const list = () => screen.queryAllByTestId("held-order");
const names = () => list().map((one) => one.querySelector(".font-extrabold")!.textContent);
const details = () => within(screen.getByTestId("staff-details"));
const dialog = () => screen.getByRole("dialog");
const tapIn = (name: string) => fireEvent.click(within(dialog()).getByRole("button", { name }));
const opened = () => JSON.parse(window.localStorage.getItem(TILL) ?? "null") as CounterOrder | null;
const openHere = (lines: Record<string, number>) => {
  const order = { ...newOrder(), lines };
  window.localStorage.setItem(TILL, JSON.stringify(order));
  return order;
};
/** The order as it goes on, which is what the server answers with. */
const again = (order: HeldOrder): CounterOrder => ({
  ...newOrder(order.mode),
  lines: order.check.cart,
  name: order.name ?? "",
});

let h01: HeldOrder;
let h02: HeldOrder;
beforeEach(() => {
  startOver();
  worksAs(staffAt([klcc, "cashier"]));
  h01 = makeHeld("H01", { name: "Wei Jie", heldAt: ago(14), heldBy: "Jia Wei" });
  h02 = makeHeld("H02", {
    name: "Jia Hui",
    member: { avatar: "bear3", tier: JIA_HUI.tier.name, points: 120 },
    lines: [
      { key: "latte|shot:single|sugar:50", qty: 2, price: 22 },
      { key: "roll", qty: 1, price: 12 },
      { key: "peach|ice:less|sugar:70|topping:none", qty: 1, price: 19 },
    ],
    note: "Pack drinks separately.",
    total: 70,
  });
  h02.check = checkHeld(h02, [], WELCOME_5, false);
  fake.held = [h01, h02];
});

describe("putting an order on hold", () => {
  const CASHIER = "/staff/cashier";
  const hold = () =>
    fireEvent.click(within(screen.getByTestId("open-order")).getByRole("button", { name: "Hold" }));

  it("asks for a name, and makes room for the next order", async () => {
    const order = openHere({ toast: 1 });
    fake.holdOrder.mockResolvedValue({ result: "held", id: "x", number: "H03" });
    await open(CASHIER);
    hold();
    fireEvent.change(screen.getByLabelText("Customer's name (optional)"), {
      target: { value: "  Uncle Lim " },
    });
    tapIn("Hold");
    await settle();
    const { data } = fake.holdOrder.mock.calls[0]![0];
    expect(data).toMatchObject({
      branchId: klcc.id,
      hold: { order: { id: order.id, lines: { toast: 1 }, name: "Uncle Lim" } },
    });
    expect(await screen.findByText("The order is on hold as H03.")).toBeVisible();
    expect(opened()).toMatchObject({ lines: {}, name: "" });
    expect(opened()!.id).not.toBe(order.id);
  });

  it("asks nothing when the member is known", async () => {
    fake.counterMembers.set("0123334821", [JIA_HUI]);
    window.localStorage.setItem(
      TILL,
      JSON.stringify({ ...newOrder(), lines: { roll: 3 }, memberId: JIA_HUI.id }),
    );
    fake.holdOrder.mockResolvedValue({ result: "held", id: "x", number: "H03" });
    await open(CASHIER);
    hold();
    expect(screen.queryByRole("dialog")).toBeNull();
    await settle();
    expect(fake.holdOrder.mock.calls[0]![0].data.hold.order.memberId).toBe(JIA_HUI.id);
  });

  it("keeps the order open, and tries with the same id, when no answer comes", async () => {
    openHere({ toast: 1 });
    fake.holdOrder.mockRejectedValueOnce(new Error("No connection"));
    await open(CASHIER);
    hold();
    tapIn("Hold");
    await settle();
    expect(await screen.findByText(/No answer from the server/)).toBeVisible();
    expect(opened()!.lines).toEqual({ toast: 1 });
    fake.holdOrder.mockResolvedValue({ result: "held", id: "x", number: "H03" });
    tapIn("Hold");
    await settle();
    const ids = fake.holdOrder.mock.calls.map(([{ data }]) => data.hold.requestId);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(ids[1]);
  });

  it("shows how many there are, and leads to them", async () => {
    const app = await open(CASHIER);
    const link = within(screen.getByTestId("open-order")).getByRole("link", {
      name: /Held orders/,
    });
    expect(link).toHaveTextContent("2");
    fireEvent.click(link);
    await settle();
    expect(app.url()).toBe(PAGE);
  });
});

describe("the orders on hold", () => {
  it("are listed with whose they are, how long they wait and what is in them", async () => {
    await open(PAGE);
    expect(names()).toEqual(["Takeaway H01", "Takeaway H02"]);
    expect(list()[0]).toHaveTextContent("Wei Jie, 2 items");
    expect(list()[0]).toHaveTextContent("Held 14 min ago by Jia Wei");
    fireEvent.click(list()[1]!);
    await settle();
    expect(details().getByRole("heading")).toHaveTextContent("Takeaway H02");
    expect(details().getByText("Held by Mei Lin at 11:55 AM")).toBeVisible();
    expect(details().getByText("120 points")).toBeVisible();
    expect(details().getByText("Pack drinks separately.")).toBeVisible();
    const sums = [...screen.getByTestId("staff-details").querySelectorAll("dl > div")].map(
      (row) => row.textContent,
    );
    expect(sums).toEqual(["SubtotalRM 75.00", "Welcome RM 5 off−RM 5.00", "TotalRM 70.00"]);
  });

  it("can be searched and sorted", async () => {
    await open(PAGE);
    const search = (value: string) =>
      fireEvent.change(screen.getByLabelText("Search order or name"), { target: { value } });
    search("wei");
    expect(names()).toEqual(["Takeaway H01"]);
    search("h02");
    expect(names()).toEqual(["Takeaway H02"]);
    search("nobody");
    expect(names()).toEqual([]);
    search("");
    tap("Sort by: Oldest first");
    expect(names()).toEqual(["Takeaway H02", "Takeaway H01"]);
  });

  it("go on at this counter as they were", async () => {
    fake.resumeHeld.mockResolvedValue({ result: "done", number: "H02", order: again(h02) });
    const app = await open(`${PAGE}?held=${h02.id}`);
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    await settle();
    expect(fake.resumeHeld.mock.calls[0]![0].data).toMatchObject({
      branchId: klcc.id,
      id: h02.id,
      seen: 70,
      hold: null,
    });
    expect(app.url()).toBe("/staff/cashier");
    expect(opened()!.lines).toEqual(h02.check.cart);
  });

  it("say what has changed before they go on", async () => {
    h01 = makeHeld("H01", {
      name: "Wei Jie",
      total: 49,
      unsold: ["shortcake"],
      lines: [
        { key: "latte|shot:single|sugar:100", qty: 1, price: 22 },
        { key: "shortcake", qty: 1, price: 32 },
      ],
    });
    h01.check = checkHeld(h01, ["shortcake"], WELCOME_5, false);
    fake.held = [h01];
    fake.resumeHeld.mockResolvedValue({ result: "done", number: "H01", order: again(h01) });
    await open(PAGE);
    expect(list()[0]).toHaveTextContent("Strawberry Shortcake sold out");
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    expect(dialog()).toHaveTextContent("H01 has changed");
    expect(dialog()).toHaveTextContent("Check these with Wei Jie before you resume.");
    expect([...dialog().querySelectorAll("dl > div")].map((row) => row.textContent)).toEqual([
      "Total beforeRM 49.00",
      "Strawberry ShortcakeSold out, removed−RM 32.00",
      "Welcome RM 5 offOrder is now below RM 30+RM 5.00",
      "New totalRM 22.00",
    ]);
    expect(fake.resumeHeld).not.toHaveBeenCalled();
    tapIn("Resume with RM 22.00");
    await settle();
    expect(fake.resumeHeld.mock.calls[0]![0].data.seen).toBe(22);
  });

  it("show again what changed in the last moment", async () => {
    const changed = makeHeld("H01", { name: "Wei Jie", unsold: ["toast"] });
    fake.resumeHeld.mockResolvedValue({ result: "changed", held: changed });
    await open(PAGE);
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    await settle();
    expect(dialog()).toHaveTextContent("Honey Milk ToastSold out, removed−RM 18.00");
    expect(opened()!.lines).toEqual({});
  });

  it("take the place of the order that is open here, which is held in the same step", async () => {
    const current = openHere({ toast: 1, roll: 2 });
    fake.resumeHeld.mockResolvedValue({ result: "done", number: "H02", order: again(h02) });
    await open(`${PAGE}?held=${h02.id}`);
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    expect(dialog()).toHaveTextContent("Hold your current order?");
    expect(dialog()).toHaveTextContent("1× Honey Milk ToastRM 18.00");
    expect(dialog()).toHaveTextContent("Current orderRM 42.00");
    tapIn("Go back");
    expect(fake.resumeHeld).not.toHaveBeenCalled();
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    tapIn("Hold current and resume H02");
    await settle();
    expect(fake.resumeHeld.mock.calls[0]![0].data.hold.order).toMatchObject({
      id: current.id,
      lines: { toast: 1, roll: 2 },
    });
    expect(opened()!.lines).toEqual(h02.check.cart);
  });

  it("stay as they are when the open order could not be held", async () => {
    openHere({ toast: 1 });
    fake.resumeHeld.mockResolvedValue({ result: "not_held" });
    await open(`${PAGE}?held=${h02.id}`);
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    tapIn("Hold current and resume H02");
    await settle();
    expect(await screen.findByText(/couldn't be put on hold/)).toBeVisible();
    expect(opened()!.lines).toEqual({ toast: 1 });
  });

  it("say who was faster on another tablet", async () => {
    await open(`${PAGE}?held=${h02.id}`);
    h02.ended = { state: "resumed", by: "Jia Wei", device: "KLCC Counter 02", at: ago(0) };
    await ringBell();
    expect(screen.getByRole("heading", { level: 1 }).parentElement).toHaveTextContent("1");
    expect(list()[1]).toHaveTextContent("Resumed by Jia Wei");
    expect(
      details().getByText("Jia Wei opened this order on KLCC Counter 02 at 12:00 PM."),
    ).toBeVisible();
    expect(details().getByRole("button", { name: "Already resumed" })).toBeDisabled();
    expect(details().queryByRole("button", { name: "More actions" })).toBeNull();
    // Whoever comes later never saw it on hold.
    await open(PAGE);
    expect(names()).toEqual(["Takeaway H01"]);
  });

  it("are not opened twice when two people tap at the same time", async () => {
    fake.resumeHeld.mockResolvedValue({
      result: "resumed",
      by: "Jia Wei",
      device: null,
      at: Date.now(),
    });
    const app = await open(`${PAGE}?held=${h02.id}`);
    fireEvent.click(details().getByRole("button", { name: "Resume order" }));
    await settle();
    expect(await screen.findByText("Resumed by Jia Wei")).toBeVisible();
    expect(app.url()).toContain(PAGE);
    expect(opened()!.lines).toEqual({});
  });

  it("are deleted only after a question", async () => {
    fake.deleteHeld.mockImplementation(async () => {
      h02.ended = { state: "deleted", by: "Mei Lin", device: null, at: Date.now() };
      return { result: "done" };
    });
    await open(`${PAGE}?held=${h02.id}`);
    const askToDelete = async () => {
      fireEvent.keyDown(details().getByRole("button", { name: "More actions" }), { key: "Enter" });
      fireEvent.click(await screen.findByRole("menuitem", { name: "Delete order" }));
    };
    await askToDelete();
    expect(dialog()).toHaveTextContent("Delete held order H02?");
    expect(dialog()).toHaveTextContent("Jia Hui keeps the coupon.");
    tapIn("Keep order");
    expect(fake.deleteHeld).not.toHaveBeenCalled();
    await askToDelete();
    tapIn("Delete order");
    await settle();
    expect(fake.deleteHeld.mock.calls[0]![0].data).toMatchObject({ id: h02.id });
    expect(await screen.findByText("H02 is deleted.")).toBeVisible();
    expect(names()).toEqual(["Takeaway H01"]);
  });

  it("say when they could not be loaded, and when there are none", async () => {
    fake.trouble.set("held", "fails");
    await open(PAGE);
    expect(await screen.findByText(/couldn't load the held orders/)).toBeVisible();
    fake.trouble.clear();
    fake.held = [];
    await open(PAGE);
    expect(screen.getAllByText("No orders are on hold.")[0]).toBeVisible();
  });
});
