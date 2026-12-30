import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { useI18n, type Key } from "@/lib/i18n";
import { rolesToGive, type SaveStaffResult, type StaffRole, type TeamMember } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { saveTeamMember } from "@/lib/staff.functions";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { Ask } from "./dialogs";
import { Fields, LockedField, SelectField } from "./fields";
import { Person } from "./Person";
import { RolePermissions } from "./RolePermissions";
import { asideButton, mainButton, plainButton, textButton } from "./styles";
import type { Entry } from "./team-entries";
import { useUnsaved } from "./Unsaved";

const SAYS: Record<Exclude<SaveStaffResult, "saved">, Key> = {
  own: "ownAccess",
  forbidden: "notAllowed",
  not_found: "staffGone",
  changed: "changedFirst",
  ask_admin: "askAdmin",
  failed: "teamFailed",
};

type Change = { role: StaffRole; active: boolean; branchId: string | null };

/** What someone on the team may do, and the way to change it. It starts afresh for each person and branch. */
export function MemberDetails({
  entry,
  member,
  className,
}: {
  entry: Entry;
  member: TeamMember;
  className?: string | undefined;
}) {
  const { t, tn } = useI18n();
  const { user, me, branchId: scope, places, refresh } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const save = useServerFn(saveTeamMember);

  // With the whole café in view, an admin picks which branch this is about.
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = scope ?? picked ?? entry.branchIds[0] ?? null;
  const there = member.places.find((place) => place.branchId === branchId);
  const now: StaffRole | null = member.admin ? "admin" : (there?.role ?? null);

  // What is picked but not saved yet, and which state of this person it was picked for.
  const [edit, setEdit] = useState<{ role: StaffRole; version: number; saved?: true } | null>(null);
  const role = edit?.role ?? now;
  const overtaken = edit !== null && !edit.saved && edit.version !== member.version;
  const wholeCafe = role === "admin";
  useUnsaved(edit && !edit.saved ? member.name : null);

  const [asking, setAsking] = useState<{ change: Change; notes: Key[] } | "leave" | null>(null);

  const saving = useMutation({
    mutationFn: (change: Change) =>
      save({
        data: { ...change, userId: member.userId, version: edit?.version ?? member.version },
      }),
    onSuccess: async (result) => {
      if (result === "saved") {
        toast.success(t("saved"));
        // What was picked stays in view until the list has it too.
        setEdit((picked) => picked && { ...picked, saved: true });
      } else {
        toast.error(t(SAYS[result]));
      }
      await refresh();
      // A refusal that may pass keeps what was picked, for another try.
      if (result !== "failed" && result !== "ask_admin") setEdit(null);
    },
    onError: () => toast.error(t("teamFailed")),
  });

  const own = member.userId === user.id;
  const roles = rolesToGive(me);
  // A manager looks after those who have a role a manager may give.
  const editable = !own && (me.admin || (now !== null && roles.includes(now)));
  const active = member.admin || there?.active === true;
  const status = member.admin || there ? (active ? "active" : "inactive") : entry.status;

  const pickRole = (next: StaffRole) =>
    setEdit(next === now ? null : { role: next, version: edit?.version ?? member.version });

  /** Saves, but asks first when it gives or takes away what only a few people should have. */
  const apply = (change: Change) => {
    const notes: Key[] = [];
    if (change.active && change.role !== now) {
      if (change.role === "admin") notes.push("toAdminNote");
      if (change.role === "manager") notes.push("toManagerNote");
      if ((now === "admin" || (now === "manager" && active)) && change.role !== "admin") {
        notes.push("fromManagerNote");
      }
    }
    if (notes.length > 0) setAsking({ change, notes });
    else saving.mutate(change);
  };
  const saveRole = () => {
    if (!role || (!wholeCafe && !branchId)) return;
    // Whoever has no role there yet starts to work there; whoever is switched off stays so.
    const works = wholeCafe || member.admin || !there || there.active;
    apply({ role, active: works, branchId: wholeCafe ? null : branchId });
  };
  const switchOn = () => {
    if (role && there) apply({ role, active: true, branchId });
  };
  const elsewhere = member.places.some((p) => p.active && p.branchId !== branchId);
  const switchOff = (everywhere: boolean) =>
    saving.mutate(
      everywhere || member.admin
        ? { role: "admin", active: false, branchId: null }
        : { role: now ?? "cashier", active: false, branchId },
    );

  const note: Key | null = own
    ? "ownAccess"
    : !editable
      ? "adminChanges"
      : !wholeCafe && !member.admin && branchId && !there
        ? "newBranchNote"
        : null;
  const busy = saving.isPending;
  const ready = edit !== null && !overtaken && (wholeCafe || branchId !== null);

  return (
    <Person
      entry={entry}
      status={status}
      className={className}
      actions={
        editable && (
          <>
            {active ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => setAsking("leave")}
                className={cn(textButton, asideButton, "text-destructive")}
              >
                {t("deactivate")}
              </button>
            ) : (
              there && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={switchOn}
                  className={cn(textButton, asideButton, "text-good")}
                >
                  {t("activate")}
                </button>
              )
            )}
            <button
              type="button"
              disabled={busy || edit === null}
              onClick={() => setEdit(null)}
              className={cn(plainButton, "grow @md:grow-0")}
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              disabled={busy || !ready}
              onClick={saveRole}
              className={cn(mainButton, "grow @md:grow-0")}
            >
              {t("saveChanges")}
            </button>
          </>
        )
      }
    >
      <div className="mt-[clamp(0.6rem,1.8dvh,1.5rem)] shrink-0">
        <Fields>
          {wholeCafe ? (
            <LockedField icon label={t("branchLabel")} value={t("allBranches")} />
          ) : scope !== null || !editable ? (
            <LockedField icon label={t("branchLabel")} value={branchLabel(branchId)} />
          ) : (
            <SelectField
              label={t("branchLabel")}
              value={branchId ?? ""}
              placeholder={t("chooseBranchHere")}
              // Looking at another branch would drop a role picked for this one.
              disabled={busy || (edit !== null && !member.admin && now !== null)}
              options={places.flatMap((id) =>
                id === null ? [] : [{ value: id, label: branchLabel(id) }],
              )}
              onChange={setPicked}
            />
          )}
          {editable ? (
            <SelectField
              label={t("role")}
              value={role ?? ""}
              placeholder={t("chooseRole")}
              disabled={busy}
              options={roles.map((r) => ({ value: r, label: roleLabel(r) }))}
              onChange={(next) => pickRole(next as StaffRole)}
            />
          ) : (
            <LockedField label={t("role")} value={role ? roleLabel(role) : "–"} />
          )}
        </Fields>
        {overtaken ? (
          <p role="alert" className="mt-2 text-secondary-foreground">
            {t("changedMeanwhile")}{" "}
            <button
              type="button"
              onClick={() => setEdit(null)}
              className="font-bold underline underline-offset-4"
            >
              {t("loadLatest")}
            </button>
          </p>
        ) : (
          note && <p className="mt-2 text-muted-foreground">{t(note)}</p>
        )}
      </div>
      <RolePermissions role={role} branchId={branchId} />

      {asking === "leave" && (
        <Ask
          title={tn("deactivateAsk", member.name)}
          onStay={() => setAsking(null)}
          actions={
            elsewhere && !member.admin
              ? [
                  {
                    label: tn("deactivateHere", branchLabel(branchId)),
                    run: () => switchOff(false),
                    danger: true,
                  },
                  { label: t("deactivateAll"), run: () => switchOff(true), danger: true },
                ]
              : [{ label: t("deactivate"), run: () => switchOff(false), danger: true }]
          }
        >
          <p>{t("deactivateNote")}</p>
        </Ask>
      )}
      {asking !== null && asking !== "leave" && (
        <Ask
          title={tn("changeRoleAsk", member.name)}
          onStay={() => setAsking(null)}
          actions={[{ label: t("changeRole"), run: () => saving.mutate(asking.change) }]}
        >
          <p className="font-bold text-foreground">
            {now && `${roleLabel(now)} → `}
            {roleLabel(asking.change.role)}
          </p>
          {asking.notes.map((words) => (
            <p key={words}>{t(words)}</p>
          ))}
        </Ask>
      )}
    </Person>
  );
}
