import { fireEvent, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DeskSession, SharedDevice } from "@/lib/device";
import type { KitchenOrder } from "@/lib/kitchen";

import {
  ADMIN,
  fake,
  hasPin,
  holdTheClock,
  isAtTablet,
  klcc,
  MEMBER,
  open,
  OTHER_MEMBER,
  pass,
  ringBell,
  settle,
  staffAt,
  tap,
  ttdi,
  typePin,
  worksAs,
} from "./app";
import { item, makeRoundTicket, makeTicket } from "./kitchen-data";
import { change, openKitchen } from "./kitchen-desk";
import {
  action,
  card,
  cards,
  chooseStation,
  comesIn,
  cook,
  countOf,
  dish,
  look,
  names,
  PAGE,
  PIN,
  push,
  queue,
  show,
  slotBecomes,
  started,
  withDisplay,
} from "./kitchen-wall";
import { sounds } from "./speaker";
import { ago } from "./staff-data";

withDisplay();

describe("long orders and pages", () => {
  const long = (rows: number, over: Partial<KitchenOrder> = {}) =>
    started({
      paidAt: ago(30),
      lines: Array.from({ length: rows }, (_, at) => ({ ...item("latte"), key: `latte ${at}` })),
      ...over,
    });
  /** The bar is always there, but only seen while something is below it. */
  const more = () => {
    const bar = within(card("P051")).getByRole("button", { name: /more item/, hidden: true });
    return bar.classList.contains("invisible") ? null : bar;
  };

  it("give a long one a whole column, and say how much of it is still below", async () => {
    openKitchen(long(5), ...queue(6));
    await open(PAGE);
    await slotBecomes(4);
    // Two slots of four rows, and the rest between them, are more than enough for five.
    expect(card("P051").dataset["long"]).toBe("true");
    expect(more()).toBeNull();
    expect(names()).toHaveLength(7);
    expect(screen.getAllByRole("button", { name: /^Page/ })).toHaveLength(1);
    await slotBecomes(6);
    expect(card("P051").dataset["long"]).toBeUndefined();
  });

  it("do not let Ready finish what somebody has not seen", async () => {
    openKitchen(long(16));
    await open(PAGE);
    await slotBecomes(4);
    // Of the sixteen, ten fit into the column, and the bar covers a part of the last.
    const hidden = Number(/^\d+/.exec(more()!.textContent!)![0]);
    expect(hidden).toBeGreaterThan(4);
    await push("P051", "Ready");
    expect(fake.markReady).not.toHaveBeenCalled();
    expect(more()).toBeNull();
    await push("P051", "Ready");
    expect(fake.markReady).toHaveBeenCalledTimes(1);
  });

  it("go down a little with a tap on the bar", async () => {
    openKitchen(long(30));
    await open(PAGE);
    await slotBecomes(4);
    const left: number[] = [];
    while (more() && left.length < 30) {
      left.push(parseInt(more()!.textContent!));
      fireEvent.click(more()!);
    }
    expect(left.length).toBeGreaterThan(1);
    expect(left).toEqual([...left].sort((a, b) => b - a));
    await push("P051", "Ready");
    expect(fake.markReady).toHaveBeenCalledTimes(1);
  });

  it("have eight on a page, and go back to the first when nobody taps for a while", async () => {
    holdTheClock();
    openKitchen(...queue(10));
    await open(PAGE);
    expect(names()).toHaveLength(8);
    expect(countOf("To make")).toBe("To make10");
    tap("Page 2");
    expect(names()).toEqual(["P009", "P010"]);
    expect(screen.getByRole("button", { name: "Page 2" })).toHaveAttribute("aria-current", "page");
    await pass(19_000);
    fireEvent.pointerDown(document.body);
    await pass(19_000);
    expect(names()).toEqual(["P009", "P010"]);
    await pass(1_500);
    expect(names()[0]).toBe("P001");
  });

  it("show a page that is still there when the last one is empty", async () => {
    openKitchen(...queue(9));
    await open(PAGE);
    tap("Page 2");
    expect(names()).toEqual(["P009"]);
    fake.kitchen = fake.kitchen.slice(1);
    await ringBell();
    expect(names()[0]).toBe("P002");
    expect(names()).toHaveLength(8);
  });

  it("put a new order at the end", async () => {
    openKitchen(...queue(3));
    await open(PAGE);
    await comesIn(makeTicket({ pickupNo: "P044", paidAt: Date.now() }));
    expect(names()).toEqual(["P001", "P002", "P003", "P044"]);
  });
});

describe("one station", () => {
  const mixed = () => [item("latte", 2), item("bun"), item("curry")];

  it("has only its own items, says what the others make, and finishes only its part", async () => {
    holdTheClock();
    openKitchen(
      makeRoundTicket("A07", { paidAt: ago(9), startedAt: ago(8), lines: mixed() }),
      started({ lines: [item("bun")] }),
    );
    await open(PAGE);
    await chooseStation("Drinks");
    expect(names()).toEqual(["A07"]);
    expect(countOf("To make")).toBe("To make1");
    expect(card("A07")).toHaveTextContent("2Little Bear LatteAlso: 1 bakery, 1 hot food");
    expect(card("A07")).not.toHaveTextContent("Curry");
    await push("A07", "Ready");
    expect(fake.markReady.mock.calls[0]![0].data.station).toBe("drinks");
    expect(card("A07")).toHaveTextContent("A07 drinks readyTelling staff in 5 seconds");
    await pass(5_500);
    expect(names()).toEqual([]);
    expect(countOf("Ready")).toBe("Ready1");
    await chooseStation("All stations");
    expect(names()).toEqual(["A07", "P051"]);
    expect(dish("A07", /Curry/)).toBeVisible();
    expect(within(card("A07")).queryByRole("button", { name: /Latte/ })).toBeNull();
    await push("A07", "Ready");
    await pass(5_500);
    expect((fake.kitchen[0] as KitchenOrder).status).toBe("ready");
  });

  it("is remembered on this screen", async () => {
    openKitchen(makeRoundTicket("A07", { lines: mixed() }));
    await open(PAGE);
    await chooseStation("Hot food");
    await open(PAGE);
    expect(screen.getByRole("button", { name: "Station: Hot food" })).toBeVisible();
    expect(card("A07")).toHaveTextContent("Curry Chicken Rice");
  });
});

describe("what was cancelled", () => {
  it("stays until somebody has seen it", async () => {
    openKitchen(
      makeTicket({
        pickupNo: "P001",
        paidAt: ago(9),
        status: "cancelled",
        notices: [{ id: 7, station: "drinks", items: null }],
      }),
      started({
        pickupNo: "P002",
        lines: [item("latte")],
        notices: [
          { id: 8, station: "bakery", items: [{ key: "bun", dishId: "bun", qty: 2, options: [] }] },
        ],
      }),
    );
    await open(PAGE);
    expect(card("P001")).toHaveTextContent("P001 cancelledDon't make itGot it");
    expect(card("P001").dataset["state"]).toBe("cancelled");
    expect(card("P002")).toHaveTextContent("Order changed");
    expect(card("P002")).toHaveTextContent(/2Mochi Red Bean BunCancelled/);
    expect(countOf("To make")).toBe("To make1");
    await push("P001", "Got it");
    expect(fake.seeNotices).toHaveBeenLastCalledWith({ data: { branchId: klcc.id, ids: [7] } });
    expect(names()).toEqual(["P002"]);
    // First that, and then the order goes on.
    await push("P002", "Got it");
    expect(action("P002")).toHaveTextContent("Ready");
    expect(card("P002")).not.toHaveTextContent("Cancelled");
  });
});

describe("the ready list", () => {
  const rows = () => screen.queryAllByTestId("ready-row");
  const ready = (minutes: number, over: Partial<KitchenOrder>) =>
    makeTicket({ status: "ready", startedAt: ago(40), readyAt: ago(minutes), ...over });

  it("has what waits in the café, for how long, and puts it back", async () => {
    openKitchen(
      ready(2, { pickupNo: "P053", collectAt: ago(-10), lines: [item("bun", 2), item("latte")] }),
      ready(6, { mode: "dinein", tableNo: "A02", pickupNo: null, round: 1 }),
      ready(0, { mode: "delivery", orderNo: "260615-0043", pickupNo: null }),
      ready(5, { status: "done", pickupNo: "P049" }),
    );
    await open(PAGE);
    await show("Ready");
    expect(rows().map((row) => [...row.children].map(({ textContent }) => textContent))).toEqual([
      ["A02", "Dine in", "2 Little Bear Latte", "6 min", "Put back"],
      [
        "P053",
        "Pickup for 12:10",
        "2 Mochi Red Bean Bun, 1 Little Bear Latte",
        "2 min",
        "Put back",
      ],
      ["#0043", "Delivery", "2 Little Bear Latte", "<1 min", "Put back"],
    ]);
    // What is on the table's counter for longer than five minutes is getting cold.
    expect(rows().map((row) => row.querySelector("[data-slow]") !== null)).toEqual([
      true,
      false,
      false,
    ]);
    tap("Put back: P053");
    await settle();
    expect(rows()).toHaveLength(2);
    expect(fake.putBack.mock.calls[0]![0].data.station).toBeNull();
    await show("To make");
    expect(look("P053")).toBe("ready");
  });

  it("takes back a tap on Ready that nobody has been told of", async () => {
    openKitchen(started());
    await open(PAGE);
    await push("P051", "Ready");
    await show("Ready");
    tap("Put back: P051");
    await settle();
    expect(fake.undoReady).toHaveBeenCalledTimes(1);
    expect(fake.putBack).not.toHaveBeenCalled();
    expect(screen.getByText("Nothing is waiting")).toBeVisible();
  });

  it("says when it has gone meanwhile", async () => {
    openKitchen(ready(2, {}));
    await open(PAGE);
    await show("Ready");
    change((fake.kitchen[0] as KitchenOrder).id, { status: "done" });
    tap("Put back: P051");
    expect(await screen.findByText(/^This order has changed/)).toBeVisible();
    expect(rows()).toEqual([]);
  });
});

it("adds up everything there is to make, on all pages, and follows each change", async () => {
  openKitchen(
    ...queue(9),
    started({
      pickupNo: "P044",
      paidAt: ago(0),
      lines: [item("latte", 1, { sugar: "50", shot: "single" }), item("curry", 3)],
      note: "Extra hot",
    }),
  );
  await open(PAGE);
  await show("Totals");
  const totals = () => screen.getAllByTestId("total").map(({ textContent }) => textContent);
  expect(totals()).toEqual([
    "Little Bear Latte18 × Regular1 × 50% sugar, single shot · “Extra hot”19",
    "Curry Chicken Rice3 × Regular · “Extra hot”3",
  ]);
  expect(
    within(screen.getByRole("region", { name: "Bakery" })).getByText("Nothing to make"),
  ).toBeVisible();
  await show("To make");
  tap("Page 2");
  await push("P044", "Ready");
  await show("Totals");
  expect(totals()).toEqual(["Little Bear Latte18"]);
  await show("To make");
  tap("Page 2");
  await push("P044", "Undo");
  fireEvent.click(dish("P044", /Curry/));
  await show("Totals");
  expect(totals()).toEqual([
    "Little Bear Latte18 × Regular1 × 50% sugar, single shot · “Extra hot”19",
  ]);
});

describe("the sound", () => {
  it("is heard once for each ticket that comes to this display", async () => {
    openKitchen(...queue(2));
    await open(PAGE);
    expect(screen.queryByText("Tap the screen once to turn on the sound.")).toBeNull();
    tap("Got it");
    expect(screen.getByText("Tap the screen once to turn on the sound.")).toBeVisible();
    await settle();
    expect(screen.queryByText("Tap the screen once to turn on the sound.")).toBeNull();
    expect(sounds()).toEqual([]);
    await comesIn(makeTicket({ pickupNo: "P044", paidAt: Date.now() }));
    expect(sounds()).toEqual([{ tune: "order", loudness: 0.5 }]);
    await ringBell();
    await push("P001", "Start");
    expect(sounds()).toHaveLength(1);
    // For another station.
    await chooseStation("Hot food");
    await comesIn(makeTicket({ pickupNo: "P045", paidAt: Date.now() }));
    expect(sounds()).toHaveLength(1);
    await comesIn(makeTicket({ pickupNo: "P046", paidAt: Date.now(), lines: [item("curry")] }));
    expect(sounds()).toHaveLength(2);
    // What comes back was here before.
    await chooseStation("All stations");
    expect(sounds()).toHaveLength(2);
  });

  it("is as loud as this screen is set, which can be heard at once", async () => {
    openKitchen();
    await open(PAGE);
    tap("This screen");
    fireEvent.click(screen.getByRole("radio", { name: "Loud" }));
    await settle();
    expect(sounds()).toEqual([{ tune: "order", loudness: 1 }]);
    await comesIn(makeTicket());
    expect(sounds().at(-1)).toEqual({ tune: "order", loudness: 1 });
    await open(PAGE);
    tap("This screen");
    expect(screen.getByRole("radio", { name: "Loud" })).toBeChecked();
  });
});

describe("this screen", () => {
  it("keeps its text size, and says when orders change colour", async () => {
    fake.limits = { [klcc.id]: { warn: 6, late: 12 } };
    openKitchen(makeTicket());
    await open(PAGE);
    const size = () => card("P051").parentElement!.parentElement!.style.fontSize;
    expect(size()).toBe("1em");
    tap("This screen");
    expect(screen.getByText(/^Yellow from 6 min, red from 12 min\./)).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Large" }));
    expect(size()).toBe("1.15em");
    await open(PAGE);
    expect(size()).toBe("1.15em");
  });

  it("explains crossing off once", async () => {
    openKitchen(makeTicket());
    await open(PAGE);
    expect(screen.getByText(/^Tap an item to cross it off/)).toBeVisible();
    tap("Got it");
    await open(PAGE);
    expect(screen.queryByText(/^Tap an item to cross it off/)).toBeNull();
  });
});

describe("the way in and out", () => {
  it("leads every address back to the display, until somebody enters their PIN", async () => {
    openKitchen(makeTicket());
    await open(PAGE);
    for (const address of ["/staff", "/staff/orders", "/menu", "/", "/staff/login"]) {
      const page = await open(address, { skip: false }).catch(() => null);
      await vi.waitFor(() => expect(names()).toEqual(["P051"]));
      if (page) expect(page.url()).toBe(PAGE);
    }
    const page = await open(PAGE);
    page.back();
    await settle();
    expect(page.url()).toBe(PAGE);
    tap("This screen");
    tap("Exit with PIN");
    await typePin("111111");
    expect(screen.getByRole("alert")).toHaveTextContent("Wrong PIN. 4 tries left.");
    expect(page.url()).toBe(PAGE);
    await typePin(PIN);
    await vi.waitFor(() => expect(page.url()).toBe("/staff"));
    expect(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
    expect((await open("/staff/orders")).url()).toBe("/staff/orders");
  });

  it.each([
    ["the same person", cook, MEMBER, false],
    ["somebody else", { ...staffAt([klcc, "manager"]), name: "Hana" }, OTHER_MEMBER, true],
  ] as const)(
    "on a shared tablet is known to the server, and the PIN of %s opens it",
    async (_, me, userId, manages) => {
      openKitchen(makeTicket());
      isAtTablet(cook, { kind: "kitchen" });
      hasPin(PIN, me, userId);
      await open(PAGE);
      await vi.waitFor(() => expect(names()).toEqual(["P051"]));
      expect(fake.enterKitchen).toHaveBeenCalledTimes(1);
      const page = await open("/staff/orders");
      expect(page.url()).toBe(PAGE);
      await vi.waitFor(() => expect(names()).toEqual(["P051"]));
      tap("This screen");
      tap("Exit with PIN");
      await typePin("111111");
      expect(screen.getByRole("alert")).toHaveTextContent("Wrong PIN. 4 tries left.");
      await typePin(PIN);
      await vi.waitFor(() => expect(page.url()).toBe("/staff"));
      expect(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
      expect(screen.queryByRole("link", { name: "Team" }) !== null).toBe(manages);
      expect(page.kept()).not.toContain("P051");
      // The display does not begin again by itself, but somebody can open it.
      expect(fake.enterKitchen).toHaveBeenCalledTimes(1);
      fireEvent.click(screen.getByRole("link", { name: "Kitchen" }));
      await vi.waitFor(() => expect(names()).toEqual(["P051"]));
      expect(fake.enterKitchen).toHaveBeenCalledTimes(2);
    },
  );

  it("on a shared tablet is the same in all its windows", async () => {
    openKitchen(makeTicket());
    isAtTablet(cook, { kind: "kitchen" });
    const page = await open("/staff/orders");
    const elsewhere = async (over: Partial<DeskSession>) => {
      const device = fake.device as SharedDevice;
      fake.device = { ...device, desk: { ...device.desk!, ...over } };
      await ringBell();
    };
    await elsewhere({ kitchen: true });
    await vi.waitFor(() => expect(page.url()).toBe(PAGE));
    await vi.waitFor(() => expect(names()).toEqual(["P051"]));
    // Then a PIN ended it there.
    window.localStorage.removeItem("mochi-kitchen");
    await elsewhere({ id: crypto.randomUUID(), kitchen: false });
    await vi.waitFor(() => expect(page.url()).toBe("/staff"));
    expect(screen.getByRole("heading", { name: "Overview" })).toBeVisible();
    expect(fake.enterKitchen).not.toHaveBeenCalled();
  });

  it("on a shared tablet does not close by itself", async () => {
    holdTheClock();
    openKitchen(makeTicket());
    isAtTablet(cook, { kind: "kitchen", lockMinutes: 2 }, MEMBER, true);
    const page = await open(PAGE);
    await pass(10 * 60_000);
    expect(page.url()).toBe(PAGE);
    expect(names()).toEqual(["P051"]);
    expect(fake.lockings).toEqual([]);
  });

  it("is only for those who work in the kitchen there", async () => {
    worksAs(staffAt([klcc, "kitchen"], [ttdi, "manager"]));
    openKitchen(makeTicket());
    fake.kitchen = [];
    await open(PAGE);
    expect(screen.getByText("No orders to make")).toBeVisible();
    expect(screen.getByText("New orders will show here with a sound.")).toBeVisible();
    window.localStorage.removeItem("mochi-kitchen");
    worksAs({ ...cook, places: [] });
    await open(PAGE);
    expect(cards()).toEqual([]);
    expect(window.localStorage.getItem("mochi-kitchen")).toBeNull();
  });

  it("asks an admin which kitchen it is", async () => {
    worksAs(ADMIN);
    openKitchen(makeTicket());
    await open(PAGE);
    expect(screen.getByText("Which kitchen is this screen for?")).toBeVisible();
    tap("TTDI");
    await settle();
    expect(screen.getByRole("main")).toHaveTextContent("Kitchen, TTDI");
    expect(names()).toEqual(["P051"]);
  });
});
