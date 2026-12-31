import { createClient, isAuthRetryableFetchError, type AuthError } from "@supabase/supabase-js";
import { queryOptions, type QueryClient } from "@tanstack/react-query";

import { supabase } from "@/integrations/supabase/client";

import { askPasswordLink, signOut } from "./auth";
import { STALE_ON_JOIN_MS } from "./live-orders";
import { inTime } from "./load";
import { withPublicKey } from "./public-key";
import type { StaffAccess } from "./staff";
import { isDemoAddress } from "./staff-email";
import { checkStaffAccess } from "./staff.functions";

// The café's side of signing in, with the same accounts as everyone else. Who is staff is only ever
// decided by the server, see `staffAccess`.

/** Why nobody was signed in, or no email was sent. */
export type StaffTrouble =
  "wrong" | "unconfirmed" | "denied" | "tooMany" | "offline" | "failed" | "demo";

function troubleWith(error: AuthError): StaffTrouble {
  if (isAuthRetryableFetchError(error)) return "offline";
  if (error.status === 429) return "tooMany";
  if (error.code === "invalid_credentials") return "wrong";
  if (error.code === "email_not_confirmed") return "unconfirmed";
  return error.code === "user_banned" ? "denied" : "failed";
}

/** Ends the session in this browser only, which works without a connection too. */
export const leave = () => supabase.auth.signOut({ scope: "local" });

/** Signs in next to whoever is signed in here, and keeps nothing of it in the browser. */
function asideClient() {
  const url = import.meta.env["VITE_SUPABASE_URL"] as string;
  const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"] as string;
  return createClient(url, key, {
    auth: {
      storageKey: "mochi-staff-proof",
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: { fetch: withPublicKey(key) },
  });
}

/**
 * Proves with an email and password who is in front of a shared tablet, for the one question that `ask`
 * puts to the server. Nobody gets signed in by it: the tablet belongs to all of them.
 */
export async function withPassword<Answer>(
  email: string,
  password: string,
  ask: (token: string) => Promise<Answer>,
): Promise<Answer | { result: StaffTrouble }> {
  const { auth } = asideClient();
  try {
    const { data, error } = await inTime(auth.signInWithPassword({ email, password }));
    if (error) return { result: troubleWith(error) };
    return await inTime(ask(data.session.access_token));
  } catch (reason) {
    console.error("Could not check the password", reason);
    return { result: "offline" };
  } finally {
    void auth.signOut({ scope: "local" });
  }
}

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

/** How often an open staff page asks again by itself; a change of role rings for it at once. */
const RECHECK_MS = 60_000;

/** What someone may do as staff. The staff pages keep it fresh while they are open. */
export const staffAccessQuery = (userId: string) =>
  queryOptions({
    queryKey: ["staff", userId, "access"],
    queryFn: async (): Promise<StaffAccess> => {
      const answer = await inTime(checkStaffAccess());
      // It was ended somewhere else, so what this browser still has of it goes as well.
      if (answer.access === "ended") await leave();
      return answer;
    },
    staleTime: STALE_ON_JOIN_MS,
    refetchInterval: RECHECK_MS,
    // With no connection it fails and says so, instead of waiting without a word.
    networkMode: "always",
  });

/**
 * Whether whoever is signed in here may open the staff pages: "nobody" is signed in, or it is
 * "unknown" because the server could not be asked just now. Going from one staff page to the next
 * does not ask again.
 */
export async function staffHere(
  queryClient: QueryClient,
): Promise<StaffAccess | { access: "nobody" | "unknown" }> {
  const { data, error } = await supabase.auth.getSession();
  if (!data.session) return { access: isAuthRetryableFetchError(error) ? "unknown" : "nobody" };
  const access = staffAccessQuery(data.session.user.id);
  const known = queryClient.getQueryData(access.queryKey);
  if (known?.access === "granted") return known;
  try {
    return await queryClient.fetchQuery({ ...access, staleTime: 0, retry: false });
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
 * that exists can, so saying so would tell strangers who works here. Nothing is ever sent to the demo's
 * domain: that belongs to somebody else, who could use the link.
 */
export async function sendStaffPasswordLink(email: string): Promise<"sent" | StaffTrouble> {
  if (isDemoAddress(email)) return "demo";
  const answer = await inTime(askPasswordLink(email)).catch(() => null);
  if (!answer) return "offline";
  const { error } = answer;
  return !error || error.code === "over_email_send_rate_limit" ? "sent" : troubleWith(error);
}
