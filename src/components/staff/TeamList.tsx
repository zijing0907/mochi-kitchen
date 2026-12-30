import { Link } from "@tanstack/react-router";
import { ChevronRight, ListFilter, Search } from "lucide-react";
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
import { useI18n } from "@/lib/i18n";
import { STAFF_ROLES, type StaffRole } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { StaffAvatar } from "./StaffAvatar";
import { StatusPill } from "./StatusPill";
import { card, field, menu, menuItem, quietButton, textButton } from "./styles";
import { matches, NO_FILTER, STATUS_LABEL, type Entry, type Filter } from "./team-entries";

const ANY = "any";
const STATUSES = ["active", "inactive", "invited"] as const;

export function TeamList({
  entries,
  selected,
  className,
}: {
  entries: readonly Entry[];
  /** Whose details are open. */
  selected: string | null;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const shown = entries.filter((entry) => matches(entry, filter));
  return (
    <section
      aria-labelledby="team-members"
      className={cn(card, "@container flex min-w-0 flex-col fits:min-h-0", className)}
    >
      <div className="shrink-0 px-4 pt-4 pb-3">
        <h2
          id="team-members"
          className="flex items-center gap-2.5 text-[1.5rem] leading-tight font-extrabold tracking-tight"
        >
          <span className="min-w-0 truncate">{t("teamMembers")}</span>
          <span
            data-testid="team-count"
            className="flex h-7 min-w-9 shrink-0 items-center justify-center rounded-full bg-secondary px-2 text-base font-bold tracking-normal"
          >
            {entries.filter((entry) => entry.member).length}
          </span>
        </h2>
        <div className="mt-3 flex gap-2">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">{t("searchStaff")}</span>
            <Search
              aria-hidden="true"
              className="absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={filter.text}
              onChange={(event) => setFilter({ ...filter, text: event.target.value })}
              placeholder={t("searchStaff")}
              className={cn(field, "bg-card pr-3 pl-11 placeholder:text-muted-foreground")}
            />
          </label>
          <FilterMenu filter={filter} onChange={setFilter} />
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="px-4 pt-6 pb-10 text-center text-muted-foreground">
          <p>{t(entries.length === 0 ? "noTeam" : "noMatch")}</p>
          {entries.length > 0 && (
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
        <ul className="px-2 pb-2 fits:min-h-0 fits:overflow-y-auto">
          {shown.map((entry) => (
            <Row key={entry.id} entry={entry} selected={entry.id === selected} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ entry, selected }: { entry: Entry; selected: boolean }) {
  const { tn } = useI18n();
  const { branchId } = useDesk();
  const roleLabel = useRoleLabel();
  const branchLabel = useBranchLabel();
  // On a phone the details are a page of their own, which "back" closes.
  const phone = useIsMobile();
  const { branchIds } = entry;
  const where =
    branchId !== null || branchIds.length === 0
      ? null
      : branchIds.length === 1
        ? branchLabel(branchIds[0] ?? null)
        : tn("worksAtBranches", branchIds.length);
  return (
    // A line between two rows, but none along the one that is picked.
    <li className="border-t border-line first:border-transparent md:has-data-selected:border-transparent md:[&:has([data-selected])+li]:border-transparent">
      <Link
        to="/staff/team"
        search={{ who: entry.id }}
        replace={!phone}
        data-testid="team-entry"
        data-selected={selected || undefined}
        aria-current={selected || undefined}
        className="flex items-center gap-3.5 rounded-2xl border border-transparent py-[clamp(0.4rem,1.05dvh,0.75rem)] pr-3 pl-3.5 outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring md:data-selected:border-primary/60 md:data-selected:bg-secondary/80"
      >
        <StaffAvatar
          id={entry.id}
          name={entry.name}
          className={cn(
            "size-[clamp(3rem,min(9.4dvh,22.5cqi),5rem)]",
            entry.status !== "active" && "opacity-60",
          )}
        />
        <span className="min-w-0 flex-1">
          <span className="line-clamp-2 text-[1.2rem] leading-snug font-bold wrap-anywhere">
            {entry.name}
          </span>
          <span className="block leading-snug text-muted-foreground">
            {entry.roles.map(roleLabel).join("\u00a0· ")}
          </span>
          {where && <span className="block leading-snug text-muted-foreground">{where}</span>}
          {entry.status !== "active" && (
            <span className="mt-0.5 flex">
              <StatusPill status={entry.status} small />
            </span>
          )}
        </span>
        <ChevronRight aria-hidden="true" className="size-6 shrink-0" />
      </Link>
    </li>
  );
}

/** By role and status; the search field next to it is for names and addresses. */
function FilterMenu({ filter, onChange }: { filter: Filter; onChange: (filter: Filter) => void }) {
  const { t } = useI18n();
  const roleLabel = useRoleLabel();
  const on = filter.role !== null || filter.status !== null;
  const item = cn(menuItem, "min-h-10 pl-9");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("filterStaff")}
        className={cn(
          quietButton,
          "h-11.5 w-11.5 shrink-0 justify-center border border-line",
          on && "border-primary/60 bg-secondary text-secondary-foreground",
        )}
      >
        <ListFilter aria-hidden="true" className="size-5" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(menu, "min-w-56")}>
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
          value={filter.status ?? ANY}
          onValueChange={(status) =>
            onChange({ ...filter, status: status === ANY ? null : (status as Filter["status"]) })
          }
        >
          <DropdownMenuRadioItem value={ANY} className={item}>
            {t("anyStatus")}
          </DropdownMenuRadioItem>
          {STATUSES.map((status) => (
            <DropdownMenuRadioItem key={status} value={status} className={item}>
              {t(STATUS_LABEL[status])}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
