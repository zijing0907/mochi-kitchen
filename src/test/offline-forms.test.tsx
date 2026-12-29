import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  fake,
  makeAccount,
  makeFeed,
  makeTicket,
  MEMBER,
  open,
  settle,
  signedInAs,
  tap,
  TICKET,
} from "./app";

// A form that is sent without a connection must say so at once, keep what was typed, and leave it to the
// customer to send it again. It must not say "Sending…" for ever, nor be sent by itself later.

const SAVED = { ok: true, id: TICKET, reference: "SUP-0001" };
const WORDS = "Are you open on Christmas Day?";

const FORMS = [
  {
    form: "a new enquiry",
    path: "/support/new",
    field: "Describe what happened",
    prepare: () => tap("Something else"),
    button: "Send enquiry",
    asks: () => fake.sendTicket.mockResolvedValueOnce(SAVED),
    calls: fake.sendTicket,
    failed: "Mochi couldn't send this. Your text is kept — please try again.",
  },
  {
    form: "a message in an enquiry",
    path: `/support/${TICKET}`,
    field: "Add a message…",
    button: "Send",
    calls: fake.sendMessage,
    failed: "Not sent. Your message is kept — please try again.",
  },
  {
    form: "feedback",
    path: "/feedback",
    field: "Your feedback",
    button: "Send feedback",
    calls: fake.sendFeedback,
    failed: "Mochi couldn't send this. Your text is kept — please try again.",
  },
  {
    form: "the profile",
    path: "/profile",
    field: "Display name",
    button: "Save profile",
    calls: fake.saveProfile,
    failed: "We couldn't save your profile. Please try again.",
  },
];

beforeEach(() => {
  fake.ticket = makeTicket();
  signedInAs(MEMBER, makeAccount());
});
afterEach(() => onlineManager.setOnline(true));

/** What the browser says when there is no connection. */
const noConnection = () => new TypeError("Failed to fetch");
const goOnline = async (online: boolean) => {
  act(() => onlineManager.setOnline(online));
  await settle();
};

describe("without a connection", () => {
  it.each(FORMS)("$form fails at once, and is sent again only by the customer", async (page) => {
    await open(page.path);
    page.prepare?.();
    const field = () => screen.getByLabelText<HTMLInputElement>(page.field);
    fireEvent.change(field(), { target: { value: WORDS } });

    await goOnline(false);
    page.calls.mockRejectedValueOnce(noConnection());
    tap(page.button);
    expect(await screen.findByText(page.failed)).toBeVisible();
    expect(screen.getByRole("button", { name: page.button })).toBeEnabled();
    expect(field()).toHaveValue(WORDS);

    page.asks?.();
    await goOnline(true);
    expect(page.calls).toHaveBeenCalledTimes(1);

    tap(page.button);
    await settle();
    expect(page.calls).toHaveBeenCalledTimes(2);
    // The server knows a repeated request by its number, so this cannot save it twice.
    const [first, second] = page.calls.mock.calls.map(([{ data }]) => data);
    expect(second).toEqual(first);
  });

  it("Mark all as read says that it was not saved", async () => {
    fake.feed = makeFeed(2);
    await open("/notifications");
    await goOnline(false);
    fake.readNotices.mockRejectedValueOnce(noConnection());
    tap("Mark all as read");
    expect(
      await screen.findByText("Could not save the read status. Please try again."),
    ).toBeVisible();
    expect(screen.getByRole("button", { name: "Mark all as read" })).toBeEnabled();
  });
});
