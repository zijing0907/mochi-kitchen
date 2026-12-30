import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, Search, SlidersHorizontal } from "lucide-react";
import { useState } from "react";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { useI18n, type Key } from "@/lib/i18n";
import { STAFF_ROLES, type StaffRole } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useDate, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { StaffAvatar } from "./StaffAvatar";
import { StatusPill } from "./StatusPill";
import { card, field, menu, menuItem, quietButton, textButton } from "./styles";
import { TabButton } from "./TabButton";
import {
  inAddress,
  matches,
  NO_FILTER,
  STATUS_LABEL,
  TAB_STATUSES,
  tabOf,
  TEAM_TABS,
  type Entry,
  type EntryStatus,
  type Filter,
  type TeamTab,
} from "./team-entries";

const ANY = "any";
const TAB_NAMES: Record<TeamTab, Key> = { members: "tabMembers", invitations: "tabInvitations" };

/** Everyone on the team, and everyone who is invited to it. What was searched for stays while people are opened. */
export function TeamList({
  entries,
  tab,
  selected,
  className,
}: {
  entries: readonly Entry[];
  tab: TeamTab;
  /** Whose details are open. */
  selected: string | null;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const found = entries.filter((entry) => matches(entry, filter));
  const inTab = (list: readonly Entry[], one: TeamTab) =>
    list.filter((entry) => tabOf(entry) === one);
  const shown = inTab(found, tab);
  const none = inTab(entries, tab).length === 0;
  return (
    <section
      aria-label={t("team")}
      className={cn(card, "@container flex min-w-0 flex-col panels:min-h-0", className)}
    >
      <div className="shrink-0 px-3.5">
        <div
          role="group"
          aria-label={t("team")}
          className="no-scrollbar flex overflow-x-auto border-b border-line"
        >
          {TEAM_TABS.map((one) => (
            <TabButton
              key={one}
              open={one === tab}
              count={inTab(found, one).length}
              onClick={() =>
                void navigate({
                  to: "/staff/team",
                  search: { tab: inAddress(one) },
                  replace: true,
                })
              }
              className="h-13.5 grow justify-center px-2 @min-[20rem]:grow-0 @min-[20rem]:px-4"
            >
              {t(TAB_NAMES[one])}
            </TabButton>
          ))}
        </div>
        <div className="mt-3.5 flex gap-2.5">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t("searchStaff")}</span>
            <Search
              aria-hidden="true"
              className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground @max-[17.5rem]:hidden"
            />
            <input
              type="search"
              value={filter.text}
              onChange={(event) => setFilter({ ...filter, text: event.target.value })}
              placeholder={t("searchStaff")}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
              className={cn(
                field,
                "border-border bg-card pr-2 pl-10.5 text-base placeholder:text-muted-foreground @max-[17.5rem]:pl-3",
              )}
            />
          </label>
          <FilterMenu filter={filter} tab={tab} onChange={setFilter} />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="px-4 pt-8 pb-10 text-center text-muted-foreground">
          <p>{t(!none ? "noMatch" : tab === "members" ? "noTeam" : "noInvitations")}</p>
          {!none && (
            <button
              type="button"
              onClick={() => setFilter(NO_FILTER)}
              className={cn(textButton, "mt-2 text-secondary-foreground")}
            >
              {t("clearFilters")}
            </button>
          )}
        </div>
      ) : (
        <ul
          key={tab}
          className="mt-3 px-3.5 pb-3.5 panels:min-h-0 panels:overflow-y-auto upright:grid upright:grid-cols-2 upright:gap-x-3"
        >
          {shown.map((entry) => (
            <Row key={entry.id} entry={entry} selected={entry.id === selected} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ entry, selected }: { entry: Entry; selected: boolean }) {
  const { t, tn } = useI18n();
  const { user, branchId } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  const date = useDate();
  // On a phone the details are a page of their own, which "back" closes.
  const phone = useIsMobile();
  const { branchIds, invite } = entry;
  const where =
    branchId !== null || branchIds.length === 0
      ? null
      : branchIds.length === 1
        ? branchLabel(branchIds[0] ?? null)
        : tn("worksAtBranches", branchIds.length);
  return (
    // A line between two rows, but none along the one that is picked, and none where two stand side by side.
    <li className="border-t border-line first:border-transparent md:has-data-selected:border-transparent upright:border-transparent md:[&:has([data-selected])+li]:border-transparent">
      <Link
        to="/staff/team"
        search={{ tab: inAddress(tabOf(entry)), who: entry.id }}
        replace={!phone}
        data-testid="team-entry"
        data-selected={selected || undefined}
        aria-current={selected || undefined}
        className="flex items-center gap-3.5 rounded-2xl py-[clamp(0.6rem,1.75dvh,1rem)] pr-3 pl-3 outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:data-selected:bg-secondary"
      >
        <StaffAvatar
          id={entry.id}
          name={entry.name}
          className={cn("size-13", entry.status !== "active" && "opacity-60")}
        />
        <span className="min-w-0 flex-1 leading-snug text-muted-foreground">
          <span className="flex flex-wrap items-center gap-x-2.5 text-foreground">
            <span className="min-w-0 text-[1.1rem] font-bold wrap-anywhere">{entry.name}</span>
            {entry.id === user.id && (
              <span className="rounded-full bg-busy-soft px-2.5 py-px text-sm font-bold">
                {t("you")}
              </span>
            )}
          </span>
          <span className="block">{entry.roles.map(roleLabel).join("\u00a0· ")}</span>
          {where && <span className="block">{where}</span>}
          {entry.status !== "active" && (
            <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <StatusPill status={entry.status} small />
              {invite &&
                (entry.status === "expired"
                  ? date(invite.expiresAt)
                  : tn("untilDate", date(invite.expiresAt)))}
            </span>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
      </Link>
    </li>
  );
}

/** By role and status; the search field next to it is for names and addresses. */
function FilterMenu({
  filter,
  tab,
  onChange,
}: {
  filter: Filter;
  tab: TeamTab;
  onChange: (filter: Filter) => void;
}) {
  const { t } = useI18n();
  const roleLabel = useRoleLabel();
  const status = filter.status[tab];
  const on = filter.role !== null || status !== null;
  const item = cn(menuItem, "pl-9");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("filterStaff")}
        data-on={on || undefined}
        className={cn(
          quietButton,
          "relative h-11.5 w-11.5 shrink-0 justify-center border border-border bg-card data-on:border-primary data-on:bg-secondary",
        )}
      >
        <SlidersHorizontal aria-hidden="true" className="size-5" />
        {on && (
          <span className="absolute -top-1 -right-1 size-3 rounded-full border-2 border-card bg-primary" />
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className={cn(menu, "max-h-(--radix-dropdown-menu-content-available-height) min-w-56")}
      >
        <DropdownMenuLabel className="px-3">{t("role")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={filter.role ?? ANY}
          onValueChange={(role) =>
            onChange({ ...filter, role: role === ANY ? null : (role as StaffRole) })
          }
        >
          <DropdownMenuRadioItem value={ANY} className={item}>
            {t("allRoles")}
          </DropdownMenuRadioItem>
          {STAFF_ROLES.map((role) => (
            <DropdownMenuRadioItem key={role} value={role} className={item}>
              {roleLabel(role)}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator className="mx-1 bg-line" />
        <DropdownMenuLabel className="px-3">{t("accountStatus")}</DropdownMenuLabel>
        <DropdownMenuRadioGroup
          value={status ?? ANY}
          onValueChange={(next) =>
            onChange({
              ...filter,
              status: { ...filter.status, [tab]: next === ANY ? null : (next as EntryStatus) },
            })
          }
        >
          <DropdownMenuRadioItem value={ANY} className={item}>
            {t("anyStatus")}
          </DropdownMenuRadioItem>
          {TAB_STATUSES[tab].map((one) => (
            <DropdownMenuRadioItem key={one} value={one} className={item}>
              {t(STATUS_LABEL[one])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
