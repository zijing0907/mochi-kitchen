import type { AddressFields, DeliveryPref } from "./delivery";
import type { PaidWith } from "./menu";
import type { Order, Status } from "./order-types";
import { openPresses, type Press, type Station } from "./kitchen";
import type { OrderLine } from "./pricing";
import type { BranchLimits, ShownMode } from "./staff-watch";

/** What someone may do at a branch, in the order the pages show it. */
export const PERMISSIONS = [
  "orders",
  "kitchen",
  "payments",
  "tables",
  "support",
  "refunds",
  "reports",
  "team",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

/** Staff have one role at each branch where they work. Admins run the whole café instead. */
export const BRANCH_ROLES = ["cashier", "kitchen", "manager"] as const;
export type BranchRole = (typeof BRANCH_ROLES)[number];
export const STAFF_ROLES = [...BRANCH_ROLES, "admin"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Only for showing: what someone may do is decided by `staff_role_can` in the database. A test compares the two. */
export const ROLE_PERMISSIONS: Record<StaffRole, readonly Permission[]> = {
  kitchen: ["kitchen"],
  cashier: ["orders", "payments", "tables", "support"],
  manager: PERMISSIONS,
  admin: PERMISSIONS,
};
export const roleCan = (role: StaffRole | null, permission: Permission): boolean =>
  role !== null && ROLE_PERMISSIONS[role].includes(permission);

/**
 * The same in the words of the team page, where "kitchen" is called "Start preparing". Whoever manages
 * orders may do that too (`staff_move_order`), so there either permission is enough.
 */
export const roleMay = (role: StaffRole | null, permission: Permission): boolean =>
  roleCan(role, permission) || (permission === "kitchen" && roleCan(role, "orders"));

/** Every permission as it is with one role, and as it will be with another. */
export const compareRoles = (now: StaffRole | null, then: StaffRole | null) =>
  PERMISSIONS.map((permission) => ({
    permission,
    now: roleMay(now, permission),
    then: roleMay(then, permission),
  }));

export type Place = { branchId: string; role: BranchRole };

/**
 * Whoever is signed in as staff, and where they work now. No places: an admin, or nobody gave them a branch
 * yet. `admin` is for the whole café. At a shared tablet an admin is one only at that tablet's branch.
 */
export type StaffMe = {
  name: string;
  admin: boolean;
  places: { branchId: string; role: StaffRole }[];
};

/**
 * Whom a staff server function works for: somebody's id, from their own sign-in, or who is at one of the
 * café's shared tablets and in which session. Only `requireStaff` finds that out.
 */
export type Actor = string | { userId: string; desk: string };

/** Their role at a branch, or (null) for the whole café. */
export function roleAt(me: StaffMe, branchId: string | null): StaffRole | null {
  if (me.admin) return "admin";
  return me.places.find((place) => place.branchId === branchId)?.role ?? null;
}

/** The roles someone may give at a branch where they look after the team. */
export const rolesToGive = (me: StaffMe): readonly StaffRole[] =>
  me.admin ? STAFF_ROLES : ["cashier", "kitchen"];

/** Whether someone may open the staff pages, or why not. */
export type StaffAccess =
  { access: "granted"; me: StaffMe } | { access: "denied" | "unconfirmed" | "ended" };

/** An order as the staff pages get it. */
export type StaffOrder = Pick<
  Order,
  | "id"
  | "orderNo"
  | "placedAt"
  | "mode"
  | "when"
  | "tableNo"
  | "branchId"
  | "status"
  | "collectAt"
  | "pickupNo"
  | "readyAt"
  | "remarks"
> & {
  /** Nobody at the branch has started on it yet. */
  isNew: boolean;
  /** When it reached the branch: ordered at a table, paid for online, or sent back to be made again. */
  since: number;
  /** When it was sent back, because it did not reach its customer. */
  remadeAt: number | null;
  startedAt: number | null;
  lines: Omit<OrderLine, "unitPrice">[];
  /** Money and who the customer is: null for the kitchen, which needs neither. */
  desk:
    | (Pick<Order, "total" | "payment" | "refundedSen" | "customerName" | "customerPhone"> & {
        /** For a round at a table: whether that customer's bill is paid. Nothing is paid for online there. */
        billPaid: boolean | null;
        /** Placed without an account. */
        guest: boolean;
        address: AddressFields | null;
        pref: DeliveryPref | null;
      })
    | null;
};
/** What the sound for a new order goes by: one that has to be made again is heard again. */
export const callOf = ({ id, remadeAt }: Pick<StaffOrder, "id" | "remadeAt">): string =>
  remadeAt === null ? id : `${id} ${remadeAt}`;

/**
 * How far an order is while its branch still has something to do for it. One that waits for its customer
 * to pay is none yet, and with a rider it has left the branch.
 */
export const OPEN_STATUSES = ["scheduled", "confirmed", "preparing", "ready"] as const;
export const isOpen = ({ status }: { status: string }): boolean =>
  (OPEN_STATUSES as readonly string[]).includes(status);

export type MoneyState = "unpaid" | "paid" | "partly" | "refunded" | "void" | "unknown";
/**
 * How an order's money stands, online as at the counter. A round that was cancelled is not on its table's
 * bill, so nobody has to pay for it ("void"). Of orders from before payments nothing is known.
 */
export function moneyOf({ status, desk }: Pick<StaffOrder, "status" | "desk">): MoneyState {
  if (!desk) return "unknown";
  const { payment, billPaid, refundedSen } = desk;
  if (payment === "refunded") return "refunded";
  if (payment === "paid" || (billPaid === true && status !== "cancelled"))
    return refundedSen > 0 ? "partly" : "paid";
  if (payment === "void" || status === "cancelled") return "void";
  return payment === "offline" && billPaid === null ? "unknown" : "unpaid";
}
/** What was paid for has a receipt. */
export const hasReceipt = (state: MoneyState): boolean =>
  state === "paid" || state === "partly" || state === "refunded";
/**
 * Whether something of it can still be given back. Of a delivery that did not arrive only the fee was kept, and that
 * stays so.
 */
export function canRefund(order: Pick<StaffOrder, "status" | "desk">): boolean {
  const state = moneyOf(order);
  return state === "paid" || (state === "partly" && order.status !== "delivery_failed");
}

/** An order that its branch still has something to do for. */
export type OpenOrder = StaffOrder & {
  /** Which table it is for, on which customer's bill, and the how-manieth round of their own visit. */
  tableId: string | null;
  billId: string | null;
  round: number | null;
  /** The stations of the kitchen that have finished with it. One that is not settled can still be taken back. */
  stations: Press[];
  /** Those that still have something to make for it. */
  left: Station[];
  /** The lines that are finished while others are not, by their keys. */
  made: string[];
};
/**
 * All of them, and what time it was at the server: the tablet's own clock can be wrong. `limits` is how long
 * an order may take at each branch.
 */
export type OpenOrders = { at: number; orders: OpenOrder[]; limits: Record<string, BranchLimits> };

/** It is over. What a rider has is not yet, see `handover.ts`. */
export const PAST_STATUSES: readonly Status[] = ["done", "cancelled", "delivery_failed"];
/** An order that its branch has nothing left to do for. */
export type PastOrder = OpenOrder & {
  /** When it got to where it is now: served, collected, delivered, cancelled. */
  changedAt: number;
};
/** The first of them, and whether there are more. */
export type PastOrders = { orders: PastOrder[]; more: boolean };
/** Which ones somebody wants to see. */
export type Wanted = {
  show: ShownMode | null;
  /** The number they go by, as `toNumber` reads it; null for any. */
  number: string | null;
  oldestFirst: boolean;
  limit: number;
};
/** They are shown a part at a time, up to this many. Older ones are found by their number. */
export const PAST_STEP = 30;
export const PAST_MAX = 300;

/** One order with everything its details show. */
export type OrderDetails = OpenOrder & {
  completedAt: number | null;
  cancelledAt: number | null;
  rider: { name: string; plate: string } | null;
  /** null for the kitchen, like `desk`. */
  money:
    | (Pick<Order, "subtotal" | "discount" | "deliveryFee" | "total"> & {
        /** What one of each cost when it was ordered, by the line's key. */
        prices: Record<string, number>;
        method: PaidWith | null;
      })
    | null;
};

/** One customer's own bill for a visit at a table. Others at that table have theirs. */
export type CustomerBill = {
  id: string;
  tableNo: string;
  paid: boolean;
  guest: boolean;
  /** First round first. A cancelled one is there too, but not in what they pay. */
  rounds: (Pick<
    Order,
    "id" | "orderNo" | "placedAt" | "mode" | "status" | "payment" | "lines" | "total"
  > & {
    isNew: boolean;
  })[];
  subtotal: number;
  discount: number;
  total: number;
  /** How much of it was given back, in sen. */
  refundedSen: number;
};

/**
 * Whether items can be taken off a round: until it is paid for, and as long as the kitchen has something left of it.
 * What was paid for is refunded instead.
 */
export const canCancelItems = ({ mode, status, desk, left }: OpenOrder): boolean =>
  mode === "dinein" && status === "preparing" && desk?.billPaid === false && left.length > 0;

export type StaffTable = {
  id: string;
  /** What people see. Another branch may have the same number. */
  no: string;
  branchId: string | null;
  /** Off: nobody can order there. */
  active: boolean;
  /** The bills that are still to be paid there, one per customer, each with its rounds, first round first. */
  bills: { id: string; guest: boolean; orders: string[] }[];
};

export type StaffStep = "preparing" | "ready" | "done";
/**
 * What staff do next with an order, or null when it is not up to them: a rider takes a delivery on. "undo" takes
 * back that it is ready, for the few seconds until that counts.
 */
export function nextStep(
  {
    isNew,
    status,
    mode,
    left,
    stations,
  }: Pick<OpenOrder, "isNew" | "status" | "mode" | "left" | "stations">,
  can: (permission: Permission) => boolean,
): StaffStep | "undo" | null {
  if (isNew) return "preparing";
  if (status === "preparing")
    return left.length > 0 ? "ready" : openPresses(stations).length > 0 ? "undo" : null;
  // The kitchen is finished at "ready": the desk hands it over.
  return status === "ready" && mode !== "delivery" && can("orders") ? "done" : null;
}
/** "changed": somebody else took it further first. */
export type MoveResult = "moved" | "changed" | "forbidden" | "not_found" | "failed";

/** Leaving the kitchen display. "none": they have no PIN yet. "paused": there were too many wrong ones. */
export type ExitResult =
  { result: "open" | "paused" | "none" | "failed" } | { result: "wrong"; left: number };
export type SaveLimitsResult = "saved" | "forbidden" | "failed";
/**
 * What became of taking items off a round. "made": the kitchen has finished some of them. "paid" and "paying":
 * then only a refund can do it, or nothing until that is over.
 */
export type CancelItemsResult =
  | {
      result:
        | "cancelled"
        | "made"
        | "paid"
        | "paying"
        | "changed"
        | "gone"
        | "forbidden"
        | "paused"
        | "failed";
    }
  | { result: "wrong"; left: number };

export type TeamMember = {
  userId: string;
  name: string;
  email: string;
  /** Which state of their access this is; a change based on an older one is refused. */
  version: number;
  admin: boolean;
  /** On the team from before staff had branches, and waiting for one. */
  waiting: boolean;
  /** A manager only gets the one at their own branch. */
  places: (Place & { active: boolean })[];
};
/** Someone who joins the team once they sign in with this address, proven to be theirs, before it expires. */
export type TeamInvite = {
  id: string;
  name: string | null;
  email: string;
  /** "staff" is from before staff had branches. */
  role: StaffRole | "staff";
  branchId: string | null;
  expiresAt: number;
};
export type Team = { members: TeamMember[]; invites: TeamInvite[] };

export type NewStaff = {
  name: string;
  email: string;
  role: StaffRole;
  /** null for an admin. */
  branchId: string | null;
};
export type InviteResult =
  | "invited"
  | "granted"
  | "already"
  | "inactive"
  | "duplicate"
  | "ask_admin"
  | "demo"
  | "forbidden"
  | "failed";
export type CancelInviteResult = "cancelled" | "not_found" | "forbidden" | "failed";
export type SaveStaffResult =
  "saved" | "changed" | "own" | "ask_admin" | "not_found" | "forbidden" | "failed";
