import { onlineManager } from "@tanstack/react-query";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Bill } from "@/lib/order-types";

import {
  detailOf,
  fake,
  holdTheClock,
  home,
  klcc,
  makeAccount,
  makeFeed,
  makeTicket,
  makeTickets,
  MEMBER,
  messageFrom,
  open,
  pass,
  rememberAddress,
  rememberBranch,
  ringBell,
  settle,
  signedInAs,
  sitAt,
  tap,
  TICKET,
} from "./app";
import { makeOrder } from "./order-fixture";

// Whatever a page asks the server for can be there, not be there, or not come at all. These are three
// different things to say to a customer, and only the last one is worth trying again.

const ORDER = "33333333-3333-4333-8333-333333333333";
const PROMOTION = "44444444-4444-4444-8444-444444444444";
const toast = {
  key: "x",
  dishId: "honey-toast",
  choices: {},
  qty: 1,
  unitPrice: 18,
  name: { en: "Honey Milk Toast", zh: "蜂蜜牛奶吐司" },
};
const pickup = makeOrder({
  id: ORDER,
  mode: "pickup",
  tableNo: null,
  sessionId: null,
  status: "preparing",
  payment: "paid",
  paymentMethod: "card",
  paidAt: Date.parse("2026-06-15T11:50:00+08:00"),
  collectAt: Date.parse("2026-06-15T12:15:00+08:00"),
  branchId: klcc.id,
  pickupNo: "A001",
  lines: [toast],
  subtotal: 18,
  total: 18,
});
const delivery = makeOrder({
  ...pickup,
  mode: "delivery",
  pickupNo: null,
  collectAt: null,
  deliveryFee: 3,
  total: 21,
  delivery: {
    address: home,
    lat: home.lat,
    lng: home.lng,
    km: 1,
    pref: "door",
    etaMinutes: { min: 20, max: 30 },
    etaFrom: Date.parse("2026-06-15T12:20:00+08:00"),
    etaTo: Date.parse("2026-06-15T12:30:00+08:00"),
    prepMinutes: 15,
    travelMinutes: 4,
    simulated: true,
    rider: null,
    stageAt: Date.parse("2026-06-15T11:55:00+08:00"),
    trouble: null,
  },
});
const visit: Bill = {
  id: "s1",
  table: "A01",
  paid: false,
  accessExpiresAt: Date.parse("2026-06-15T13:00:00+08:00"),
  couponUsed: false,
};
const round = makeOrder({ lines: [toast], subtotal: 18, total: 18 });
const guestOrders = (...orders: unknown[]) => (fake.guest = { orders, bills: [visit] });
const inHistory = (order: typeof pickup) => detailOf(order).group;
const announcement = {
  id: PROMOTION,
  title_en: "A cosy festive preview",
  title_zh: "温馨节庆预览",
  summary_en: "Something warm.",
  summary_zh: "一点温暖。",
  body_en: "See you soon.",
  body_zh: "期待您的光临。",
  cta_path: "/menu",
  is_demo: true,
  starts_at: "2026-06-01T00:00:00+08:00",
  ends_at: "2026-07-01T00:00:00+08:00",
};

type Page = {
  page: string;
  path: string;
  /** What it asks the server for. */
  asks: string;
  member?: boolean;
  /** What this device remembers when the page is opened. */
  device?: () => void;
  /** Puts something at the server for the page to show, which is on the page as `shows`. */
  fill: () => void;
  shows: string;
  failed: string;
  /** What the page says when the answer is that there is nothing; `empty` where that takes more than no `fill`. */
  nothing?: string;
  empty?: () => void;
};
const PAGES: Page[] = [
  {
    page: "Store Selection",
    path: "/stores",
    asks: "branches",
    fill: () => {},
    shows: "Mochi's KLCC",
    failed: "Mochi couldn't load the stores. Please try again.",
    empty: () => (fake.branches = []),
    nothing: "No store is taking pickup orders at the moment. Please check back later.",
  },
  {
    page: "My Bill",
    path: "/bill",
    asks: "guest",
    device: () => sitAt("A01", 60),
    fill: () => guestOrders(round),
    shows: "Honey Milk Toast",
    failed: "Mochi couldn't load your bill. Your orders are not affected. Please try again.",
    nothing: "Nothing ordered yet",
  },
  {
    page: "Delivery Address",
    path: "/delivery-address",
    asks: "account",
    member: true,
    fill: () => fake.accounts.set(MEMBER, makeAccount({ addresses: [home] })),
    shows: "Bear Tower",
    failed: "Mochi couldn't load your saved addresses. Try again, or add an address below.",
    nothing: "New address",
  },
  {
    page: "My Enquiries",
    path: "/support",
    asks: "tickets",
    fill: () => {
      const { ticket } = makeTicket();
      fake.tickets = makeTickets(0, [
        { ...ticket, at: ticket.createdAt, order: null, preview: null },
      ]);
    },
    shows: "SUP-0001",
    failed: "Mochi couldn't load your enquiries. Please try again.",
    nothing: "No enquiries here yet.",
  },
  {
    page: "an enquiry",
    path: `/support/${TICKET}`,
    asks: "ticket",
    fill: () => (fake.ticket = makeTicket()),
    shows: "My toast was cold.",
    failed: "Mochi couldn't open this enquiry. Please try again.",
    nothing: "This enquiry isn't available on this account or device.",
  },
  {
    page: "Orders",
    path: "/orders",
    asks: "history",
    fill: () => (fake.history = { groups: [inHistory(pickup)], more: false }),
    shows: "Honey Milk Toast",
    failed: "Mochi couldn't fetch your orders. Check your connection and try again.",
    nothing: "Nothing in progress",
  },
  {
    page: "order details",
    path: `/order/${ORDER}`,
    asks: "order",
    fill: () => fake.details.set(ORDER, detailOf(pickup)),
    shows: "Honey Milk Toast",
    failed: "Mochi can't open this order right now. Please try again in a moment.",
    nothing: "We couldn't find this order.",
  },
  {
    page: "a receipt",
    path: `/receipt/${ORDER}`,
    asks: "order",
    fill: () => fake.details.set(ORDER, detailOf(pickup)),
    shows: "Demo receipt",
    failed: "Mochi couldn't prepare this receipt. Please try again.",
    nothing: "We couldn't find this order.",
  },
  {
    page: "pick-up tracking",
    path: `/pickup/${ORDER}`,
    asks: "guest",
    fill: () => guestOrders(pickup),
    shows: "A001",
    failed: "Mochi can't open this order right now. Please try again in a moment.",
    nothing: "We couldn't find this order.",
  },
  {
    page: "delivery tracking",
    path: `/delivery/${ORDER}`,
    asks: "guest",
    fill: () => guestOrders(delivery),
    shows: "Bear Tower",
    failed: "Mochi can't open this order right now. Please try again in a moment.",
    nothing: "We couldn't find this order.",
  },
  {
    page: "Notifications",
    path: "/notifications",
    asks: "feed",
    fill: () =>
      (fake.feed = makeFeed(0, [
        {
          id: "bbbbbbbb-0000-4000-8000-000000000001",
          category: "orders",
          event_type: "pickup_ready",
          payload: { orderId: ORDER, number: "A001", branch: { en: "KLCC", zh: "KLCC" } },
          read_at: "2026-06-15T11:00:00+08:00",
          at: "2026-06-15T10:00:00+08:00",
          expires_at: "2026-07-15T10:00:00+08:00",
          announcement: false,
        },
      ])),
    shows: "A001",
    failed: "Mochi couldn’t load your notifications. Please try again.",
    nothing: "Nothing here yet. Mochi will keep your updates here.",
  },
  {
    page: "an announcement",
    path: `/promotions/${PROMOTION}`,
    asks: "announcement",
    fill: () => (fake.announcement = announcement),
    shows: "A cosy festive preview",
    failed: "Mochi couldn’t load this announcement. Please try again.",
    nothing: "This announcement has ended or is unavailable.",
  },
  {
    page: "My Coupons",
    path: "/coupons",
    asks: "account",
    member: true,
    fill: () =>
      fake.accounts.set(
        MEMBER,
        makeAccount({ coupons: [{ id: "c1", amountOff: 5, minSpend: 25, usedAt: null }] }),
      ),
    shows: "RM 5",
    failed: "Mochi couldn't load your coupons. Please try again.",
    nothing: "No coupons in this section yet",
  },
  {
    page: "Points History",
    path: "/points",
    asks: "points",
    member: true,
    fill: () =>
      (fake.points = {
        entries: [
          {
            id: "p1",
            type: "earn",
            points: 40,
            reason: "welcome",
            date: "2026-06-01T00:00:00+08:00",
            expires: null,
            orderId: null,
            orderNo: null,
            mode: null,
          },
        ],
        more: false,
      }),
    shows: "Welcome reward",
    failed: "Mochi couldn't load your points history. Please try again.",
    nothing: "Your points story starts here. Place an order to earn points.",
  },
  {
    page: "past redemptions",
    path: "/rewards?tab=history",
    asks: "redemptions",
    member: true,
    fill: () =>
      (fake.redemptions = {
        entries: [
          {
            id: "r1",
            title: { en: "Free topping", zh: "免费加料" },
            points: 60,
            date: "2026-06-01T00:00:00+08:00",
            couponId: "c1",
          },
        ],
        more: false,
      }),
    shows: "Free topping",
    failed: "Mochi couldn't load your redemption history. Please try again.",
    nothing: "You haven't redeemed any points yet",
  },
  {
    page: "Membership",
    path: "/membership",
    asks: "account",
    member: true,
    fill: () => {},
    shows: "MB-0001",
    failed: "We couldn't load your membership. Please try again.",
  },
  {
    page: "Personal info",
    path: "/profile",
    asks: "account",
    member: true,
    fill: () => {},
    shows: "Full name",
    failed: "We couldn't load your membership. Please try again.",
  },
];

const start = async ({ path, member, device }: Page) => {
  device?.();
  if (member) fake.session = { user: { id: MEMBER, email: "member@example.test" } };
  return open(path);
};
/** What a customer can read. */
const text = () => document.getElementById("phone-frame")?.textContent ?? "";
const says = (words: string) => waitFor(() => expect(text()).toContain(words));
const OFFLINE = "You're offline. This will load by itself once you're connected again.";
const OUT_OF_DATE = "Mochi couldn't check for updates, so this may be out of date.";

// Pages report what went wrong to the console as well.
beforeEach(() => void vi.spyOn(console, "error").mockImplementation(() => {}));
afterEach(() => onlineManager.setOnline(true));

describe.each(PAGES)("$page", (page) => {
  it("says that it could not be loaded, and loads after trying again", async () => {
    page.fill();
    fake.trouble.set(page.asks, "fails");
    await start(page);
    await says(page.failed);
    // Not loading any more, and nothing that sounds as if there were none.
    expect(text()).not.toMatch(/Loading/);
    if (page.nothing) expect(text()).not.toContain(page.nothing);
    expect(text()).not.toContain(page.shows);

    fake.trouble.clear();
    tap("Try again");
    await says(page.shows);
    expect(text()).not.toContain(page.failed);
  });

  it("says so in Chinese to a customer who reads Chinese", async () => {
    window.localStorage.setItem("mochi-lang", "zh");
    page.fill();
    fake.trouble.set(page.asks, "fails");
    await start(page);
    const again = await screen.findByRole("button", { name: "重试" });
    // The name of the café's bear is the same in both languages.
    const message = again.parentElement?.textContent?.replaceAll("Mochi", "");
    expect(message).toMatch(/^[^A-Za-z]{8,}$/);
    expect(text()).not.toMatch(/加载中|正在加载/);
  });

  it("waits for the connection while offline, and then loads by itself", async () => {
    page.fill();
    onlineManager.setOnline(false);
    await start(page);
    await says(OFFLINE);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    if (page.nothing) expect(text()).not.toContain(page.nothing);

    act(() => onlineManager.setOnline(true));
    await says(page.shows);
    expect(text()).not.toContain(OFFLINE);
  });

  it("stops waiting for a server that never answers", async () => {
    holdTheClock();
    page.fill();
    fake.trouble.set(page.asks, "silent");
    await start(page);
    expect(text()).toMatch(/Loading/);

    await pass(15_000);
    await says(page.failed);
    fake.trouble.clear();
    tap("Try again");
    await says(page.shows);
  });
});

describe.each(PAGES.filter((page) => page.nothing))("$page", (page) => {
  it("says that there is nothing only when that is the answer", async () => {
    page.empty?.();
    await start(page);
    await says(page.nothing as string);
    expect(text()).not.toContain(page.failed);
  });
});

describe("a refresh that does not work", () => {
  const rounds = PAGES.filter(({ path }) =>
    ["/bill", "/orders", "/support", "/notifications", "/order/", "/pickup/", "/delivery/"].some(
      (p) => (p.endsWith("/") ? path.startsWith(p) : path === p),
    ),
  );
  it.each(rounds)("leaves $page as it was, and says it may be out of date", async (page) => {
    page.fill();
    await start(page);
    await says(page.shows);
    expect(text()).not.toContain(OUT_OF_DATE);

    fake.trouble.set(page.asks, "fails");
    await ringBell();
    await says(OUT_OF_DATE);
    expect(text()).toContain(page.shows);
    expect(text()).not.toContain(page.failed);

    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(text()).not.toContain(OUT_OF_DATE));
  });
});

describe("the rest of a long list", () => {
  const many = <Row,>(count: number, row: (n: number, at: string) => Row) =>
    Array.from({ length: count }, (_, i) =>
      row(count - i, new Date(Date.UTC(2026, 5, 15, 3, count - i)).toISOString()),
    );
  const { ticket } = makeTicket();
  const enquiries = (count: number, name: string) =>
    makeTickets(
      0,
      many(count, (n, at) => ({
        ...ticket,
        id: `22222222-2222-4222-8222-${String(n).padStart(12, "0")}`,
        reference: `${name}-${n}`,
        at,
        order: null,
        preview: null,
      })),
    );
  const messages = (count: number, name: string) =>
    makeTicket(
      {},
      many(count, (n, at) =>
        messageFrom("customer", { id: `${name}-${n}`, body: `${name} ${n}`, at }),
      ),
    );
  const notices = (count: number, name: string) =>
    makeFeed(
      0,
      many(count, (n, at) => ({
        id: `${name}-${n}`,
        category: "orders" as const,
        event_type: "pickup_ready",
        payload: { orderId: ORDER, number: `${name}-${n}`, branch: { en: "KLCC", zh: "KLCC" } },
        read_at: at,
        at,
        expires_at: "2026-07-15T10:00:00+08:00",
        announcement: false,
      })),
    );
  const pickups = (pickupNo: string, id: string, more: boolean) => ({
    groups: [inHistory(makeOrder({ ...pickup, id, pickupNo }))],
    more,
  });

  it.each([
    {
      page: "Orders",
      path: "/orders",
      asks: "history",
      first: () => (fake.history = pickups("NEW-1", ORDER, true)),
      next: () => (fake.history = pickups("OLD-1", PROMOTION, false)),
      more: "Load more",
    },
    {
      page: "Notifications",
      path: "/notifications",
      asks: "feed",
      first: () => (fake.feed = notices(21, "NEW")),
      next: () => (fake.feed = notices(1, "OLD")),
      more: "Load more",
    },
    {
      page: "My Enquiries",
      path: "/support",
      asks: "tickets",
      first: () => (fake.tickets = enquiries(21, "NEW")),
      next: () => (fake.tickets = enquiries(1, "OLD")),
      more: "Load more",
    },
    {
      page: "an enquiry",
      path: `/support/${TICKET}`,
      asks: "ticket",
      first: () => (fake.ticket = messages(31, "NEW")),
      next: () => (fake.ticket = messages(1, "OLD")),
      more: "Load earlier messages",
    },
  ])("can be asked for again when it does not come: $page", async (list) => {
    const FAILED = "Mochi couldn't load more. Please try again.";
    list.first();
    await open(list.path);
    await says("NEW");
    expect(text()).not.toContain(FAILED);

    fake.trouble.set(list.asks, "fails");
    tap(list.more);
    await says(FAILED);
    // What was there stays there.
    expect(text()).toContain("NEW");

    fake.trouble.clear();
    list.next();
    tap(list.more);
    await says("OLD");
    expect(text()).toContain("NEW");
    expect(text()).not.toContain(FAILED);
  });
});

describe("a link that was damaged on the way", () => {
  it.each([
    ["/order/not-an-order", "We couldn't find this order."],
    ["/receipt/not-an-order", "We couldn't find this order."],
    ["/support/not-an-enquiry", "This enquiry isn't available on this account or device."],
  ])("%s is not found, instead of failing for ever", async (path, missing) => {
    // The server refuses ids like these outright, which is not a problem with the connection.
    fake.trouble.set("order", "fails");
    fake.trouble.set("ticket", "fails");
    await open(path);
    await says(missing);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});

describe("the search on Store Selection", () => {
  it("says when nothing matches, which is not the same as no stores", async () => {
    await open("/stores");
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "Penang" } });
    await says("No store matches your search.");
    expect(text()).not.toContain("No store is taking pickup orders");
  });
});

describe("the menu, for a customer who chose where to order before", () => {
  const add = () => tap("Add Honey Milk Toast");
  const checkOut = () => fireEvent.click(screen.getByTestId("checkout-button"));
  const chooseAgain = /Choose a (pickup store|delivery address)/;

  it.each([
    [
      "store",
      "/menu?mode=pickup",
      "branches",
      rememberBranch,
      "Mochi couldn't load the stores. Please try again.",
    ],
    [
      "address",
      "/menu?mode=delivery",
      "rules",
      rememberAddress,
      "Mochi couldn't check delivery to this address. Please try again.",
    ],
  ])("says when their %s cannot be checked, and does not ask for it again", async (...given) => {
    const [, path, asks, remember, failed] = given;
    remember();
    fake.trouble.set(asks, "fails");
    const app = await open(path);
    await says(failed);
    expect(text()).not.toMatch(chooseAgain);

    // Checkout says why it cannot go on, instead of doing nothing or leaving the page.
    add();
    add();
    checkOut();
    await waitFor(() => expect(document.body.textContent?.split(failed).length).toBeGreaterThan(2));
    expect(app.url()).toBe(path);
    expect(screen.queryByRole("dialog")).toBeNull();

    fake.trouble.clear();
    fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0] as HTMLElement);
    await says("Mochi's KLCC");
    checkOut();
    // The cart was kept all along.
    expect(await screen.findByRole("dialog")).toHaveTextContent("Honey Milk Toast");
  });
});

describe("a member's page while their account cannot be loaded", () => {
  it("does not say at checkout that they have no coupons", async () => {
    fake.trouble.set("account", "fails");
    signedInAs(
      MEMBER,
      makeAccount({ coupons: [{ id: "c1", amountOff: 5, minSpend: 25, usedAt: null }] }),
    );
    rememberBranch();
    await open("/menu?mode=pickup");
    tap("Add Honey Milk Toast");
    tap("Add Honey Milk Toast");
    fireEvent.click(screen.getByTestId("checkout-button"));
    const sheet = await screen.findByRole("dialog");
    expect(sheet).toHaveTextContent("Mochi couldn't load your coupons. Please try again.");
    expect(sheet).not.toHaveTextContent("No coupons");

    fake.trouble.clear();
    fireEvent.click(within(sheet).getByRole("button", { name: "Try again" }));
    expect(await within(sheet).findByTestId("coupon-option")).toHaveTextContent("RM 5");
  });

  it("shows no made-up numbers on Me", async () => {
    fake.trouble.set("account", "fails");
    signedInAs(MEMBER, makeAccount({ points: 40 }));
    await open("/me");
    await says("We couldn't load your membership. Please try again.");
    for (const stat of screen.getAllByTestId(/^stat-/)) expect(stat).toHaveTextContent("–");

    fake.trouble.clear();
    tap("Try again");
    await waitFor(() => expect(screen.getAllByTestId(/^stat-/)[0]).toHaveTextContent("40"));
  });

  it("offers no reward that could not be paid for", async () => {
    fake.trouble.set("membershipRules", "fails");
    signedInAs(MEMBER, makeAccount());
    await open("/rewards");
    await says("Mochi couldn't load the rewards. Please try again.");
  });
});

describe("a map that does not load", () => {
  it("leaves the address form, and what was typed there, alone", async () => {
    fake.trouble.set("map", "fails");
    await open("/delivery-address");
    await says("The map couldn't load. Search for your address or use your location instead.");
    const street = screen.getByLabelText("Street address");
    fireEvent.change(street, { target: { value: "Jalan Ampang" } });
    await settle();
    expect(street).toHaveValue("Jalan Ampang");
  });

  it("leaves the status of a delivery on the page", async () => {
    fake.trouble.set("map", "fails");
    guestOrders(makeOrder({ ...delivery, status: "on_the_way" }));
    await open(`/delivery/${ORDER}`);
    await says("The map couldn't load. Your order status is still up to date.");
    expect(text()).toContain("Bear Tower");
  });
});

describe("an enquiry that a guest has open", () => {
  it("stays on screen when the app only then learns where to listen for changes", async () => {
    // That is a hash of the guest's private code, and a slow phone may take longer for it than for the page.
    const { subtle } = window.crypto;
    const hash = subtle.digest.bind(subtle);
    const waiting: (() => void)[] = [];
    vi.spyOn(subtle, "digest").mockImplementation(async (...of) => {
      await new Promise<void>((done) => waiting.push(done));
      return hash(...of);
    });
    fake.ticket = makeTicket({}, [messageFrom("customer", { body: "My latte was cold." })]);
    await open(`/support/${TICKET}`);
    const message = await screen.findByText("My latte was cold.");
    expect(waiting).not.toHaveLength(0);

    for (const done of waiting) done();
    await settle();
    expect(message).toBeInTheDocument();
  });
});
