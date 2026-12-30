import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { STATUS_LABEL, type EntryStatus } from "./team-entries";

const LOOK: Record<EntryStatus, string> = {
  active: "bg-good-soft text-good",
  waiting: "bg-secondary text-secondary-foreground",
  invited: "bg-secondary text-secondary-foreground",
  expired: "bg-muted text-muted-foreground",
  inactive: "bg-muted text-muted-foreground",
};

export function StatusPill({ status, small = false }: { status: EntryStatus; small?: boolean }) {
  const { t } = useI18n();
  return (
    <span
      className={cn(
        "flex shrink-0 items-center rounded-full font-semibold whitespace-nowrap",
        small ? "h-6 px-2.5 text-xs" : "h-9 gap-2.5 px-3.5 text-[1.05rem]",
        LOOK[status],
      )}
    >
      {!small && <span aria-hidden="true" className="size-2.5 rounded-full bg-current" />}
      {t(STATUS_LABEL[status])}
    </span>
  );
}
