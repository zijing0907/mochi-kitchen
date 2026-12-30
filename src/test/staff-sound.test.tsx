import { fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";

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
import { ago, makeDelivery, makeOrder, makeRound, makeTable, startOver } from "./staff-data";

/** This browser has no loudspeaker, so here is one that counts. */
class Speaker {
  static all: Speaker[] = [];
  static notes = 0;
  state = "suspended";
  currentTime = 0;
  destination = {};
  constructor() {
    Speaker.all.push(this);
  }
  async resume() {
    this.state = "running";
  }
  createOscillator() {
    const start = () => void Speaker.notes++;
    return { type: "", frequency: { value: 0 }, connect: (to: object) => to, start, stop() {} };
  }
  createGain() {
    const gain = { setValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain, connect: (to: object) => to };
  }
}
/** One sound is two notes. */
const heard = () => Speaker.notes / 2;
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
  Object.assign(window, { AudioContext: Speaker });
  Speaker.notes = 0;
  for (const speaker of Speaker.all) speaker.state = "suspended";
  fake.branches = [klcc, ttdi];
  worksAs(staffAt([klcc, "cashier"], [ttdi, "cashier"]));
});
afterEach(() => {
  Reflect.deleteProperty(window, "AudioContext");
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

it("sounds for what came in while there was no connection", async () => {
  await openAndTap();
  fake.trouble.set("openOrders", "fails");
  await comesIn(makeRound(table));
  expect(heard()).toBe(0);
  fake.trouble.clear();
  await ringBell();
  expect(heard()).toBe(1);
});
