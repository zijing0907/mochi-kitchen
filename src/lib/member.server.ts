import { createHmac } from "node:crypto";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

/** The mailbox behind an address: tags after "+" and, at Gmail, dots do not make a new one. */
export function mailbox(email: string): string {
  const [, name = "", host = ""] = /^(.*)@([^@]*)$/.exec(email.trim().toLowerCase()) ?? [];
  const gmail = host === "gmail.com" || host === "googlemail.com";
  const plain = name.replace(/\+.*$/, "") || name;
  return gmail ? `${plain.replaceAll(".", "")}@gmail.com` : `${plain}@${host}`;
}

/**
 * The code the café remembers a mailbox by, so the welcome gift is given once. It needs the server's
 * secret, so nobody can find the address from it, or check whether an address is known.
 */
export function welcomeCode(
  email: string | null,
  secret = process.env["SUPABASE_SERVICE_ROLE_KEY"],
): string | null {
  if (!email || !secret) return null;
  return createHmac("sha256", secret)
    .update(`welcome gift ${mailbox(email)}`)
    .digest("hex");
}

export const emailOf = (claims: Record<string, unknown>): string | null =>
  typeof claims["email"] === "string" && claims["email"] ? claims["email"] : null;

/**
 * Runs at every sign-in: a new member gets their profile and the welcome gift, and any role an admin
 * set aside for their proven address. An account that was deleted gets nothing back; what is left of
 * its sign-in is removed instead.
 */
export async function joinNow(
  userId: string,
  claims: Record<string, unknown>,
): Promise<"member" | "erased"> {
  const email = emailOf(claims);
  const meta = (claims["user_metadata"] ?? {}) as Record<string, unknown>;
  const name = meta["full_name"] ?? meta["name"];
  const code = welcomeCode(email);
  const { data, error } = await supabaseAdmin.rpc("ensure_member", {
    // The generated types mark these as required; the database accepts null.
    p_user_id: userId,
    p_email: email as string,
    p_name: (typeof name === "string" && name.trim() ? name.trim().slice(0, 80) : null) as string,
    ...(code ? { p_welcome_code: code } : {}),
  });
  if (error) {
    console.error("ensure_member failed", error.message);
    throw new Error("Could not set up the member");
  }
  if (data !== "erased") return "member";
  const { finishErasures } = await import("./erasure.server");
  await finishErasures(userId);
  return "erased";
}
