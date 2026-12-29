import { createServerFn } from "@tanstack/react-start";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import { joinNow } from "./member.server";

/**
 * Runs once after every sign-in: a new member gets their profile and welcome gift, and any role an
 * admin set aside for their proven address. "erased" when this account was deleted: the browser then
 * signs out. The id, email and name come from the verified sign-in token.
 */
export const joinMember = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(({ context }) => joinNow(context.userId, context.claims));
