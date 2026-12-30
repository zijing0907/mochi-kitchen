import { useMutation } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  Clock,
  Ellipsis,
  Info,
  LoaderCircle,
  Lock,
  Pencil,
  UserCheck,
  UserX,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n, type Key } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { rolesToGive, type SaveStaffResult, type StaffRole, type TeamMember } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { saveTeamMember } from "@/lib/staff.functions";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { Ask } from "./dialogs";
import { Fields, LockedField, SelectField } from "./fields";
import { PermissionTable } from "./PermissionTable";
import { Notice, Person } from "./Person";
import { SquareButton } from "./SquareButton";
import { mainButton, menu, menuItem, plainButton } from "./styles";
import type { Entry } from "./team-entries";
import { useAskFirst, useUnsaved } from "./Unsaved";
import { useSend } from "./use-send";

const SAYS: Record<Exclude<SaveStaffResult, "saved">, Key> = {
  own: "ownAccess",
  forbidden: "notAllowed",
  not_found: "staffGone",
  changed: "changedFirst",
  ask_admin: "askAdmin",
  failed: "teamFailed",
};

type Change = { role: StaffRole; active: boolean; branchId: string | null };
/** What is picked but not saved yet, and which state of this person it was picked for. */
type Wanted = { role: StaffRole; version: number; saved?: true };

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
  const { t, tn, lang } = useI18n();
  const { user, me, branchId: scope, places, refresh, recheck } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const askFirst = useAskFirst();
  const save = useServerFn(saveTeamMember);

  // An admin can look at someone's role at any branch. A manager only knows about the one at their own.
  const [picked, setPicked] = useState<string | null>(null);
  const branchId = picked ?? scope ?? entry.branchIds[0] ?? null;
  const there = member.places.find((place) => place.branchId === branchId);
  const now: StaffRole | null = member.admin ? "admin" : (there?.role ?? null);
  const active = member.admin || there?.active === true;
  /** Their role there is switched off, so for now it allows nothing. */
  const off = there !== undefined && !active;

  const own = member.userId === user.id;
  const roles = rolesToGive(me);
  // A manager looks after those who have a role a manager may give.
  const editable = !own && (me.admin || (now !== null && roles.includes(now)));

  const [wanted, setWanted] = useState<Wanted | null>(null);
  // Somebody else may do the same first, or take this person out of their hands. Once it is saved, it
  // stays in view until the list has it too.
  const edit =
    wanted &&
    editable &&
    wanted.role !== now &&
    !(wanted.saved && wanted.version !== member.version)
      ? wanted
      : null;
  useEffect(() => {
    if (!edit) setWanted(null);
  }, [edit]);
  const role = edit?.role ?? now;
  const wholeCafe = role === "admin";
  /** Whatever role they get there, it stays switched off. */
  const waits = off && !wholeCafe;
  const unsaved = edit !== null && !edit.saved;
  const overtaken = unsaved && edit.version !== member.version;
  useUnsaved(unsaved ? member.name : null);

  const [asking, setAsking] = useState<{ change: Change; notes: Key[] } | "leave" | null>(null);

  const saving = useMutation({
    mutationFn: (change: Change) =>
      inTime(
        save({
          data: { ...change, userId: member.userId, version: edit?.version ?? member.version },
        }),
      ),
    onSuccess: async (result) => {
      if (result === "saved") {
        toast.success(t("saved"));
        setWanted((before) => before && { ...before, saved: true });
      } else {
        toast.error(t(SAYS[result]));
        // What they may do themselves may have changed.
        if (result === "forbidden") recheck();
      }
      await refresh();
      // A refusal that may pass keeps what was picked, for another try.
      if (result !== "saved" && result !== "failed" && result !== "ask_admin") setWanted(null);
    },
    onError: () => {
      toast.error(t(navigator.onLine ? "teamFailed" : "staffOffline"));
      // Without an answer it may have worked all the same.
      void refresh();
    },
  });
  const send = useSend(saving.mutateAsync);
  const busy = saving.isPending;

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
    else send(change);
  };
  const pickRole = (next: StaffRole) =>
    setWanted(next === now ? null : { role: next, version: edit?.version ?? member.version });
  const pickBranch = (next: string) => {
    // A role that was picked for one branch says nothing about another, unless they have none yet.
    if (edit === null || member.admin || now === null) setPicked(next);
    else
      askFirst(() => {
        setWanted(null);
        setPicked(next);
      });
  };
  const saveRole = () => {
    if (!role || (!wholeCafe && !branchId)) return;
    // Whoever has no role there yet starts to work there.
    apply({ role, active: !waits, branchId: wholeCafe ? null : branchId });
  };
  /** The menu is about this person as they are, not about what is picked. */
  const asTheyAre = (go: () => void) => () =>
    askFirst(() => {
      setWanted(null);
      go();
    });
  const elsewhere = member.places.filter((p) => p.active && p.branchId !== branchId);
  const switchOff = (everywhere: boolean) =>
    send(
      everywhere || member.admin
        ? { role: "admin", active: false, branchId: null }
        : { role: now ?? "cashier", active: false, branchId },
    );

  const changing = edit !== null && !waits;
  const note: Key | null = own
    ? "ownAccess"
    : !editable
      ? "adminChanges"
      : off
        ? "offNote"
        : !wholeCafe && !member.admin && branchId && !there
          ? "newBranchNote"
          : null;
  // Only an admin has more than one branch to tell apart.
  const scopeNote = me.admin
    ? [
        wholeCafe
          ? t("appliesEverywhere")
          : branchId && tn("appliesToBranch", branchLabel(branchId)),
        !wholeCafe &&
          !member.admin &&
          elsewhere.length > 0 &&
          tn(
            "worksAlsoAt",
            new Intl.ListFormat(lang).format(elsewhere.map((p) => branchLabel(p.branchId))),
          ),
      ]
        .filter(Boolean)
        .join(" · ")
    : undefined;

  return (
    <Person
      entry={entry}
      status={member.admin || there ? (active ? "active" : "inactive") : entry.status}
      className={className}
      more={
        editable &&
        (active || off) && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild disabled={busy}>
              <SquareButton label={t("moreActions")} icon={Ellipsis} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className={cn(menu, "min-w-52")}>
              {active ? (
                <DropdownMenuItem
                  className={cn(menuItem, "text-destructive focus:text-destructive")}
                  onSelect={asTheyAre(() => setAsking("leave"))}
                >
                  <UserX aria-hidden="true" />
                  {t("deactivate")}
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem
                  className={cn(menuItem, "text-good focus:text-good")}
                  onSelect={asTheyAre(() => now && apply({ role: now, active: true, branchId }))}
                >
                  <UserCheck aria-hidden="true" />
                  {t("activate")}
                </DropdownMenuItem>
              )}
            </DropdownMenuContent>
          </DropdownMenu>
        )
      }
      actions={
        editable && (
          <>
            {unsaved && (
              <p className="mr-auto flex items-center gap-2 font-bold text-warn @max-md:basis-full">
                <Pencil aria-hidden="true" className="size-5" />
                {t("unsaved")}
              </p>
            )}
            <button
              type="button"
              disabled={busy || !unsaved}
              onClick={() => setWanted(null)}
              className={cn(plainButton, "grow @md:grow-0")}
            >
              {t("discard")}
            </button>
            <button
              type="button"
              disabled={busy || !unsaved || overtaken || !(wholeCafe || branchId)}
              aria-busy={busy}
              onClick={saveRole}
              className={cn(mainButton, "grow @md:grow-0")}
            >
              {busy && (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-5 animate-spin motion-reduce:hidden"
                />
              )}
              {t("saveChanges")}
            </button>
          </>
        )
      }
    >
      <div className="mt-3">
        <Fields>
          {wholeCafe ? (
            <LockedField icon label={t("branchLabel")} value={t("allBranches")} />
          ) : !editable || !me.admin ? (
            <LockedField
              icon
              label={t("branchLabel")}
              hint={editable ? t("branchLocked") : undefined}
              value={branchLabel(branchId)}
            />
          ) : (
            <SelectField
              label={t("branchLabel")}
              value={branchId ?? ""}
              placeholder={t("chooseBranchHere")}
              disabled={busy}
              options={places.flatMap((id) =>
                id === null ? [] : [{ value: id, label: branchLabel(id) }],
              )}
              onChange={pickBranch}
            />
          )}
          {editable ? (
            <SelectField
              label={t(edit ? "newRole" : "role")}
              value={role ?? ""}
              placeholder={t("chooseRole")}
              marked={edit !== null}
              disabled={busy}
              options={roles.map((r) => ({ value: r, label: roleLabel(r) }))}
              onChange={(next) => pickRole(next as StaffRole)}
            />
          ) : (
            <LockedField label={t("role")} value={role ? roleLabel(role) : "–"} />
          )}
        </Fields>
      </div>
      {overtaken && (
        <Notice icon={Info} className="bg-secondary text-secondary-foreground">
          <p role="alert" className="flex flex-wrap items-center gap-x-3">
            {t("changedMeanwhile")}
            <button
              type="button"
              onClick={() => setWanted(null)}
              className="min-h-11 font-bold underline underline-offset-4"
            >
              {t("loadLatest")}
            </button>
          </p>
        </Notice>
      )}
      {/* It is there all along, so that what appears in it is read out. */}
      <div role="status">
        {edit && role && !overtaken && (
          <Notice className="flex-wrap justify-between gap-x-4 gap-y-1 bg-warn-soft">
            <p className="flex flex-wrap items-center gap-x-2.5 text-[1.05rem] font-bold">
              {now ? roleLabel(now) : t("noRoleHere")}
              <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
              <span className="sr-only">→</span>
              {roleLabel(role)}
            </p>
            <p className="flex items-center gap-2">
              <Clock aria-hidden="true" strokeWidth={1.9} className="size-5 shrink-0" />
              {t(waits ? "effectOnceActive" : "effectNow")}
            </p>
          </Notice>
        )}
      </div>
      {!edit && note && <Notice icon={own || !editable ? Lock : Info}>{t(note)}</Notice>}
      <PermissionTable
        title={t(changing ? "permChanges" : "permCurrent")}
        now={{ title: "colCurrent", role: active ? now : null }}
        then={
          waits
            ? { title: "colOnceActive", role }
            : changing
              ? { title: "colAfter", role }
              : undefined
        }
        changing={changing}
        note={scopeNote}
      />

      {asking === "leave" && (
        <Ask
          title={tn("deactivateAsk", member.name)}
          onStay={() => setAsking(null)}
          actions={
            elsewhere.length > 0 && !member.admin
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
          actions={[{ label: t("changeRole"), run: () => send(asking.change) }]}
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
