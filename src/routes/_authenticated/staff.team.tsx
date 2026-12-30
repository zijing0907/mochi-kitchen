import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Plus } from "lucide-react";
import { useMemo, useState } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { InviteDetails } from "@/components/staff/InviteDetails";
import { InviteDialog } from "@/components/staff/InviteDialog";
import { MemberDetails } from "@/components/staff/MemberDetails";
import { NotYourPage, PageTitle } from "@/components/staff/StaffShell";
import { card, outlineButton } from "@/components/staff/styles";
import { tabOf, toEntries, type TeamTab } from "@/components/staff/team-entries";
import { TeamList } from "@/components/staff/TeamList";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNow } from "@/hooks/use-now";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { getTeam } from "@/lib/staff.functions";
import { staffHead } from "@/lib/staff-head";
import { cn } from "@/lib/utils";

/**
 * `who` is the person whose details are open, so a phone's back button closes them. `tab` is the list,
 * which stays open when they leave it.
 */
type Search = { tab?: Exclude<TeamTab, "members"> | undefined; who?: string | undefined };

export const Route = createFileRoute("/_authenticated/staff/team")({
  validateSearch: ({ tab, who }: Record<string, unknown>): Search => ({
    tab: tab === "invitations" ? tab : undefined,
    who: typeof who === "string" ? who : undefined,
  }),
  head: staffHead(
    "Team roles & permissions",
    "The team of Mochi's Little Kitchen, and what everyone may do.",
  ),
  component: TeamPage,
});

function TeamPage() {
  const { t } = useI18n();
  const { user, can, branchId } = useDesk();
  const search = Route.useSearch();
  const phone = useIsMobile();
  const loadTeam = useServerFn(getTeam);
  const query = useBranchData("team", can("team"), (branch) =>
    loadTeam({ data: { branchId: branch } }),
  );
  const load = useLoad(query);
  const now = useNow(60_000);
  const team = query.data;
  const entries = useMemo(
    () => (team && now !== null ? toEntries(team, branchId, now, user.id) : []),
    [team, branchId, now, user.id],
  );
  const [inviting, setInviting] = useState(false);
  if (!can("team") || team === null) return <NotYourPage />;

  const chosen = entries.find((entry) => entry.id === search.who);
  const tab = chosen ? tabOf(chosen) : (search.tab ?? "members");
  const listed = entries.filter((entry) => tabOf(entry) === tab);
  // Where there is room for both, someone is always open: whoever is first and can be changed.
  const first = listed.find((entry) => entry.id !== user.id) ?? listed[0];
  const open = chosen ?? (phone ? undefined : first);
  // Another person or branch starts afresh.
  const about = `${open?.id}:${branchId}`;
  // A phone shows one or the other.
  const list = cn(chosen && "max-md:invisible");
  const details = cn(!chosen && "max-md:hidden");

  return (
    <div className="flex flex-col px-3 pb-4 md:px-4 lg:pb-3.5 panels:h-full">
      <div className={list}>
        <PageTitle title={t("staffRoles")}>
          <button
            type="button"
            onClick={() => setInviting(true)}
            className={cn(outlineButton, "gap-2.5 max-md:px-4")}
          >
            <Plus aria-hidden="true" className="size-5" strokeWidth={2.5} />
            {t("inviteStaff")}
          </button>
        </PageTitle>
      </div>
      <LoadNote load={load} failed={t("teamLoadFailed")} />
      <StaleNote load={load} className="mb-3 shrink-0" />
      {team && (
        <div className="grid gap-3.5 md:grid-cols-[minmax(17rem,35fr)_minmax(0,65fr)] panels:min-h-0 panels:flex-1 panels:grid-rows-[minmax(0,1fr)] upright:grid-cols-[minmax(0,1fr)] upright:grid-rows-[fit-content(35%)_minmax(0,1fr)]">
          <TeamList entries={entries} tab={tab} selected={open?.id ?? null} className={list} />
          {open?.member && (
            <MemberDetails key={about} entry={open} member={open.member} className={details} />
          )}
          {open?.invite && (
            <InviteDetails key={about} entry={open} invite={open.invite} className={details} />
          )}
          {!open && (
            <p
              className={cn(
                card,
                "flex items-center justify-center p-8 text-center text-muted-foreground max-md:hidden",
              )}
            >
              {t(tab === "members" ? "noTeam" : "noInvitationsHint")}
            </p>
          )}
        </div>
      )}
      {inviting && <InviteDialog onClose={() => setInviting(false)} />}
    </div>
  );
}
