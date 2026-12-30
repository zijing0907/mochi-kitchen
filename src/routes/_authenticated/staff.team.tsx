import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { InviteDetails } from "@/components/staff/InviteDetails";
import { InviteDialog } from "@/components/staff/InviteDialog";
import { MemberDetails } from "@/components/staff/MemberDetails";
import { NotYourPage, PageTitle } from "@/components/staff/StaffShell";
import { mainButton } from "@/components/staff/styles";
import { toEntries } from "@/components/staff/team-entries";
import { TeamList } from "@/components/staff/TeamList";
import { useNow } from "@/hooks/use-now";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { getTeam } from "@/lib/staff.functions";
import { staffHead } from "@/lib/staff-head";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/team")({
  /** `who` is the person whose details are open, so a phone's back button closes them. */
  validateSearch: (search: Record<string, unknown>): { who?: string } =>
    typeof search["who"] === "string" ? { who: search["who"] } : {},
  head: staffHead("Staff roles", "The team of Mochi's Little Kitchen, and what everyone may do."),
  component: TeamPage,
});

function TeamPage() {
  const { t } = useI18n();
  const { user, can, branchId } = useDesk();
  const { who } = Route.useSearch();
  const loadTeam = useServerFn(getTeam);
  const query = useBranchData("team", can("team"), (branch) =>
    loadTeam({ data: { branchId: branch } }),
  );
  const load = useLoad(query);
  const now = useNow(60_000);
  const team = query.data;
  const entries = useMemo(
    () => (team && now !== null ? toEntries(team, branchId, now) : []),
    [team, branchId, now],
  );
  const [inviting, setInviting] = useState(false);
  if (!can("team") || team === null) return <NotYourPage />;

  const chosen = entries.find((entry) => entry.id === who);
  // Where both fit, someone is always open: whoever is first and can be changed.
  const open = chosen ?? entries.find((entry) => entry.id !== user.id) ?? entries[0];
  // Another person or branch starts afresh.
  const about = `${open?.id}:${branchId}`;
  const details = cn(!chosen && "max-md:hidden");

  return (
    <div className="flex flex-col px-3 pb-4 md:px-4 lg:pb-6 fits:h-full">
      <div className={cn(chosen && "max-md:hidden")}>
        <PageTitle title={t("staffRoles")}>
          <button type="button" onClick={() => setInviting(true)} className={mainButton}>
            <Plus aria-hidden="true" className="size-5" strokeWidth={2.5} />
            {t("inviteStaff")}
          </button>
        </PageTitle>
      </div>
      <LoadNote load={load} failed={t("teamLoadFailed")} />
      <StaleNote load={load} className="mb-3 shrink-0" />
      {team && (
        <div className="grid gap-3 max-md:pt-3 fits:min-h-0 fits:flex-1 md:grid-cols-[minmax(17.5rem,329fr)_minmax(0,604fr)]">
          <TeamList
            entries={entries}
            selected={open?.id ?? null}
            className={cn(chosen && "max-md:hidden")}
          />
          {open?.member && (
            <MemberDetails key={about} entry={open} member={open.member} className={details} />
          )}
          {open?.invite && (
            <InviteDetails key={about} entry={open} invite={open.invite} className={details} />
          )}
        </div>
      )}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </div>
  );
}
