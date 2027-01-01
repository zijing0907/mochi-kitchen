import { Check, ClockAlert, Clock3 } from "lucide-react";
import { useCallback } from "react";

import { useLineText } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import type { Mode } from "@/lib/menu";
import { useStatusLabel } from "@/lib/order-label";
import { rm } from "@/lib/pickup";
import type { StaffOrder } from "@/lib/staff";
import type { Pace } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { MODE_ICONS } from "./icons";

// How an order looks on the staff pages, in a list as in its details.

export function StaffModeIcon({ mode, className }: { mode: Mode; className?: string }) {
  const Icon = MODE_ICONS[mode];
  return <Icon aria-hidden="true" strokeWidth={1.75} className={cn("shrink-0", className)} />;
}

const PILL =
  "inline-flex shrink-0 items-center justify-center rounded-full font-bold whitespace-nowrap";

/** How far an order is, in a word. The colour only repeats it. */
export function StatePill({
  order,
  later = false,
  className,
}: {
  order: Pick<StaffOrder, "isNew" | "status" | "mode">;
  /** Booked for later, so nobody has to start on it yet. */
  later?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const statusLabel = useStatusLabel();
  const { isNew, status } = order;
  const [words, look] = later
    ? [t("scheduled"), "bg-busy-soft text-busy"]
    : isNew
      ? [t("newOrder"), "bg-info-soft text-info"]
      : status === "preparing"
        ? [t("preparing"), "bg-busy-soft text-busy"]
        : status === "ready"
          ? [t("readyState"), "bg-good-soft text-good"]
          : status === "cancelled" || status === "delivery_failed"
            ? [statusLabel(order), "bg-alert-soft text-alert"]
            : [statusLabel(order), "bg-busy-soft text-busy"];
  return (
    <span data-testid="order-state" className={cn(PILL, "h-7 px-3 text-sm", look, className)}>
      {words}
    </span>
  );
}

/** Whether something is paid for. */
export function PaidPill({ paid, children }: { paid: boolean; children: string }) {
  return (
    <span
      className={cn(
        PILL,
        "h-7 px-3.5 text-[0.95rem]",
        paid ? "bg-good-soft text-good" : "bg-warn-soft text-warn",
      )}
    >
      {children}
    </span>
  );
}

export const TONES: Record<Pace["tone"], { text: string; soft: string }> = {
  urgent: { text: "text-alert", soft: "bg-alert-soft" },
  warn: { text: "text-warn", soft: "bg-warn-soft" },
  calm: { text: "text-foreground", soft: "bg-muted" },
};

/** The clock in front of a waiting time. It shows its mark once somebody is needed. */
export function PaceIcon({ tone, className }: { tone: Pace["tone"]; className?: string }) {
  const Icon = tone === "calm" ? Clock3 : ClockAlert;
  return <Icon aria-hidden="true" className={cn("shrink-0", className)} />;
}

type Line = StaffOrder["lines"][number];

/** What was ordered, in a few words: "2× Iced Latte, Waffle", or the first dish and how many more. */
export function useDishes(): (lines: readonly Line[]) => { dishes: string; more: string } {
  const { tn, lang } = useI18n();
  const lineText = useLineText();
  return useCallback(
    (lines) => {
      const names = lines.map((line) =>
        line.qty > 1 ? `${line.qty}× ${lineText(line).name}` : lineText(line).name,
      );
      const shown = names.length > 2 ? 1 : 2;
      return {
        dishes: names.slice(0, shown).join(lang === "zh" ? "、" : ", "),
        more: names.length > shown ? tn("moreDishes", names.length - shown) : "",
      };
    },
    [tn, lang, lineText],
  );
}

/** Everything that was ordered, with what each line cost for those who may see that. */
export function OrderLines({
  lines,
  made = [],
  priceOf,
  className,
}: {
  lines: readonly Line[];
  /** The keys of those that are ready while others are not. */
  made?: readonly string[];
  /** What one of a line cost; null while that is on its way. Leave it out where there are no prices. */
  priceOf?: (line: Line) => number | null;
  className?: string;
}) {
  const { t, tn } = useI18n();
  const lineText = useLineText();
  return (
    <ul className={cn("divide-y divide-line", className)}>
      {lines.map((line) => {
        const { name, options } = lineText(line);
        const price = priceOf?.(line);
        return (
          <li
            key={line.key}
            data-testid="staff-line"
            className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-4 py-3.5"
          >
            <span className="flex h-11 min-w-11 items-center justify-center rounded-[0.6rem] bg-muted px-1.5 text-[1.05rem] font-extrabold">
              {line.qty}×
            </span>
            <span className="min-w-0 leading-snug break-words">
              <span className="block text-[1.05rem] font-bold">{name}</span>
              {options && <span className="block text-muted-foreground">{options}</span>}
              {made.includes(line.key) && (
                <span className="flex items-center gap-1 font-bold text-good">
                  <Check aria-hidden="true" className="size-4.5" strokeWidth={2.5} />
                  {t("readyState")}
                </span>
              )}
            </span>
            {priceOf && (
              <span className="text-right leading-snug whitespace-nowrap">
                {typeof price === "number" ? (
                  <>
                    <span className="block text-[1.05rem] font-bold">{rm(price * line.qty)}</span>
                    {line.qty > 1 && (
                      <span className="block text-muted-foreground">
                        {tn("qtyEach", rm(price))}
                      </span>
                    )}
                  </>
                ) : (
                  <span className="block h-5 w-18 animate-pulse rounded-md bg-muted" />
                )}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
