import { Check, CookingPot, ReceiptText, type LucideIcon } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { useSpan } from "@/lib/staff-label";
import type { countTables, OrderState, Summary } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { CafeTable } from "./icons";
import { card } from "./styles";

type Note = { text: string; urgent?: boolean } | null;

/** How the branch is doing in four numbers. Pressing one shows only what it counts; pressing it again, everything. */
export function SummaryCards({
  summary,
  tables,
  state,
  onState,
  usedOnly,
  onUsedOnly,
}: {
  /** null while it is on its way. */
  summary: Summary | null;
  /** null while it is on its way; undefined for whoever has nothing to do with tables. */
  tables: ReturnType<typeof countTables> | null | undefined;
  state: OrderState | undefined;
  onState: (state: OrderState | undefined) => void;
  usedOnly: boolean;
  onUsedOnly: (on: boolean) => void;
}) {
  const { t, tn } = useI18n();
  const span = useSpan();
  const { new: fresh, preparing, ready } = summary ?? {};

  const newNote: Note = !fresh
    ? null
    : fresh.oldest !== null
      ? { text: tn("oldestWait", span(fresh.oldest)), urgent: fresh.late }
      : fresh.later > 0
        ? { text: tn("laterCount", fresh.later) }
        : null;
  const preparingNote: Note = !preparing?.count
    ? null
    : preparing.overdue > 0
      ? { text: tn("overdueCount", preparing.overdue), urgent: true }
      : { text: t("onTime") };
  const readyNote: Note = !ready
    ? null
    : ready.collect > 0
      ? { text: tn("pickupCount", ready.collect) }
      : ready.dinein > 0
        ? { text: tn("serveCount", ready.dinein) }
        : null;

  const toggle = (which: OrderState) => ({
    on: state === which,
    onToggle: () => onState(state === which ? undefined : which),
  });
  return (
    <section
      aria-label={t("overview")}
      className={cn(
        "grid shrink-0 grid-cols-2 gap-2.5 @min-[44rem]/page:gap-3.5",
        tables === undefined ? "@min-[34rem]/page:grid-cols-3" : "@min-[52rem]/page:grid-cols-4",
      )}
    >
      <Card
        label={t("newOrders")}
        icon={ReceiptText}
        value={fresh?.count}
        note={newNote}
        {...toggle("new")}
      />
      <Card
        label={t("preparing")}
        icon={CookingPot}
        value={preparing?.count}
        note={preparingNote}
        {...toggle("preparing")}
      />
      <Card
        label={t("readyState")}
        icon={Check}
        value={ready?.count}
        note={readyNote}
        {...toggle("ready")}
      />
      {tables !== undefined && (
        <Card
          label={t("tablesInUse")}
          icon={CafeTable}
          value={tables && `${tables.used}/${tables.total}`}
          note={tables && tables.total > 0 ? { text: tn("freeCount", tables.free) } : null}
          on={usedOnly}
          onToggle={() => onUsedOnly(!usedOnly)}
        />
      )}
    </section>
  );
}

function Card({
  label,
  icon: Icon,
  value,
  note,
  on,
  onToggle,
}: {
  label: string;
  icon: LucideIcon;
  value: number | string | null | undefined;
  note: Note;
  on: boolean;
  onToggle: () => void;
}) {
  const known = value !== null && value !== undefined;
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onToggle}
      data-testid="summary-card"
      className={cn(
        card,
        "relative flex min-h-23 min-w-0 flex-col items-start px-4 pt-3 pb-2.5 text-left outline-hidden transition-colors hover:border-primary/50 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-primary aria-pressed:ring-1 aria-pressed:ring-primary",
      )}
    >
      <span className="pr-8 text-[0.95rem] leading-snug font-bold">{label}</span>
      <Icon
        aria-hidden="true"
        strokeWidth={1.75}
        className="absolute top-3.5 right-4 size-6 text-muted-foreground"
      />
      {known ? (
        <span className="flex flex-wrap items-baseline gap-x-2.5">
          <span className="text-[2.05rem] leading-10 font-extrabold tracking-tight tabular-nums">
            {value}
          </span>
          {note && (
            <span
              className={cn(
                "text-[0.9rem] leading-snug",
                note.urgent ? "font-bold text-alert" : "text-muted-foreground",
              )}
            >
              {note.text}
            </span>
          )}
        </span>
      ) : (
        <span aria-hidden="true" className="mt-2 h-7 w-14 animate-pulse rounded-lg bg-muted" />
      )}
    </button>
  );
}
