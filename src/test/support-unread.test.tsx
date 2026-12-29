import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Notification } from "@/lib/notifications";

import {
  appIsHidden,
  fake,
  goTo,
  holdTheClock,
  makeAccount,
  makeFeed,
  makeTicket,
  makeTickets,
  MEMBER,
  messageFrom,
  open,
  pass,
  ringBell,
  settle,
  signedInAs,
  tap,
  TICKET,
} from "./app";

const NOTICE = "bbbbbbbb-0000-4000-8000-000000000001";
const reply = messageFrom("staff");
const notice = (read: boolean): Notification => ({
  id: NOTICE,
  category: "support",
  event_type: "support_reply",
  payload: { ticketId: TICKET, reference: "SUP-0001" },
  read_at: read ? reply.at : null,
  at: reply.at,
  expires_at: "2026-09-15T11:30:00+08:00",
  announcement: false,
});
/** The café has answered: the server counts it in the enquiry, in the list and in the bell. */
const answered = ({ read = false, messages = [reply, messageFrom("customer")] } = {}) => {
  const unread = read ? 0 : 1;
  fake.ticket = makeTicket({ status: "awaiting_customer", unread }, messages);
  const { ticket } = makeTicket({ status: "awaiting_customer", unread });
  fake.tickets = makeTickets(unread, [{ ...ticket, at: reply.at, order: null, preview: null }]);
  fake.feed = makeFeed(unread, [notice(read)]);
};
/** The customer has written, and nobody has answered yet. */
const waiting = () => {
  fake.ticket = makeTicket();
  fake.tickets = makeTickets();
  fake.feed = makeFeed();
};

const link = (name: string | RegExp) => fireEvent.click(screen.getByRole("link", { name }));
const numberAt = (name: RegExp) =>
  within(screen.getByRole("link", { name })).queryByTestId("notification-badge")?.textContent ?? "";
/** The numbers next to Notifications and the Help Centre, which the Me page shows side by side. */
const numbers = () => [numberAt(/^Notifications/), numberAt(/^Help Centre/)];
const seeNumbers = async (expected: string[]) => {
  goTo("Me");
  await waitFor(() => expect(numbers()).toEqual(expected));
};
/** What the server was told about reading. */
const told = () => fake.readTicket.mock.calls.map(([{ data }]) => data);

// Like the server: what was read is no longer counted anywhere.
beforeEach(() => {
  fake.readTicket.mockImplementation(async () => {
    answered({ read: true });
    return true;
  });
});

describe("the numbers of unread replies", () => {
  it.each(["guest", "member"])("go away together once a %s has read the reply", async (who) => {
    if (who === "member") signedInAs(MEMBER, makeAccount());
    answered();
    await open("/me");
    await seeNumbers(["1", "1"]);

    link(/^Help Centre/);
    await waitFor(() => expect(numberAt(/^My enquiries/)).toBe("1"));
    link(/^My enquiries/);
    expect(await screen.findByTestId("ticket-unread")).toHaveTextContent("New reply");
    link(/SUP-0001/);
    expect(await screen.findByText(reply.body)).toBeInTheDocument();
    await waitFor(() => expect(told()).toHaveLength(1));
    // What the customer was shown, and when: a reply that came later stays unread.
    expect(told()[0]).toMatchObject({ ticketId: TICKET, messageId: reply.id });
    expect(Date.parse(told()[0].through)).toBeGreaterThanOrEqual(Date.parse(reply.at));

    link("Back to my enquiries");
    await screen.findByText("SUP-0001");
    expect(screen.queryByTestId("ticket-unread")).toBeNull();
    link("Back to Help");
    await screen.findByRole("link", { name: /^My enquiries/ });
    expect(numberAt(/^My enquiries/)).toBe("");
    await seeNumbers(["", ""]);
  });

  it("go away together after Mark all as read", async () => {
    answered();
    fake.readNotices.mockImplementation(async () => answered({ read: true }));
    await open("/me");
    await seeNumbers(["1", "1"]);
    link(/^Notifications/);
    fireEvent.click(await screen.findByRole("button", { name: "Mark all as read" }));
    await waitFor(() => expect(fake.readNotices).toHaveBeenCalledTimes(1));
    expect(fake.readNotices.mock.calls[0]?.[0].data).toMatchObject({ tab: "all", id: null });

    // Going back does not have to load anything first: the numbers are right already.
    await settle();
    fake.trouble.set("tickets", "silent");
    await seeNumbers(["", ""]);
  });

  it("follow what was read on another device", async () => {
    signedInAs(MEMBER, makeAccount());
    answered();
    await open("/me");
    await seeNumbers(["1", "1"]);
    answered({ read: true });
    await ringBell();
    await seeNumbers(["", ""]);
  });

  it("also clear a notice that came without a message", async () => {
    // The enquiry was marked as resolved: a notice, but nothing new in the conversation.
    fake.ticket = makeTicket({ status: "resolved", reopenUntil: "2026-06-20T00:00:00Z" });
    fake.feed = makeFeed(1, [{ ...notice(false), event_type: "support_resolved" }]);
    // Reading it clears the notice and leaves the conversation as it was.
    fake.readTicket.mockImplementation(async () => {
      fake.feed = makeFeed(0, [{ ...notice(true), event_type: "support_resolved" }]);
      return true;
    });
    await open(`/support/${TICKET}`);
    await waitFor(() => expect(told()).toHaveLength(1));
    await seeNumbers(["", ""]);
  });

  it("are not asked about again and again when another enquiry has the unread reply", async () => {
    waiting();
    fake.feed = makeFeed(1, [
      { ...notice(false), payload: { ticketId: MEMBER, reference: "SUP-0002" } },
    ]);
    fake.readTicket.mockResolvedValue(true);
    await open(`/support/${TICKET}`);
    await ringBell();
    await ringBell();
    expect(told()).toHaveLength(1);
    await seeNumbers(["1", ""]);
  });
});

describe("a reply that comes while the enquiry is open", () => {
  it("is read right away when the customer is looking", async () => {
    waiting();
    await open(`/support/${TICKET}`);
    expect(told()).toEqual([]);
    answered();
    await ringBell();
    await waitFor(() => expect(told()).toHaveLength(1));

    // And so is the one after that.
    const second = { ...reply, id: "aaaaaaaa-0000-4000-8000-000000000003", body: "Enjoy!" };
    answered({ messages: [second, reply, messageFrom("customer")] });
    await ringBell();
    await waitFor(() => expect(told()).toHaveLength(2));
    expect(told()[1]).toMatchObject({ messageId: second.id });
    await seeNumbers(["", ""]);
  });

  it("stays unread while the app is in the background, and is read when the customer is back", async () => {
    waiting();
    await open(`/support/${TICKET}`);
    await appIsHidden(true);
    answered();
    await ringBell();
    expect(await screen.findByText(reply.body)).toBeInTheDocument();
    await settle();
    expect(told()).toEqual([]);

    await appIsHidden(false);
    await waitFor(() => expect(told()).toHaveLength(1));
    await seeNumbers(["", ""]);
  });
});

describe("telling the server that a reply was read", () => {
  it.each([
    ["does not get through", () => Promise.reject(new Error("No connection"))],
    ["cannot be saved", () => Promise.resolve(false)],
  ])("is tried again when it %s", async (_, problem) => {
    holdTheClock();
    answered();
    fake.readTicket.mockImplementationOnce(problem).mockImplementationOnce(problem);
    await open(`/support/${TICKET}`);
    expect(told()).toHaveLength(1);
    await pass(2_000);
    expect(told()).toHaveLength(2);
    await pass(5_000);
    expect(told()).toHaveLength(3);
    // It has worked, so that was the last time.
    await pass(120_000);
    expect(told()).toHaveLength(3);
    await seeNumbers(["", ""]);
  });

  it("is tried again when the server never answers", async () => {
    holdTheClock();
    answered();
    fake.readTicket.mockImplementationOnce(() => new Promise(() => {}));
    await open(`/support/${TICKET}`);
    await pass(15_000);
    await pass(2_000);
    expect(told()).toHaveLength(2);
    await seeNumbers(["", ""]);
  });

  it("waits for the connection, and does not wait longer than that", async () => {
    answered();
    const online = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    await open(`/support/${TICKET}`);
    expect(await screen.findByText(reply.body)).toBeInTheDocument();
    expect(told()).toEqual([]);

    online.mockReturnValue(true);
    act(() => void window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(told()).toHaveLength(1));
    await seeNumbers(["", ""]);
  });

  it("stops when the customer leaves the enquiry", async () => {
    holdTheClock();
    answered();
    fake.readTicket.mockResolvedValue(false);
    await open(`/support/${TICKET}`);
    const before = told().length;
    await seeNumbers(["1", "1"]);
    await pass(120_000);
    expect(told()).toHaveLength(before);
  });
});

describe("opening a notice", () => {
  it("does not wait for its read mark, and is not stopped by one that fails", async () => {
    answered();
    fake.readNotices.mockRejectedValue(new Error("No connection"));
    const app = await open("/notifications?tab=support");
    fireEvent.click(await screen.findByTestId(`notice-${NOTICE}`));
    await waitFor(() => expect(app.url()).toBe(`/support/${TICKET}`));
    expect(await screen.findByText(reply.body)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent("Please try again");
  });

  it("says so when Mark all as read did not work, and leaves the numbers alone", async () => {
    answered();
    fake.readNotices.mockRejectedValue(new Error("No connection"));
    await open("/notifications");
    tap("Mark all as read");
    await screen.findByText("Could not save the read status. Please try again.");
    expect(within(screen.getByTestId(`notice-${NOTICE}`)).getByLabelText("Unread")).toBeVisible();
    await seeNumbers(["1", "1"]);
  });
});
