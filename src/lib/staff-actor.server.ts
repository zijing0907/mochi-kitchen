import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { Actor, Permission } from "./staff";

/** Who is acting, as the database's functions take it. */
export const by = (actor: Actor): { p_actor: string; p_desk?: string } =>
  typeof actor === "string" ? { p_actor: actor } : { p_actor: actor.userId, p_desk: actor.desk };

/**
 * Whether they may do this at that branch right now, or (null) in the whole café. At a shared tablet the
 * same question also asks whether they are still there.
 */
export async function may(
  actor: Actor,
  branchId: string | null,
  permission: Permission,
): Promise<boolean> {
  const { p_actor: p_user_id, ...desk } = by(actor);
  const { data, error } = await supabaseAdmin.rpc("staff_may", {
    p_user_id,
    p_permission: permission,
    ...(branchId && { p_branch_id: branchId }),
    ...desk,
  });
  if (error) {
    console.error("staff_may failed", error);
    throw new Error("Could not check your role");
  }
  return data;
}
