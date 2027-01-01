import { Minus, Plus, Trash2 } from "lucide-react";

import { MAX_QTY } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const side =
  "flex h-full w-11 shrink-0 touch-manipulation items-center justify-center rounded-[0.65rem] text-secondary-foreground outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40";

/** One less, how many, one more. `name` is what it counts, for whoever does not see it. */
export function Stepper({
  name,
  qty,
  onChange,
  least = 1,
  stuck = false,
  className,
}: {
  name: string;
  qty: number;
  onChange: (qty: number) => void;
  /** With 0 the last one can go too. */
  least?: 0 | 1;
  /** There are no more of it. */
  stuck?: boolean;
  className?: string;
}) {
  const { t, tn } = useI18n();
  const last = least === 0 && qty === 1;
  const Less = last ? Trash2 : Minus;
  return (
    <div
      role="group"
      aria-label={name}
      className={cn(
        "flex h-11 items-center justify-between rounded-[0.7rem] border border-[oklch(0.83_0.018_48)] bg-card",
        className,
      )}
    >
      <button
        type="button"
        disabled={qty <= least}
        aria-label={last ? tn("leaveOut", name) : `${t("remove")}: ${name}`}
        onClick={() => onChange(qty - 1)}
        className={side}
      >
        <Less aria-hidden="true" className="size-5" />
      </button>
      <span className="min-w-6 text-center text-[1.06rem] font-extrabold tabular-nums">{qty}</span>
      <button
        type="button"
        disabled={stuck || qty >= MAX_QTY}
        aria-label={`${t("add")}: ${name}`}
        onClick={() => onChange(qty + 1)}
        className={side}
      >
        <Plus aria-hidden="true" className="size-5" />
      </button>
    </div>
  );
}
