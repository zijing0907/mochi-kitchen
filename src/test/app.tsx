import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, vi } from "vitest";

import type { CounterInfo, CounterMember, HeldOrder, HeldOrders } from "@/lib/counter";
import type { CounterPayment, OpenBills, OpenTable, PaymentAction } from "@/lib/counter-pay";
import type { DeliveryPlace, DeliveryRules } from "@/lib/delivery";
import { showDesk } from "@/lib/desk-shown";
import type { HandoverBoard, HandoverOrder, HandResult } from "@/lib/handover";
import type {
  DeviceCheck,
  DeviceEvent,
  DeviceList,
  DeviceRow,
  DeviceState,
  EnterResult,
  SharedDevice,
} from "@/lib/device";
import type { Membership, MembershipRules } from "@/lib/membership";
import type { Notification, NotificationFeed } from "@/lib/notifications";
import type { KitchenBoard, KitchenOrder } from "@/lib/kitchen";
import type { HistoryPage, OrderDetail } from "@/lib/order-history";
import type { Account, GuestData, Order, SaveAddressResult, TableCheck } from "@/lib/order-types";
import type { Branch } from "@/lib/pickup";
import type { ReceiptCopy, ReceiptInfo } from "@/lib/receipt";
import type { CopyRequest } from "@/lib/receipt.server";
import type { RefundOrder } from "@/lib/refund";
import type {
  BranchRole,
  CustomerBill,
  OpenOrder,
  OpenOrders,
  OrderDetails,
  PastOrder,
  PastOrders,
  StaffAccess,
  StaffMe,
  StaffTable,
  Team,
  Wanted,
} from "@/lib/staff";
import { showApprover } from "@/lib/staff-device";
import type { Limits } from "@/lib/staff-watch";
import type { TicketDetail, TicketList, TicketSummary } from "@/lib/support";
import { getRouter } from "@/router";
import { routeTree } from "@/routeTree.gen";
import { Route as rootRoute } from "@/routes/__root";

import { makeStep } from "./handover-data";

// The whole app runs in these tests: the real pages, tab bar, sheets, sign-in and store. Only what a
// test run has no access to is a stand-in: the server, the sign-in service, the live connection, the
// map and the camera. Nothing here reaches a network or a database.
const { fake, ask, whoWorks, NoMap } = vi.hoisted(() => {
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
    /** Answers that only arrive later, but say how it was when the question was asked. */
    late: new Map<string, Promise<void>>(),
    /** How often the server was asked each of them. */
    asked: new Map<string, number>(),
    /** Everyone listening for the private signal that something of this customer's changed. */
    bells: new Set<(reason: "event") => void>(),
    /** Whether that signal gets through. */
    live: true,
    qrText: "",
    checkTable: vi.fn(),
    linkBill: vi.fn(),
    searchAddress: vi.fn(),
    saveAddress: vi.fn(),
    deleteAddress: vi.fn(),
    placePickup: vi.fn(),
    cancelPickup: vi.fn(),
    placeRound: vi.fn(),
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
    /** Who is on the team, by user id. */
    staff: new Map<string, unknown>(),
    /** Whether the staff pages open, if that is not simply up to being on the team. */
    access: null as unknown,
    /** The orders, the tables and the team of all branches together. */
    staffOrders: [] as unknown[],
    staffTables: [] as unknown[],
    /** By how much the server's clock is ahead of this device's, in milliseconds. */
    clockAhead: 0,
    /** How long an order may take at each branch; the usual where nothing is said. */
    limits: {} as Record<string, Limits>,
    /** A customer's whole bill, by the id of any order on it. */
    customerBills: new Map<string, unknown>(),
    team: null as unknown,
    moveOrder: vi.fn(),
    /** Pickups and deliveries of which only their own page knows everything. The rest there are from `staffOrders`. */
    handover: [] as unknown[],
    findPickup: vi.fn(),
    collectPickup: vi.fn(),
    giveToRider: vi.fn(),
    undoHandover: vi.fn(),
    noteCall: vi.fn(),
    newRider: vi.fn(),
    noteAnswer: vi.fn(),
    approveDecision: vi.fn(),
    decide: vi.fn(),
    confirmBack: vi.fn(),
    inviteStaff: vi.fn(),
    cancelInvite: vi.fn(),
    saveStaff: vi.fn(),
    /** What this browser is to the café: somebody's own, or one of its shared tablets. */
    device: null as unknown,
    /** Who opens that tablet with which PIN. */
    pins: new Map<string, { userId: string; me: unknown }>(),
    /** What the server was told about a tablet that was locked. */
    lockings: [] as { closed: string; byItself: boolean }[],
    /** A code for each new order, which a locked tablet may know. */
    newCodes: [] as string[],
    /** The shared tablets of all branches, and what happened at each. */
    devices: [] as unknown[],
    deviceHistory: new Map<string, unknown[]>(),
    /** The sign-in service checking a password typed on a shared tablet, which signs nobody in. */
    prove: vi.fn(),
    endProof: vi.fn(),
    enterPin: vi.fn(),
    enterPassword: vi.fn(),
    startPin: vi.fn(),
    choosePin: vi.fn(),
    authorise: vi.fn(),
    revokeDevice: vi.fn(),
    renameDevice: vi.fn(),
    /** What the cashier's page knows about its branch, except how many orders are on hold. */
    counter: null as unknown,
    /** The members it can find, by the phone number or the code that was typed. */
    counterMembers: new Map<string, unknown[]>(),
    /** The orders on hold there, also the ones that no longer are. */
    held: [] as unknown[],
    sendToKitchen: vi.fn(),
    holdOrder: vi.fn(),
    resumeHeld: vi.fn(),
    deleteHeld: vi.fn(),
    /** The tables there with a bill to be paid, and the payments by their id. */
    openTables: [] as unknown[],
    payments: new Map<string, unknown>(),
    startPayment: vi.fn(),
    /** By the id of the payment, order or refund that they are of. */
    receipts: new Map<string, unknown>(),
    /** What was asked of the printer and the email, and what became of it. */
    copies: [] as { id: string; request: object; copy: unknown }[],
    /** What somebody does with a payment that is running, besides looking. */
    actOnPayment: vi.fn(),
    /** The order that money can be given back for. */
    refundOrder: null as unknown,
    askRefund: vi.fn(),
    approveRefund: vi.fn(),
    actOnRefund: vi.fn(),
    /** What the kitchen's display gets, at whichever branch. */
    kitchen: [] as unknown[],
    markReady: vi.fn(),
    undoReady: vi.fn(),
    putBack: vi.fn(),
    crossOff: vi.fn(),
    seeNotices: vi.fn(),
    enterKitchen: vi.fn(),
    leaveKitchen: vi.fn(),
    saveLimits: vi.fn(),
    cancelItems: vi.fn(),
  };
  /** The server's answer to one kind of question, unless that is in trouble. */
  const ask =
    <Request, Answer>(what: string, answer: (request: Request) => Answer) =>
    async (request: Request): Promise<Answer> => {
      fake.asked.set(what, (fake.asked.get(what) ?? 0) + 1);
      const trouble = fake.trouble.get(what);
      if (trouble === "silent") await new Promise(() => {});
      if (trouble) throw new Error(`No connection: ${what}`);
      const known = answer(request);
      if (fake.late.has(what)) await fake.late.get(what);
      return known;
    };
  /** At a shared tablet that is who is at it, whoever else is signed in there. */
  const whoWorks = (): StaffMe | undefined => {
    const device = fake.device as DeviceState;
    if (device.status === "active") return device.desk?.me;
    return fake.staff.get(fake.session?.user.id ?? "") as StaffMe | undefined;
  };
  const NoMap = () => {
    if (fake.trouble.has("map")) throw new Error("The map could not be loaded");
    return null;
  };
  return { fake, ask, whoWorks, NoMap };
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
vi.mock("@supabase/supabase-js", async (original) => ({
  ...(await original<object>()),
  createClient: () => ({
    auth: { signInWithPassword: fake.prove, signOut: fake.endProof },
  }),
}));
vi.mock("@/integrations/lovable/index", () => ({ lovable: {} }));
vi.mock("@/lib/member.functions", () => ({ joinMember: fake.joinMember }));
vi.mock("@/lib/staff.functions", async (original) => {
  const { isOpen, PAST_STATUSES, roleAt, roleCan } = await import("@/lib/staff");
  const { goesBy } = await import("@/lib/staff-list");
  type AtBranch = { data: { branchId: string | null } };
  type OneOrder = { data: { branchId: string | null; orderId: string } };
  const roleHere = ({ data }: AtBranch) => {
    const who = whoWorks();
    return who ? roleAt(who, data.branchId) : null;
  };
  /** The orders someone may see at that branch, as much of each as their role gets; null for nobody's business. */
  const ordersFor = (request: AtBranch): OrderDetails[] | null => {
    const role = roleHere(request);
    const desk = roleCan(role, "orders");
    if (!desk && !roleCan(role, "kitchen")) return null;
    const { branchId } = request.data;
    return (fake.staffOrders as OrderDetails[])
      .filter((order) => branchId === null || order.branchId === branchId)
      .map((order) => (desk ? order : { ...order, desk: null, money: null, rider: null }));
  };
  return {
    ...(await original<object>()),
    checkStaffAccess: ask("access", (): StaffAccess => {
      if (fake.access) return fake.access as StaffAccess;
      const who = whoWorks();
      return who ? { access: "granted", me: who } : { access: "denied" };
    }),
    // Like the database, these answer for one branch, and only to those who may do this there.
    getPastOrders: ask("pastOrders", (request: AtBranch & { data: Wanted }): PastOrders | null => {
      if (!roleCan(roleHere(request), "orders")) return null;
      const { show, number, oldestFirst, limit } = request.data;
      const orders = ordersFor(request)!
        .filter(({ status, mode }) => PAST_STATUSES.includes(status) && (!show || mode === show))
        .filter((order) => number === null || goesBy(order, number))
        .map(({ money: _, rider: __, completedAt, cancelledAt, ...order }): PastOrder => {
          return { ...order, changedAt: completedAt ?? cancelledAt ?? order.since };
        })
        .sort((a, b) => (oldestFirst ? 1 : -1) * (a.changedAt - b.changedAt));
      return { orders: orders.slice(0, limit), more: orders.length > limit };
    }),
    getOpenOrders: ask("openOrders", (request: AtBranch): OpenOrders | null => {
      const orders = ordersFor(request)
        ?.filter(isOpen)
        .map(({ money: _, rider: __, ...order }): OpenOrder => order);
      return orders ? { at: Date.now() + fake.clockAhead, orders, limits: fake.limits } : null;
    }),
    getStaffOrder: ask("staffOrder", (request: OneOrder): OrderDetails | null => {
      const order = ordersFor(request)?.find(({ id }) => id === request.data.orderId);
      return order && (order.desk || isOpen(order)) ? order : null;
    }),
    getCustomerBill: ask("customerBill", (request: OneOrder): CustomerBill | null => {
      const { orderId } = request.data;
      const here = ordersFor(request)?.some(({ id }) => id === orderId);
      if (!here || !roleCan(roleHere(request), "payments")) return null;
      return (fake.customerBills.get(orderId) as CustomerBill | undefined) ?? null;
    }),
    getStaffTables: ask("staffTables", (request: AtBranch): StaffTable[] | null => {
      if (!roleCan(roleHere(request), "tables")) return null;
      const { branchId } = request.data;
      return (fake.staffTables as StaffTable[]).filter(
        (table) => branchId === null || table.branchId === branchId,
      );
    }),
    getTeam: ask("team", (request: AtBranch): Team | null => {
      if (!roleCan(roleHere(request), "team")) return null;
      const { members, invites } = fake.team as Team;
      const { branchId } = request.data;
      if (branchId === null) return { members, invites };
      return {
        members: members.filter(({ places }) => places.some((p) => p.branchId === branchId)),
        invites: invites.filter((invite) => invite.branchId === branchId),
      };
    }),
    updateOrderStatus: fake.moveOrder,
    inviteTeamMember: fake.inviteStaff,
    cancelTeamInvite: fake.cancelInvite,
    saveTeamMember: fake.saveStaff,
  };
});
vi.mock("@/lib/device.functions", async () => {
  const { roleAt, roleCan } = await import("@/lib/staff");
  const looksAfter = (branchId: string | null): boolean => {
    const me = whoWorks();
    return me !== undefined && roleCan(roleAt(me, branchId), "team");
  };
  return {
    getDevice: ask("device", ({ data }: { data: DeviceCheck }): DeviceState => {
      const { closed, byItself, listen } = data;
      const device = fake.device as DeviceState;
      if (closed) fake.lockings.push({ closed, byItself });
      if (device.status !== "active") return device;
      const now = { ...device, desk: device.desk?.id === closed ? null : device.desk };
      fake.device = now;
      return {
        ...now,
        // The kitchen's display does not lock by itself.
        lockMinutes: now.desk?.kitchen ? null : now.lockMinutes,
        news: !now.desk && listen ? [...fake.newCodes] : null,
      };
    }),
    getDevices: ask(
      "devices",
      ({ data: { branchId } }: { data: { branchId: string | null } }): DeviceList | null => {
        if (!looksAfter(branchId)) return null;
        const device = fake.device as DeviceState;
        return {
          at: Date.now() + fake.clockAhead,
          devices: (fake.devices as DeviceRow[]).filter(
            (row) => branchId === null || row.branchId === branchId,
          ),
          here: device.status === "active" ? device.id : null,
          lockMinutes: 5,
        };
      },
    ),
    getDeviceHistory: ask(
      "deviceHistory",
      ({ data }: { data: { deviceId: string; limit: number } }) =>
        ((fake.deviceHistory.get(data.deviceId) ?? []) as DeviceEvent[]).slice(0, data.limit),
    ),
    authoriseThisDevice: fake.authorise,
    unlockWithPin: fake.enterPin,
    unlockWithPassword: fake.enterPassword,
    startMyPin: fake.startPin,
    chooseMyPin: fake.choosePin,
    revokeSharedDevice: fake.revokeDevice,
    renameSharedDevice: fake.renameDevice,
  };
});
vi.mock("@/lib/counter.functions", async () => {
  const { roleAt, roleCan } = await import("@/lib/staff");
  type AtBranch = { data: { branchId: string } };
  type Search = { id: string } | { phone: string } | { code: string };
  /** Like the database, it answers nobody who does not take orders at that branch. */
  const forStaff =
    <Request extends AtBranch, Answer>(answer: (request: Request) => Answer) =>
    (request: Request): Answer | null => {
      const me = whoWorks();
      return me && roleCan(roleAt(me, request.data.branchId), "orders") ? answer(request) : null;
    };
  const onHold = () => (fake.held as HeldOrder[]).filter(({ ended }) => ended === null);
  return {
    getCounter: ask(
      "counter",
      forStaff((): CounterInfo => ({ ...(fake.counter as CounterInfo), held: onHold().length })),
    ),
    findMember: ask(
      "member",
      forStaff(({ data: { search } }: { data: { branchId: string; search: Search } }) => {
        const members = fake.counterMembers as Map<string, CounterMember[]>;
        if (!("id" in search)) return members.get(Object.values(search)[0]!) ?? [];
        return [...members.values()]
          .flat()
          .filter(({ id }) => id === search.id)
          .slice(0, 1);
      }),
    ),
    getHeldOrders: ask(
      "held",
      forStaff((): HeldOrders => ({
        at: Date.now() + fake.clockAhead,
        held: onHold(),
        ended: (fake.held as HeldOrder[]).filter(({ ended }) => ended !== null),
      })),
    ),
    sendToKitchen: fake.sendToKitchen,
    holdCounterOrder: fake.holdOrder,
    resumeHeldOrder: fake.resumeHeld,
    deleteHeldOrder: fake.deleteHeld,
  };
});
vi.mock("@/lib/counter-pay.functions", async () => {
  const { roleAt, roleCan } = await import("@/lib/staff");
  const may = (branchId: string) => {
    const me = whoWorks();
    return !!me && roleCan(roleAt(me, branchId), "payments");
  };
  type Look = { data: { id: string; action: PaymentAction } };
  const look = ask("payment", ({ data: { id } }: Look) => {
    const payment = fake.payments.get(id) as CounterPayment | undefined;
    return payment && may(payment.branchId) ? payment : null;
  });
  return {
    getOpenBills: ask("bills", ({ data }: { data: { branchId: string } }): OpenBills | null =>
      may(data.branchId)
        ? { at: Date.now() + fake.clockAhead, tables: fake.openTables as OpenTable[] }
        : null,
    ),
    startCounterPayment: fake.startPayment,
    lookAtCounterPayment: (request: Look) =>
      request.data.action === "look" ? look(request) : fake.actOnPayment(request),
  };
});
vi.mock("@/lib/receipt.functions", async () => {
  const { roleAt, roleCan } = await import("@/lib/staff");
  const { maskEmail } = await import("@/lib/counter");
  type Copy = { data: { what: Record<string, string> } & CopyRequest };
  const known = (what: Record<string, string>) => {
    const [id = ""] = Object.values(what);
    const me = whoWorks();
    const may = !!me && roleCan(roleAt(me, klcc.id), "payments");
    return { id, info: may ? ((fake.receipts.get(id) as ReceiptInfo | undefined) ?? null) : null };
  };
  return {
    getReceipt: ask("receipt", ({ data }: { data: { what: Record<string, string> } }) => {
      const { id, info } = known(data.what);
      const worked = fake.copies.flatMap(({ id: of, copy }) =>
        of === id ? [copy as ReceiptCopy & { way: string }] : [],
      );
      const was = (way: string) => worked.some((copy) => copy.worked && copy.way === way);
      return info && { ...info, copied: { print: was("print"), email: was("email") } };
    }),
    copyReceiptNow: ask("copy", ({ data }: Copy): ReceiptCopy | null => {
      const { what, requestId, way, to, later, fails } = data;
      const { id, info } = known(what);
      if (!info) return null;
      const all = fake.copies as { id: string; request: Copy["data"]; copy: ReceiptCopy }[];
      const same = all.find(({ request }) => request.requestId === requestId);
      if (same) return same.copy;
      const address = to ?? info.email;
      const copy = {
        way,
        worked: !fails,
        reprint:
          later || all.some((one) => one.id === id && one.request.way === way && one.copy.worked),
        at: Date.now(),
        sentTo: way === "email" && address ? maskEmail(address) : null,
      };
      fake.copies.push({ id, request: data, copy });
      return copy;
    }),
  };
});
vi.mock("@/lib/refund.functions", async () => {
  const { roleAt, roleCan } = await import("@/lib/staff");
  return {
    getRefundOrder: ask("refund", ({ data }: { data: { orderId: string } }) => {
      const order = fake.refundOrder as RefundOrder | null;
      const me = whoWorks();
      const may = !!order && !!me && roleCan(roleAt(me, order.branchId), "payments");
      return may && order.id === data.orderId ? order : null;
    }),
    askForRefund: fake.askRefund,
    approveOneRefund: fake.approveRefund,
    doWithRefund: fake.actOnRefund,
  };
});
vi.mock("@/lib/handover.functions", async () => {
  const { isOpen, roleAt, roleCan } = await import("@/lib/staff");
  const { asHandover } = await import("./handover-data");
  const may = (branchId: string | null) => {
    const me = whoWorks();
    return !!me && roleCan(roleAt(me, branchId), "orders");
  };
  const all = (): HandoverOrder[] => {
    const own = fake.handover as HandoverOrder[];
    const others = (fake.staffOrders as OrderDetails[]).filter(
      ({ id, mode }) =>
        (mode === "pickup" || mode === "delivery") && !own.some((order) => order.id === id),
    );
    return [...own, ...others.map(asHandover)];
  };
  const board = (orders: HandoverOrder[]): HandoverBoard => ({
    at: Date.now() + fake.clockAhead,
    limits: { warn: 15, late: 30 },
    holdMinutes: 60,
    orders,
  });
  const isOut = ({ status }: HandoverOrder) =>
    ["picked_up", "on_the_way", "arrived"].includes(status);
  return {
    getHandover: ask(
      "handover",
      ({ data: { branchId } }: { data: { branchId: string | null } }): HandoverBoard | null =>
        may(branchId)
          ? board(
              all().filter(
                (order) =>
                  (branchId === null || order.branchId === branchId) &&
                  (isOpen(order as Pick<OpenOrder, "status">) || isOut(order)),
              ),
            )
          : null,
    ),
    getHandoverOrder: ask(
      "handoverOrder",
      ({ data: { orderId } }: { data: { orderId: string } }): HandoverBoard | null => {
        const order = all().find(({ id }) => id === orderId);
        return order && may(order.branchId) ? board([order]) : null;
      },
    ),
    findOnePickup: fake.findPickup,
    collectPickup: fake.collectPickup,
    giveToRider: fake.giveToRider,
    undoHandover: fake.undoHandover,
    noteCustomerCall: fake.noteCall,
    askForNewRider: fake.newRider,
    noteCustomerAnswer: fake.noteAnswer,
    approveOneDecision: fake.approveDecision,
    decideUndelivered: fake.decide,
    confirmOrderBack: fake.confirmBack,
  };
});
vi.mock("@/lib/kitchen.functions", async () => {
  const { UNDO_MS } = await import("@/lib/kitchen");
  const { roleAt, roleCan } = await import("@/lib/staff");
  const { USUAL_LIMITS } = await import("@/lib/staff-watch");
  /** Like the database: what was marked ready five seconds ago counts as soon as somebody asks. */
  const settled = (order: KitchenOrder, now: number): KitchenOrder => {
    const ready = order.ready.map((press) => ({
      ...press,
      settled: press.settled || now - press.at >= UNDO_MS,
    }));
    const isDone = order.lines.every(({ station }) =>
      ready.some((press) => press.settled && press.station === station),
    );
    return order.status === "preparing" && isDone
      ? { ...order, ready, status: "ready", readyAt: Math.max(...ready.map(({ at }) => at)) }
      : { ...order, ready };
  };
  return {
    getKitchenBoard: ask(
      "kitchen",
      ({ data: { branchId } }: { data: { branchId: string } }): KitchenBoard | null => {
        const who = whoWorks();
        if (!who || !roleCan(roleAt(who, branchId), "kitchen")) return null;
        const at = Date.now() + fake.clockAhead;
        const orders = (fake.kitchen as KitchenOrder[]).map((order) => settled(order, at));
        fake.kitchen = orders;
        return { at, limits: fake.limits[branchId] ?? USUAL_LIMITS, orders };
      },
    ),
    markKitchenReady: fake.markReady,
    undoKitchenReady: fake.undoReady,
    putBackInKitchen: fake.putBack,
    crossOffItems: fake.crossOff,
    seeKitchenNotices: fake.seeNotices,
    enterKitchenMode: fake.enterKitchen,
    leaveKitchenMode: fake.leaveKitchen,
    saveBranchLimits: fake.saveLimits,
    cancelRoundItems: fake.cancelItems,
  };
});
vi.mock("@/lib/live-orders", async (original) => {
  const { useEffect } = await import("react");
  return {
    ...(await original<object>()),
    useLiveOrders(topic: string | null, onRing: (reason: "event") => void) {
      const listens = topic !== null;
      useEffect(() => {
        if (!listens) return;
        fake.bells.add(onRing);
        return () => void fake.bells.delete(onRing);
      }, [listens, onRing]);
      return fake.live;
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
  cancelPickup: fake.cancelPickup,
  cancelGuestPickup: fake.cancelPickup,
  placeOrder: fake.placeRound,
  placeGuestOrder: fake.placeRound,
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
export const ttdi: Branch = {
  ...klcc,
  id: "33333333-3333-4333-8333-333333333333",
  code: "TTDI",
  name: { en: "Mochi's TTDI", zh: "麻薯 TTDI 店" },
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
  isStaff: false,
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
    JSON.stringify({ table, branchId: klcc.id, expiresAt: Date.now() + minutes * 60_000 }),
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

type Opened = {
  url: () => string;
  back: () => void;
  /** All that this page still keeps of what the server has told it. */
  kept: () => string;
};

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
  // Without a connection their tablet tries twice before it says so.
  if (path.startsWith("/staff")) await screen.findByRole("main", {}, { timeout: 5_000 });
  else {
    // A question can already be on top of it.
    const skipButton = { name: /^(Skip|跳过)/, hidden: true };
    const launchScreen = await screen.findByRole("button", skipButton);
    if (skip) fireEvent.click(launchScreen);
  }
  await settle();
  return {
    url: () => router.state.location.href,
    back: () => history.back(),
    kept: () => {
      const queries = queryClient.getQueryCache().getAll();
      return JSON.stringify(queries.map(({ queryKey, state }) => [queryKey, state.data]));
    },
  };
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
/** Someone's role at each branch where they work: `staffAt([klcc, "cashier"])`. */
export const staffAt = (...places: [Branch, BranchRole][]): StaffMe => ({
  name: "Mei Lin",
  admin: false,
  places: places.map(([branch, role]) => ({ branchId: branch.id, role })),
});
export const ADMIN: StaffMe = { name: "Mochi Tan", admin: true, places: [] };
/** Puts someone on the team, and signs them in on this device. */
export const worksAs = (me: StaffMe, userId = MEMBER) => {
  fake.staff.set(userId, me);
  signedInAs(userId, makeAccount({ isStaff: true }));
};
/** This browser is one of the café's shared tablets, and locked. */
export const isTablet = (over: Partial<SharedDevice> = {}) => {
  fake.device = {
    status: "active",
    id: "dddddddd-0000-4000-8000-000000000001",
    name: "KLCC Counter 01",
    branchId: klcc.id,
    kind: "counter",
    topic: "staff-device:eeeeeeee-0000-4000-8000-000000000001",
    lockMinutes: 5,
    paused: false,
    desk: null,
    news: null,
    ...over,
  } satisfies SharedDevice;
};
/** Someone of the team there can open it with this PIN. */
export const hasPin = (pin: string, me: StaffMe, userId = MEMBER) =>
  fake.pins.set(pin, { userId, me });
/** Someone who opened it already, before the page is loaded. */
export const isAtTablet = (
  me: StaffMe,
  over: Partial<SharedDevice> = {},
  userId = MEMBER,
  kitchen = false,
) => {
  isTablet({ ...over, desk: { id: window.crypto.randomUUID(), userId, me, kitchen } });
  window.localStorage.setItem("mochi-staff-touched", String(Date.now()));
};
export const typePin = async (pin: string) => {
  for (const digit of pin) tap(digit);
  await settle();
};
/** One of the shared tablets, as managers get to see it. */
export const makeDevice = (over: Partial<DeviceRow> = {}): DeviceRow => ({
  id: "dddddddd-0000-4000-8000-000000000001",
  code: "KLC-001",
  branchId: klcc.id,
  name: "KLCC Counter 01",
  kind: "counter",
  model: "ipad",
  lockMinutes: 5,
  authorisedBy: "Hana Lim",
  authorisedAt: Date.now() - 24 * 60 * 60_000,
  lastSeenAt: Date.now(),
  endedAt: null,
  revokedBy: null,
  unused: false,
  ...over,
});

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

// A message fades in. A busy computer may look at it before that begins, so here it is there at once.
const noFading = document.createElement("style");
noFading.textContent = "[data-sonner-toast] { opacity: 1 }";
document.head.append(noFading);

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
  fake.late.clear();
  fake.asked.clear();
  fake.bells.clear();
  fake.live = true;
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
      // KLCC's A01, and the one TTDI could have.
      ["A01", "TTDI-A01"].includes(data.table)
        ? {
            ok: true,
            table: data.table,
            tableNo: "A01",
            branchId: (data.table === "A01" ? klcc : ttdi).id,
            minutes: 180,
          }
        : { ok: false },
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
  fake.cancelPickup.mockReset();
  fake.placeRound.mockReset();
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
  fake.joinMember.mockReset().mockResolvedValue("member");
  fake.staff.clear();
  fake.access = null;
  fake.staffOrders = [];
  fake.staffTables = [];
  fake.clockAhead = 0;
  fake.limits = {};
  fake.customerBills.clear();
  fake.team = { members: [], invites: [] } satisfies Team;
  fake.moveOrder.mockReset().mockResolvedValue("moved");
  fake.handover = [];
  fake.findPickup.mockReset().mockResolvedValue({ result: "none" });
  const handed = (kind: "collected" | "handed") => async (): Promise<HandResult> => ({
    result: "done",
    step: makeStep(kind),
  });
  fake.collectPickup.mockReset().mockImplementation(handed("collected"));
  fake.giveToRider.mockReset().mockImplementation(handed("handed"));
  fake.undoHandover.mockReset().mockResolvedValue("undone");
  fake.noteCall.mockReset().mockResolvedValue("noted");
  fake.newRider.mockReset().mockResolvedValue({ result: "done" });
  fake.noteAnswer.mockReset().mockResolvedValue({ result: "done" });
  fake.approveDecision.mockReset();
  fake.decide.mockReset().mockResolvedValue({ result: "done" });
  fake.confirmBack.mockReset().mockResolvedValue("done");
  fake.inviteStaff.mockReset().mockResolvedValue("invited");
  fake.cancelInvite.mockReset().mockResolvedValue("cancelled");
  fake.saveStaff.mockReset().mockResolvedValue("saved");
  showDesk(null);
  showApprover(null);
  fake.device = { status: "none" } satisfies DeviceState;
  fake.pins.clear();
  fake.lockings = [];
  fake.newCodes = [];
  fake.devices = [];
  fake.deviceHistory.clear();
  // Whoever types a password here is known by it at the server.
  fake.prove.mockReset().mockImplementation(async ({ email }: { email: string }) => ({
    data: { session: { access_token: email } },
    error: null,
  }));
  fake.endProof.mockReset().mockResolvedValue({ error: null });
  // Like the database: the fifth wrong PIN in a row is the last one.
  let wrong = 0;
  fake.enterPin
    .mockReset()
    .mockImplementation(async ({ data }: { data: { pin: string } }): Promise<EnterResult> => {
      const device = fake.device as DeviceState;
      if (device.status !== "active") return { result: "gone" };
      const who = fake.pins.get(data.pin) as { userId: string; me: StaffMe } | undefined;
      if (device.paused) return { result: "paused" };
      if (who) {
        wrong = 0;
        const desk = { id: window.crypto.randomUUID(), ...who, kitchen: false };
        fake.device = { ...device, desk };
        return { result: "open" };
      }
      wrong++;
      if (wrong < 5) return { result: "wrong", left: 5 - wrong };
      fake.device = { ...device, paused: true };
      return { result: "paused" };
    });
  fake.enterPassword.mockReset();
  fake.startPin.mockReset();
  fake.choosePin.mockReset();
  fake.authorise.mockReset();
  fake.revokeDevice.mockReset().mockResolvedValue("revoked");
  fake.renameDevice.mockReset().mockResolvedValue("saved");
  fake.counter = { unsold: [], popular: [], held: 0, payments: [] } satisfies CounterInfo;
  fake.counterMembers.clear();
  fake.held = [];
  fake.sendToKitchen.mockReset();
  fake.holdOrder.mockReset();
  fake.resumeHeld.mockReset();
  fake.deleteHeld.mockReset();
  fake.openTables = [];
  fake.payments.clear();
  fake.startPayment.mockReset();
  fake.receipts.clear();
  fake.copies = [];
  fake.actOnPayment.mockReset();
  fake.refundOrder = null;
  fake.askRefund.mockReset();
  fake.approveRefund.mockReset();
  fake.actOnRefund.mockReset();
  fake.kitchen = [];
  for (const works of [
    fake.markReady,
    fake.undoReady,
    fake.putBack,
    fake.crossOff,
    fake.seeNotices,
  ])
    works.mockReset().mockResolvedValue("done");
  // Like the database: from now on this tablet is only the kitchen's display.
  fake.enterKitchen.mockReset().mockImplementation(async () => {
    const device = fake.device as DeviceState;
    if (device.status !== "active" || !device.desk) return false;
    fake.device = { ...device, desk: { ...device.desk, kitchen: true } };
    return true;
  });
  fake.leaveKitchen.mockReset();
  fake.saveLimits.mockReset().mockResolvedValue("saved");
  fake.cancelItems.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, "mediaDevices");
});
