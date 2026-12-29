import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { open, rememberAddress, rememberBranch, sitAt, tap } from "./app";

describe("the checkout sheet", () => {
  const checkOut = () => fireEvent.click(screen.getByTestId("checkout-button"));

  it.each([
    ["pickup", "/menu?mode=pickup", rememberBranch],
    ["delivery", "/menu?mode=delivery", rememberAddress],
    ["dine-in", "/menu", () => sitAt("A01", 60)],
  ])("stays closed after its cart is emptied and a dish is added (%s)", async (_, url, prepare) => {
    prepare();
    await open(url);
    tap("Add Honey Milk Toast");
    tap("Add Honey Milk Toast");
    checkOut();
    const sheet = await screen.findByRole("dialog");

    // Taking one of two away leaves something to check out.
    fireEvent.click(within(sheet).getByRole("button", { name: "Remove Honey Milk Toast" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    fireEvent.click(within(sheet).getByRole("button", { name: "Remove Honey Milk Toast" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    tap("Add Sea Salt Butter Roll");
    tap("Add Sea Salt Butter Roll");
    tap("Add Sea Salt Butter Roll");
    expect(screen.queryByRole("dialog")).toBeNull();

    // It opens again when the customer asks for it.
    checkOut();
    expect(await screen.findByRole("dialog")).toHaveTextContent("Sea Salt Butter Roll");
  });
});

/**
 * Nothing is laid out in a test, so the menu is given the measurements it has on a 375 × 812 phone.
 * It scrolls 1,098 pixels, too few for the last two headings to reach the top.
 */
async function openOnAPhone() {
  rememberBranch();
  await open("/menu?mode=pickup");
  const END = 1098;
  const list = document.getElementById("app-scroll") as HTMLElement;
  let scrolled = 0;
  let target = 0;
  const moveTo = (top: number) => {
    scrolled = top;
    fireEvent.scroll(list);
  };
  Object.defineProperties(list, {
    clientHeight: { configurable: true, value: 748 },
    scrollHeight: { configurable: true, value: 748 + END },
    scrollTop: { configurable: true, get: () => scrolled },
  });
  list.scrollTo = ((to: ScrollToOptions) => {
    target = Math.min(to.top ?? 0, END);
  }) as typeof list.scrollTo;
  const tops = { Bakery: 280, Coffee: 626, Tea: 867, Cakes: 1108, Rice: 1349, Snacks: 1614 };
  for (const [name, top] of Object.entries(tops)) {
    const section = screen.getByRole("heading", { name }).parentElement as HTMLElement;
    section.getBoundingClientRect = () => ({ top: top - scrolled }) as DOMRect;
  }
  const bar = screen.getByRole("complementary");
  return {
    /** Taps a category. The list glides there afterwards, passing everything on the way. */
    pick(name: string, { stopped = false } = {}) {
      fireEvent.click(within(bar).getByRole("button", { name }));
      const from = scrolled;
      for (let step = 1; step <= (stopped ? 5 : 10); step++)
        moveTo(from + ((target - from) * step) / 10);
    },
    /** The customer moves the list there: with a finger, or a mouse wheel or the keyboard. */
    scroll(top: number, how: "touchMove" | "wheel" | "keyDown" = "touchMove") {
      fireEvent[how](list);
      moveTo(top);
    },
    highlighted: () => [...bar.querySelectorAll("[aria-current=true]")].map((el) => el.textContent),
  };
}

describe("the highlighted category", () => {
  const all = ["Bakery", "Coffee", "Tea", "Cakes", "Rice", "Snacks"];

  it("is the tapped one, also when the list ends before it can reach the top", async () => {
    const menu = await openOnAPhone();
    for (const name of [...all, ...[...all].reverse()]) {
      menu.pick(name);
      expect(menu.highlighted()).toEqual([name]);
    }
  });

  it.each(["touchMove", "wheel", "keyDown"] as const)(
    "stays through a small nudge, then follows the customer away (%s)",
    async (how) => {
      const menu = await openOnAPhone();
      menu.pick("Rice");
      menu.scroll(1080, how);
      // An iPhone lets the list be pulled past its end for a moment.
      menu.scroll(1140, how);
      menu.scroll(1098, how);
      expect(menu.highlighted()).toEqual(["Rice"]);

      menu.scroll(900, how);
      expect(menu.highlighted()).toEqual(["Tea"]);
      menu.scroll(0, how);
      expect(menu.highlighted()).toEqual(["Bakery"]);
    },
  );

  it("follows a customer who stops the list on its way", async () => {
    const menu = await openOnAPhone();
    menu.pick("Snacks", { stopped: true });
    menu.scroll(580);
    expect(menu.highlighted()).toEqual(["Coffee"]);
  });

  it("gives every category its turn while scrolling by hand", async () => {
    const menu = await openOnAPhone();
    const turns = (tops: number[]) => {
      const seen: (string | null)[] = [];
      for (const top of tops) {
        menu.scroll(top);
        const [now = null] = menu.highlighted();
        if (seen.at(-1) !== now) seen.push(now);
      }
      return seen;
    };
    const down = Array.from({ length: 110 }, (_, i) => i * 10).concat(1098);
    expect(turns(down)).toEqual(all);
    expect(turns([...down].reverse())).toEqual([...all].reverse());
  });
});
