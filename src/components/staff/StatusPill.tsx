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
        "flex shrink-0 items-center rounded-full font-bold whitespace-nowrap",
        small ? "h-6 px-2.5 text-xs" : "h-7.5 px-3.5 text-[0.95rem]",
        LOOK[status],
      )}
    >
      {t(STATUS_LABEL[status])}
    </span>
  );
}
