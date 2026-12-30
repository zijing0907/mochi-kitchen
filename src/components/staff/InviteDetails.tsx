import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { MYT } from "@/lib/pickup";
import { rolesToGive, type NewStaff, type TeamInvite } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { cancelTeamInvite, inviteTeamMember } from "@/lib/staff.functions";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { Fields, LockedField } from "./fields";
import { INVITE_SAYS } from "./invite-says";
import { Person } from "./Person";
import { RolePermissions } from "./RolePermissions";
import { asideButton, mainButton, textButton } from "./styles";
import type { Entry } from "./team-entries";

/** An invitation nobody has used yet: until when it works, and the ways to renew or cancel it. */
export function InviteDetails({
  entry,
  invite,
  className,
}: {
  entry: Entry;
  invite: TeamInvite;
  className?: string | undefined;
}) {
  const { t, tn, lang } = useI18n();
  const { me, refresh } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const inviteFn = useServerFn(inviteTeamMember);
  const cancelFn = useServerFn(cancelTeamInvite);

  const again = useMutation({
    mutationFn: (who: NewStaff) => inviteFn({ data: { ...who, again: true } }),
    onSuccess: (result) => {
      if (result === "invited" || result === "granted") toast.success(t(INVITE_SAYS[result]));
      else toast.error(t(INVITE_SAYS[result]));
      return refresh();
    },
    onError: () => toast.error(t("teamFailed")),
  });
  const cancel = useMutation({
    mutationFn: () => cancelFn({ data: { id: invite.id } }),
    onSuccess: (result) => {
      // Used or cancelled in the meantime: the list shows which.
      if (result === "cancelled") toast.success(t("inviteCancelled"));
      else if (result !== "not_found") {
        toast.error(t(result === "forbidden" ? "notAllowed" : "teamFailed"));
      }
      return refresh();
    },
    onError: () => toast.error(t("teamFailed")),
  });

  const { role, branchId } = invite;
  const expired = entry.status === "expired";
  const mine = role === "staff" ? me.admin : rolesToGive(me).includes(role);
  const busy = again.isPending || cancel.isPending;
  const until = new Date(invite.expiresAt).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-MY", {
    timeZone: MYT,
    day: "numeric",
    month: "short",
  });

  return (
    <Person
      entry={entry}
      status={entry.status}
      className={className}
      actions={
        mine && (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => cancel.mutate()}
              className={cn(textButton, asideButton, "text-destructive")}
            >
              {t("cancelInvite")}
            </button>
            {/* One from before staff had branches cannot be sent again as it was. */}
            {role !== "staff" && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  again.mutate({ name: entry.name, email: invite.email, role, branchId })
                }
                className={cn(mainButton, "grow @md:grow-0")}
              >
                {t("inviteAgain")}
              </button>
            )}
          </>
        )
      }
    >
      <div className="mt-[clamp(0.6rem,1.8dvh,1.5rem)] shrink-0">
        <Fields>
          <LockedField
            icon
            label={t("branchLabel")}
            value={role === "staff" ? t("statusWaiting") : branchLabel(branchId)}
          />
          <LockedField label={t("role")} value={roleLabel(role)} />
        </Fields>
        <p className="mt-2 text-muted-foreground">
          <b className={cn(expired ? "text-destructive" : "text-foreground")}>
            {expired ? t("inviteExpired") : tn("invitedUntil", until)}
          </b>
          {!expired && ` · ${t("invitePending")}`}
          {!mine && ` · ${t("adminChanges")}`}
        </p>
      </div>
      <RolePermissions role={role === "staff" ? null : role} branchId={branchId} />
    </Person>
  );
}
