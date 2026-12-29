import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { DeliveryPlace, FoundPlace } from "@/lib/delivery";
import type { Account } from "@/lib/order-types";

import {
  fake,
  holdTheClock,
  home,
  makeAccount,
  MEMBER,
  open,
  pass,
  rememberAddress,
  ringBell,
  sessionBecomes,
  settle,
  signedInAs,
  tap,
} from "./app";

const UNIT = "Block, floor and unit (optional)";
const cards = () => screen.queryAllByTestId("address-card").map((card) => card.textContent ?? "");
const inAccount = () => (fake.accounts.get(MEMBER) as Account).addresses;
const sent = (): DeliveryPlace[] => fake.saveAddress.mock.calls.map(([{ data }]) => data.place);
const storedPlace = (key: string): unknown =>
  JSON.parse(window.localStorage.getItem(key) ?? "null");

const edit = async (unit: string) => {
  fireEvent.click(await screen.findByRole("button", { name: /^Edit: / }));
  fireEvent.change(await screen.findByLabelText(UNIT), { target: { value: unit } });
};
const deliverHere = () => tap("Deliver here");

/** A guest chose an address and had it remembered on this device, then signed in. */
async function openAfterSigningIn() {
  rememberAddress();
  await open("/delivery-address");
  await sessionBecomes(MEMBER);
  // The same page, opened again as the member they are now.
  return open("/delivery-address");
}

describe("an address chosen as a guest, after signing in", () => {
  it("can be changed, and is saved to the account as a new address", async () => {
    const app = await openAfterSigningIn();
    expect(cards()).toHaveLength(1);

    await edit("9-9");
    deliverHere();
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(screen.queryByText("Please check the delivery address.")).toBeNull();
    // The key this device gave it means nothing to the account, so it is not sent.
    expect(sent()).toEqual([{ ...home, unit: "9-9", id: null }]);
    expect(inAccount()).toHaveLength(1);
    expect(inAccount()[0]).toMatchObject({ building: "Bear Tower", unit: "9-9" });
    // It is the address now being delivered to, under the account's own key.
    expect(storedPlace("mochi-delivery")).toEqual(inAccount()[0]);
  });

  it("can be changed again without being saved twice", async () => {
    await openAfterSigningIn();
    await edit("9-9");
    deliverHere();
    await waitFor(() => expect(inAccount()).toHaveLength(1));
    const key = inAccount()[0]?.id;

    await open("/delivery-address");
    expect(cards()).toHaveLength(1);
    await edit("3-3");
    deliverHere();
    await waitFor(() => expect(inAccount()[0]?.unit).toBe("3-3"));
    expect(inAccount()).toHaveLength(1);
    expect(sent()[1]?.id).toBe(key);
  });

  it("can be used just this once, without saving it", async () => {
    const app = await openAfterSigningIn();
    await edit("9-9");
    const save = screen.getByRole("checkbox", { name: /Save to my addresses/ });
    expect(save).toBeChecked();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    deliverHere();
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(fake.saveAddress).not.toHaveBeenCalled();
    expect(inAccount()).toHaveLength(0);
  });

  it("can be deleted, and does not come back after signing out", async () => {
    await openAfterSigningIn();
    fireEvent.click(await screen.findByRole("button", { name: /^Delete: / }));
    await waitFor(() => expect(cards()).toHaveLength(0));
    expect(fake.deleteAddress).not.toHaveBeenCalled();
    expect(storedPlace("mochi-delivery")).toBeNull();
    expect(storedPlace("mochi-addresses")).toEqual([]);
  });
});

describe("an address in the member's account", () => {
  const work: DeliveryPlace = {
    ...home,
    id: "66666666-6666-4666-8666-666666666666",
    label: "work",
    building: "Honey Plaza",
  };

  it("is changed in place, and stays saved", async () => {
    signedInAs(MEMBER, makeAccount({ addresses: [work] }));
    const app = await open("/delivery-address");
    await edit("5-5");
    expect(screen.getByRole("checkbox", { name: /Save to my addresses/ })).toBeDisabled();
    deliverHere();
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(sent()).toEqual([{ ...work, unit: "5-5" }]);
    expect(inAccount()).toEqual([{ ...work, unit: "5-5" }]);
  });

  it("is deleted from the account", async () => {
    signedInAs(MEMBER, makeAccount({ addresses: [work] }));
    await open("/delivery-address");
    fireEvent.click(await screen.findByRole("button", { name: /^Delete: / }));
    await waitFor(() => expect(fake.deleteAddress).toHaveBeenCalledWith({ data: { id: work.id } }));
  });

  it("is saved as new when it was deleted on another phone in the meantime", async () => {
    window.localStorage.setItem("mochi-delivery", JSON.stringify(work));
    signedInAs(MEMBER, makeAccount());
    await open("/delivery-address");
    await edit("5-5");
    deliverHere();
    await waitFor(() => expect(inAccount()).toHaveLength(1));
    expect(inAccount()[0]).toMatchObject({ building: "Honey Plaza", unit: "5-5" });
  });
});

describe("a guest's own address", () => {
  it("is changed on this device only", async () => {
    rememberAddress();
    const app = await open("/delivery-address");
    await edit("9-9");
    deliverHere();
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(fake.saveAddress).not.toHaveBeenCalled();
    expect(storedPlace("mochi-addresses")).toEqual([{ ...home, unit: "9-9" }]);
    expect(storedPlace("mochi-delivery")).toEqual({ ...home, unit: "9-9" });
  });
});

describe("when the server does not work", () => {
  const work: DeliveryPlace = {
    ...home,
    id: "66666666-6666-4666-8666-666666666666",
    label: "work",
    building: "Honey Plaza",
  };
  const plaza: FoundPlace = {
    title: "Honey Plaza",
    subtitle: "Jalan Ampang, Kuala Lumpur",
    line: "Jalan Ampang",
    building: "Honey Plaza",
    postcode: "50450",
    city: "Kuala Lumpur",
    state: "Kuala Lumpur",
    lat: 3.1535,
    lng: 101.713,
  };
  const searchFor = (words: string) =>
    fireEvent.change(screen.getByPlaceholderText("Search a street, building or area"), {
      target: { value: words },
    });
  const results = () => screen.findByTestId("address-results");
  /** Fills in a new address by searching for it. */
  const fillIn = async () => {
    fake.searchAddress.mockResolvedValue({ places: [plaza] });
    searchFor("Honey Plaza");
    fireEvent.click(await screen.findByTestId("address-result"));
    fireEvent.change(screen.getByLabelText(UNIT), { target: { value: "8-8" } });
    fireEvent.change(screen.getByLabelText("Recipient name"), { target: { value: "Mei" } });
    fireEvent.change(screen.getByLabelText("Mobile number"), { target: { value: "0123456789" } });
  };
  const typed = () => ({
    unit: screen.getByLabelText<HTMLInputElement>(UNIT).value,
    building: screen.getByLabelText<HTMLInputElement>("Building or condominium (optional)").value,
    name: screen.getByLabelText<HTMLInputElement>("Recipient name").value,
  });
  const TYPED = { unit: "8-8", building: "Honey Plaza", name: "Mei" };

  beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));

  it.each([
    ["the connection is lost", () => Promise.reject(new Error("No connection"))],
    ["it cannot be saved", () => Promise.resolve({ ok: false, error: "failed" })],
  ])("keeps everything that was typed when %s", async (_, problem) => {
    signedInAs(MEMBER, makeAccount());
    const app = await open("/delivery-address");
    await fillIn();
    fake.saveAddress.mockImplementationOnce(problem);
    deliverHere();
    await screen.findByText(
      "Mochi couldn't save this address. What you typed is kept, so please try again.",
    );
    expect(app.url()).toBe("/delivery-address");
    expect(typed()).toEqual(TYPED);

    deliverHere();
    await waitFor(() => expect(app.url()).toBe("/menu?mode=delivery"));
    expect(inAccount()).toHaveLength(1);
    expect(inAccount()[0]).toMatchObject({ unit: "8-8", building: "Honey Plaza", name: "Mei" });
  });

  it("says that it is saving, so nobody taps twice", async () => {
    signedInAs(MEMBER, makeAccount());
    await open("/delivery-address");
    await fillIn();
    fake.saveAddress.mockReturnValueOnce(new Promise(() => {}));
    deliverHere();
    expect(await screen.findByRole("button", { name: "Saving…" })).toBeDisabled();
  });

  it("lets a new address be added while the saved ones cannot be loaded", async () => {
    fake.trouble.set("account", "fails");
    signedInAs(MEMBER, makeAccount({ addresses: [work] }));
    await open("/delivery-address");
    await screen.findByText(
      "Mochi couldn't load your saved addresses. Try again, or add an address below.",
    );
    tap("Add a new address");
    await fillIn();

    // The saved ones arrive after all. They do not take the form away from under the customer.
    fake.trouble.clear();
    await ringBell();
    await settle();
    expect(typed()).toEqual(TYPED);
  });

  it("does not offer to change an address while it is not known whose it is", async () => {
    // Remembered on this phone; whether it is also in the account is only known once that is there.
    window.localStorage.setItem("mochi-delivery", JSON.stringify(work));
    fake.trouble.set("account", "fails");
    signedInAs(MEMBER, makeAccount({ addresses: [work] }));
    await open("/delivery-address");
    await waitFor(() => expect(cards()).toHaveLength(1));
    expect(screen.queryByRole("button", { name: /^(Edit|Delete): / })).toBeNull();

    fake.trouble.clear();
    tap("Try again");
    expect(await screen.findByRole("button", { name: /^Edit: / })).toBeVisible();
    expect(cards()).toHaveLength(1);
  });

  it("leaves an address that could not be deleted, and says so", async () => {
    fake.deleteAddress.mockRejectedValueOnce(new Error("No connection"));
    signedInAs(MEMBER, makeAccount({ addresses: [work] }));
    await open("/delivery-address");
    fireEvent.click(await screen.findByRole("button", { name: /^Delete: / }));
    await screen.findByText("Mochi couldn't remove this address. Please try again.");
    expect(cards()).toHaveLength(1);
  });

  it("does not call an address out of range when that could not be checked", async () => {
    rememberAddress();
    fake.trouble.set("rules", "fails");
    await open("/delivery-address");
    await screen.findByText("Mochi couldn't check delivery to this address. Please try again.");
    // One message for everything that did not load, not one for each.
    expect(screen.getAllByRole("button", { name: "Try again" })).toHaveLength(1);

    await edit("9-9");
    const check = screen.getByTestId("address-coverage");
    expect(check).toHaveTextContent("Mochi couldn't check delivery to this address.");
    deliverHere();
    expect(document.body).not.toHaveTextContent("We don't deliver here yet");

    fake.trouble.clear();
    fireEvent.click(within(check).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(check).toHaveTextContent("Delivers from Mochi's KLCC"));
    expect(screen.getByLabelText(UNIT)).toHaveValue("9-9");
  });

  describe("the address search", () => {
    const UNAVAILABLE =
      "Address search isn't available right now. Move the pin and fill in the address by hand.";

    it("tells nothing found from not being able to search", async () => {
      await open("/delivery-address");
      searchFor("Atlantis");
      await waitFor(async () =>
        expect(await results()).toHaveTextContent("Nothing found. Try other words"),
      );

      fake.searchAddress.mockRejectedValueOnce(new Error("No connection"));
      searchFor("Honey Plaza");
      await waitFor(async () => expect(await results()).toHaveTextContent(UNAVAILABLE));
      expect(await results()).not.toHaveTextContent("Nothing found");
      fake.searchAddress.mockResolvedValue({ places: [plaza] });
      fireEvent.click(within(await results()).getByRole("button", { name: "Try again" }));
      expect(await screen.findByTestId("address-result")).toHaveTextContent("Honey Plaza");
    });

    it("stops searching when no answer comes", async () => {
      holdTheClock();
      fake.searchAddress.mockReturnValue(new Promise(() => {}));
      await open("/delivery-address");
      searchFor("Honey Plaza");
      await pass(1_000);
      expect(await results()).toHaveTextContent("Searching…");
      await pass(15_000);
      expect(await results()).toHaveTextContent(UNAVAILABLE);
    });
  });
});
