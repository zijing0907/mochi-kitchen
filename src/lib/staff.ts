import type { AddressFields, DeliveryPref } from "./delivery";
import type { PaymentMethod } from "./menu";
import type { Order } from "./order-types";
import type { OrderLine } from "./pricing";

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

export type Place = { branchId: string; role: BranchRole };

/** Whoever is signed in as staff, and where they work now. No places: an admin, or nobody gave them a branch yet. */
export type StaffMe = { name: string; admin: boolean; places: Place[] };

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
  /** When it reached the branch: ordered at a table, or paid for online. */
  since: number;
  startedAt: number | null;
  /** How long it may take to make, when that was settled with the order. Otherwise the branch's usual time counts. */
  prepMinutes: number | null;
  lines: Omit<OrderLine, "unitPrice">[];
  /** Placed without an account. */
  guest: boolean;
  /** Money and how to reach the customer: null for the kitchen, which needs neither. */
  desk:
    | (Pick<Order, "total" | "payment" | "customerName" | "customerPhone"> & {
        address: AddressFields | null;
        pref: DeliveryPref | null;
      })
    | null;
};
/**
 * How far an order is while its branch still has something to do for it. One that waits for its customer
 * to pay is none yet, and with a rider it has left the branch.
 */
export const OPEN_STATUSES = ["scheduled", "confirmed", "preparing", "ready"] as const;
export const isOpen = ({ status }: { status: string }): boolean =>
  (OPEN_STATUSES as readonly string[]).includes(status);

/** An order that its branch still has something to do for. */
export type OpenOrder = StaffOrder & {
  /** Which table it is for, and the how-manieth round of that customer's own visit. */
  tableId: string | null;
  round: number | null;
};
/** All of them, and what time it was at the server: the tablet's own clock can be wrong. */
export type OpenOrders = { at: number; orders: OpenOrder[] };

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
        method: PaymentMethod | null;
        /** For a round at a table: whether that customer's bill is paid. */
        billPaid: boolean | null;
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
  rounds: (Pick<Order, "id" | "orderNo" | "placedAt" | "mode" | "status" | "lines" | "total"> & {
    isNew: boolean;
  })[];
  subtotal: number;
  discount: number;
  total: number;
};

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
/** What staff do next with an order, or null when it is not up to them: a rider takes a delivery on. */
export function nextStep(
  { isNew, status, mode }: Pick<StaffOrder, "isNew" | "status" | "mode">,
  can: (permission: Permission) => boolean,
): StaffStep | null {
  if (isNew) return "preparing";
  if (status === "preparing") return "ready";
  // The kitchen is finished at "ready": the desk hands it over.
  return status === "ready" && mode !== "delivery" && can("orders") ? "done" : null;
}
/** "changed": somebody else took it further first. */
export type MoveResult = "moved" | "changed" | "forbidden" | "not_found" | "failed";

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
