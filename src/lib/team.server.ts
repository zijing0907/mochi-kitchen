import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { InviteResult, Role, TeamInvite, TeamMember } from "./order-types";

// The database checks that `actor` is an admin in the same step as the change, so the acting
// person's own id, from their verified sign-in, always goes along.

/** The café's staff and open invitations, or null for anyone who is not an admin. */
export async function readTeam(
  actor: string,
): Promise<{ members: TeamMember[]; invites: TeamInvite[] } | null> {
  const [invites, members] = await Promise.all([
    supabaseAdmin.rpc("list_role_invites", { p_actor: actor }),
    supabaseAdmin.rpc("list_staff"),
  ]);
  if (invites.error || members.error) {
    console.error("readTeam failed", invites.error ?? members.error);
    throw new Error("Could not load the team");
  }
  if (invites.data === null) return null;
  const rows = invites.data as { email: string; role: Role; expires_at: string }[];
  return {
    members: members.data.map((r) => ({ userId: r.user_id, email: r.email, role: r.role })),
    invites: rows.map((r) => ({
      email: r.email,
      role: r.role,
      expiresAt: Date.parse(r.expires_at),
    })),
  };
}

/** Gives the role to an account that has proven this address, or keeps an invitation for it. */
export async function inviteStaff(actor: string, email: string, role: Role): Promise<InviteResult> {
  const { data, error } = await supabaseAdmin.rpc("invite_staff", {
    p_actor: actor,
    p_email: email,
    p_role: role,
  });
  if (error) console.error("invite_staff failed", error.message);
  return error ? "failed" : (data as InviteResult);
}

export async function cancelInvite(
  actor: string,
  email: string,
  role: Role,
): Promise<"cancelled" | "not_found" | "forbidden" | "failed"> {
  const { data, error } = await supabaseAdmin.rpc("cancel_role_invite", {
    p_actor: actor,
    p_email: email,
    p_role: role,
  });
  if (error) console.error("cancel_role_invite failed", error.message);
  return error ? "failed" : (data as "cancelled" | "not_found" | "forbidden");
}

export async function removeRole(
  actor: string,
  userId: string,
  role: Role,
): Promise<"removed" | "not_found" | "own_admin" | "forbidden" | "failed"> {
  const { data, error } = await supabaseAdmin.rpc("remove_staff_role", {
    p_actor: actor,
    p_user_id: userId,
    p_role: role,
  });
  if (error) console.error("remove_staff_role failed", error.message);
  return error ? "failed" : (data as "removed" | "not_found" | "own_admin" | "forbidden");
}
