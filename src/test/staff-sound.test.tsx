import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";

import type { OrderDetails } from "@/lib/staff";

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
import { sounds, withSpeaker } from "./speaker";
import { ago, makeDelivery, makeOrder, makeRound, makeTable, startOver } from "./staff-data";

withSpeaker();
const heard = () => sounds().length;
const button = (name: string) => screen.queryByRole("button", { name });
const comesIn = async (...orders: OrderDetails[]) => {
  fake.staffOrders = [...fake.staffOrders, ...orders];
  await ringBell();
};
const chooseBranch = async (name: string) => {
  fireEvent.keyDown(screen.getByTestId("staff-branch"), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name: new RegExp(`^${name}`) }));
  await settle();
};
/** Whoever works on the page has tapped it before long. */
const openAndTap = async (path = "/staff") => {
  await open(path);
  fireEvent.click(document.body);
  await settle();
};

const table = makeTable("A01");
beforeEach(() => {
  startOver();
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
});

it("offers no sound where the browser has none", async () => {
  Reflect.deleteProperty(window, "AudioContext");
  await open("/staff");
  expect(screen.queryByRole("button", { name: /sound/i })).toBeNull();
});

it("asks for a tap first, because a browser keeps a page quiet until then", async () => {
  await open("/staff");
  expect(button("Tap for sound")).toHaveAttribute("aria-pressed", "false");
  await comesIn(makeRound(table));
  expect(heard()).toBe(0);
  fireEvent.click(document.body);
  await settle();
  expect(button("Sound on")).toHaveAttribute("aria-pressed", "true");
  await comesIn(makeRound(table));
  expect(heard()).toBe(1);
});

it("sounds once for what comes in, however much that is and however often it is loaded", async () => {
  fake.staffOrders = [makeRound(table), makeOrder()];
  await openAndTap();
  await ringBell();
  expect(heard()).toBe(0);
  await comesIn(makeRound(table, { round: 2 }), makeDelivery());
  expect(heard()).toBe(1);
  await ringBell();
  expect(heard()).toBe(1);
  await comesIn(makeOrder());
  expect(heard()).toBe(2);
});

it("sounds on every staff page, but not for what somebody has started on", async () => {
  await openAndTap("/staff/orders");
  await comesIn(makeRound(table, { startedAt: Date.now() }));
  expect(heard()).toBe(0);
  await comesIn(makeRound(table));
  expect(heard()).toBe(1);
});

it("sounds for a booked order when it is time to start on it, and not before", async () => {
  holdTheClock();
  await openAndTap("/staff/orders");
  // The branch takes 15 minutes, so there is something to do for it in two.
  await comesIn(makeOrder({ when: "scheduled", collectAt: ago(-17) }));
  expect(button("New orders")).toBeVisible();
  expect(heard()).toBe(0);
  await pass(60_000);
  expect(heard()).toBe(0);
  await pass(90_000);
  expect(button("1 new order")).toBeVisible();
  expect(heard()).toBe(1);
  await pass(60_000);
  await ringBell();
  expect(heard()).toBe(1);
});

it("stays quiet about a booked order that was due before the page was opened", async () => {
  holdTheClock();
  fake.staffOrders = [
    makeOrder({ when: "scheduled", collectAt: ago(-5) }),
    makeOrder({ when: "scheduled", collectAt: ago(-17) }),
  ];
  await openAndTap();
  await pass(60_000);
  expect(heard()).toBe(0);
  await pass(90_000);
  expect(heard()).toBe(1);
});

it("stays quiet about what was there before the page or the branch was opened", async () => {
  holdTheClock();
  fake.staffOrders = [makeRound(table), makeOrder({ branchId: ttdi.id })];
  await openAndTap();
  await pass(1_000);
  await chooseBranch("TTDI");
  // This one comes in at the other branch while nobody looks at it here.
  await comesIn(makeRound(table));
  await pass(1_000);
  await chooseBranch("KLCC");
  expect(heard()).toBe(0);
  await comesIn(makeRound(table));
  expect(heard()).toBe(1);
  await openAndTap();
  expect(heard()).toBe(1);
});

it("can be turned off on this device, and does not make up for it later", async () => {
  await openAndTap();
  tap("Sound on");
  await settle();
  expect(button("Sound off")).toHaveAttribute("aria-pressed", "false");
  await openAndTap();
  expect(button("Sound off")).toBeVisible();
  await comesIn(makeRound(table));
  expect(heard()).toBe(0);
  // Turning it on lets them hear it once.
  tap("Sound off");
  await settle();
  expect(button("Sound on")).toBeVisible();
  expect(heard()).toBe(1);
  await ringBell();
  expect(heard()).toBe(1);
});

it("leaves it to one page when the device has several open", async () => {
  await openAndTap();
  const order = makeRound(table);
  window.localStorage.setItem("mochi-staff-heard", order.id);
  await comesIn(order);
  expect(heard()).toBe(0);
});

describe("what the kitchen has finished", () => {
  const part = (station: "drinks" | "hot", settled = true) => ({
    station,
    press: `${station} ${settled}`,
    at: ago(0),
    settled,
  });
  const becomes = async (order: OrderDetails, over: Partial<OrderDetails>) => {
    fake.staffOrders = (fake.staffOrders as OrderDetails[]).map((one) =>
      one.id === order.id ? { ...one, ...over } : one,
    );
    await ringBell();
  };
  const messages = () =>
    [...document.querySelectorAll("[data-sonner-toast] [data-title]")].map(
      (one) => one.textContent,
    );

  it("is told to the desk once, with a sound of its own", async () => {
    const [round, pickup] = [
      makeRound(table, { startedAt: ago(4) }),
      makeOrder({ startedAt: ago(4), status: "preparing" }),
    ];
    fake.staffOrders = [round, pickup];
    await openAndTap("/staff/orders");
    // It can still be taken back, so nobody is told.
    await becomes(round, { left: ["hot"], stations: [part("drinks", false)] });
    await becomes(pickup, { left: ["hot"], stations: [part("drinks")] });
    expect(messages()).toEqual([]);
    expect(sounds()).toEqual([]);
    await becomes(round, { stations: [part("drinks")] });
    expect(messages()).toEqual(["Table A01 drinks ready"]);
    expect(sounds()).toMatchObject([{ tune: "ready" }]);
    await ringBell();
    expect(sounds()).toHaveLength(1);
    await becomes(pickup, { status: "ready", readyAt: ago(0), left: [] });
    expect(messages()).toContain("Pickup P001 ready");
    expect(sounds()).toHaveLength(2);
    fireEvent.click(screen.getAllByRole("button", { name: "View order" })[0]!);
    await settle();
    expect(screen.getByRole("dialog", { name: "Order details" })).toHaveTextContent("P001");
  });

  it("is no news when the page is opened, and none for the kitchen itself", async () => {
    const round = makeRound(table, {
      startedAt: ago(4),
      left: ["hot"],
      stations: [part("drinks")],
    });
    fake.staffOrders = [round];
    await openAndTap();
    await ringBell();
    expect(messages()).toEqual([]);
    worksAs(staffAt([klcc, "kitchen"]));
    await openAndTap();
    await becomes(round, { left: [], stations: [part("drinks"), part("hot")] });
    expect(messages()).toEqual([]);
    expect(sounds()).toEqual([]);
  });

  it("is told without a sound where that is turned off", async () => {
    const round = makeRound(table, { startedAt: ago(4) });
    fake.staffOrders = [round];
    await openAndTap();
    tap("Sound on");
    await becomes(round, { left: ["hot"], stations: [part("drinks")] });
    expect(messages()).toEqual(["Table A01 drinks ready"]);
    expect(sounds()).toEqual([]);
  });
});

it("sounds for what came in while there was no connection", async () => {
  await openAndTap();
  fake.trouble.set("openOrders", "fails");
  await comesIn(makeRound(table));
  expect(heard()).toBe(0);
  fake.trouble.clear();
  await ringBell();
  expect(heard()).toBe(1);
});
