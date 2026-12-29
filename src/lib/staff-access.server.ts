import {
  isAuthApiError,
  isAuthSessionMissingError,
  type SupabaseClient,
} from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import { joinNow } from "./member.server";
import type { StaffAccess } from "./order-types";
import { callerRoles } from "./orders.server";

type Caller = {
  supabase: SupabaseClient<Database>;
  userId: string;
  claims: Record<string, unknown>;
};

/**
 * Whether the caller may open the staff pages. Their token stays good for up to an hour after they
 * signed out elsewhere, so the sign-in service is asked about the session and the address itself. A
 * role an admin set aside for them is theirs first.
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
  const roles = await callerRoles(supabase, userId);
  return roles.length > 0 ? { access: "granted", roles } : { access: "denied" };
}
