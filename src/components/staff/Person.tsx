import { Link } from "@tanstack/react-router";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { StaffAvatar } from "./StaffAvatar";
import { StatusPill } from "./StatusPill";
import { card, textButton } from "./styles";
import { inAddress, tabOf, type Entry, type EntryStatus } from "./team-entries";

/**
 * The card about one person: who they are on top, what is to be decided at the bottom, always in reach.
 * On a phone it is a page of its own. It lies over the list, which stays where it was scrolled to.
 */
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
    <section
      aria-label={entry.name}
      data-testid="staff-details"
      className={cn(
        card,
        "flex min-w-0 flex-col max-md:fixed max-md:inset-x-0 max-md:top-15 max-md:bottom-0 max-md:z-10 max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-none max-md:border-0 md:sticky md:top-3 md:self-start panels:static panels:min-h-0 panels:self-stretch panels:overflow-y-auto",
        className,
      )}
    >
      <div className="@container flex-1 px-4 pb-2.5 md:px-5 md:pt-4 short:pb-2">
        <Link
          to="/staff/team"
          search={{ tab: inAddress(tabOf(entry)) }}
          replace
          className={cn(textButton, "-ml-2 md:hidden")}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
          {t("back")}
        </Link>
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
      </div>
      {actions && (
        // The shadow covers the hair's breadth that a sticky bar can leave open below itself.
        <footer className="@container shrink-0 rounded-b-2xl border-t border-line bg-card shadow-[0_4px_0_var(--card)] max-md:sticky max-md:bottom-0 max-md:rounded-none max-md:pb-[env(safe-area-inset-bottom)] panels:sticky panels:bottom-0 [@media(max-height:26rem)]:static">
          <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3.5 md:px-5 short:py-2.5">
            {actions}
          </div>
        </footer>
      )}
    </section>
  );
}

/** A line about this person that matters now. */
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
