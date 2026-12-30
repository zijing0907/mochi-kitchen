import type { Key } from "@/lib/i18n";
import type { InviteResult } from "@/lib/staff";

export const INVITE_SAYS: Record<InviteResult, Key> = {
  invited: "inviteSaved",
  granted: "inviteGranted",
  already: "inviteAlready",
  inactive: "inviteInactive",
  duplicate: "inviteOpen",
  ask_admin: "askAdmin",
  demo: "inviteDemo",
  forbidden: "notAllowed",
  failed: "teamFailed",
};
