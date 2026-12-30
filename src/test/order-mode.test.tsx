import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import {
  detailOf,
  fake,
  goTo,
  home,
  klcc,
  makeAccount,
  MEMBER,
  open,
  rememberAddress,
  rememberBranch,
  sessionBecomes,
  signedInAs,
  sitAt,
  tap,
  ttdi,
} from "./app";
import { makeOrder } from "./order-fixture";

/** Closing the browser tab forgets the visit; what the device remembers stays. */
const newVisit = () => window.sessionStorage.clear();

const QUESTION = "How would you like to order?";
const question = () => screen.queryByRole("dialog", { name: QUESTION });
const askedNow = () => screen.findByRole("dialog", { name: QUESTION });
const selectedType = () =>
  screen
    .queryAllByRole("tab", { hidden: true })
    .filter((el) => el.getAttribute("aria-selected") === "true")
    .map((el) => el.textContent);

/** Gives the phone a camera that sees one QR code. */
function pointCameraAt(text: string) {
  fake.qrText = text;
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: { getUserMedia: async () => ({ getTracks: () => [{ stop: () => {} }] }) },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
  vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(4);
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(480);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: () => {},
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  } as never);
}

/** The table's time runs out, noticed when the customer looks at the phone again. */
function timePasses(minutes: number) {
  const later = Date.now() + minutes * 60_000;
  vi.spyOn(Date, "now").mockReturnValue(later);
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
}

describe("tapping Menu before anything was picked", () => {
  it("asks how to order, on the page the customer is on", async () => {
    const app = await open("/");
    goTo("Menu");

    const sheet = await askedNow();
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(within(sheet).getByTestId("mode-pickup")).toHaveTextContent(
      "Pickup自取Collect your order at the store.",
    );
    expect(within(sheet).getByTestId("mode-delivery")).toHaveTextContent(
      "Delivery外送Get your favourites delivered.",
    );
    expect(within(sheet).getByTestId("mode-scan")).toHaveTextContent(
      "Scan to Order扫码堂食Scan your table QR code to dine in.",
    );
    expect(app.url()).toBe("/");
  });

  it("asks in Chinese too", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    await open("/");
    goTo("菜单");

    const sheet = await screen.findByRole("dialog", { name: "请选择点单方式" });
    expect(within(sheet).getByTestId("mode-pickup")).toHaveTextContent("自取Pickup");
    expect(within(sheet).getByTestId("mode-delivery")).toHaveTextContent("外送Delivery");
    expect(within(sheet).getByTestId("mode-scan")).toHaveTextContent("扫码堂食Scan to Order");
  });

  it("does not guess from a branch or address kept from an earlier visit", async () => {
    rememberBranch();
    rememberAddress();
    const app = await open("/orders");
    goTo("Menu");

    expect(await askedNow()).toBeInTheDocument();
    expect(app.url()).toBe("/orders");
  });

  it.each(["/", "/orders", "/me"])("stays on %s when the question is closed", async (page) => {
    const app = await open(page);
    goTo("Menu");
    await askedNow();
    tap("Close");
    await waitFor(() => expect(question()).toBeNull());
    expect(app.url()).toBe(page);

    goTo("Menu");
    fireEvent.keyDown(await askedNow(), { key: "Escape" });
    await waitFor(() => expect(question()).toBeNull());
    expect(app.url()).toBe(page);
    expect(window.sessionStorage.getItem("mochi-mode")).toBeNull();
  });

  it("puts the question away when the customer goes back a page", async () => {
    const app = await open("/");
    goTo("Orders");
    await waitFor(() => expect(app.url()).toBe("/orders"));
    goTo("Menu");
    await askedNow();
    act(() => app.back());
    await waitFor(() => expect(app.url()).toBe("/"));
    await waitFor(() => expect(question()).toBeNull());
  });
});

describe("picking Pickup", () => {
  it("goes to the store list first, then to that store's menu", async () => {
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-pickup"));
    await waitFor(() => expect(app.url()).toBe("/stores"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: "Order here: Mochi's KLCC" }));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
    expect(await screen.findByTestId("branch-name")).toHaveTextContent("Mochi's KLCC");
    expect(selectedType()).toEqual(["Pick up"]);
  });

  it("goes straight to the menu when the store is already known", async () => {
    rememberBranch();
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-pickup"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
  });

  it("goes to the store list when the remembered store has closed down", async () => {
    rememberBranch();
    fake.branches = [{ ...klcc, active: false }];
    window.sessionStorage.setItem("mochi-mode", "pickup");
    const app = await open("/");
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/stores"));
  });
});

describe("picking Delivery", () => {
  it("goes to the address page first, then to the menu", async () => {
    window.localStorage.setItem("mochi-addresses", JSON.stringify([home]));
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/delivery-address"));
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(await screen.findByRole("button", { name: /^Deliver here/ }));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(await screen.findByTestId("delivery-address")).toHaveTextContent("Bear Tower");
    expect(selectedType()).toEqual(["Delivery"]);
  });

  it("goes straight to the menu when the address is already known", async () => {
    rememberAddress();
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
  });

  it("goes to the address page when the saved address cannot be read", async () => {
    window.localStorage.setItem("mochi-delivery", '{"line":"?"}');
    window.sessionStorage.setItem("mochi-mode", "delivery");
    const app = await open("/");
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/delivery-address"));
  });

  it("lets a customer who stops at the address page change their mind", async () => {
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/delivery-address"));

    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-pickup"));
    await waitFor(() => expect(app.url()).toBe("/stores"));
  });
});

describe("picking Scan to Order", () => {
  it("shows the scanner in place of the question, never on top of it", async () => {
    const app = await open("/orders");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-scan"));

    expect(
      await screen.findByRole("dialog", { name: "Scan your table's QR code" }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("dialog", { hidden: true })).toHaveLength(1);
    tap("Close");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(app.url()).toBe("/orders");
  });

  it("opens the table's menu once its code is scanned", async () => {
    pointCameraAt("https://mochi.example/menu?table=A01");
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-scan"));

    await waitFor(() => expect(app.url()).toBe("/menu"));
    expect(await screen.findByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("remembering the pick for the visit", () => {
  it("comes back to the same type from every other tab", async () => {
    rememberBranch();
    rememberAddress();
    const app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));

    for (const [tab, page] of [
      ["Orders", "/orders"],
      ["Me", "/me"],
      ["Home", "/"],
    ] as const) {
      goTo(tab);
      await waitFor(() => expect(app.url()).toBe(page));
      goTo("Menu");
      await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
      await waitFor(() => expect(selectedType()).toEqual(["Delivery"]));
      expect(question()).toBeNull();
    }
  });

  it("keeps it over a refresh, and asks again on a new visit", async () => {
    rememberAddress();
    let app = await open("/");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));

    app = await open("/orders");
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(question()).toBeNull();

    newVisit();
    app = await open("/orders");
    goTo("Menu");
    expect(await askedNow()).toBeInTheDocument();
    expect(app.url()).toBe("/orders");
  });

  it("follows the home page and the switch on the menu", async () => {
    rememberBranch();
    rememberAddress();
    const app = await open("/");
    tap(/^Order Now/);
    fireEvent.click(await screen.findByRole("button", { name: /^Delivery/ }));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));

    fireEvent.click(await screen.findByRole("tab", { name: "Pick up" }));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
    goTo("Home");
    await waitFor(() => expect(app.url()).toBe("/"));
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
  });

  it("remembers a pick from the home page even before a store is chosen", async () => {
    const app = await open("/");
    tap(/^Order Now/);
    fireEvent.click(await screen.findByRole("button", { name: /^Pick up/ }));
    await waitFor(() => expect(app.url()).toBe("/stores"));
    goTo("Me");
    await waitFor(() => expect(app.url()).toBe("/me"));
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/stores"));
    expect(question()).toBeNull();
  });

  it.each(["express", "dinein", "null", ""])("asks when the saved type is %j", async (saved) => {
    window.sessionStorage.setItem("mochi-mode", saved);
    rememberBranch();
    await open("/");
    goTo("Menu");
    expect(await askedNow()).toBeInTheDocument();
  });

  it("keeps Delivery when a customer signs in from the checkout", async () => {
    rememberAddress();
    const app = await open("/menu?mode=delivery");
    tap("Add Honey Milk Toast");
    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    fireEvent.click(await screen.findByRole("link", { name: "Sign in to use your coupons" }));
    await waitFor(() => expect(app.url()).toContain("/auth"));

    await sessionBecomes(MEMBER);
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(question()).toBeNull();
    expect(selectedType()).toEqual(["Delivery"]);
    expect(screen.getByTestId("delivery-address")).toHaveTextContent("Bear Tower");
    expect(screen.getByTestId("cart-total")).toHaveTextContent("36.00");
  });
});

describe("links to the menu", () => {
  it.each([
    ["pickup", "Pick up"],
    ["delivery", "Delivery"],
  ])("follows ?mode=%s without asking, and remembers it", async (mode, label) => {
    rememberBranch();
    rememberAddress();
    const app = await open(`/menu?mode=${mode}`);
    expect(question()).toBeNull();
    expect(selectedType()).toEqual([label]);

    goTo("Orders");
    await waitFor(() => expect(app.url()).toBe("/orders"));
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe(`/menu?mode=${mode}`));
  });

  it("joins the table of a scanned link without asking", async () => {
    const app = await open("/menu?table=A01");
    expect(await screen.findByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    expect(app.url()).toBe("/menu");
    expect(question()).toBeNull();
  });

  it("asks, instead of turning to pick-up, when the table is not available", async () => {
    await open("/menu?table=Z99");
    expect(await askedNow()).toBeInTheDocument();
    expect(selectedType()).toEqual([]);
  });

  it.each(["/menu", "/menu?mode=express"])("asks once on %s, with no type assumed", async (url) => {
    rememberBranch();
    const app = await open(url);
    await askedNow();
    tap("Close");
    await waitFor(() => expect(question()).toBeNull());
    expect(app.url()).toBe(url);
    expect(selectedType()).toEqual([]);
    expect(screen.getByTestId("choose-mode")).toHaveTextContent("Choose order type");

    // Looking around is fine; ordering needs an answer.
    tap("Add Honey Milk Toast");
    expect(question()).toBeNull();
    fireEvent.click(screen.getByTestId("checkout-button"));
    await askedNow();
    fireEvent.click(screen.getByTestId("mode-pickup"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("asks when a dish on the home page is tapped", async () => {
    await open("/");
    const pick = [...document.querySelectorAll('a[href="/menu"]')].find(
      (link) => !link.closest("[data-testid=tab-bar]"),
    );
    fireEvent.click(pick as HTMLElement);
    expect(await askedNow()).toBeInTheDocument();
    expect(screen.queryByTestId("branch-name")).toBeNull();
  });

  it("asks when a coupon's Use now is tapped, or goes on with the type picked before", async () => {
    rememberAddress();
    signedInAs(
      MEMBER,
      makeAccount({ coupons: [{ id: "c1", amountOff: 5, minSpend: 20, usedAt: null }] }),
    );
    await open("/coupons");
    fireEvent.click(await screen.findByRole("link", { name: "Use now" }));
    expect(await askedNow()).toBeInTheDocument();

    window.sessionStorage.setItem("mochi-mode", "delivery");
    const app = await open("/coupons");
    fireEvent.click(await screen.findByRole("link", { name: "Use now" }));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(question()).toBeNull();
  });

  it("waits for the launch screen to go before asking", async () => {
    await open("/menu", { skip: false });
    expect(question()).toBeNull();
    tap(/^Skip/);
    expect(await askedNow()).toBeInTheDocument();
  });
});

describe("dining in", () => {
  it("goes straight back to the table's menu, whatever was picked before", async () => {
    sitAt("A01", 60);
    window.sessionStorage.setItem("mochi-mode", "delivery");
    const app = await open("/me");
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/menu"));
    expect(await screen.findByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    expect(question()).toBeNull();

    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Pay at counter");
  });

  it("keeps the table over a refresh and a sign-in", async () => {
    await open("/menu?table=A01");
    await screen.findByTestId("dinein-chip");

    const app = await open("/menu");
    expect(screen.getByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    await sessionBecomes(MEMBER);
    expect(screen.getByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    expect(app.url()).toBe("/menu");
    expect(question()).toBeNull();
  });

  it("keeps two tables with the same number at different branches apart", async () => {
    const accessExpiresAt = Date.now() + 3_600_000;
    fake.guest = {
      orders: [makeOrder({ id: "klcc", sessionId: "s1", total: 30, subtotal: 30 })],
      bills: [{ id: "s1", table: "A01", paid: false, accessExpiresAt, couponUsed: false }],
    };
    sitAt("A01", 60);
    await open("/bill");
    expect(await screen.findByTestId("bill-total")).toHaveTextContent("30.00");

    await open("/menu?table=TTDI-A01");
    tap("Switch to Table TTDI-A01");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(await screen.findByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
    fake.placeRound.mockResolvedValue({ ok: false, error: "failed" });
    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    tap("Place order");
    await waitFor(() => expect(fake.placeRound).toHaveBeenCalledOnce());
    expect(fake.placeRound.mock.calls[0]![0].data).toMatchObject({ table: "TTDI-A01" });

    // The bill at the other branch stays there.
    await open("/bill");
    expect(screen.getByTestId("bill-place")).toHaveTextContent("Dine in · Table A01");
    expect(screen.queryByTestId("bill-total")).toBeNull();
  });

  it("offers what the branch at the table sells, and nothing else", async () => {
    fake.branches = [{ ...klcc, unavailable: ["toast"] }, ttdi];
    window.localStorage.setItem("mochi-cart", JSON.stringify({ toast: 1, roll: 1 }));
    await open("/menu?table=A01");
    expect(await screen.findByTestId("sold-out")).toHaveTextContent("Not sold at this store");
    expect(screen.queryByRole("button", { name: "Add Honey Milk Toast" })).toBeNull();

    // What was in the cart before has to go first.
    fireEvent.click(screen.getByTestId("checkout-button"));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByRole("alert")).toHaveTextContent("Remove the items this store doesn't sell");
    expect(sheet.getByRole("button", { name: "Place order" })).toBeDisabled();
    fireEvent.click(sheet.getByRole("button", { name: "Remove Honey Milk Toast" }));
    expect(sheet.getByRole("button", { name: "Place order" })).toBeEnabled();

    // It changes while they choose: the server says no, and the cart then shows which one it is.
    fake.branches = [{ ...klcc, unavailable: ["roll"] }, ttdi];
    fake.placeRound.mockResolvedValue({ ok: false, error: "item_unavailable" });
    fireEvent.click(sheet.getByRole("button", { name: "Place order" }));
    expect(await sheet.findByText("Not sold at this store")).toBeVisible();
    expect(sheet.getByRole("button", { name: "Place order" })).toBeDisabled();
  });

  it("orders again only what the branch at the table sells", async () => {
    fake.branches = [{ ...klcc, unavailable: ["toast"] }, ttdi];
    const line = (dishId: string) => ({ key: dishId, dishId, choices: {}, qty: 1, unitPrice: 12 });
    const earlier = { mode: "pickup", status: "done", tableNo: null, sessionId: null } as const;
    const lines = [line("toast"), line("roll")];
    const order = makeOrder({ ...earlier, branchId: ttdi.id, lines });
    fake.history = { groups: [detailOf(order).group], more: false };
    sitAt("A01", 60);
    await open("/orders?tab=completed");
    fireEvent.click(await screen.findByRole("button", { name: "Order again" }));
    const sheet = within(await screen.findByRole("dialog"));
    expect(sheet.getByTestId("reorder-table")).toHaveTextContent("Table A01");
    expect(sheet.getByTestId("reorder-sold-out")).toHaveTextContent("Honey Milk Toast");
    expect(sheet.getByTestId("reorder-ready")).toHaveTextContent("Sea Salt Butter Roll");
  });

  it("asks when the table's time ran out before this visit", async () => {
    sitAt("A01", -1);
    rememberBranch();
    await open("/");
    expect(await screen.findByText(/Your time at the table has run out/)).toBeInTheDocument();
    goTo("Menu");
    expect(await askedNow()).toBeInTheDocument();
  });

  it("does not turn into the earlier pick when the time runs out mid-visit", async () => {
    rememberBranch();
    pointCameraAt("https://mochi.example/menu?table=A01");
    const app = await open("/menu?mode=pickup");
    goTo("Home");
    await waitFor(() => expect(app.url()).toBe("/"));
    tap(/^Scan to Order/);
    await screen.findByTestId("dinein-chip");
    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    await screen.findByRole("dialog");

    timePasses(200);
    // The table's checkout closes, nothing opens in its place, and no other type is assumed.
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(selectedType()).toEqual([]);
    expect(screen.getByTestId("choose-mode")).toBeInTheDocument();

    goTo("Menu");
    await askedNow();
    fireEvent.click(screen.getByTestId("mode-pickup"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
    // The cart came along, and its checkout waits to be opened.
    expect(screen.getByTestId("cart-total")).toHaveTextContent("18.00");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("the cart", () => {
  it("is kept while choosing, closing, switching and refreshing", async () => {
    rememberBranch();
    rememberAddress();
    let app = await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    tap("Add Honey Milk Toast");
    expect(screen.getByTestId("cart-total")).toHaveTextContent("36.00");

    newVisit();
    app = await open("/");
    goTo("Menu");
    await askedNow();
    tap("Close");
    goTo("Menu");
    fireEvent.click(await screen.findByTestId("mode-delivery"));
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(await screen.findByTestId("cart-total")).toHaveTextContent("36.00");
    expect(screen.getByTestId("cart-place")).toHaveTextContent("Delivery");

    fireEvent.click(screen.getByTestId("checkout-button"));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Honey Milk Toast");
  });
});
