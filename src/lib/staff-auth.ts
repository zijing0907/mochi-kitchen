import { isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";
import type { QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

import { askPasswordLink, signOut } from "./auth";
import { inTime } from "./load";
import type { StaffAccess } from "./order-types";
import { checkStaffAccess } from "./staff.functions";

// The café's side of signing in, with the same accounts as everyone else. Who is staff is only ever
// decided by the server, see `staffAccess`.

/** Why nobody was signed in, or no email was sent. */
export type StaffTrouble = "wrong" | "unconfirmed" | "denied" | "tooMany" | "offline" | "failed";

function troubleWith(error: AuthError): StaffTrouble {
  if (isAuthRetryableFetchError(error)) return "offline";
  if (error.status === 429) return "tooMany";
  if (error.code === "invalid_credentials") return "wrong";
  if (error.code === "email_not_confirmed") return "unconfirmed";
  return error.code === "user_banned" ? "denied" : "failed";
}

/** Ends the session in this browser only, which works without a connection too. */
const leave = () => supabase.auth.signOut({ scope: "local" });

async function enter(email: string, password: string): Promise<"granted" | StaffTrouble> {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return troubleWith(error);
  const access = await checkStaffAccess().then(
    (answer) => answer.access,
    (reason: unknown) => {
      console.error("Could not check staff access", reason);
      return "failed" as const;
    },
  );
  if (access === "granted") return access;
  // The café's own tablet is no place to leave anyone else signed in.
  await leave();
  return access === "ended" ? "failed" : access;
}

/** Signs in someone who has a staff role. Anyone else is signed out again at once. */
export const signInStaff = (email: string, password: string): Promise<"granted" | StaffTrouble> =>
  inTime(enter(email, password)).catch(() => "offline");

/**
 * Whether whoever is signed in here may open the staff pages: "nobody" is signed in, or it is
 * "unknown" because the server could not be asked just now.
 */
export async function staffHere(): Promise<StaffAccess | { access: "nobody" | "unknown" }> {
  const { data, error } = await supabase.auth.getSession();
  if (!data.session) return { access: isAuthRetryableFetchError(error) ? "unknown" : "nobody" };
  try {
    const answer = await inTime(checkStaffAccess());
    // It was ended somewhere else, so what this browser still has of it goes as well.
    if (answer.access === "ended") await leave();
    return answer;
  } catch (reason) {
    console.error("Could not check staff access", reason);
    return { access: "unknown" };
  }
}

/** Signs out everywhere, or at least on this shared tablet when there is no connection. */
export async function signOutStaff(queryClient: QueryClient): Promise<void> {
  await signOut(queryClient).catch(leave);
}

/**
 * Emails a link for a new password. "sent" also covers an account that had too many emails: only one
 * that exists can, so saying so would tell strangers who works here.
 */
export async function sendStaffPasswordLink(email: string): Promise<"sent" | StaffTrouble> {
  const answer = await inTime(askPasswordLink(email)).catch(() => null);
  if (!answer) return "offline";
  const { error } = answer;
  return !error || error.code === "over_email_send_rate_limit" ? "sent" : troubleWith(error);
}
