import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useAuth } from "./auth";
import { addToCart, parseLineKey, removeFromCart, type Cart } from "./cart";
import {
  readSavedPlace,
  readSavedPlaces,
  type DeliveryDetails,
  type DeliveryPlace,
  type DeliveryRules,
  type DemoTrouble,
} from "./delivery";
import {
  cancelDelivery as cancelDeliveryFn,
  cancelGuestDelivery,
  deleteAddress,
  getDeliveryRules,
  payDelivery as payDeliveryFn,
  payGuestDelivery,
  placeDeliveryOrder,
  placeGuestDeliveryOrder,
  reviewGuestOrder,
  reviewOrder as reviewOrderFn,
  saveAddress as saveAddressFn,
  syncDeliveries,
  syncGuestDeliveries,
} from "./delivery.functions";
import { currentBill, readSavedDining, type Dining } from "./dining";
import {
  FALLBACK_POLL_MS,
  guestTopic as guestTopicFor,
  memberTopic,
  STALE_ON_JOIN_MS,
  useLiveOrders,
  type RingReason,
} from "./live-orders";
import { inTime, useLoad, type Load } from "./load";
import {
  allDishes,
  toOnlineMode,
  type DeliveryWhen,
  type OnlineMode,
  type PaymentMethod,
} from "./menu";
import type { HistoryFilter, HistoryPage, OrderDetail } from "./order-history";
import {
  getGuestOrderDetail,
  getGuestOrderHistory,
  getOrderDetail,
  getOrderHistory,
  reviewGuestVisit,
  reviewVisit as reviewVisitFn,
} from "./order-history.functions";
import {
  inProgress,
  type Bill,
  type CancelReason,
  type CancelResult,
  type GuestBill,
  type LinkBillResult,
  type Order,
  type PayResult,
  type PickupDetails,
  type PlaceOrderResult,
  type ReviewResult,
  type SaveAddressResult,
  type SyncResult,
} from "./order-types";
import {
  cancelGuestPickup,
  cancelPickup as cancelPickupFn,
  checkTable,
  getAccount,
  getBranches,
  getGuestBills,
  getGuestOrders,
  linkGuestBill,
  payGuestPickup,
  payPickup as payPickupFn,
  placeGuestOrder,
  placeGuestPickupOrder,
  placeOrder as placeOrderFn,
  placePickupOrder,
} from "./orders.functions";
import type { Branch } from "./pickup";
import { readSavedCart, type Coupon, type OrderLine } from "./pricing";
import { SUPPORT_REQUEST_KEY } from "./support";

export type { Order } from "./order-types";
export type { Coupon, OrderLine } from "./pricing";

/** Whether this device may order at the table it scanned; if not, the words that say why. */
type EnterResult =
  { ok: true; tableNo: string } | { ok: false; error: "tableUnavailable" | "tableCheckFailed" };

type Store = {
  membership: import("./membership").Membership | null;
  cart: Cart;
  /** A member's saved orders, or the orders a guest placed from this browser; newest first. */
  orders: Order[];
  /** null for a guest or while the account is loading. */
  points: number | null;
  /** null for a guest or while the account is loading. */
  coupons: Coupon[] | null;
  displayName: string | null;
  /** A member's saved mobile number, or the one a guest used last here; null when there is none. */
  phone: string | null;
  /** The name a guest used for their last pick-up order here; null for a member. */
  contactName: string | null;
  /** Changes when a member leaves, so the page on screen starts afresh without what they typed. */
  pageKey: number;
  isStaff: boolean;
  /** False while the customer's orders are still loading. */
  ordersReady: boolean;
  /**
   * How far the stores, the delivery rules and this customer's own orders got, see `LoadNote`; and
   * the bills from before they signed in, which are only asked for once they have.
   */
  loads: { branches: Load; rules: Load; orders: Load; guestBills: Load };
  /** True while order updates arrive live; while false they are checked on a timer instead. */
  live: boolean;
  /** Every pick-up branch; empty until loaded, see `loads`. */
  branches: Branch[];
  /** The branch this device picks up from, remembered between visits; null until one is chosen. */
  branch: Branch | null;
  /** True while a remembered branch can't be shown yet because the branches are not there. */
  branchPending: boolean;
  /** Picks the pick-up branch and takes the given cart lines (the ones it does not sell) out of the cart. */
  chooseBranch: (id: string, dropLines?: readonly string[]) => void;
  /** Ids of the branches this device marked as favourites. */
  favourites: string[];
  toggleFavourite: (id: string) => void;
  /** False until the browser's saved cart and table have been read. */
  loaded: boolean;
  /**
   * Pick-up or delivery, as last picked on this visit; null until the customer picks. It is never
   * guessed from a remembered branch or address. At a table, `dining` decides instead.
   */
  orderMode: OnlineMode | null;
  chooseMode: (mode: OnlineMode) => void;
  /** True while the customer is being asked how to order, see `OrderModeSheet`. */
  askingMode: boolean;
  setAskingMode: (asking: boolean) => void;
  /** The table this device is ordering at; null when not dining in. */
  dining: Dining | null;
  /** The branch that table is at. */
  tableBranch: Branch | null;
  /** This customer's own open bill at that table, once they have ordered. */
  bill: Bill | null;
  /** A member's open table bills from before they signed in here, which are not in their account. */
  guestBills: GuestBill[];
  /**
   * The one of those to ask about now, see `LinkBillSheet`; null when there is nothing to ask. It
   * `joins` the open bill the account already has at that table, if there is one.
   */
  askingBill: (GuestBill & { joins: boolean }) | null;
  /** Asks about that bill again. */
  askBill: (billId: string) => void;
  /** "Not now": the bill stays with this browser, and is asked about again after the next sign-in. */
  billLater: (billId: string) => void;
  /** Moves that bill into the member's account. Unless it says so, nothing has changed. */
  linkBill: (billId: string) => Promise<LinkBillResult>;
  /** True once after the table's time ran out on this device, until acknowledged. */
  diningEnded: boolean;
  ackDiningEnded: () => void;
  /** Checks a scanned table with the server and, when it is a real table that is switched on, starts dining in there. */
  enterTable: (code: string) => Promise<EnterResult>;
  /** Stops dining in on this device only. Orders and the bill are untouched. */
  leaveTable: () => void;
  /** Add or remove one serving of a cart line, named by its `lineKey`. */
  add: (key: string) => void;
  remove: (key: string) => void;
  /** The café's delivery rules (fees, minimum spend, how far); null until loaded, see `loads`. */
  deliveryRules: DeliveryRules | null;
  /** Where this device's delivery order goes; null until an address is chosen. */
  deliveryTo: DeliveryPlace | null;
  /**
   * Chooses (or clears) the delivery address. It is kept on this device only when `remember` is
   * set; `dropLines` are cart lines the delivering branch does not sell.
   */
  chooseDelivery: (
    place: DeliveryPlace | null,
    options?: { remember?: boolean; dropLines?: readonly string[] },
  ) => void;
  /** A member's saved addresses, or the ones a guest chose to keep on this device. */
  addresses: DeliveryPlace[];
  /**
   * Keeps an address: in the member's account, or on this device for a guest. With `remember`
   * false a guest's address is used once and kept nowhere.
   */
  saveAddress: (place: DeliveryPlace, remember: boolean) => Promise<SaveAddressResult>;
  removeAddress: (id: string) => Promise<boolean>;
  /** The server's clock minus this device's, so tracking does not depend on the device's time. */
  clockOffset: number;
  /**
   * Puts checked lines of an earlier order in the cart, added to what is there or in its place.
   * Only lines today's menu still has go in; prices are always today's.
   */
  refillCart: (lines: readonly { key: string; qty: number }[], replace: boolean) => void;
  /** Who the history below belongs to (a member id or this browser's guest code); null until known. */
  historyOwner: string | null;
  notificationGuestToken: string | null;
  notificationTopic: string | null;
  /** One page of this customer's own order history. */
  loadHistory: (filter: HistoryFilter, page: number) => Promise<HistoryPage>;
  /** One of this customer's own orders with its payments, points and coupon; null when it is not theirs. */
  loadOrderDetail: (orderId: string) => Promise<OrderDetail | null>;
  /** Rates a paid dining visit, once. */
  reviewVisit: (
    sessionId: string,
    rating: { food: number; experience: number; comment: string },
  ) => Promise<ReviewResult>;
  /**
   * Sends the cart to the server as a dine-in order for this device's table. The server prices it,
   * saves the order and the cart is emptied on success.
   */
  placeOrder: (when: DeliveryWhen, couponId: string | null) => Promise<PlaceOrderResult>;
  /**
   * Saves the cart as a pick-up order waiting for payment. The cart stays until the order is paid,
   * so a failed or abandoned payment can be tried again without ordering twice.
   */
  placePickup: (details: PickupDetails, couponId: string | null) => Promise<PlaceOrderResult>;
  /** Saves the cart as a delivery order waiting for payment; the cart stays until it is paid. */
  placeDelivery: (details: DeliveryDetails, couponId: string | null) => Promise<PlaceOrderResult>;
  /** Pays a waiting pick-up or delivery order with a simulated payment; `succeed` is the pretend outcome. */
  payOrder: (
    order: Pick<Order, "id" | "mode">,
    method: PaymentMethod,
    succeed: boolean,
  ) => Promise<PayResult>;
  /** Cancels a pick-up or delivery order before preparing starts; a paid one gets a demo refund. */
  cancelOrder: (
    order: Pick<Order, "id" | "mode">,
    reason?: CancelReason | null,
  ) => Promise<CancelResult>;
  /** Demo controls: moves a simulated delivery one step on, or lets something go wrong with it. The server decides whether it may. */
  advanceDelivery: (orderId: string, demo?: DemoTrouble) => Promise<boolean>;
  /** Rates a collected or delivered order, once. */
  reviewDelivery: (
    orderId: string,
    rating: { order: number; delivery: number; comment: string },
  ) => Promise<ReviewResult>;
};

const StoreContext = createContext<Store | null>(null);
const CART_KEY = "mochi-cart";
const GUEST_KEY = "mochi-guest";
const DINING_KEY = "mochi-dining";
const REQUEST_KEY = "mochi-order-request";
const BRANCH_KEY = "mochi-branch";
const FAVOURITES_KEY = "mochi-fav-branches";
/** A guest's name and number from their last pick-up order. A member's stay in their account. */
const CONTACT_KEY = "mochi-guest-contact";
/** Which member the details in this browser belong to, so they go when that member does. */
const MEMBER_KEY = "mochi-member";
const DELIVERY_KEY = "mochi-delivery";
const ADDRESSES_KEY = "mochi-addresses";
/** Kept in sessionStorage, unlike the rest: a new visit is asked again. */
const MODE_KEY = "mochi-mode";
/** The bills a member said "Not now" to; also only for this visit, and forgotten when they leave. */
const LATER_KEY = "mochi-bills-later";
const NO_PLACES: DeliveryPlace[] = [];
/** How often simulated deliveries are checked against the server's clock while one is on its way. */
const DELIVERY_SYNC_MS = 10_000;
const NO_BRANCHES: Branch[] = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NO_ORDERS: Order[] = [];
const NO_BILLS: Bill[] = [];
const NO_GUEST_BILLS: GuestBill[] = [];

export const accountKey = (userId: string) => ["account", userId] as const;
/** History pages and order details; refreshed together with the customer's live orders. */
export const HISTORY_KEY = ["order-history"] as const;
export const DETAIL_KEY = ["order-detail"] as const;
const guestKey = (token: string) => ["guest-orders", token] as const;
const guestBillsKey = (token: string) => ["guest-bills", token] as const;

/**
 * One id per distinct checkout, kept in the browser until that order is confirmed: tapping twice, or
 * trying again after a dropped connection, sends the same id and the server returns the first order.
 */
function savedRequest(): Record<string, unknown> | null {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(REQUEST_KEY) ?? "null");
    return typeof saved === "object" && saved !== null ? (saved as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function requestIdFor(signature: string): string {
  const saved = savedRequest();
  if (saved) {
    const { id, signature: was } = saved;
    if (typeof id === "string" && UUID.test(id) && was === signature) return id;
  }
  const id = window.crypto.randomUUID();
  window.localStorage.setItem(REQUEST_KEY, JSON.stringify({ id, signature }));
  return id;
}

const cartSignature = (cart: Cart) =>
  JSON.stringify(Object.entries(cart).sort(([a], [b]) => a.localeCompare(b)));

function readStrings(raw: string | null): string[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

type Contact = { name: string; phone: string };
function readContact(raw: string | null): Contact | null {
  try {
    const parsed: unknown = JSON.parse(raw ?? "null");
    if (typeof parsed !== "object" || parsed === null) return null;
    const { name, phone } = parsed as Record<string, unknown>;
    return typeof name === "string" && typeof phone === "string" ? { name, phone } : null;
  } catch {
    return null;
  }
}

// The cart, the table and a guest's private code are kept in this browser; a member's orders, points and
// coupons belong to their account.
export function StoreProvider({ children }: { children: ReactNode }) {
  const { user, ready } = useAuth();
  const queryClient = useQueryClient();
  const [cart, setCart] = useState<Cart>({});
  const [loaded, setLoaded] = useState(false);
  const [guestToken, setGuestToken] = useState<string | null>(null);
  const [dining, setDiningState] = useState<Dining | null>(null);
  const [diningEnded, setDiningEnded] = useState(false);
  const [orderMode, setOrderMode] = useState<OnlineMode | null>(null);
  const [askingMode, setAskingMode] = useState(false);
  const [billsLater, setBillsLater] = useState<string[]>([]);
  const [branchId, setBranchId] = useState<string | null>(null);
  const [favourites, setFavourites] = useState<string[]>([]);
  const [contact, setContact] = useState<Contact | null>(null);
  const [deliveryTo, setDeliveryTo] = useState<DeliveryPlace | null>(null);
  const [guestPlaces, setGuestPlaces] = useState<DeliveryPlace[]>(NO_PLACES);
  const [clockOffset, setClockOffset] = useState(0);

  // Browser storage is read after hydration so the server and first client render agree.
  useEffect(() => {
    setCart(readSavedCart(window.localStorage.getItem(CART_KEY)));
    const saved = window.localStorage.getItem(DINING_KEY);
    const active = readSavedDining(saved, Date.now());
    if (active) setDiningState(active);
    else if (saved) {
      // Left over from an earlier visit: forgotten here, while the bill itself stays as it is.
      window.localStorage.removeItem(DINING_KEY);
      setDiningEnded(true);
    }
    // The table used to be kept on its own, with no end; that copy is no longer read.
    window.localStorage.removeItem("mochi-table");
    let token = window.localStorage.getItem(GUEST_KEY);
    if (!token || !UUID.test(token)) {
      token = window.crypto.randomUUID();
      window.localStorage.setItem(GUEST_KEY, token);
    }
    setGuestToken(token);
    setOrderMode(toOnlineMode(window.sessionStorage.getItem(MODE_KEY)));
    setBillsLater(readStrings(window.sessionStorage.getItem(LATER_KEY)));
    setBranchId(window.localStorage.getItem(BRANCH_KEY));
    setFavourites(readStrings(window.localStorage.getItem(FAVOURITES_KEY)));
    // This copy used to hold members' details too, so it is no longer read.
    window.localStorage.removeItem("mochi-contact");
    setContact(readContact(window.localStorage.getItem(CONTACT_KEY)));
    setDeliveryTo(readSavedPlace(window.localStorage.getItem(DELIVERY_KEY)));
    setGuestPlaces(readSavedPlaces(window.localStorage.getItem(ADDRESSES_KEY)));
    setLoaded(true);
  }, []);

  useEffect(() => {
    if (loaded) window.localStorage.setItem(CART_KEY, JSON.stringify(cart));
  }, [cart, loaded]);

  const setDining = useCallback((next: Dining | null) => {
    setDiningState(next);
    if (next) window.localStorage.setItem(DINING_KEY, JSON.stringify(next));
    else window.localStorage.removeItem(DINING_KEY);
  }, []);

  // Dining in ends on this device when its time runs out; nothing is sent to the server for that.
  useEffect(() => {
    if (!dining) return;
    const end = () => {
      if (Date.now() < dining.expiresAt) return;
      setDining(null);
      setDiningEnded(true);
    };
    const timer = window.setTimeout(
      end,
      Math.min(Math.max(dining.expiresAt - Date.now(), 0), 2 ** 31 - 1),
    );
    // Timers are held back in a hidden tab, so the time is checked again when the customer returns.
    document.addEventListener("visibilitychange", end);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", end);
    };
  }, [dining, setDining]);

  const ackDiningEnded = useCallback(() => setDiningEnded(false), []);

  const keepLater = useCallback((change: (ids: string[]) => string[]) => {
    const next = change(readStrings(window.sessionStorage.getItem(LATER_KEY)));
    setBillsLater(next);
    window.sessionStorage.setItem(LATER_KEY, JSON.stringify(next));
  }, []);
  const billLater = useCallback(
    (id: string) => keepLater((ids) => [...ids.filter((x) => x !== id), id]),
    [keepLater],
  );
  const askBill = useCallback(
    (id: string) => keepLater((ids) => ids.filter((x) => x !== id)),
    [keepLater],
  );

  const chooseMode = useCallback((mode: OnlineMode | null) => {
    setOrderMode(mode);
    if (mode) window.sessionStorage.setItem(MODE_KEY, mode);
    else window.sessionStorage.removeItem(MODE_KEY);
  }, []);

  const askTable = useServerFn(checkTable);
  const enterTable = useCallback(
    async (code: string): Promise<EnterResult> => {
      try {
        const result = await inTime(askTable({ data: { table: code.slice(0, 64) } }));
        if (!result.ok) return { ok: false, error: "tableUnavailable" };
        const { table, tableNo, branchId, minutes } = result;
        setDining({ table, tableNo, branchId, expiresAt: Date.now() + minutes * 60_000 });
        setDiningEnded(false);
        // The table replaces an earlier pick, so when it ends the customer is asked again.
        chooseMode(null);
        return { ok: true, tableNo };
      } catch {
        return { ok: false, error: "tableCheckFailed" };
      }
    },
    [askTable, setDining, chooseMode],
  );
  const leaveTable = useCallback(() => setDining(null), [setDining]);

  // Pick-up branches are public and change rarely.
  const loadBranches = useServerFn(getBranches);
  const branchQuery = useQuery({
    queryKey: ["branches"],
    queryFn: () => inTime(loadBranches()),
    staleTime: 5 * 60_000,
  });
  const branches = branchQuery.data ?? NO_BRANCHES;
  const branchesLoad = useLoad(branchQuery);
  const branch = useMemo(
    () => branches.find((b) => b.id === branchId && b.active) ?? null,
    [branches, branchId],
  );
  const branchPending = branchId !== null && branchesLoad.state !== "ready";
  const tableBranch = useMemo(
    () => branches.find((b) => b.id === dining?.branchId) ?? null,
    [branches, dining?.branchId],
  );
  const chooseBranch = useCallback((id: string, dropLines: readonly string[] = []) => {
    setBranchId(id);
    window.localStorage.setItem(BRANCH_KEY, id);
    if (dropLines.length > 0) {
      setCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !dropLines.includes(k))));
    }
  }, []);
  const toggleFavourite = useCallback((id: string) => {
    setFavourites((prev) => {
      const next = prev.includes(id) ? prev.filter((f) => f !== id) : [...prev, id];
      window.localStorage.setItem(FAVOURITES_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const chooseDelivery = useCallback(
    (
      place: DeliveryPlace | null,
      options: { remember?: boolean; dropLines?: readonly string[] } = {},
    ) => {
      setDeliveryTo(place);
      if (place && options.remember) {
        window.localStorage.setItem(DELIVERY_KEY, JSON.stringify(place));
      } else window.localStorage.removeItem(DELIVERY_KEY);
      const drop = options.dropLines ?? [];
      if (drop.length > 0) {
        setCart((c) => Object.fromEntries(Object.entries(c).filter(([k]) => !drop.includes(k))));
      }
    },
    [],
  );

  // Delivery rules are public and change rarely.
  const loadRules = useServerFn(getDeliveryRules);
  const rulesQuery = useQuery({
    queryKey: ["delivery-rules"],
    queryFn: () => inTime(loadRules()),
    staleTime: 5 * 60_000,
  });
  const deliveryRules = rulesQuery.data ?? null;
  const rulesLoad = useLoad(rulesQuery);

  // Orders update live. One topic at a time: the member's own, or the one for this browser's guest code.
  const userId = user?.id;
  // Personal details belong to the member, not the device. They go when that member does: by signing
  // out here or in another tab, or because the session ended while the app was closed. The cart, the
  // store, the table and the order type stay.
  const member = useRef<string | null>(null);
  const [pageKey, setPageKey] = useState(0);
  useEffect(() => {
    if (!loaded) return;
    // The saved note says who was here last; until `ready` it is not known whether they still are.
    const before = member.current ?? (ready ? window.localStorage.getItem(MEMBER_KEY) : null);
    if (before && before !== userId) {
      window.localStorage.removeItem(MEMBER_KEY);
      window.localStorage.removeItem(CONTACT_KEY);
      window.localStorage.removeItem(SUPPORT_REQUEST_KEY);
      setContact(null);
      chooseDelivery(null);
      keepLater(() => []);
      // Only which order the cart became is kept, so paying it later still empties the cart.
      const request = savedRequest();
      if (request?.["orderId"]) {
        const { orderId, cartSig } = request;
        window.localStorage.setItem(REQUEST_KEY, JSON.stringify({ orderId, cartSig }));
      } else window.localStorage.removeItem(REQUEST_KEY);
      if (member.current) setPageKey((n) => n + 1);
    }
    member.current = userId ?? null;
    if (userId) window.localStorage.setItem(MEMBER_KEY, userId);
  }, [loaded, ready, userId, chooseDelivery, keepLater]);
  // Shown to guests only, once it is certain that nobody is signed in.
  const guestContact = ready && !userId ? contact : null;
  const [guestTopic, setGuestTopic] = useState<string | null>(null);
  useEffect(() => {
    if (!guestToken) return;
    let cancelled = false;
    void guestTopicFor(guestToken)
      .catch(() => null)
      .then((topic) => {
        if (!cancelled) setGuestTopic(topic);
      });
    return () => {
      cancelled = true;
    };
  }, [guestToken]);
  const liveTopic = userId ? memberTopic(userId) : ready && guestToken ? guestTopic : null;
  const ordersKey = userId ? accountKey(userId) : guestKey(guestToken ?? "");
  const onRing = useCallback(
    (reason: RingReason) => {
      if (reason === "joined") {
        // Just connected: reload only if what is shown is old enough to have missed a change.
        const state = queryClient.getQueryState(ordersKey);
        if (!state || state.fetchStatus !== "idle") return;
        if (Date.now() - state.dataUpdatedAt < STALE_ON_JOIN_MS) return;
      }
      void queryClient.invalidateQueries({ queryKey: ordersKey });
      void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
      void queryClient.invalidateQueries({ queryKey: DETAIL_KEY });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key is rebuilt each render from these two
    [queryClient, userId, guestToken],
  );
  const live = useLiveOrders(liveTopic, onRing);

  const loadAccount = useServerFn(getAccount);
  const accountQuery = useQuery({
    queryKey: accountKey(userId ?? "guest"),
    queryFn: () => inTime(loadAccount()),
    enabled: Boolean(userId),
    // Only while the live connection is unavailable: check again while an order is still being made.
    refetchInterval: (query) =>
      !live && query.state.data?.orders.some((o) => inProgress(o.status))
        ? FALLBACK_POLL_MS
        : false,
  });
  const accountLoad = useLoad(accountQuery);
  const mine = userId ? accountQuery.data : undefined;

  const loadGuestOrders = useServerFn(getGuestOrders);
  const guestQuery = useQuery({
    queryKey: guestKey(guestToken ?? ""),
    queryFn: () => inTime(loadGuestOrders({ data: { guestToken: guestToken ?? "" } })),
    enabled: ready && !userId && guestToken !== null,
    refetchInterval: (query) =>
      !live && query.state.data?.orders.some((o) => inProgress(o.status))
        ? FALLBACK_POLL_MS
        : false,
  });
  const guestLoad = useLoad(guestQuery);
  const guest = guestQuery.data;

  // What was ordered at a table before signing in still belongs to this browser's code, until the
  // member says that it goes to their account.
  const loadGuestBills = useServerFn(getGuestBills);
  const guestBillsQuery = useQuery({
    queryKey: guestBillsKey(guestToken ?? ""),
    queryFn: () => inTime(loadGuestBills({ data: { guestToken: guestToken ?? "" } })),
    enabled: Boolean(userId) && guestToken !== null,
    // The guest's live signal is closed to members, so such a bill is checked on a timer.
    refetchInterval: (query) => (query.state.data?.length ? FALLBACK_POLL_MS : false),
  });
  const guestBillsLoad = useLoad(guestBillsQuery);
  const guestBills = userId ? (guestBillsQuery.data ?? NO_GUEST_BILLS) : NO_GUEST_BILLS;

  const add = useCallback((key: string) => setCart((c) => addToCart(c, key)), []);
  const remove = useCallback((key: string) => setCart((c) => removeFromCart(c, key)), []);

  const sendOrder = useServerFn(placeOrderFn);
  const sendGuestOrder = useServerFn(placeGuestOrder);
  // One order at a time: a second tap while the first is on its way gets the first one's answer.
  const sending = useRef<Promise<PlaceOrderResult> | null>(null);
  const placeOrder = useCallback(
    (when: DeliveryWhen, couponId: string | null): Promise<PlaceOrderResult> => {
      if (sending.current) return sending.current;
      const run = async (): Promise<PlaceOrderResult> => {
        // Only a table's orders go this way; pick-up and delivery are placed, then paid.
        if (!dining) return { ok: false, error: "table_not_available" };
        const mode = "dinein";
        const { table } = dining;
        if (!userId && !guestToken) return { ok: false, error: "failed" };
        const lines = Object.entries(cart).sort(([a], [b]) => a.localeCompare(b));
        const requestId = requestIdFor(
          JSON.stringify([userId ?? guestToken, mode, table, when, couponId, lines]),
        );
        let result: PlaceOrderResult;
        if (userId) {
          result = await sendOrder({ data: { cart, mode, when, table, couponId, requestId } });
          // A refused coupon may have been used elsewhere, so the account is reloaded either way.
          await queryClient.invalidateQueries({ queryKey: accountKey(userId) });
          void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
        } else {
          result = await sendGuestOrder({
            data: { cart, mode, when, table, guestToken: guestToken ?? "", requestId },
          });
          await queryClient.invalidateQueries({ queryKey: guestKey(guestToken ?? "") });
          void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
        }
        if (result.ok) {
          window.localStorage.removeItem(REQUEST_KEY);
          setCart({});
          // Ordering again keeps the table open on this device for as long as the server allows.
          if (result.accessExpiresAt) {
            setDining({ ...dining, expiresAt: result.accessExpiresAt });
          }
        } else if (result.error === "table_not_available") {
          setDining(null);
        }
        return result;
      };
      const pending = run().finally(() => {
        sending.current = null;
      });
      sending.current = pending;
      return pending;
    },
    [cart, dining, guestToken, sendOrder, sendGuestOrder, queryClient, userId, setDining],
  );

  const refreshOrders = useCallback(async () => {
    void queryClient.invalidateQueries({ queryKey: HISTORY_KEY });
    void queryClient.invalidateQueries({ queryKey: DETAIL_KEY });
    await queryClient.invalidateQueries({
      queryKey: userId ? accountKey(userId) : guestKey(guestToken ?? ""),
    });
  }, [queryClient, userId, guestToken]);

  const sendLink = useServerFn(linkGuestBill);
  const linking = useRef<Promise<LinkBillResult> | null>(null);
  const linkBill = useCallback(
    (billId: string): Promise<LinkBillResult> => {
      if (linking.current) return linking.current;
      const run = async (): Promise<LinkBillResult> => {
        const failed = { ok: false, error: "failed" } as const;
        if (!userId || !guestToken) return failed;
        const result = await inTime(sendLink({ data: { billId, guestToken } })).catch(() => failed);
        // The account first, so its bill is there when the question goes away. The rest is asked for
        // again after a lost answer too: the bill may have moved all the same.
        const account = refreshOrders();
        if (result.ok) {
          await account;
          queryClient.setQueryData<GuestBill[]>(guestBillsKey(guestToken), (bills) =>
            bills?.filter((bill) => bill.id !== billId),
          );
        }
        void queryClient.invalidateQueries({ queryKey: guestBillsKey(guestToken) });
        return result;
      };
      const pending = run().finally(() => {
        linking.current = null;
      });
      linking.current = pending;
      return pending;
    },
    [userId, guestToken, sendLink, refreshOrders, queryClient],
  );

  const sendPickup = useServerFn(placePickupOrder);
  const sendGuestPickup = useServerFn(placeGuestPickupOrder);
  const placePickup = useCallback(
    (details: PickupDetails, couponId: string | null): Promise<PlaceOrderResult> => {
      if (sending.current) return sending.current;
      const run = async (): Promise<PlaceOrderResult> => {
        if (!userId && !guestToken) return { ok: false, error: "failed" };
        const cartSig = cartSignature(cart);
        const requestId = requestIdFor(
          JSON.stringify([userId ?? guestToken, "pickup", details, couponId, cartSig]),
        );
        if (!userId) {
          const next = { name: details.name.trim(), phone: details.phone.trim() };
          setContact(next);
          window.localStorage.setItem(CONTACT_KEY, JSON.stringify(next));
        }
        const result = userId
          ? await sendPickup({ data: { cart, pickup: details, couponId, requestId } })
          : await sendGuestPickup({
              data: { cart, pickup: details, guestToken: guestToken ?? "", requestId },
            });
        await refreshOrders();
        if (result.ok) {
          // Remember which order this cart became, so paying it later empties the cart.
          const saved = savedRequest();
          if (saved?.["id"] === requestId) {
            window.localStorage.setItem(
              REQUEST_KEY,
              JSON.stringify({ ...saved, orderId: result.order.id, cartSig }),
            );
          }
        }
        return result;
      };
      const pending = run().finally(() => {
        sending.current = null;
      });
      sending.current = pending;
      return pending;
    },
    [cart, guestToken, userId, sendPickup, sendGuestPickup, refreshOrders],
  );

  const sendDelivery = useServerFn(placeDeliveryOrder);
  const sendGuestDelivery = useServerFn(placeGuestDeliveryOrder);
  const placeDelivery = useCallback(
    (details: DeliveryDetails, couponId: string | null): Promise<PlaceOrderResult> => {
      if (sending.current) return sending.current;
      const run = async (): Promise<PlaceOrderResult> => {
        if (!userId && !guestToken) return { ok: false, error: "failed" };
        const cartSig = cartSignature(cart);
        const requestId = requestIdFor(
          JSON.stringify([userId ?? guestToken, "delivery", details, couponId, cartSig]),
        );
        // A guest's address has no account behind it: its device-only key is not sent.
        const delivery = userId ? details : { ...details, place: { ...details.place, id: null } };
        const result = userId
          ? await sendDelivery({ data: { cart, delivery, couponId, requestId } })
          : await sendGuestDelivery({
              data: { cart, delivery, guestToken: guestToken ?? "", requestId },
            });
        await refreshOrders();
        if (result.ok) {
          const saved = savedRequest();
          if (saved?.["id"] === requestId) {
            window.localStorage.setItem(
              REQUEST_KEY,
              JSON.stringify({ ...saved, orderId: result.order.id, cartSig }),
            );
          }
        }
        return result;
      };
      const pending = run().finally(() => {
        sending.current = null;
      });
      sending.current = pending;
      return pending;
    },
    [cart, guestToken, userId, sendDelivery, sendGuestDelivery, refreshOrders],
  );

  const sendPay = useServerFn(payPickupFn);
  const sendGuestPay = useServerFn(payGuestPickup);
  const sendDeliveryPay = useServerFn(payDeliveryFn);
  const sendGuestDeliveryPay = useServerFn(payGuestDelivery);
  const paying = useRef<Promise<PayResult> | null>(null);
  const payOrder = useCallback(
    (
      order: Pick<Order, "id" | "mode">,
      method: PaymentMethod,
      succeed: boolean,
    ): Promise<PayResult> => {
      if (paying.current) return paying.current;
      const run = async (): Promise<PayResult> => {
        if (!userId && !guestToken) return { ok: false, error: "failed" };
        const orderId = order.id;
        const delivery = order.mode === "delivery";
        const data = { orderId, method, succeed };
        const guestData = { ...data, guestToken: guestToken ?? "" };
        const result = userId
          ? await (delivery ? sendDeliveryPay({ data }) : sendPay({ data }))
          : await (delivery
              ? sendGuestDeliveryPay({ data: guestData })
              : sendGuestPay({ data: guestData }));
        await refreshOrders();
        if (result.ok) {
          const saved = savedRequest();
          if (saved?.["orderId"] === orderId) {
            window.localStorage.removeItem(REQUEST_KEY);
            // The cart is emptied only if it is still the one that was paid for.
            setCart((c) => (cartSignature(c) === saved["cartSig"] ? {} : c));
          }
        }
        return result;
      };
      const pending = run().finally(() => {
        paying.current = null;
      });
      paying.current = pending;
      return pending;
    },
    [
      guestToken,
      userId,
      sendPay,
      sendGuestPay,
      sendDeliveryPay,
      sendGuestDeliveryPay,
      refreshOrders,
    ],
  );

  const sendCancel = useServerFn(cancelPickupFn);
  const sendGuestCancel = useServerFn(cancelGuestPickup);
  const sendDeliveryCancel = useServerFn(cancelDeliveryFn);
  const sendGuestDeliveryCancel = useServerFn(cancelGuestDelivery);
  const cancelOrder = useCallback(
    async (
      order: Pick<Order, "id" | "mode">,
      reason: CancelReason | null = null,
    ): Promise<CancelResult> => {
      if (!userId && !guestToken) return { ok: false, error: "failed" };
      const orderId = order.id;
      const delivery = order.mode === "delivery";
      const guestData = { orderId, reason, guestToken: guestToken ?? "" };
      const result = userId
        ? await (delivery
            ? sendDeliveryCancel({ data: { orderId, reason } })
            : sendCancel({ data: { orderId, reason } }))
        : await (delivery
            ? sendGuestDeliveryCancel({ data: guestData })
            : sendGuestCancel({ data: guestData }));
      await refreshOrders();
      // A cancelled order is never handed back for the same checkout: the next try is a new order.
      if (result.ok && savedRequest()?.["orderId"] === orderId) {
        window.localStorage.removeItem(REQUEST_KEY);
      }
      return result;
    },
    [
      guestToken,
      userId,
      sendCancel,
      sendGuestCancel,
      sendDeliveryCancel,
      sendGuestDeliveryCancel,
      refreshOrders,
    ],
  );

  // An address chosen before signing in has a key that only this device knows: the account does not
  // have it yet, so there it is a new address, never one to change or delete.
  const accountPlaces = mine?.addresses;
  const inAccount = useCallback(
    (id: string | null) => accountPlaces?.some((a) => a.id === id) ?? false,
    [accountPlaces],
  );

  const sendAddress = useServerFn(saveAddressFn);
  const saveAddress = useCallback(
    async (place: DeliveryPlace, remember: boolean): Promise<SaveAddressResult> => {
      if (userId) {
        const own = inAccount(place.id) ? place : { ...place, id: null };
        // A member's address is only used once when they choose not to save it.
        if (!remember && !own.id) return { ok: true, place: own };
        const result = await sendAddress({ data: { place: own } });
        await queryClient.invalidateQueries({ queryKey: accountKey(userId) });
        return result;
      }
      const kept = remember ? { ...place, id: place.id ?? window.crypto.randomUUID() } : null;
      setGuestPlaces((prev) => {
        const others = prev
          .filter((p) => p.id !== place.id)
          .map((p) => (kept?.isDefault ? { ...p, isDefault: false } : p));
        const next = kept ? [kept, ...others].slice(0, 5) : others;
        window.localStorage.setItem(ADDRESSES_KEY, JSON.stringify(next));
        return next;
      });
      return { ok: true, place: kept ?? { ...place, id: null } };
    },
    [userId, inAccount, sendAddress, queryClient],
  );

  const sendDeleteAddress = useServerFn(deleteAddress);
  const removeAddress = useCallback(
    async (id: string): Promise<boolean> => {
      if (userId && inAccount(id)) {
        const result = await sendDeleteAddress({ data: { id } });
        await queryClient.invalidateQueries({ queryKey: accountKey(userId) });
        if (!result.ok) return false;
      } else {
        setGuestPlaces((prev) => {
          const next = prev.filter((p) => p.id !== id);
          window.localStorage.setItem(ADDRESSES_KEY, JSON.stringify(next));
          return next;
        });
      }
      setDeliveryTo((current) => {
        if (current?.id !== id) return current;
        window.localStorage.removeItem(DELIVERY_KEY);
        return null;
      });
      return true;
    },
    [userId, inAccount, sendDeleteAddress, queryClient],
  );

  const refillCart = useCallback(
    (lines: readonly { key: string; qty: number }[], replace: boolean) => {
      setCart((c) => {
        const next = replace ? {} : { ...c };
        for (const line of lines) {
          if (!allDishes.some((d) => d.id === parseLineKey(line.key).dishId)) continue;
          next[line.key] = Math.min((next[line.key] ?? 0) + line.qty, 99);
        }
        return next;
      });
    },
    [],
  );

  const historyOwner = userId ?? (ready ? guestToken : null);
  const sendHistory = useServerFn(getOrderHistory);
  const sendGuestHistory = useServerFn(getGuestOrderHistory);
  const loadHistory = useCallback(
    (filter: HistoryFilter, page: number): Promise<HistoryPage> =>
      inTime(
        userId
          ? sendHistory({ data: { ...filter, page } })
          : sendGuestHistory({ data: { ...filter, page, guestToken: guestToken ?? "" } }),
      ),
    [userId, guestToken, sendHistory, sendGuestHistory],
  );
  const sendDetail = useServerFn(getOrderDetail);
  const sendGuestDetail = useServerFn(getGuestOrderDetail);
  const loadOrderDetail = useCallback(
    async (orderId: string): Promise<OrderDetail | null> => {
      // A damaged link is not a server failure: there is no such order.
      if (!UUID.test(orderId)) return null;
      return inTime(
        userId
          ? sendDetail({ data: { orderId } })
          : sendGuestDetail({ data: { orderId, guestToken: guestToken ?? "" } }),
      );
    },
    [userId, guestToken, sendDetail, sendGuestDetail],
  );
  const sendVisitReview = useServerFn(reviewVisitFn);
  const sendGuestVisitReview = useServerFn(reviewGuestVisit);

  const sendReview = useServerFn(reviewOrderFn);
  const sendGuestReview = useServerFn(reviewGuestOrder);
  const reviewDelivery = useCallback(
    async (
      orderId: string,
      rating: { order: number; delivery: number; comment: string },
    ): Promise<ReviewResult> => {
      if (!userId && !guestToken) return { ok: false, error: "failed" };
      const result = userId
        ? await sendReview({ data: { orderId, ...rating } })
        : await sendGuestReview({ data: { orderId, ...rating, guestToken: guestToken ?? "" } });
      await refreshOrders();
      return result;
    },
    [userId, guestToken, sendReview, sendGuestReview, refreshOrders],
  );

  const reviewVisit = useCallback(
    async (
      sessionId: string,
      rating: { food: number; experience: number; comment: string },
    ): Promise<ReviewResult> => {
      if (!userId && !guestToken) return { ok: false, error: "failed" };
      const result = userId
        ? await sendVisitReview({ data: { sessionId, ...rating } })
        : await sendGuestVisitReview({
            data: { sessionId, ...rating, guestToken: guestToken ?? "" },
          });
      await refreshOrders();
      return result;
    },
    [userId, guestToken, sendVisitReview, sendGuestVisitReview, refreshOrders],
  );

  const orders = userId ? (mine?.orders ?? NO_ORDERS) : (guest?.orders ?? NO_ORDERS);
  const ordersLoad = userId ? accountLoad : guestLoad;
  const ordersReady = ordersLoad.state === "ready";
  const loads = useMemo(
    () => ({
      branches: branchesLoad,
      rules: rulesLoad,
      orders: ordersLoad,
      guestBills: guestBillsLoad,
    }),
    [branchesLoad, rulesLoad, ordersLoad, guestBillsLoad],
  );
  const bills = userId ? (mine?.bills ?? NO_BILLS) : (guest?.bills ?? NO_BILLS);
  const table = dining?.table ?? null;
  const bill = useMemo(() => currentBill(bills, table, Date.now()), [bills, table]);
  // Asked once the account is there, which says whether the bill joins one the member already has.
  const askingBill = useMemo(() => {
    const next =
      accountLoad.state === "loading" ? null : guestBills.find((b) => !billsLater.includes(b.id));
    return next ? { ...next, joins: currentBill(bills, next.table, Date.now()) !== null } : null;
  }, [accountLoad.state, guestBills, billsLater, bills]);
  const addresses = userId ? (mine?.addresses ?? NO_PLACES) : guestPlaces;

  // Simulated deliveries move on the server's clock: while one is on its way, the server is asked
  // to bring it up to date. Whether anything moves is the server's decision alone.
  const sendSync = useServerFn(syncDeliveries);
  const sendGuestSync = useServerFn(syncGuestDeliveries);
  const syncing = useRef<Promise<SyncResult> | null>(null);
  const syncDelivery = useCallback(
    (advance: string | null, demo: DemoTrouble | null = null): Promise<SyncResult> => {
      if (syncing.current && advance === null) return syncing.current;
      const run = async (): Promise<SyncResult> => {
        if (!userId && !guestToken) return { changed: 0, now: Date.now() };
        const result = userId
          ? await sendSync({ data: { advance, demo } })
          : await sendGuestSync({ data: { advance, demo, guestToken: guestToken ?? "" } });
        const offset = result.now - Date.now();
        // Small differences are just the time the request took.
        setClockOffset((prev) => (Math.abs(prev - offset) > 2000 ? offset : prev));
        if (result.changed > 0) await refreshOrders();
        return result;
      };
      const pending = run().finally(() => {
        if (syncing.current === pending) syncing.current = null;
      });
      syncing.current = pending;
      return pending;
    },
    [userId, guestToken, sendSync, sendGuestSync, refreshOrders],
  );
  const simulating = orders.some((o) => o.delivery?.simulated === true && inProgress(o.status));
  useEffect(() => {
    if (!simulating) return;
    const tick = () => {
      if (document.visibilityState === "visible") void syncDelivery(null).catch(() => undefined);
    };
    tick();
    const timer = window.setInterval(tick, DELIVERY_SYNC_MS);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, [simulating, syncDelivery]);
  const advanceDelivery = useCallback(
    async (orderId: string, demo?: DemoTrouble): Promise<boolean> => {
      try {
        return (await syncDelivery(orderId, demo)).changed > 0;
      } catch {
        return false;
      }
    },
    [syncDelivery],
  );

  const value = useMemo<Store>(
    () => ({
      cart,
      orders,
      membership: mine?.membership ?? null,
      points: mine?.points ?? null,
      coupons: mine?.coupons ?? null,
      displayName: mine?.displayName ?? null,
      phone: mine?.phone ?? guestContact?.phone ?? null,
      contactName: guestContact?.name ?? null,
      pageKey,
      isStaff: mine?.isStaff ?? false,
      ordersReady,
      loads,
      live,
      branches,
      branch,
      branchPending,
      chooseBranch,
      favourites,
      toggleFavourite,
      loaded,
      orderMode,
      chooseMode,
      askingMode,
      setAskingMode,
      dining,
      tableBranch,
      bill,
      guestBills,
      askingBill,
      askBill,
      billLater,
      linkBill,
      diningEnded,
      ackDiningEnded,
      enterTable,
      leaveTable,
      add,
      remove,
      placeOrder,
      placePickup,
      placeDelivery,
      payOrder,
      cancelOrder,
      advanceDelivery,
      reviewDelivery,
      deliveryRules,
      deliveryTo,
      chooseDelivery,
      addresses,
      saveAddress,
      removeAddress,
      clockOffset,
      refillCart,
      historyOwner,
      notificationGuestToken: ready && !userId ? guestToken : null,
      notificationTopic: liveTopic,
      loadHistory,
      loadOrderDetail,
      reviewVisit,
    }),
    [
      cart,
      orders,
      mine,
      loaded,
      orderMode,
      chooseMode,
      askingMode,
      dining,
      tableBranch,
      bill,
      guestBills,
      askingBill,
      askBill,
      billLater,
      linkBill,
      diningEnded,
      ackDiningEnded,
      enterTable,
      leaveTable,
      add,
      remove,
      placeOrder,
      placePickup,
      placeDelivery,
      payOrder,
      cancelOrder,
      advanceDelivery,
      reviewDelivery,
      deliveryRules,
      deliveryTo,
      chooseDelivery,
      addresses,
      saveAddress,
      removeAddress,
      clockOffset,
      refillCart,
      historyOwner,
      guestToken,
      ready,
      userId,
      liveTopic,
      loadHistory,
      loadOrderDetail,
      reviewVisit,
      guestContact,
      pageKey,
      ordersReady,
      loads,
      live,
      branches,
      branch,
      branchPending,
      chooseBranch,
      favourites,
      toggleFavourite,
    ],
  );

  return <StoreContext.Provider value={value}>{children}</StoreContext.Provider>;
}

export function useStore(): Store {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}
