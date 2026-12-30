import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Clock, Lock } from "lucide-react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { rolesToGive, type NewStaff, type TeamInvite } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { cancelTeamInvite, inviteTeamMember } from "@/lib/staff.functions";
import { useBranchLabel, useClock, useDate, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { Fields, LockedField } from "./fields";
import { INVITE_SAYS } from "./invite-says";
import { PermissionTable } from "./PermissionTable";
import { Notice, Person } from "./Person";
import { mainButton, plainButton } from "./styles";
import type { Entry } from "./team-entries";
import { useSend } from "./use-send";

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
  const { t, tn } = useI18n();
  const { me, refresh, recheck } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const date = useDate();
  const clock = useClock();
  const inviteFn = useServerFn(inviteTeamMember);
  const cancelFn = useServerFn(cancelTeamInvite);
  const onError = () => {
    toast.error(t(navigator.onLine ? "teamFailed" : "staffOffline"));
    // Without an answer it may have worked all the same.
    void refresh();
  };

  const again = useMutation({
    mutationFn: (who: NewStaff) => inTime(inviteFn({ data: { ...who, again: true } })),
    onSuccess: (result) => {
      if (result === "invited" || result === "granted") toast.success(t(INVITE_SAYS[result]));
      else toast.error(t(INVITE_SAYS[result]));
      if (result === "forbidden") recheck();
      return refresh();
    },
    onError,
  });
  const cancel = useMutation({
    mutationFn: (id: string) => inTime(cancelFn({ data: { id } })),
    onSuccess: (result) => {
      // Used or cancelled in the meantime: the list shows which.
      if (result === "cancelled") toast.success(t("inviteCancelled"));
      else if (result !== "not_found") {
        toast.error(t(result === "forbidden" ? "notAllowed" : "teamFailed"));
      }
      if (result === "forbidden") recheck();
      return refresh();
    },
    onError,
  });
  const sendAgain = useSend(again.mutateAsync);
  const sendCancel = useSend(cancel.mutateAsync);

  const { role, branchId } = invite;
  const mine = role === "staff" ? me.admin : rolesToGive(me).includes(role);
  const busy = again.isPending || cancel.isPending;
  const until = `${date(invite.expiresAt)}, ${clock(invite.expiresAt)}`;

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
              onClick={() => sendCancel(invite.id)}
              className={cn(plainButton, "grow text-destructive @md:grow-0")}
            >
              {t("cancelInvite")}
            </button>
            {/* One from before staff had branches cannot be sent again as it was. */}
            {role !== "staff" && (
              <button
                type="button"
                disabled={busy}
                onClick={() => sendAgain({ name: entry.name, email: invite.email, role, branchId })}
                className={cn(mainButton, "grow @md:grow-0")}
              >
                {t("inviteAgain")}
              </button>
            )}
          </>
        )
      }
    >
      <div className="mt-3">
        <Fields>
          <LockedField
            icon
            label={t("branchLabel")}
            value={role === "staff" ? t("statusWaiting") : branchLabel(branchId)}
          />
          <LockedField label={t("role")} value={roleLabel(role)} />
        </Fields>
      </div>
      <Notice icon={Clock}>
        <p>
          <b className={cn(entry.status === "expired" && "text-destructive")}>
            {tn(entry.status === "expired" ? "inviteExpired" : "invitedUntil", until)}
          </b>
          {entry.status !== "expired" && <> · {t("invitePending")}</>}
        </p>
      </Notice>
      {!mine && <Notice icon={Lock}>{t("adminChanges")}</Notice>}
      <PermissionTable
        title={t("rolePermissions")}
        now={{ title: "colOnceJoined", role: role === "staff" ? null : role }}
      />
    </Person>
  );
}
