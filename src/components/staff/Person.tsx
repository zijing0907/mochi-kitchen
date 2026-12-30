import { ArrowLeft } from "lucide-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { StaffAvatar } from "./StaffAvatar";
import { StatusPill } from "./StatusPill";
import { card, textButton } from "./styles";
import type { Entry, EntryStatus } from "./team-entries";

/** The card about one person: who they are on top, what can be done with it at the bottom. */
export function Person({
  entry,
  status,
  children,
  actions,
  className,
}: {
  entry: Entry;
  status: EntryStatus;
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
        "flex min-w-0 flex-col p-4 md:sticky md:top-3 md:self-start fits:static fits:min-h-0 fits:self-stretch",
        className,
      )}
    >
      <Link
        to="/staff/team"
        search={{}}
        replace
        className={cn(textButton, "-mt-2 -ml-1 self-start md:hidden")}
      >
        <ArrowLeft aria-hidden="true" className="size-5" />
        {t("back")}
      </Link>
      <div className="flex shrink-0 items-center gap-4">
        <StaffAvatar
          id={entry.id}
          name={entry.name}
          className="size-[clamp(3.75rem,11dvh,7.3rem)]"
        />
        <div className="min-w-0 flex-1 py-1">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <h2 className="min-w-0 truncate text-[1.75rem] leading-tight font-extrabold tracking-tight">
              {entry.name}
            </h2>
            <StatusPill status={status} />
          </div>
          <p className="truncate text-[1.05rem] text-muted-foreground">{entry.email}</p>
        </div>
      </div>
      {children}
      <div className="@container bottom-0 -mx-4 mt-3 -mb-4 shrink-0 rounded-b-2xl bg-card [@media(min-height:30rem)]:sticky">
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 px-4 pt-1 pb-4">
          {actions}
        </div>
      </div>
    </section>
  );
}
