import {
  isAuthApiError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { publicClient } from "./branches.server";
import { joinNow } from "./member.server";
import type { Place, StaffAccess, StaffMe } from "./staff";

type Client = SupabaseClient<Database>;
export type Caller = { supabase: Client; userId: string; claims: Record<string, unknown> };

/** Whose sign-in this is; null when it is not a good one. */
export async function callerWith(token: string): Promise<Caller | null> {
  const supabase = publicClient(token);
  const { data, error } = await supabase.auth.getClaims(token);
  return error || !data?.claims.sub
    ? null
    : { supabase, userId: data.claims.sub, claims: data.claims };
}

/** Who the caller is on the team right now, or null. Asked as the caller, never with the admin client. */
export async function staffMe(supabase: Client): Promise<StaffMe | null> {
  const { data, error } = await supabase.rpc("my_staff_access");
  if (error) {
    console.error("my_staff_access failed", error);
    throw new Error("Could not check your role");
  }
  const { name, admin, staff, places } = data as unknown as {
    name: string | null;
    admin: boolean;
    staff: boolean;
    places: Place[];
  };
  return admin || staff || places.length > 0 ? { name: name ?? "", admin, places } : null;
}

/** Whether to show a member the way to the staff pages. Their account opens without an answer too. */
export const isOnTeam = (supabase: Client): Promise<boolean> =>
  staffMe(supabase).then(
    (me) => me !== null,
    () => false,
  );

/**
 * Whether the caller may open the staff pages. Their token stays good for up to an hour after they
 * signed out elsewhere, so the sign-in service is asked about the session and the address itself. An
 * invitation that waits for them is theirs first.
 */
export async function staffAccess({ supabase, userId, claims }: Caller): Promise<StaffAccess> {
  const { data, error } = await supabase.auth.getUser();
  if (error) {
    const gone = isAuthApiError(error) && [401, 403, 404].includes(error.status);
    if (gone || isAuthSessionMissingError(error)) return { access: "ended" };
    console.error("staffAccess failed", error.message);
    throw new Error("Could not check the sign-in");
  }
  if (!data.user.email_confirmed_at) return { access: "unconfirmed" };
  if ((await joinNow(userId, claims)) === "erased") return { access: "ended" };
  const me = await staffMe(supabase);
  return me ? { access: "granted", me } : { access: "denied" };
}

/** Who has just proven with their password that they are staff, or why not. The token is only for this one question. */
export async function whoProved(
  token: string,
): Promise<{ userId: string } | { result: "denied" | "unconfirmed" | "failed" }> {
  const caller = await callerWith(token);
  if (!caller) return { result: "failed" };
  const { access } = await staffAccess(caller);
  if (access === "granted") return { userId: caller.userId };
  return { result: access === "ended" ? "failed" : access };
}
