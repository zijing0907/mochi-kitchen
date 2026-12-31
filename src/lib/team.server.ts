import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type {
  Actor,
  CancelInviteResult,
  InviteResult,
  NewStaff,
  SaveStaffResult,
  StaffRole,
  Team,
  TeamInvite,
  TeamMember,
} from "./staff";
import { by, may } from "./staff-actor.server";
import { isDemoAddress } from "./staff-email";

// The database checks what `actor` may do in the same step as the change, so the acting person's own
// id, from their verified sign-in, always goes along.

const at = (branchId: string | null) => (branchId ? { p_branch_id: branchId } : {});

/**
 * At a shared tablet everybody looks after the team as a manager does: at that branch, and nobody above
 * its cashiers and kitchen staff. `userId` is who is on the team already.
 */
async function mayPlace(
  actor: Actor,
  { branchId, role, userId }: { branchId: string | null; role: string | null; userId?: string },
): Promise<boolean> {
  if (typeof actor === "string") return true;
  if (!branchId || !role) return false;
  const { data, error } = await supabaseAdmin.rpc("desk_may_place", {
    p_actor: actor.userId,
    p_desk: actor.desk,
    p_branch_id: branchId,
    p_role: role,
    ...(userId && { p_user_id: userId }),
  });
  if (error) console.error("desk_may_place failed", error.message);
  return data === true;
}

/** Everyone at a branch, or (null) in the whole café. The answer is null for anyone who may not see them. */
export async function readTeam(actor: Actor, branchId: string | null): Promise<Team | null> {
  const shared = typeof actor !== "string";
  if (shared && !(await may(actor, branchId, "team"))) return null;
  const { data, error } = await supabaseAdmin.rpc("staff_team", {
    p_actor: by(actor).p_actor,
    ...at(branchId),
  });
  if (error) {
    console.error("staff_team failed", error);
    throw new Error("Could not load the team");
  }
  const team = data as unknown as {
    members: (Omit<TeamMember, "waiting"> & { staff: boolean })[];
    invites: (Omit<TeamInvite, "expiresAt"> & { expiresAt: string })[];
  } | null;
  return (
    team && {
      members: team.members.map(({ staff, ...member }) => ({
        ...member,
        places: shared ? member.places.filter((p) => p.branchId === branchId) : member.places,
        waiting: staff && !member.admin && member.places.length === 0,
      })),
      invites: team.invites.map((i) => ({ ...i, expiresAt: Date.parse(i.expiresAt) })),
    }
  );
}

/**
 * Puts someone who has proven this address to work, or keeps an invitation for it. `again` replaces
 * one that is still open. Nobody is sent an email.
 */
export async function inviteStaff(
  actor: Actor,
  who: NewStaff,
  again = false,
): Promise<InviteResult> {
  // Whoever owns that domain could prove such an address and walk in.
  if (isDemoAddress(who.email)) return "demo";
  if (!(await mayPlace(actor, who))) return "forbidden";
  const { data, error } = await supabaseAdmin.rpc("invite_staff", {
    p_actor: by(actor).p_actor,
    p_name: who.name,
    p_email: who.email,
    p_role: who.role,
    p_again: again,
    ...at(who.branchId),
  });
  if (error) console.error("invite_staff failed", error.message);
  return error ? "failed" : (data as InviteResult);
}

export async function cancelInvite(actor: Actor, inviteId: string): Promise<CancelInviteResult> {
  if (typeof actor !== "string") {
    const { data: invite, error } = await supabaseAdmin
      .from("role_invites")
      .select("branch_id, branch_role")
      .eq("id", inviteId)
      .maybeSingle();
    if (error) return "failed";
    if (!invite) return "not_found";
    const { branch_id: branchId, branch_role: role } = invite;
    if (!(await mayPlace(actor, { branchId, role }))) return "forbidden";
  }
  const { data, error } = await supabaseAdmin.rpc("cancel_staff_invite", {
    p_actor: by(actor).p_actor,
    p_invite_id: inviteId,
  });
  if (error) console.error("cancel_staff_invite failed", error.message);
  return error ? "failed" : (data as CancelInviteResult);
}

/** Sets someone's role at one branch, and whether it works. Without a branch: as an admin, or nowhere any more. */
export async function saveStaff(
  actor: Actor,
  change: {
    userId: string;
    version: number;
    role: StaffRole;
    active: boolean;
    branchId: string | null;
  },
): Promise<SaveStaffResult> {
  if (!(await mayPlace(actor, change))) return "forbidden";
  const { data, error } = await supabaseAdmin.rpc("set_staff_access", {
    p_actor: by(actor).p_actor,
    p_user_id: change.userId,
    p_version: change.version,
    p_role: change.role,
    p_active: change.active,
    ...at(change.branchId),
  });
  if (error) console.error("set_staff_access failed", error.message);
  return error ? "failed" : (data as SaveStaffResult);
}
