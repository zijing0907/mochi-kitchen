import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { finishErasures } from "./erasure.server";
import {
  ROLES,
  STAFF_STATUSES,
  type InviteResult,
  type StaffAccess,
  type StaffBoard,
} from "./order-types";
import { callerRoles, ORDER_COLUMNS, setOrderStatus, toOrder } from "./orders.server";
import { staffAccess } from "./staff-access.server";
import { cancelInvite, inviteStaff, readTeam, removeRole } from "./team.server";

/** Asked when someone signs in as staff, and again whenever a staff page opens. */
export const checkStaffAccess = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }): Promise<StaffAccess> => staffAccess(context));

/** Recent orders for staff and admins; admins also get the team and its invitations. Everyone else gets nothing. */
export const getStaffBoard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<StaffBoard> => {
    const roles = await callerRoles(context.supabase, context.userId);
    if (roles.length === 0) return { allowed: false };
    // Read as the caller: the database lets staff and admins see every order.
    const { data, error } = await context.supabase
      .from("orders")
      .select(ORDER_COLUMNS)
      .order("created_at", { ascending: false })
      .order("id")
      .limit(60);
    if (error) {
      console.error("getStaffBoard failed", error);
      throw new Error("Could not load orders");
    }
    const isAdmin = roles.includes("admin");
    // An admin's visit is also when a deletion that was held up, by a storage fault say, is finished.
    const [team] = isAdmin
      ? await Promise.all([readTeam(context.userId), finishErasures()])
      : [null];
    return {
      allowed: true,
      isAdmin,
      // An order still waiting for payment is not the kitchen's business yet.
      orders: (data ?? [])
        .filter((row) => row.status !== "awaiting_payment")
        .map((row) => ({ ...toOrder(row), guest: row.user_id === null })),
      team: team?.members ?? [],
      invites: team?.invites ?? [],
    };
  });

/** Staff and admins move an order along: preparing, ready, done. */
export const updateOrderStatus = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ id: z.string().uuid(), status: z.enum(STAFF_STATUSES) }).parse(d),
  )
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const roles = await callerRoles(context.supabase, context.userId);
    if (roles.length === 0) return { ok: false };
    return { ok: await setOrderStatus(data.id, data.status) };
  });

const memberInput = z.object({ email: z.string().trim().email().max(255), role: z.enum(ROLES) });

/**
 * Admins only, as the database checks: gives a role to whoever has proven this address is theirs, or
 * invites them. An invitation runs out after a few days; inviting again starts them over.
 */
export const addTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberInput.parse(d))
  .handler(({ data, context }): Promise<InviteResult> =>
    inviteStaff(context.userId, data.email, data.role),
  );

/** Admins only, as the database checks: cancels an invitation nobody has used yet. */
export const cancelTeamInvite = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => memberInput.parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => {
    const answer = await cancelInvite(context.userId, data.email, data.role);
    // Already used, expired or cancelled: the list is read again either way.
    return { ok: answer === "cancelled" || answer === "not_found" };
  });

/** Admins only, as the database checks: takes a role away, but never the admin's own. */
export const removeTeamMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ userId: z.string().uuid(), role: z.enum(ROLES) }).parse(d))
  .handler(async ({ data, context }): Promise<{ ok: boolean }> => ({
    ok: (await removeRole(context.userId, data.userId, data.role)) === "removed",
  }));
