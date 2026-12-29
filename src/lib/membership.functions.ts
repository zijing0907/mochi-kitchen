import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { readMembershipRules, readPoints, readRedemptions } from "./membership.server";

export const getMembershipRules = createServerFn({ method: "GET" }).handler(async () => {
  const { publicClient } = await import("./branches.server");
  return readMembershipRules(publicClient());
});
export const getPointsHistory = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ filter: z.string().max(30), page: z.number().int().min(1).max(10000) }).parse(d),
  )
  .handler(({ context, data }) =>
    readPoints(context.supabase, context.userId, data.filter, data.page),
  );
export const getRedemptions = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ page: z.number().int().min(1).max(10000) }).parse(d))
  .handler(({ context, data }) => readRedemptions(context.supabase, context.userId, data.page));
export const redeemReward = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z.object({ code: z.string().min(1).max(40), requestId: z.string().uuid() }).parse(d),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("redeem_reward", {
      p_user_id: context.userId,
      p_reward_code: data.code,
      p_request_id: data.requestId,
    });
    if (r.error) {
      console.error("Redeem failed", r.error);
      return { status: "failed", couponId: null };
    }
    const parsed = z.object({ status: z.string(), coupon_id: z.string().optional() }).parse(r.data);
    return { status: parsed.status, couponId: parsed.coupon_id ?? null };
  });
export const saveProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        name: z.string().trim().min(1).max(40),
        fullName: z.string().trim().max(80),
        phone: z.string().max(20),
        avatar: z.string().regex(/^bear[1-8]$/),
        dob: z
          .string()
          .regex(/^\d{4}-\d{2}-\d{2}$/)
          .nullable(),
      })
      .parse(d),
  )
  .handler(async ({ context, data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { toMyMobile } = await import("./pickup");
    const phone = data.phone.trim() ? toMyMobile(data.phone) : null;
    if (data.phone.trim() && !phone) return "phone_invalid";
    const r = await supabaseAdmin.rpc("update_member_profile", {
      p_user_id: context.userId,
      p_display_name: data.name,
      p_full_name: data.fullName,
      p_phone: phone as string,
      p_avatar: data.avatar,
      p_dob: data.dob as string,
    });
    return r.error ? "failed" : r.data;
  });
export const acknowledgeMembership = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const r = await supabaseAdmin.rpc("ack_membership_events", { p_user_id: context.userId });
    return !r.error;
  });
/**
 * Deletes the member's account and personal data. The browser must say so on purpose, and the member
 * must have signed in just now; the server checks both.
 */
export const eraseProfile = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ confirm: z.literal(true) }).parse(d))
  .handler(async ({ context }) => {
    const { eraseAccount } = await import("./erasure.server");
    return eraseAccount(context.userId, context.claims);
  });
