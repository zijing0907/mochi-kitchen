import { act, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, vi } from "vitest";

import type { KitchenOrder } from "@/lib/kitchen";

import { fake, klcc, ringBell, settle, staffAt, ttdi, worksAs } from "./app";
import { makeTicket } from "./kitchen-data";
import { joins } from "./kitchen-desk";
import { withSpeaker } from "./speaker";
import { ago, startOver } from "./staff-data";

// What the tests of the kitchen's display have in common.

export const PAGE = "/staff/kitchen";
export const PIN = "580316";
export const cook = staffAt([klcc, "kitchen"]);

// ----- A browser that lays things out -----
/** Every row of a ticket is this high, and one slot has room for four of them. */
const ROW = 60;
const REST = 160;
const slot = { height: REST + 4 * ROW };
let watching: Set<() => void>;
class Watcher {
  constructor(private readonly look: () => void) {}
  observe = () => void watching.add(this.look);
  unobserve() {}
  disconnect = () => void watching.delete(this.look);
}
/** The screen or its text became larger or smaller. */
export const slotBecomes = async (rows: number) => {
  slot.height = REST + rows * ROW;
  // First which tickets are long now, and then what can be seen of each.
  for (let turn = 0; turn < 2; turn++) act(() => watching.forEach((look) => look()));
  await settle();
};
const rowsIn = (element: Element) => element.querySelectorAll("[data-row]").length;
function layOut(): void {
  const measure = (on: object, what: string, of: (element: HTMLElement) => number) =>
    vi.spyOn(on as HTMLElement, what as "offsetHeight", "get").mockImplementation(function (
      this: HTMLElement,
    ) {
      return of(this);
    });
  const isList = (element: HTMLElement) =>
    element.classList.contains("overflow-y-auto") && element.closest("article") !== null;
  measure(HTMLElement.prototype, "offsetHeight", (element) => {
    if (element.dataset["ticket"]) return REST + rowsIn(element) * ROW;
    if (element.dataset["row"] !== undefined) return ROW;
    return element.getAttribute("aria-hidden") ? slot.height : 0;
  });
  measure(
    HTMLElement.prototype,
    "offsetTop",
    (element) => [...(element.parentElement?.children ?? [])].indexOf(element) * ROW,
  );
  measure(Element.prototype, "scrollHeight", (element) => rowsIn(element) * ROW);
  measure(Element.prototype, "clientHeight", (element) => {
    if (!isList(element)) return 0;
    const slots = element.closest("article")!.dataset["long"] ? 2 : 1;
    return slots * slot.height - REST;
  });
  const move = (element: Element, to: number) => {
    element.scrollTop = Math.min(to, element.scrollHeight - element.clientHeight);
    fireEvent.scroll(element);
  };
  Element.prototype.scrollTo = function (this: Element, to?: unknown) {
    move(this, (to as ScrollToOptions).top ?? 0);
  };
  Element.prototype.scrollBy = function (this: Element, by?: unknown) {
    move(this, this.scrollTop + ((by as ScrollToOptions).top ?? 0));
  };
}

/** Somebody who works in KLCC's kitchen has the display before them. */
export function withDisplay(): void {
  withSpeaker();
  beforeEach(() => {
    startOver();
    watching = new Set();
    slot.height = REST + 4 * ROW;
    vi.stubGlobal("ResizeObserver", Watcher);
    layOut();
    fake.branches = [klcc, ttdi];
    fake.leaveKitchen.mockImplementation(async ({ data }: { data: { pin: string } }) =>
      data.pin === PIN ? { result: "open" } : { result: "wrong", left: 4 },
    );
    worksAs(cook);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });
}

export const cards = () => screen.queryAllByTestId("ticket");
const nameOf = (card: HTMLElement) => card.getAttribute("aria-label");
export const names = () => cards().map(nameOf);
export const card = (name: string) => {
  const found = cards().find((one) => nameOf(one) === name);
  if (!found) throw new Error(`There is no ticket ${name}, only ${names().join(", ")}`);
  return found;
};
/** The large button of a ticket; every ticket has one. */
export const action = (name: string) => card(name).querySelector<HTMLButtonElement>("[data-look]")!;
export const look = (name: string) => action(name).dataset["look"];
export const dish = (name: string, which: RegExp) =>
  within(card(name)).getByRole("button", { name: which });
export const push = async (name: string, says: string) => {
  expect(action(name)).toHaveTextContent(says);
  fireEvent.click(action(name));
  await settle();
};
/** With a finger, which can hit something that has only just come there. */
export const touch = async (element: HTMLElement) => {
  fireEvent.click(element, { detail: 1 });
  await settle();
};
export const headOf = (name: string) =>
  [...card(name).querySelector("header")!.children].map(({ textContent }) => textContent);
const tab = (name: string) =>
  within(screen.getByRole("navigation", { name: "Kitchen display" })).getByRole("button", {
    name: new RegExp(`^${name}`),
  });
export const countOf = (name: string) => tab(name).textContent;
export const show = async (name: string) => {
  fireEvent.click(tab(name));
  await settle();
};
export const chooseStation = async (name: string) => {
  fireEvent.keyDown(screen.getByRole("button", { name: /^Station/ }), { key: "Enter" });
  fireEvent.click(await screen.findByRole("menuitemradio", { name }));
  await settle();
};
/** The server cannot be reached any more, or again. */
export const connectionIs = async (there: boolean) => {
  vi.setSystemTime(Date.now() + 1_000);
  if (there) fake.trouble.clear();
  else fake.trouble.set("kitchen", "fails");
  await ringBell();
};
export const deviceIsOnline = async (online: boolean) => {
  vi.spyOn(navigator, "onLine", "get").mockReturnValue(online);
  act(() => void window.dispatchEvent(new Event(online ? "online" : "offline")));
  await settle();
};
export const started = (over: Partial<KitchenOrder> = {}) =>
  makeTicket({ paidAt: ago(3), startedAt: ago(2), ...over });
export const comesIn = async (...orders: KitchenOrder[]) => {
  joins(...orders);
  await ringBell();
};
/** So many pickups, P001 the oldest. */
export const queue = (count: number) =>
  Array.from({ length: count }, (_, at) =>
    makeTicket({ pickupNo: `P${String(at + 1).padStart(3, "0")}`, paidAt: ago(count - at) }),
  );
