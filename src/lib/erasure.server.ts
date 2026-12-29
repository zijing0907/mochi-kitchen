import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { emailOf, welcomeCode } from "./member.server";
import type { EraseResult } from "./membership";
import { PHOTO_BUCKET } from "./support.server";

/** Deleting an account needs a sign-in this recent; the clocks may differ a little. */
const FRESH_MS = 10 * 60_000;
const CLOCK_MS = 60_000;

/**
 * Whether this person signed in just now. The time is in the signed-in token, set by the sign-in
 * service, and stays the same when the browser renews the token by itself.
 */
export function justSignedIn(claims: Record<string, unknown>, now = Date.now()): boolean {
  const ways = claims["amr"];
  if (!Array.isArray(ways)) return false;
  return ways.some((way: unknown) => {
    const seconds = (way as { timestamp?: unknown } | null)?.timestamp;
    if (typeof seconds !== "number") return false;
    const age = now - seconds * 1000;
    return age <= FRESH_MS && age >= -CLOCK_MS;
  });
}

/** Deletes a member's account and personal data, or says what has to be settled first. */
export async function eraseAccount(
  userId: string,
  claims: Record<string, unknown>,
): Promise<EraseResult> {
  if (!justSignedIn(claims)) return "sign_in_again";
  const code = welcomeCode(emailOf(claims));
  const { data, error } = await supabaseAdmin.rpc("erase_member", {
    p_user_id: userId,
    ...(code ? { p_welcome_code: code } : {}),
  });
  if (error) {
    // Only the message: the details of a database error can repeat the row.
    console.error("erase_member failed", error.message);
    return "failed";
  }
  if (data === "erased") await finishErasures(userId);
  return data as EraseResult;
}

async function removeFiles(paths: string[]): Promise<boolean> {
  if (paths.length === 0) return true;
  const { error } = await supabaseAdmin.storage.from(PHOTO_BUCKET).remove(paths);
  if (error) console.error("Photos of a deleted account were not removed", error.message);
  return !error;
}

async function removeSignIn(userId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId);
  if (!error || error.status === 404) return true;
  console.error("The sign-in of a deleted account was not removed", error.message);
  return false;
}

/**
 * Removes what the database cannot: photo files and the sign-in. For one account right away, or,
 * without an id, for any that did not work earlier and are due for another try.
 */
export async function finishErasures(userId?: string): Promise<void> {
  const { data, error } = await supabaseAdmin.rpc(
    "take_erasure_work",
    userId ? { p_user_id: userId } : {},
  );
  if (error) console.error("take_erasure_work failed", error.message);
  for (const left of data ?? []) {
    const files = await removeFiles(left.files);
    const signIn = left.sign_in_done || (await removeSignIn(left.user_id));
    const done = await supabaseAdmin.rpc("finish_erasure", {
      p_user_id: left.user_id,
      p_files_done: files,
      p_sign_in_done: signIn,
    });
    if (done.error) console.error("finish_erasure failed", done.error.message);
  }
}
