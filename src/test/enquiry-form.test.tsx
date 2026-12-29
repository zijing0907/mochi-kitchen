import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { OrderDetail } from "@/lib/order-history";

import {
  detailOf,
  fake,
  makeAccount,
  makeTicket,
  MEMBER,
  open,
  settle,
  signedInAs,
  tap,
  TICKET,
} from "./app";
import { makeOrder } from "./order-fixture";

const ORDER = "33333333-3333-4333-8333-333333333333";
const line = (qty: number, en: string, zh: string, options: { en: string; zh: string }[] = []) => ({
  key: en,
  dishId: en,
  choices: {},
  qty,
  unitPrice: 18,
  name: { en, zh },
  options,
});
const order = makeOrder({
  id: ORDER,
  mode: "pickup",
  tableNo: null,
  sessionId: null,
  status: "done",
  payment: "paid",
  pickupNo: "A001",
  lines: [
    line(2, "Honey Milk Toast", "蜂蜜牛奶吐司"),
    line(1, "Latte", "拿铁", [
      { en: "Iced", zh: "冰" },
      { en: "Large", zh: "大杯" },
    ]),
  ],
});

/** Opens the form about one finished pick-up order, which adds the second group of choices. */
async function openAboutAnOrder() {
  fake.details.set(ORDER, detailOf(order));
  signedInAs(MEMBER, makeAccount());
  await open(`/support/new?order=${ORDER}`);
}
const about = () => screen.getByTestId("enquiry-context");
const description = () => screen.getByLabelText<HTMLTextAreaElement>("Describe what happened");
const describeIt = (text: string) => fireEvent.change(description(), { target: { value: text } });
const sent = () => fake.sendTicket.mock.calls.map(([{ data }]) => data);
const added = () => fake.sendMessage.mock.calls.map(([{ data }]) => data);
const SAVED = { ok: true, id: TICKET, reference: "SUP-0001" };
const COMPLAINT = "One toast was missing from my bag.";

beforeEach(() => {
  fake.ticket = makeTicket();
});

describe("the enquiry form", () => {
  // Each group's title floats. Unless the choices start below it they are squeezed into the few
  // pixels left beside it, and run out of the card. A test has no layout, so it checks for the rule
  // that keeps them apart; how it looks was checked in a browser.
  it.each([
    ["en", "What do you need help with?", "What would help? (optional)"],
    ["zh", "您需要什么帮助？", "希望如何处理？（可选）"],
  ])("starts the choices below their title, never beside it (%s)", async (lang, issue, help) => {
    window.localStorage.setItem("mochi-lang", lang);
    await openAboutAnOrder();

    for (const title of [issue, help]) {
      const group = await screen.findByRole("group", { name: title });
      const heading = within(group).getByText(title);
      expect(heading).toHaveClass("float-left", "w-full");
      expect(heading.nextElementSibling).toHaveClass("clear-both", "flex-wrap");
      expect(within(group).getAllByRole("button").length).toBeGreaterThan(1);
    }
  });

  it("sends what was chosen and written", async () => {
    fake.sendTicket.mockResolvedValue({ ok: false, error: "failed" });
    await openAboutAnOrder();
    const [issue, help] = [
      await screen.findByRole("group", { name: "What do you need help with?" }),
      await screen.findByRole("group", { name: "What would help? (optional)" }),
    ];
    fireEvent.click(within(issue).getByRole("button", { name: "Food or drink quality" }));
    fireEvent.click(within(help).getAllByRole("button")[0] as HTMLElement);
    fireEvent.change(screen.getByLabelText("Describe what happened"), {
      target: { value: "The toast was cold when I collected it." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send enquiry" }));

    await waitFor(() => expect(fake.sendTicket).toHaveBeenCalledTimes(1));
    expect(fake.sendTicket.mock.calls[0]?.[0].data).toMatchObject({
      category: "quality",
      orderId: ORDER,
      resolution: "explain",
      body: "The toast was cold when I collected it.",
    });
  });
});

describe("an enquiry about something that is not there yet", () => {
  // Both ways to get here: from an order, and as a follow-up of an earlier enquiry about one.
  const earlier = {
    ...makeTicket({ status: "closed" }),
    order: { id: ORDER, orderNo: "12250001", mode: "pickup", pickupNo: "A001", tableNo: null },
  };
  const WAYS = [
    {
      from: "an order",
      path: `/support/new?order=${ORDER}`,
      asks: "order",
      parent: null,
      loading: "Loading your order…",
      failed: "Mochi couldn't load this order. What you typed is kept. Please try again.",
      missing: "That order isn't available on this account or device.",
    },
    {
      from: "an earlier enquiry",
      path: `/support/new?follow=${TICKET}`,
      asks: "ticket",
      parent: TICKET,
      loading: "Loading your earlier enquiry…",
      failed: "Mochi couldn't load your earlier enquiry. What you typed is kept. Please try again.",
      missing: "This enquiry isn't available on this account or device.",
    },
  ];
  const chooseAndSend = async () => {
    tap("Food or drink quality");
    tap("Send enquiry");
    await waitFor(() => expect(sent()).toHaveLength(1));
  };

  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    signedInAs(MEMBER, makeAccount());
    fake.details.set(ORDER, detailOf(order));
    fake.ticket = earlier;
    fake.sendTicket.mockResolvedValue(SAVED);
  });

  it.each(WAYS)("is never sent without it, from $from", async ({ path, asks, parent, loading }) => {
    // The answer is on its way, but slow.
    let arrive = () => {};
    const slow = <Answer,>(answer: Answer) =>
      new Promise<Answer>((resolve) => (arrive = () => resolve(answer)));
    if (asks === "order") fake.details.set(ORDER, slow(detailOf(order)));
    else fake.ticket = slow(earlier);
    await open(path);
    expect(about()).toHaveTextContent(loading);
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await screen.findByText(
      "Mochi is still loading what this enquiry is about. Please send it again in a moment.",
    );
    expect(sent()).toEqual([]);

    act(() => arrive());
    await waitFor(() => expect(about()).toHaveTextContent("Order #A001"));
    expect(description()).toHaveValue(COMPLAINT);
    await chooseAndSend();
    expect(sent()[0]).toMatchObject({ orderId: ORDER, parent, body: COMPLAINT });
  });

  it.each(WAYS)("can be tried again when it fails, from $from", async (way) => {
    fake.trouble.set(way.asks, "fails");
    await open(way.path);
    await waitFor(() => expect(about()).toHaveTextContent(way.failed));
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await settle();
    expect(sent()).toEqual([]);

    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(about()).toHaveTextContent("Order #A001"));
    expect(description()).toHaveValue(COMPLAINT);
    await chooseAndSend();
    expect(sent()[0]).toMatchObject({ orderId: ORDER, parent: way.parent });
  });

  it.each(WAYS)("becomes a general one only when the customer says so, from $from", async (way) => {
    if (way.asks === "order") fake.details.clear();
    else fake.ticket = null;
    await open(way.path);
    await waitFor(() => expect(about()).toHaveTextContent(way.missing));
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await settle();
    expect(sent()).toEqual([]);

    fireEvent.click(screen.getByRole("link", { name: "Send a general enquiry instead" }));
    fireEvent.click(await screen.findByRole("button", { name: "Something else" }));
    expect(description()).toHaveValue(COMPLAINT);
    tap("Send enquiry");
    await waitFor(() => expect(sent()).toHaveLength(1));
    expect(sent()[0]).toMatchObject({ orderId: null, parent: null, body: COMPLAINT });
  });
});

describe("adding to an enquiry that is already open", () => {
  const more = (item: string) => {
    const buttons = screen.getAllByRole("button", { name: new RegExp(`: ${item}$`) });
    fireEvent.click(buttons.at(-1) as HTMLElement);
  };
  const inSheet = async (name: RegExp) => {
    const sheet = await screen.findByRole("dialog");
    fireEvent.click(within(sheet).getByRole("button", { name }));
  };

  beforeEach(() => {
    fake.sendTicket.mockResolvedValue({ ...SAVED, ok: false, error: "existing" });
  });

  it("keeps the items and the wish the customer chose", async () => {
    await openAboutAnOrder();
    tap("Missing item");
    more("Honey Milk Toast");
    more("Latte");
    tap("A refund review");
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await inSheet(/^Add to SUP-0001/);
    await waitFor(() => expect(added()).toHaveLength(1));
    expect(added()[0]).toMatchObject({ ticketId: TICKET, reopen: false });
    expect(added()[0].body).toBe(
      [
        COMPLAINT,
        "",
        "Affected items:",
        "• 1 × Honey Milk Toast",
        "• 1 × Latte (Iced · Large)",
        "",
        "Requested: A refund review",
      ].join("\n"),
    );
  });

  it("names them in the customer's language", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    await openAboutAnOrder();
    tap("缺少餐点");
    more("拿铁");
    fireEvent.change(screen.getByLabelText("请描述发生的情况"), {
      target: { value: "袋子里少了一杯拿铁，请帮忙查看。" },
    });
    tap("提交咨询");
    await inSheet(/SUP-0001/);
    await waitFor(() => expect(added()).toHaveLength(1));
    expect(added()[0].body).toContain("\n• 1 × 拿铁 (冰 · 大杯)");
    expect(added()[0].body).not.toMatch(/Latte|Affected/);
  });

  it("says which order each item is from when a visit had several", async () => {
    const [first, second] = [
      makeOrder({ id: ORDER, orderNo: "12250001", lines: [line(1, "Latte", "拿铁")] }),
      makeOrder({
        id: "33333333-3333-4333-8333-333333333334",
        orderNo: "12250002",
        lines: [line(3, "Honey Milk Toast", "蜂蜜牛奶吐司")],
      }),
    ];
    const visit = {
      id: "s1",
      tableNo: "A01",
      paid: false,
      paidAt: null,
      startedAt: 1,
      review: null,
    };
    const detail: OrderDetail = detailOf(first, visit);
    fake.details.set(ORDER, { ...detail, group: { ...detail.group, orders: [first, second] } });
    signedInAs(MEMBER, makeAccount());
    await open(`/support/new?order=${ORDER}`);
    tap("Wrong item");
    more("Honey Milk Toast");
    more("Honey Milk Toast");
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await inSheet(/^Add to SUP-0001/);
    await waitFor(() => expect(added()).toHaveLength(1));
    expect(added()[0].body).toBe(
      `${COMPLAINT}\n\nAffected items:\nOrder #12250002\n• 2 × Honey Milk Toast`,
    );
  });

  it("is not sent, and nothing is lost, when it all gets too long", async () => {
    await openAboutAnOrder();
    tap("Missing item");
    more("Latte");
    const long = "a".repeat(1990);
    describeIt(long);
    tap("Send enquiry");
    await inSheet(/^Add to SUP-0001/);
    await screen.findByText(
      "That is a little too long together with the affected items. Please shorten it.",
    );
    expect(added()).toEqual([]);
    expect(description()).toHaveValue(long);
  });

  it("keeps the form as it was when it fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    fake.sendMessage.mockRejectedValue(new Error("No connection"));
    await openAboutAnOrder();
    tap("Missing item");
    more("Latte");
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await inSheet(/^Add to SUP-0001/);
    await waitFor(() => expect(added()).toHaveLength(1));
    await settle();
    expect(description()).toHaveValue(COMPLAINT);
    expect(screen.getAllByTestId("item-qty").map((qty) => qty.textContent)).toEqual(["0", "1"]);
  });

  it("is up to the customer: a separate enquiry has the items in their own place", async () => {
    await openAboutAnOrder();
    tap("Missing item");
    more("Latte");
    describeIt(COMPLAINT);
    tap("Send enquiry");
    await screen.findByRole("dialog");
    fake.sendTicket.mockResolvedValue(SAVED);
    await inSheet(/^Send separately$/);
    await waitFor(() => expect(sent()).toHaveLength(2));
    expect(sent()[1]).toMatchObject({
      force: true,
      body: COMPLAINT,
      items: [{ orderId: ORDER, line: 1, qty: 1 }],
    });
    expect(added()).toEqual([]);
  });
});
