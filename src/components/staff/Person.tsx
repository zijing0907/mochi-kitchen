import { Link } from "@tanstack/react-router";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { backLink, DetailsCard } from "./DetailsCard";
import { StaffAvatar } from "./StaffAvatar";
import { StatusPill } from "./StatusPill";
import { inAddress, tabOf, type Entry, type EntryStatus } from "./team-entries";

/** The card about one person: who they are on top, what is to be decided at the bottom, always in reach. */
export function Person({
  entry,
  status,
  more,
  children,
  actions,
  className,
}: {
  entry: Entry;
  status: EntryStatus;
  /** The menu with what is needed less often. */
  more?: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  return (
    <DetailsCard
      label={entry.name}
      actions={actions}
      className={className}
      back={
        <Link
          to="/staff/team"
          search={{ tab: inAddress(tabOf(entry)) }}
          replace
          className={backLink}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
          {t("back")}
        </Link>
      }
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3.5 gap-y-1.5 [grid-template-areas:'face_who_more'_'face_state_state'] @md:grid-cols-[auto_minmax(0,1fr)_auto_auto] @md:[grid-template-areas:'face_who_state_more']">
        <StaffAvatar
          id={entry.id}
          name={entry.name}
          className="size-16 [grid-area:face] short:size-13"
        />
        <div className="min-w-0 [grid-area:who]">
          <h2 className="text-[1.55rem] leading-tight font-extrabold tracking-tight wrap-anywhere">
            {entry.name}
          </h2>
          {entry.email !== entry.name && (
            <p className="leading-snug wrap-anywhere text-muted-foreground">{entry.email}</p>
          )}
        </div>
        <div className="flex [grid-area:state]">
          <StatusPill status={status} />
        </div>
        <div className="flex [grid-area:more] empty:hidden">{more}</div>
      </div>
      {children}
    </DetailsCard>
  );
}

/** A line about this person or thing that matters now. */
export function Notice({
  icon: Icon,
  children,
  className,
}: {
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "mt-3 flex min-h-11.5 items-center gap-2.5 rounded-xl bg-muted px-4 py-1.5 leading-snug short:min-h-10 short:py-1",
        className,
      )}
    >
      {Icon && <Icon aria-hidden="true" strokeWidth={1.9} className="size-5 shrink-0" />}
      {children}
    </div>
  );
}
