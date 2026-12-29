import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import type { DeliveryPlace, DeliveryRules } from "@/lib/delivery";
import type { Membership, MembershipRules } from "@/lib/membership";
import type { Notification, NotificationFeed } from "@/lib/notifications";
import type { HistoryPage, OrderDetail } from "@/lib/order-history";
import type {
  Account,
  GuestData,
  Order,
  SaveAddressResult,
  StaffAccess,
  TableCheck,
} from "@/lib/order-types";
import type { Branch } from "@/lib/pickup";
import type { TicketDetail, TicketList, TicketSummary } from "@/lib/support";
import { getRouter } from "@/router";
import { routeTree } from "@/routeTree.gen";
import { Route as rootRoute } from "@/routes/__root";

// The whole app runs in these tests: the real pages, tab bar, sheets, sign-in and store. Only what a
// test run has no access to is a stand-in: the server, the sign-in service, the live connection, the
// map and the camera. Nothing here reaches a network or a database.
const { fake, ask, NoMap } = vi.hoisted(() => {
  const fake = {
    session: null as { user: { id: string; email: string } } | null,
    listeners: new Set<(event: string, session: unknown) => void>(),
    /** What each member's account holds, by user id. */
    accounts: new Map<string, unknown>(),
    guest: null as unknown,
    /** Open table bills from before signing in, which the server still keeps under this browser's code. */
    guestBills: [] as unknown[],
    history: null as unknown,
    details: new Map<string, unknown>(),
    branches: [] as unknown[],
    rules: null as unknown,
    membershipRules: null as unknown,
    points: null as unknown,
    redemptions: null as unknown,
    feed: null as unknown,
    announcement: null as unknown,
    tickets: null as unknown,
    ticket: null as unknown,
    /** What does not work: questions to the server that fail or are never answered, or the "map". */
    trouble: new Map<string, "fails" | "silent">(),
    /** Everyone listening for the private signal that something of this customer's changed. */
    bells: new Set<(reason: "event") => void>(),
    qrText: "",
    checkTable: vi.fn(),
    linkBill: vi.fn(),
    searchAddress: vi.fn(),
    saveAddress: vi.fn(),
    deleteAddress: vi.fn(),
    placePickup: vi.fn(),
    sendTicket: vi.fn(),
    sendMessage: vi.fn(),
    readTicket: vi.fn(),
    readNotices: vi.fn(),
    photoLink: vi.fn(),
    sendFeedback: vi.fn(),
    saveProfile: vi.fn(),
    eraseProfile: vi.fn(),
    uploadPhoto: vi.fn(),
    /** The sign-in service checking an email and password. */
    signIn: vi.fn(),
    /** The sign-in service emailing a link for a new password, and saving that password. */
    sendLink: vi.fn(),
    savePassword: vi.fn(),
    joinMember: vi.fn(),
    /** Whether the staff pages open, if that is not simply up to the account's roles. */
    access: null as unknown,
    /** What the staff desk shows. */
    board: null as unknown,
    addMember: vi.fn(),
    cancelInvite: vi.fn(),
  };
  /** The server's answer to one kind of question, unless that is in trouble. */
  const ask =
    <Request, Answer>(what: string, answer: (request: Request) => Answer) =>
    async (request: Request): Promise<Answer> => {
      const trouble = fake.trouble.get(what);
      if (trouble === "silent") await new Promise(() => {});
      if (trouble) throw new Error(`No connection: ${what}`);
      return answer(request);
    };
  const NoMap = () => {
    if (fake.trouble.has("map")) throw new Error("The map could not be loaded");
    return null;
  };
  return { fake, ask, NoMap };
});
export { fake };

vi.mock("@/integrations/supabase/client", async () => {
  const { AuthRetryableFetchError } = await import("@supabase/supabase-js");
  const offline = (what: string) =>
    fake.trouble.has(what) ? new AuthRetryableFetchError(`No connection: ${what}`, 0) : null;
  const tell = (event: string) => {
    for (const listener of fake.listeners) listener(event, fake.session);
  };
  return {
    supabase: {
      auth: {
        onAuthStateChange(listener: (event: string, session: unknown) => void) {
          fake.listeners.add(listener);
          setTimeout(() => listener("INITIAL_SESSION", fake.session), 0);
          return {
            data: { subscription: { unsubscribe: () => fake.listeners.delete(listener) } },
          };
        },
        getSession: async () => {
          const error = offline("session");
          return { data: { session: error ? null : fake.session }, error };
        },
        signInWithPassword: fake.signIn,
        // Without a connection only this browser's own copy of the session can go.
        signOut: async ({ scope = "global" } = {}) => {
          const error = offline("signOut");
          if (!error || scope === "local") {
            fake.session = null;
            tell("SIGNED_OUT");
          }
          return { error };
        },
        resetPasswordForEmail: fake.sendLink,
        updateUser: fake.savePassword,
      },
    },
  };
});
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));
vi.mock("@/lib/member.functions", () => ({ joinMember: fake.joinMember }));
vi.mock("@/lib/staff.functions", async (original) => ({
  ...(await original<object>()),
  getStaffBoard: ask("board", () => fake.board),
  checkStaffAccess: ask("access", (): StaffAccess => {
    if (fake.access) return fake.access as StaffAccess;
    const { roles } = fake.accounts.get(fake.session?.user.id ?? "") as Account;
    return roles.length > 0 ? { access: "granted", roles } : { access: "denied" };
  }),
  addTeamMember: fake.addMember,
  cancelTeamInvite: fake.cancelInvite,
}));
vi.mock("@/lib/live-orders", async (original) => {
  const { useEffect } = await import("react");
  return {
    ...(await original<object>()),
    useLiveOrders(_: string | null, onRing: (reason: "event") => void) {
      useEffect(() => {
        fake.bells.add(onRing);
        return () => void fake.bells.delete(onRing);
      }, [onRing]);
      return true;
    },
  };
});
vi.mock("@/lib/orders.functions", async (original) => ({
  ...(await original<object>()),
  getBranches: ask("branches", () => fake.branches),
  getAccount: ask("account", () => fake.accounts.get(fake.session?.user.id ?? "")),
  getGuestOrders: ask("guest", () => fake.guest),
  getGuestBills: ask("guestBills", () => fake.guestBills),
  linkGuestBill: fake.linkBill,
  checkTable: fake.checkTable,
  placePickupOrder: fake.placePickup,
  placeGuestPickupOrder: fake.placePickup,
}));
vi.mock("@/lib/delivery.functions", async (original) => ({
  ...(await original<object>()),
  getDeliveryRules: ask("rules", () => fake.rules),
  searchAddress: fake.searchAddress,
  lookUpPosition: async () => ({ place: null }),
  saveAddress: fake.saveAddress,
  deleteAddress: fake.deleteAddress,
  syncDeliveries: async () => ({ changed: 0, now: Date.now() }),
  syncGuestDeliveries: async () => ({ changed: 0, now: Date.now() }),
}));
vi.mock("@/lib/membership.functions", async (original) => ({
  ...(await original<object>()),
  getMembershipRules: ask("membershipRules", () => fake.membershipRules),
  getPointsHistory: ask("points", () => fake.points),
  getRedemptions: ask("redemptions", () => fake.redemptions),
  saveProfile: fake.saveProfile,
  eraseProfile: fake.eraseProfile,
}));
vi.mock("@/lib/order-history.functions", async (original) => {
  const history = ask("history", () => fake.history);
  const detail = ask(
    "order",
    ({ data }: { data: { orderId: string } }) => fake.details.get(data.orderId) ?? null,
  );
  return {
    ...(await original<object>()),
    getOrderHistory: history,
    getGuestOrderHistory: history,
    getOrderDetail: detail,
    getGuestOrderDetail: detail,
  };
});
vi.mock("@/lib/notifications.functions", async (original) => ({
  ...(await original<object>()),
  getNotifications: ask("feed", () => fake.feed),
  getGuestNotifications: ask("feed", () => fake.feed),
  markNotificationsRead: fake.readNotices,
  markGuestNotificationsRead: fake.readNotices,
  getAnnouncement: ask("announcement", () => fake.announcement),
  getGuestAnnouncement: ask("announcement", () => fake.announcement),
}));
vi.mock("@/lib/support.functions", async (original) => ({
  ...(await original<object>()),
  getTickets: ask("tickets", () => fake.tickets),
  getGuestTickets: ask("tickets", () => fake.tickets),
  getTicket: ask("ticket", () => fake.ticket),
  getGuestTicket: ask("ticket", () => fake.ticket),
  sendTicket: fake.sendTicket,
  sendGuestTicket: fake.sendTicket,
  sendTicketMessage: fake.sendMessage,
  sendGuestTicketMessage: fake.sendMessage,
  readTicket: fake.readTicket,
  readGuestTicket: fake.readTicket,
  getTicketPhoto: fake.photoLink,
  getGuestTicketPhoto: fake.photoLink,
  sendFeedback: fake.sendFeedback,
  sendGuestFeedback: fake.sendFeedback,
  uploadTicketPhoto: fake.uploadPhoto,
  uploadGuestTicketPhoto: fake.uploadPhoto,
}));
vi.mock("@/components/AddressMap", () => ({ default: NoMap }));
vi.mock("@/components/TrackMap", () => ({ default: NoMap }));
vi.mock("jsqr", () => ({ default: () => ({ data: fake.qrText }) }));

export const MEMBER = "99999999-9999-4999-8999-999999999999";
export const OTHER_MEMBER = "88888888-8888-4888-8888-888888888888";

export const klcc: Branch = {
  id: "11111111-1111-4111-8111-111111111111",
  code: "KLCC",
  name: { en: "Mochi's KLCC", zh: "麻薯 KLCC 店" },
  address: { en: "Jalan Ampang", zh: "安邦路" },
  lat: 3.158,
  lng: 101.712,
  opensAt: 0,
  closesAt: 24 * 60,
  prepMinutes: 15,
  active: true,
  fictional: true,
  unavailable: [],
};
const rules: DeliveryRules = {
  minOrder: 20,
  freeFrom: 40,
  maxKm: 8,
  roadFactor: 1.3,
  minutesPerKm: 3,
  bufferMinutes: 5,
  etaSpreadMinutes: 10,
  tiers: [{ upToKm: 8, fee: 3 }],
};
const membershipRules: MembershipRules = {
  tiers: [
    {
      code: "little",
      rank: 1,
      name: { en: "Little Bear", zh: "小熊" },
      upgrade: 0,
      renewal: 0,
      multiplier: 1,
      months: 0,
      birthday: null,
      monthly: null,
    },
  ],
  rewards: [],
  reminderDays: 30,
  expiryMonths: 12,
  soonDays: 30,
};
const membership: Membership = {
  memberCode: "MB-0001",
  avatar: "bear1",
  fullName: null,
  dob: null,
  since: "2026-01-01T00:00:00Z",
  tier: "little",
  started: "2026-01-01T00:00:00Z",
  expires: null,
  rollingSpend: 0,
  renewalSpend: 0,
  pending: 0,
  expiring: 0,
  expiringAt: null,
  event: null,
};
/** A member with nothing in their account yet; each test sets only what it is about. */
export const makeAccount = (over: Partial<Account> = {}): Account => ({
  membership,
  displayName: "Mei Member",
  phone: null,
  points: 0,
  coupons: [],
  orders: [],
  bills: [],
  addresses: [],
  roles: [],
  ...over,
});
/** An address within reach of the KLCC branch. */
export const home: DeliveryPlace = {
  id: "77777777-7777-4777-8777-777777777777",
  label: "home",
  line: "Jalan Ampang",
  building: "Bear Tower",
  unit: "1-1",
  postcode: "50088",
  city: "Kuala Lumpur",
  state: "Kuala Lumpur",
  note: "",
  name: "Gina Guest",
  phone: "+60123456789",
  lat: 3.1535,
  lng: 101.713,
  isDefault: false,
};

/** An order as its own page gets it. */
export const detailOf = (
  order: Order,
  visit: OrderDetail["group"]["visit"] = null,
): OrderDetail => ({
  group: { key: visit?.id ?? order.id, at: order.placedAt, visit, orders: [order] },
  payments: [],
  points: [],
  coupons: [],
});

export const TICKET = "22222222-2222-4222-8222-222222222222";
/** The database's own times look like this; nothing in a test is newer than `now` below. */
const LATELY = "2026-06-15T11:30:00+08:00";
type Message = TicketDetail["messages"][number];
export const messageFrom = (author: Message["author"], over: Partial<Message> = {}): Message => ({
  id:
    author === "staff"
      ? "aaaaaaaa-0000-4000-8000-000000000002"
      : "aaaaaaaa-0000-4000-8000-000000000001",
  author,
  body: author === "staff" ? "We are sorry, a new one is on its way." : "My toast was cold.",
  at: author === "staff" ? LATELY : "2026-06-15T11:00:00+08:00",
  photos: [],
  ...over,
});
/** An enquiry about nothing in particular, with the customer's own first message; newest first. */
export const makeTicket = (
  over: Partial<TicketDetail["ticket"]> = {},
  messages: Message[] = [messageFrom("customer")],
): TicketDetail => ({
  ticket: {
    id: TICKET,
    reference: "SUP-0001",
    category: "quality",
    subject: "My toast was cold.",
    status: "submitted",
    createdAt: "2026-06-15T11:00:00+08:00",
    resolvedAt: null,
    closedAt: null,
    closeReason: null,
    resolution: null,
    preferred: null,
    readAt: "2026-06-15T11:00:00+08:00",
    reopenUntil: null,
    unread: 0,
    parent: null,
    followUps: [],
    ...over,
  },
  order: null,
  items: [],
  events: [],
  messages,
  now: new Date().toISOString(),
});
/** My Enquiries, with this many enquiries that have a reply waiting. */
export const makeTickets = (unread = 0, items: TicketSummary[] = []): TicketList => ({
  items,
  unread,
  unreadTickets: unread,
  total: items.length,
  now: new Date().toISOString(),
});
/** What the bell shows, all of it about enquiries. */
export const makeFeed = (unread = 0, items: Notification[] = []): NotificationFeed => ({
  items,
  counts: { all: unread, orders: 0, rewards: 0, promotions: 0, support: unread },
  now: new Date().toISOString(),
  nextCheck: null,
  expiresNext: null,
});

export const rememberBranch = () => window.localStorage.setItem("mochi-branch", klcc.id);
/** A guest who chose an address and ticked "Remember this address on this device". */
export const rememberAddress = () => {
  window.localStorage.setItem("mochi-delivery", JSON.stringify(home));
  window.localStorage.setItem("mochi-addresses", JSON.stringify([home]));
};
export const sitAt = (table: string, minutes: number) =>
  window.localStorage.setItem(
    "mochi-dining",
    JSON.stringify({ table, expiresAt: Date.now() + minutes * 60_000 }),
  );

/** Lets everything that is on its way arrive. */
export const settle = async () => {
  for (let turn = 0; turn < 3; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/** Something of this customer's changed at the server, so the app asks for it again. */
export const ringBell = async () => {
  act(() => {
    for (const ring of fake.bells) ring("event");
  });
  await settle();
};

/** Takes over the clock, so `pass` can skip the time the app waits for something. */
export const holdTheClock = () => vi.useFakeTimers({ now: Date.now(), shouldAdvanceTime: true });
export const pass = (ms: number) =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

/** The app goes to the background, or comes back. */
export const appIsHidden = async (hidden: boolean) => {
  vi.spyOn(document, "visibilityState", "get").mockReturnValue(hidden ? "hidden" : "visible");
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
  await settle();
};

type Opened = { url: () => string; back: () => void };

/** Loads the app in the browser tab. Calling it again is a refresh: what the tab keeps, stays. */
export async function open(path = "/", { skip = true } = {}): Promise<Opened> {
  cleanup();
  fake.listeners.clear();
  const history = createMemoryHistory({ initialEntries: [path] });
  // The app's own settings, except that nothing is asked for again by itself, which takes seconds.
  const { queryClient } = getRouter().options.context;
  const own = queryClient.getDefaultOptions();
  queryClient.setDefaultOptions({ ...own, queries: { ...own.queries, retry: false } });
  const router = createRouter({ routeTree, history, context: { queryClient } });
  render(<RouterProvider router={router} />);
  // The café's own people do not get the customers' launch screen.
  if (path.startsWith("/staff")) await screen.findByRole("main");
  else {
    const launchScreen = await screen.findByRole("button", { name: /^(Skip|跳过)/ });
    if (skip) fireEvent.click(launchScreen);
  }
  await settle();
  return { url: () => router.state.location.href, back: () => history.back() };
}

export const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
export const goTo = (tab: string) =>
  fireEvent.click(
    within(screen.getByTestId("tab-bar")).getByRole("link", { name: tab, hidden: true }),
  );

export const EMAIL = "member@example.test";
const sessionFor = (userId: string) => ({ user: { id: userId, email: EMAIL } });
/** This browser is already signed in when the app is opened. */
export const signedInAs = (userId: string, account: Account) => {
  fake.accounts.set(userId, account);
  fake.session = sessionFor(userId);
};
/** The sign-in service says who is here now: someone signed in, or (null) the session ended elsewhere. */
export const sessionBecomes = async (userId: string | null) => {
  act(() => {
    fake.session = userId ? sessionFor(userId) : null;
    for (const listener of fake.listeners) {
      listener(userId ? "SIGNED_IN" : "SIGNED_OUT", fake.session);
    }
  });
  await settle();
};

// The first page a file opens brings the whole app with it, which takes seconds on a busy computer.
vi.setConfig({ testTimeout: 15_000 });

beforeEach(() => {
  // Lunchtime in Malaysia: just before midnight no branch can take an order any more.
  vi.setSystemTime(new Date("2026-06-15T12:00:00+08:00"));
  // The <html> page around the app is the browser's own here.
  Object.assign(rootRoute.options, { shellComponent: undefined });
  Element.prototype.scrollTo = () => {};
  window.localStorage.clear();
  window.sessionStorage.clear();
  fake.session = null;
  fake.accounts.clear();
  fake.accounts.set(MEMBER, makeAccount());
  fake.trouble.clear();
  fake.bells.clear();
  fake.guest = { orders: [], bills: [] } satisfies GuestData;
  fake.guestBills = [];
  fake.linkBill.mockReset();
  fake.history = { groups: [], more: false } satisfies HistoryPage;
  fake.details.clear();
  fake.branches = [klcc];
  fake.rules = rules;
  fake.membershipRules = membershipRules;
  fake.points = { entries: [], more: false };
  fake.redemptions = { entries: [], more: false };
  fake.feed = makeFeed();
  fake.announcement = null;
  fake.tickets = makeTickets();
  fake.ticket = null;
  fake.checkTable
    .mockReset()
    .mockImplementation(async ({ data }: { data: { table: string } }): Promise<TableCheck> =>
      data.table === "A01" ? { ok: true, table: "A01", minutes: 180 } : { ok: false },
    );
  fake.searchAddress.mockReset().mockResolvedValue({ places: [] });
  // Like the database, it changes only an address that is in this member's account.
  fake.saveAddress
    .mockReset()
    .mockImplementation(
      async ({
        data: { place },
      }: {
        data: { place: DeliveryPlace };
      }): Promise<SaveAddressResult> => {
        const account = fake.accounts.get(fake.session?.user.id ?? "") as Account;
        if (place.id && !account.addresses.some((a) => a.id === place.id)) {
          return { ok: false, error: "address_required" };
        }
        const saved = { ...place, id: place.id ?? window.crypto.randomUUID() };
        const others = account.addresses.filter((a) => a.id !== saved.id);
        fake.accounts.set(fake.session?.user.id ?? "", {
          ...account,
          addresses: [saved, ...others],
        });
        return { ok: true, place: saved };
      },
    );
  fake.deleteAddress.mockReset().mockResolvedValue({ ok: true });
  fake.placePickup.mockReset();
  fake.sendTicket.mockReset();
  fake.sendMessage.mockReset().mockResolvedValue({ ok: true, reopened: false });
  fake.readTicket.mockReset().mockResolvedValue(true);
  fake.readNotices.mockReset().mockResolvedValue(undefined);
  fake.photoLink.mockReset().mockResolvedValue(null);
  fake.sendFeedback.mockReset().mockResolvedValue(true);
  fake.saveProfile.mockReset().mockResolvedValue("saved");
  fake.eraseProfile.mockReset();
  fake.uploadPhoto.mockReset();
  fake.signIn.mockReset();
  fake.sendLink.mockReset().mockResolvedValue({ error: null });
  fake.savePassword.mockReset().mockResolvedValue({ error: null });
  fake.access = null;
  fake.joinMember.mockReset().mockResolvedValue("member");
  fake.board = { allowed: false };
  fake.addMember.mockReset();
  fake.cancelInvite.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
});
