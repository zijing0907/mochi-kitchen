import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { finishErasures } from "./erasure.server";
import { STAFF_STATUSES } from "./order-types";
import {
  PAST_MAX,
  STAFF_ROLES,
  type CancelInviteResult,
  type CustomerBill,
  type InviteResult,
  type MoveResult,
  type OpenOrders,
  type OrderDetails,
  type PastOrders,
  type SaveStaffResult,
  type StaffAccess,
  type StaffTable,
  type Team,
} from "./staff";
import { staffAccess, staffMe } from "./staff-access.server";
import {
  readBillOf,
  readOpenOrders,
  readOrder,
  readPastOrders,
  readTables,
} from "./staff-live.server";
import { moveOrder } from "./staff-orders.server";
import { SHOWN_MODES } from "./staff-watch";
import { cancelInvite, inviteStaff, readTeam, saveStaff } from "./team.server";

const uuid = z.string().uuid();
/** null for the whole café, which only admins may ask for. */
const branch = z.object({ branchId: uuid.nullable() });
const orderAtBranch = branch.extend({ orderId: uuid });

/** Asked when someone signs in as staff, and again whenever their access may have changed. */
export const checkStaffAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }): Promise<StaffAccess> => staffAccess(context));

/** Every order a branch still has something to do for, for those who work there with orders. Null for everyone else. */
export const getOpenOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => branch.parse(d))
  .handler(async ({ data, context }): Promise<OpenOrders | null> => {
    const [orders] = await Promise.all([
      readOpenOrders(context.userId, data.branchId),
      // An admin's visit is also when a deletion that was held up, by a storage fault say, is finished.
      staffMe(context.supabase).then((me) => (me?.admin ? finishErasures() : undefined)),
    ]);
    return orders;
  });

/** What a branch has nothing left to do for: over, or with a rider. Null for whoever does not work at the desk there. */
export const getPastOrders = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    branch
      .extend({
        show: z.enum(SHOWN_MODES).nullable(),
        number: z
          .string()
          .regex(/^[A-Z0-9-]*$/)
          .max(40)
          .nullable(),
        oldestFirst: z.boolean(),
        limit: z.number().int().min(1).max(PAST_MAX),
      })
      .parse(d),
  )
  .handler(({ data: { branchId, ...wanted }, context }): Promise<PastOrders | null> =>
    readPastOrders(context.userId, branchId, wanted),
  );

/** One of a branch's orders. Null when it is not there, or not for this person. */
export const getStaffOrder = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderAtBranch.parse(d))
  .handler(({ data, context }): Promise<OrderDetails | null> =>
    readOrder(context.userId, data.branchId, data.orderId),
  );

/** The whole bill of the customer who ordered that round, for those who handle payments there. */
export const getCustomerBill = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => orderAtBranch.parse(d))
  .handler(({ data, context }): Promise<CustomerBill | null> =>
    readBillOf(context.userId, data.branchId, data.orderId),
  );

/** A branch's tables and who still has to pay there, for those who look after them. */
export const getStaffTables = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => branch.parse(d))
  .handler(({ data, context }): Promise<StaffTable[] | null> =>
    readTables(context.userId, data.branchId),
  );

/** Moves an order along: preparing, ready, done. */
export const updateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid, status: z.enum(STAFF_STATUSES) }).parse(d))
  .handler(({ data, context }): Promise<MoveResult> =>
    moveOrder(context.userId, data.id, data.status),
  );

/** The team at a branch and its invitations, for its managers and for admins. Null for everyone else. */
export const getTeam = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => branch.parse(d))
  .handler(({ data, context }): Promise<Team | null> => readTeam(context.userId, data.branchId));

/** Invites someone to a branch, or as an admin. It runs out after a few days; `again` starts it over. */
export const inviteTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    branch
      .extend({
        name: z.string().trim().min(1).max(80),
        email: z.string().trim().toLowerCase().email().max(255),
        role: z.enum(STAFF_ROLES),
        again: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data: { again, ...who }, context }): Promise<InviteResult> =>
    inviteStaff(context.userId, who, again),
  );

/** Cancels an invitation nobody has used yet. */
export const cancelTeamInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ id: uuid }).parse(d))
  .handler(({ data, context }): Promise<CancelInviteResult> =>
    cancelInvite(context.userId, data.id),
  );

/** Changes someone's role at a branch, or switches it on or off. */
export const saveTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    branch
      .extend({
        userId: uuid,
        version: z.number().int(),
        role: z.enum(STAFF_ROLES),
        active: z.boolean(),
      })
      .parse(d),
  )
  .handler(({ data, context }): Promise<SaveStaffResult> => saveStaff(context.userId, data));
