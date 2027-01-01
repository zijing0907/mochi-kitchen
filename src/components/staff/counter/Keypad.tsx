import { Delete } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
const key =
  "flex min-h-11 touch-manipulation items-center justify-center rounded-[0.8rem] border border-[oklch(0.83_0.018_48)] bg-[oklch(0.989_0.003_50)] text-[1.55rem] font-extrabold tabular-nums outline-hidden select-none hover:brightness-98 focus-visible:ring-2 focus-visible:ring-ring active:bg-secondary disabled:opacity-55";

/** The digits of a till. What is next to the 0 is up to whoever uses it. */
export function Keypad({
  label,
  onDigits,
  onDelete,
  left,
  disabled = false,
  className,
}: {
  label: string;
  onDigits: (digits: string) => void;
  onDelete: () => void;
  /** `quiet` sets it apart from the digits, and `plain` only by its colour. */
  left: { label: ReactNode; run: () => void; quiet?: boolean; plain?: boolean };
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <div
      role="group"
      aria-label={label}
      className={cn("grid grid-cols-3 grid-rows-4 gap-2.5", className)}
    >
      {DIGITS.map((digit) => (
        <button
          key={digit}
          type="button"
          disabled={disabled}
          onClick={() => onDigits(digit)}
          className={key}
        >
          {digit}
        </button>
      ))}
      <button
        type="button"
        disabled={disabled}
        onClick={left.run}
        className={cn(
          key,
          left.quiet && "bg-secondary/60 text-[1.1rem] text-secondary-foreground",
          left.plain && "text-[1.15rem] text-primary",
        )}
      >
        {left.label}
      </button>
      <button type="button" disabled={disabled} onClick={() => onDigits("0")} className={key}>
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        aria-label={t("deleteDigit")}
        onClick={onDelete}
        className={key}
      >
        <Delete aria-hidden="true" className="size-[1.1em]" />
      </button>
    </div>
  );
}
