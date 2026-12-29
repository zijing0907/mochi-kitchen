import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import type { DeliveryPlace } from "@/lib/delivery";

import {
  fake,
  goTo,
  home,
  klcc,
  makeAccount,
  MEMBER,
  open,
  OTHER_MEMBER,
  rememberAddress,
  rememberBranch,
  sessionBecomes,
  settle,
  signedInAs,
  sitAt,
  tap,
} from "./app";
import { makeOrder } from "./order-fixture";

const ORDER = "33333333-3333-4333-8333-333333333333";
const office: DeliveryPlace = {
  ...home,
  id: "66666666-6666-4666-8666-666666666666",
  label: "work",
  building: "Honey Plaza",
  name: "Mei Member",
  phone: "+60198887777",
};
const mei = makeAccount({ displayName: "Mei Member", phone: "+60198887777", addresses: [office] });
const COMPLAINT = "My birthday reward for 3 May is missing.";
/** Anything that says who Mei is, where she works or what she wrote. */
const ABOUT_MEI = ["Mei", "98887777", "Honey Plaza", "3 May"];

/** Everything this browser keeps for later. */
const kept = () =>
  JSON.stringify([
    ...Object.entries(window.localStorage),
    ...Object.entries(window.sessionStorage),
  ]);
/** Everything on the page, with what is filled in; not a pop-up message that is about to fade away. */
const onScreen = () => {
  const page = document.body.cloneNode(true) as HTMLElement;
  for (const messages of page.querySelectorAll("[data-sonner-toaster]")) messages.remove();
  const fields = [...document.querySelectorAll<HTMLInputElement>("input, textarea")];
  return [page.textContent, ...fields.map((el) => el.value)].join("\n");
};
const nothingAboutMei = () => {
  for (const detail of ABOUT_MEI) {
    expect(kept()).not.toContain(detail);
    expect(onScreen()).not.toContain(detail);
  }
};

const nameField = () => screen.getByLabelText<HTMLInputElement>("Name");
const phoneField = () => screen.getByLabelText<HTMLInputElement>("Mobile number");
const checkOut = async () => {
  fireEvent.click(screen.getByTestId("checkout-button"));
  await screen.findByRole("dialog");
};
/** Places the pick-up order in the open checkout and leaves its payment for later. */
const placeAndPayLater = async () => {
  fake.placePickup.mockResolvedValue({
    ok: true,
    order: makeOrder({
      id: ORDER,
      mode: "pickup",
      tableNo: null,
      sessionId: null,
      status: "awaiting_payment",
      payment: "pending",
    }),
    accessExpiresAt: null,
  });
  fireEvent.click(screen.getByTestId("pay-button"));
  await screen.findByRole("button", { name: "Simulate a failed payment" });
  tap("Close");
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
};
const signOut = async () => {
  goTo("Me");
  fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  await settle();
};

const waysToLeave: [string, () => Promise<unknown>][] = [
  ["signing out", signOut],
  ["signing out in another tab", () => sessionBecomes(null)],
  [
    "a session that ended while the app was closed",
    () => {
      fake.session = null;
      return open("/");
    },
  ],
];

describe("after a member leaves", () => {
  it.each(waysToLeave)("nothing about them stays, after %s", async (_, leave) => {
    rememberBranch();
    signedInAs(MEMBER, mei);

    // An enquiry that did not go through is kept, so that sending it again is not a second one.
    fake.sendTicket.mockRejectedValue(new Error("no connection"));
    await open("/support/new");
    tap("Something else");
    fireEvent.change(screen.getByLabelText("Describe what happened"), {
      target: { value: COMPLAINT },
    });
    tap("Send enquiry");
    await waitFor(() => expect(kept()).toContain("3 May"));

    // Their office is where the next delivery goes, and a pick-up order waits to be paid.
    await open("/delivery-address");
    fireEvent.click(await screen.findByRole("button", { name: /^Deliver here/ }));
    await screen.findByTestId("delivery-address");
    fireEvent.click(screen.getByRole("tab", { name: "Pick up" }));
    await screen.findByTestId("branch-name");
    tap("Add Honey Milk Toast");
    await checkOut();
    expect(nameField()).toHaveValue("Mei Member");
    expect(phoneField()).toHaveValue("+60198887777");
    await placeAndPayLater();
    for (const detail of ABOUT_MEI) expect(kept()).toContain(detail);

    await leave();
    nothingAboutMei();
    // Which order the cart became is not personal: paying it later still empties the cart.
    expect(JSON.parse(window.localStorage.getItem("mochi-order-request") ?? "null")).toEqual({
      orderId: ORDER,
      cartSig: expect.any(String),
    });

    // The next customer picks up here: a blank form, with the cart still in it.
    goTo("Menu");
    await screen.findByTestId("branch-name");
    await checkOut();
    expect(nameField()).toHaveValue("");
    expect(phoneField()).toHaveValue("");
    nothingAboutMei();
    tap("Close");

    // And has things delivered: no address is chosen, and none is offered.
    fireEvent.click(await screen.findByRole("tab", { name: "Delivery" }));
    expect(await screen.findByTestId("delivery-address")).toHaveTextContent(
      "Choose a delivery address",
    );
    await open("/delivery-address");
    expect(screen.queryByTestId("address-card")).toBeNull();
    expect(screen.getByLabelText("Recipient name")).toHaveValue("");
    nothingAboutMei();
  });

  it("the next member sees their own details only", async () => {
    rememberBranch();
    signedInAs(MEMBER, mei);
    fake.accounts.set(OTHER_MEMBER, makeAccount({ displayName: "Omar Other" }));
    window.localStorage.setItem("mochi-delivery", JSON.stringify(office));
    await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    await checkOut();
    await placeAndPayLater();

    // Straight from one member to the next, without a guest in between.
    await sessionBecomes(OTHER_MEMBER);
    await checkOut();
    expect(nameField()).toHaveValue("Omar Other");
    expect(phoneField()).toHaveValue("");
    nothingAboutMei();
  });

  it.each([
    ["an open checkout", "/menu?mode=pickup"],
    ["a half-written enquiry", "/support/new"],
    ["a half-filled address", "/delivery-address"],
  ])("%s does not stay on the screen when the session ends elsewhere", async (_, url) => {
    rememberBranch();
    signedInAs(MEMBER, makeAccount());
    await open(url);
    if (url.startsWith("/menu")) {
      tap("Add Honey Milk Toast");
      await checkOut();
    }
    const fields = () => [
      ...document.querySelectorAll<HTMLInputElement>(
        "input:not([type]), input[type=tel], textarea",
      ),
    ];
    expect(fields().length).toBeGreaterThan(0);
    for (const field of fields()) {
      fireEvent.change(field, { target: { value: "Typed by Mei Member" } });
    }
    expect(onScreen()).toContain("Typed by Mei");

    await sessionBecomes(null);
    expect(onScreen()).not.toContain("Mei");
    expect(kept()).not.toContain("Mei");
  });

  it("the cart, store, favourites, order type and guest code stay", async () => {
    window.localStorage.setItem("mochi-fav-branches", JSON.stringify([klcc.id]));
    rememberBranch();
    signedInAs(MEMBER, mei);
    const app = await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    const guestCode = window.localStorage.getItem("mochi-guest");
    await signOut();

    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/menu?mode=pickup"));
    expect(screen.getByTestId("branch-name")).toHaveTextContent("Mochi's KLCC");
    expect(screen.getByTestId("cart-total")).toHaveTextContent("18.00");
    expect(guestCode).toBeTruthy();
    expect(window.localStorage.getItem("mochi-guest")).toBe(guestCode);
    expect(window.localStorage.getItem("mochi-fav-branches")).toBe(JSON.stringify([klcc.id]));
  });

  it("the table they sit at stays", async () => {
    sitAt("A01", 60);
    signedInAs(MEMBER, mei);
    const app = await open("/menu");
    await signOut();
    goTo("Menu");
    await waitFor(() => expect(app.url()).toBe("/menu"));
    expect(screen.getByTestId("dinein-chip")).toHaveTextContent("Dine in · Table A01");
  });
});

describe("a guest's own details", () => {
  const orderAsGuest = async () => {
    tap("Add Honey Milk Toast");
    await checkOut();
    fireEvent.change(nameField(), { target: { value: "Gina Guest" } });
    fireEvent.change(phoneField(), { target: { value: "012-345 6789" } });
    await placeAndPayLater();
  };

  it("are still filled in for their next pick-up", async () => {
    rememberBranch();
    await open("/menu?mode=pickup");
    await orderAsGuest();
    expect(fake.placePickup.mock.calls[0]?.[0].data.pickup).toMatchObject({
      name: "Gina Guest",
      phone: "012-345 6789",
    });

    await open("/menu?mode=pickup");
    await checkOut();
    expect(nameField()).toHaveValue("Gina Guest");
    expect(phoneField()).toHaveValue("012-345 6789");
  });

  it("are never filled in for a member", async () => {
    rememberBranch();
    fake.accounts.set(MEMBER, makeAccount({ displayName: null }));
    await open("/menu?mode=pickup");
    await orderAsGuest();
    await sessionBecomes(MEMBER);
    await checkOut();
    expect(nameField()).toHaveValue("");
    expect(phoneField()).toHaveValue("");
  });

  it("do not include the copy an earlier version kept, which could be a member's", async () => {
    rememberBranch();
    window.localStorage.setItem(
      "mochi-contact",
      JSON.stringify({ name: "Mei Member", phone: "+60198887777" }),
    );
    await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    await checkOut();
    expect(nameField()).toHaveValue("");
    expect(phoneField()).toHaveValue("");
    nothingAboutMei();
  });

  it("keep an address they asked this device to remember", async () => {
    rememberAddress();
    await open("/delivery-address");
    expect(within(screen.getByTestId("address-card")).getByText("Gina Guest")).toBeInTheDocument();
  });
});

describe("a member's details in the checkout", () => {
  it("are filled in, and what they type instead is kept and sent", async () => {
    rememberBranch();
    signedInAs(MEMBER, mei);
    await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    await checkOut();
    expect(nameField()).toHaveValue("Mei Member");
    fireEvent.change(nameField(), { target: { value: "" } });
    expect(nameField()).toHaveValue("");
    fireEvent.change(nameField(), { target: { value: "Mei's brother" } });

    // The account is loaded again while the checkout is open.
    await settle();
    expect(nameField()).toHaveValue("Mei's brother");
    expect(phoneField()).toHaveValue("+60198887777");
    await placeAndPayLater();
    expect(fake.placePickup.mock.calls[0]?.[0].data.pickup).toMatchObject({
      name: "Mei's brother",
      phone: "+60198887777",
    });
  });
});
