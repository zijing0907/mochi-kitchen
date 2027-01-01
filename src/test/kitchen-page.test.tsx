import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { KitchenOrder } from "@/lib/kitchen";

import { fake, holdTheClock, klcc, open, pass, ringBell, settle, tap } from "./app";
import { item, makeRoundTicket, makeTicket } from "./kitchen-data";
import { change, openKitchen } from "./kitchen-desk";
import {
  action,
  card,
  cards,
  connectionIs,
  countOf,
  deviceIsOnline,
  dish,
  headOf,
  look,
  names,
  PAGE,
  push,
  show,
  started,
  touch,
  withDisplay,
} from "./kitchen-wall";
import { ago } from "./staff-data";

withDisplay();

describe("the tickets", () => {
  it("say what the kitchen needs, the oldest first, and nothing about money or customers", async () => {
    openKitchen(
      makeTicket({ mode: "delivery", orderNo: "260615-0048", paidAt: ago(1) }),
      makeRoundTicket("A07", {
        paidAt: ago(18),
        startedAt: ago(9),
        lines: [item("curry"), item("peach", 2, { ice: "less", sugar: "70", topping: "none" })],
        note: "Peanut allergy",
      }),
      makeTicket({ paidAt: ago(11) }),
      makeTicket({
        pickupNo: "P053",
        status: "scheduled",
        paidAt: ago(200),
        prepStartAt: ago(8),
        collectAt: ago(-7),
      }),
      makeTicket({ mode: "takeaway", orderNo: "260615-0012", paidAt: ago(3) }),
      makeRoundTicket("A03", { round: 2, paidAt: ago(0) }),
    );
    await open(PAGE);
    expect(names()).toEqual(["A07", "P051", "P053", "T012", "#0048", "A03"]);
    expect(headOf("A07")).toEqual(["A07", "18 min", "Dine in", "3 min late"]);
    expect(headOf("P051")).toEqual(["P051", "11 min", "Pickup", "11:49"]);
    expect(headOf("P053")).toEqual(["P053", "8 min", "Pickup", "For 12:07"]);
    expect(headOf("T012")).toEqual(["T012", "3 min", "Takeaway", "11:57"]);
    expect(headOf("#0048")).toEqual(["#0048", "1 min", "Delivery", "11:59"]);
    expect(headOf("A03")).toEqual(["A03", "Now", "Dine in, round 2", "12:00"]);
    const tones = cards().map((one) => one.querySelector("header")!.dataset["tone"]);
    expect(tones).toEqual(["urgent", "warn", "warn", "calm", "calm", "calm"]);
    expect(card("A07")).toHaveTextContent(
      "Peanut allergy1Curry Chicken Rice2Peach OolongLess ice, 70% sugar",
    );
    expect(countOf("To make")).toBe("To make6");
    const page = screen.getByRole("main").textContent;
    expect(page).toContain("Kitchen, KLCC");
    expect(page).toContain("12:00");
    expect(page).not.toMatch(/RM|Gina|Guest|\+60|Overview/);
    expect(screen.queryByRole("navigation", { name: "Staff pages" })).toBeNull();
  });

  it("change colour by the limits of the branch, and with the time", async () => {
    holdTheClock();
    fake.limits = { [klcc.id]: { warn: 3, late: 5 } };
    openKitchen(makeTicket({ paidAt: ago(2) }));
    await open(PAGE);
    const tone = () => card("P051").querySelector("header")!.dataset["tone"];
    expect(tone()).toBe("calm");
    await pass(61_000);
    expect(tone()).toBe("warn");
    await pass(120_000);
    expect(tone()).toBe("urgent");
    expect(headOf("P051")).toContain("Late");
  });

  it("of a booked pickup come when it is time to start on it", async () => {
    holdTheClock();
    const booked = { status: "scheduled", paidAt: ago(300), prepStartAt: ago(-1) };
    openKitchen(makeTicket({ ...booked, pickupNo: "P060", collectAt: ago(-16) }));
    await open(PAGE);
    expect(screen.getByText("No orders to make")).toBeVisible();
    expect(countOf("To make")).toBe("To make0");
    await pass(61_000);
    expect(headOf("P060")).toEqual(["P060", "Now", "Pickup", "For 12:16"]);
  });

  it("are told apart by the server's clock, not the tablet's", async () => {
    fake.clockAhead = 6 * 60_000;
    openKitchen(makeTicket({ paidAt: ago(2) }));
    await open(PAGE);
    expect(headOf("P051")).toEqual(["P051", "8 min", "Pickup", "11:58"]);
  });

  it("speak Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    openKitchen(
      makeRoundTicket("A03", {
        round: 2,
        lines: [item("latte", 2, { sugar: "50", shot: "double" })],
      }),
      makeTicket({ collectAt: ago(-10) }),
    );
    await open(PAGE);
    expect(card("A03")).toHaveTextContent("小熊拿铁半糖、双份浓缩");
    expect(screen.getByRole("main").textContent!.replaceAll("KLCC", "")).not.toMatch(/[a-z]{3}/i);
  });
});

describe("a ticket's way", () => {
  it("goes from Start over Ready to the list, and the time goes on", async () => {
    holdTheClock();
    openKitchen(makeTicket({ paidAt: ago(3) }));
    await open(PAGE);
    expect(look("P051")).toBe("start");
    await push("P051", "Start");
    const { id } = fake.kitchen[0] as KitchenOrder;
    expect(fake.moveOrder).toHaveBeenCalledExactlyOnceWith({ data: { id, status: "preparing" } });
    expect(headOf("P051")[1]).toBe("3 min");
    expect(look("P051")).toBe("ready");
    await pass(1_100);
    await push("P051", "Ready");
    expect(card("P051")).toHaveTextContent("P051 readyClears in 5 seconds");
    expect(look("P051")).toBe("quiet");
    expect(countOf("To make")).toBe("To make0");
    expect(countOf("Ready")).toBe("Ready1");
    await pass(4_000);
    expect(card("P051")).toHaveTextContent("Clears in 1 second");
    await pass(1_500);
    expect(names()).toEqual([]);
    expect(screen.getByText("No orders to make")).toBeVisible();
    expect(countOf("Ready")).toBe("Ready1");
  });

  it("goes back as it was with Undo", async () => {
    holdTheClock();
    openKitchen(started({ lines: [{ ...item("latte"), crossed: true }, item("bun")] }));
    await open(PAGE);
    await push("P051", "Ready");
    await pass(2_000);
    await push("P051", "Undo");
    expect(look("P051")).toBe("ready");
    expect(dish("P051", /Latte/)).toHaveAttribute("aria-pressed", "true");
    expect(dish("P051", /Bun/)).toHaveAttribute("aria-pressed", "false");
    await pass(6_000);
    expect(names()).toEqual(["P051"]);
    expect((fake.kitchen[0] as KitchenOrder).ready).toEqual([]);
  });

  it("has its own five seconds, whatever else is counting", async () => {
    holdTheClock();
    openKitchen(started({ pickupNo: "P001", paidAt: ago(9) }), started({ pickupNo: "P002" }));
    await open(PAGE);
    await push("P001", "Ready");
    await pass(2_000);
    await push("P002", "Ready");
    expect(card("P001")).toHaveTextContent("Clears in 3 seconds");
    expect(card("P002")).toHaveTextContent("Clears in 5 seconds");
    await push("P002", "Undo");
    await pass(3_500);
    expect(names()).toEqual(["P002"]);
    expect(look("P002")).toBe("ready");
  });

  it("goes on when the page is loaded again, and shows what another display did", async () => {
    holdTheClock();
    openKitchen(started({ pickupNo: "P001", paidAt: ago(9) }), started({ pickupNo: "P002" }));
    await open(PAGE);
    await push("P001", "Ready");
    await pass(2_000);
    await open(PAGE);
    expect(card("P001")).toHaveTextContent("Clears in 3 seconds");
    await push("P001", "Undo");
    expect(look("P001")).toBe("ready");
    const other = {
      station: "drinks",
      press: crypto.randomUUID(),
      at: Date.now(),
      settled: false,
    } as const;
    change((fake.kitchen[1] as KitchenOrder).id, { ready: [other] });
    await ringBell();
    expect(card("P002")).toHaveTextContent("P002 ready");
    await push("P002", "Undo");
    expect(look("P002")).toBe("ready");
  });

  it("does not end with a double tap on Start", async () => {
    holdTheClock();
    openKitchen(makeTicket());
    await open(PAGE);
    await pass(600);
    await touch(action("P051"));
    await touch(action("P051"));
    await pass(700);
    await touch(action("P051"));
    expect(look("P051")).toBe("ready");
    expect(fake.markReady).not.toHaveBeenCalled();
    await pass(300);
    await touch(action("P051"));
    expect(fake.markReady).toHaveBeenCalledTimes(1);
  });

  it("does not begin with a tap that was meant for the ticket before", async () => {
    holdTheClock();
    openKitchen(started({ pickupNo: "P001", paidAt: ago(9) }), started({ pickupNo: "P002" }));
    await open(PAGE);
    await pass(600);
    await touch(action("P001"));
    await pass(5_500);
    expect(names()).toEqual(["P002"]);
    // It has just moved to the first place.
    await touch(action("P002"));
    await touch(dish("P002", /Latte/));
    expect(look("P002")).toBe("ready");
    expect(dish("P002", /Latte/)).toHaveAttribute("aria-pressed", "false");
    expect(fake.markReady).toHaveBeenCalledTimes(1);
    await pass(600);
    await touch(dish("P002", /Latte/));
    expect(look("P002")).toBe("allDone");
    await touch(action("P002"));
    expect(fake.markReady).toHaveBeenCalledTimes(2);
  });

  it("says when somebody else was first", async () => {
    openKitchen(makeTicket({ pickupNo: "P001", paidAt: ago(9) }), started({ pickupNo: "P002" }));
    await open(PAGE);
    const [first, second] = fake.kitchen as KitchenOrder[];
    // The customer cancelled a moment before.
    change(first!.id, {
      status: "cancelled",
      notices: [{ id: 7, station: "drinks", items: null }],
    });
    await push("P001", "Start");
    expect(await screen.findByText("P001 was cancelled just before. Don't make it.")).toBeVisible();
    expect(card("P001")).toHaveTextContent("P001 cancelledDon't make it");
    fake.markReady.mockResolvedValueOnce("failed");
    await push("P002", "Ready");
    expect(await screen.findByText("That didn't work. Please try again.")).toBeVisible();
    expect(look("P002")).toBe("ready");
    change(second!.id, { status: "done" });
    await push("P002", "Ready");
    expect(await screen.findByText(/^This order has changed/)).toBeVisible();
    expect(names()).toEqual(["P001"]);
  });

  it("says when it is too late for Undo", async () => {
    openKitchen(started());
    await open(PAGE);
    await push("P051", "Ready");
    fake.undoReady.mockResolvedValueOnce("too_late");
    await push("P051", "Undo");
    expect(await screen.findByText(/^Too late to undo/)).toBeVisible();
  });
});

describe("crossing off", () => {
  it("is a tap on an item, and another one brings it back", async () => {
    openKitchen(started({ lines: [item("latte", 2), item("bun")] }));
    await open(PAGE);
    fireEvent.click(dish("P051", /Latte/));
    expect(look("P051")).toBe("ready");
    fireEvent.click(dish("P051", /Bun/));
    expect(look("P051")).toBe("allDone");
    fireEvent.click(dish("P051", /Bun/));
    expect(look("P051")).toBe("ready");
    expect(dish("P051", /Latte/)).toHaveAttribute("aria-pressed", "true");
    // A few taps in a row go to the server together, and only the latest on each item.
    await vi.waitFor(() => expect(fake.crossOff).toHaveBeenCalledTimes(1));
    const { branchId, marks } = fake.crossOff.mock.calls[0]![0].data;
    expect(branchId).toBe(klcc.id);
    expect(marks).toMatchObject([
      { key: "latte", crossed: true },
      { key: "bun", crossed: false },
    ]);
    await vi.waitFor(() => expect(window.localStorage.getItem("mochi-kitchen-marks")).toBeNull());
    expect(dish("P051", /Latte/)).toHaveAttribute("aria-pressed", "true");
  });

  it("is not needed for Ready", async () => {
    openKitchen(started({ lines: [item("latte", 2), item("bun")] }));
    await open(PAGE);
    await push("P051", "Ready");
    expect(card("P051")).toHaveTextContent("P051 ready");
  });
});

describe("without a connection", () => {
  it("keeps the tickets, stops Start and Ready, and brings what was crossed off along later", async () => {
    openKitchen(
      started({ pickupNo: "P001", paidAt: ago(9), lines: [item("latte"), item("bun")] }),
      makeTicket({ pickupNo: "P002" }),
    );
    await open(PAGE);
    await connectionIs(false);
    expect(screen.getByRole("alert")).toHaveTextContent(
      "No connection since 12:00. Start and Ready are paused. You can still cross off items.",
    );
    expect(names()).toEqual(["P001", "P002"]);
    expect(action("P001")).toBeDisabled();
    expect(action("P002")).toBeDisabled();
    fireEvent.click(dish("P001", /Latte/));
    expect(dish("P001", /Latte/)).toHaveAttribute("aria-pressed", "true");
    await show("Ready");
    await show("To make");
    await new Promise((resolve) => setTimeout(resolve, 450));
    expect(fake.crossOff).not.toHaveBeenCalled();
    // Somebody cancelled the other one meanwhile, and that stays so.
    change((fake.kitchen[1] as KitchenOrder).id, {
      status: "cancelled",
      notices: [{ id: 7, station: "drinks", items: null }],
    });
    await connectionIs(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(card("P002")).toHaveTextContent("Don't make it");
    expect(action("P001")).toBeEnabled();
    await vi.waitFor(() => expect(fake.crossOff).toHaveBeenCalledTimes(1));
    expect(fake.crossOff.mock.calls[0]![0].data.marks).toMatchObject([
      { key: "latte", crossed: true },
    ]);
  });

  it("notices at once when the device itself has none", async () => {
    openKitchen(started());
    await open(PAGE);
    await deviceIsOnline(false);
    expect(screen.getByRole("alert")).toHaveTextContent("No connection since 12:00.");
    expect(action("P051")).toBeDisabled();
    await deviceIsOnline(true);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(action("P051")).toBeEnabled();
  });

  it("remembers what was crossed off when the page is loaded again", async () => {
    openKitchen(started({ lines: [item("latte"), item("bun")] }));
    await open(PAGE);
    fake.crossOff.mockRejectedValue(new Error("No connection"));
    fireEvent.click(dish("P051", /Latte/));
    await open(PAGE);
    expect(dish("P051", /Latte/)).toHaveAttribute("aria-pressed", "true");
    expect(dish("P051", /Bun/)).toHaveAttribute("aria-pressed", "false");
  });

  it("says so when there is nothing to show yet, and offers to try again", async () => {
    openKitchen(makeTicket());
    fake.trouble.set("kitchen", "fails");
    await open(PAGE);
    expect(await screen.findByText("The kitchen display could not be opened.")).toBeVisible();
    fake.trouble.clear();
    tap("Try again");
    await settle();
    expect(names()).toEqual(["P051"]);
  });
});
