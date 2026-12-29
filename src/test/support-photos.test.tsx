import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  fake,
  holdTheClock,
  makeAccount,
  makeTicket,
  MEMBER,
  messageFrom,
  open,
  pass,
  signedInAs,
  tap,
  TICKET,
} from "./app";

// Photos are private: a link to one works for five minutes, and is made for this customer only. So a
// link the page has had for a while is never relied on.

const PHOTO = "cccccccc-0000-4000-8000-000000000001";
const FIRST = "https://photos.test/toast.jpg?link=first";
const enquiryWith = (url: string | null) =>
  (fake.ticket = makeTicket({}, [
    messageFrom("customer", { photos: [{ id: PHOTO, width: 800, height: 600, url }] }),
  ]));

const image = () => screen.findByRole("img", { name: "Photo attached to the enquiry" });
const askedFor = () => fake.photoLink.mock.calls.map(([{ data }]) => data);
/** Minutes later the link in the page has run out: the browser cannot show the photo with it. */
const linkRunsOut = async () => {
  await pass(6 * 60_000);
  fireEvent.error(await image());
};
const showsWith = (link: string) =>
  waitFor(() =>
    expect(screen.getByRole("img", { name: "Photo attached to the enquiry" })).toHaveAttribute(
      "src",
      link,
    ),
  );

beforeEach(() => {
  holdTheClock();
  vi.spyOn(console, "error").mockImplementation(() => {});
  let made = 0;
  fake.photoLink.mockImplementation(
    async ({ data }: { data: { id: string } }) =>
      `https://photos.test/${data.id}.jpg?link=${++made}`,
  );
});
const link = (n: number) => `https://photos.test/${PHOTO}.jpg?link=${n}`;

describe("a photo in an enquiry", () => {
  it("is shown with the link that came with the enquiry", async () => {
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    expect(await image()).toHaveAttribute("src", FIRST);
    expect(askedFor()).toEqual([]);
  });

  it("gets a new link by itself once the first has run out", async () => {
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    await linkRunsOut();
    await showsWith(link(1));
    expect(askedFor()).toHaveLength(1);
  });

  it("asks the customer before trying a third time", async () => {
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    await linkRunsOut();
    await showsWith(link(1));
    await linkRunsOut();
    expect(await screen.findByRole("button", { name: "Tap to load again" })).toBeVisible();
    expect(askedFor()).toHaveLength(1);

    tap("Tap to load again");
    await showsWith(link(2));
  });

  it("can be loaded again when no new link could be made", async () => {
    enquiryWith(null);
    fake.photoLink.mockRejectedValueOnce(new Error("No connection"));
    await open(`/support/${TICKET}`);
    fireEvent.click(await screen.findByRole("button", { name: "Tap to load again" }));
    expect(await image()).toHaveAttribute("src", link(1));
  });

  it("is said to be unavailable when it is not this customer's", async () => {
    enquiryWith(null);
    fake.photoLink.mockResolvedValue(null);
    await open(`/support/${TICKET}`);
    expect(await screen.findByText("Photo unavailable")).toBeVisible();
    expect(screen.queryByRole("img", { name: "Photo attached to the enquiry" })).toBeNull();
  });
});

describe("opening a photo", () => {
  const openIt = async () => {
    fireEvent.click(await image());
    return screen.findByRole("dialog");
  };

  it("always uses a link made for this look at it", async () => {
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    // An address that can be opened on its own would be the old one, long after it stopped working.
    expect((await image()).closest("a")).toBeNull();

    let sheet = await openIt();
    expect(await within(sheet).findByRole("img")).toHaveAttribute("src", link(1));
    fireEvent.click(within(sheet).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    sheet = await openIt();
    expect(await within(sheet).findByRole("img")).toHaveAttribute("src", link(2));
  });

  it("can be tried again when it does not work", async () => {
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    fake.photoLink.mockRejectedValueOnce(new Error("No connection"));
    const sheet = await openIt();
    await within(sheet).findByText("Mochi couldn't open this photo. Please try again.");
    fireEvent.click(within(sheet).getByRole("button", { name: "Try again" }));
    const photo = await within(sheet).findByRole("img");
    expect(photo).toHaveAttribute("src", link(1));

    // The link was fine and the photo still did not come: the same way out.
    await pass(1_000);
    fireEvent.error(photo);
    fireEvent.click(await within(sheet).findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(within(sheet).getByRole("img")).toHaveAttribute("src", link(2)));
  });

  it.each(["guest", "member"])("asks as the %s who is here", async (who) => {
    if (who === "member") signedInAs(MEMBER, makeAccount());
    enquiryWith(FIRST);
    await open(`/support/${TICKET}`);
    await openIt();
    await waitFor(() => expect(askedFor()).toHaveLength(1));
    // A guest is known by the private code of this browser, a member by being signed in.
    const code = window.localStorage.getItem("mochi-guest");
    expect(askedFor()).toEqual([
      who === "member" ? { id: PHOTO } : { id: PHOTO, guestToken: code },
    ]);
  });
});
