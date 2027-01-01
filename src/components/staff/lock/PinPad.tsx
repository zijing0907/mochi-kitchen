import { Delete } from "lucide-react";
import { useState } from "react";

import { PIN_LENGTH } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { usePin } from "./use-pin";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;
const keyClass =
  "flex min-h-0 touch-manipulation items-center justify-center rounded-[0.9rem] border border-[oklch(0.8_0.022_48)] bg-[oklch(0.976_0.006_50)] text-[length:clamp(1.5rem,3.9cqh,2rem)] font-extrabold outline-hidden select-none hover:brightness-98 focus-visible:ring-2 focus-visible:ring-ring active:bg-secondary disabled:opacity-60 disabled:active:bg-[oklch(0.976_0.006_50)]";

/**
 * Six digits, by touch or on a keyboard. `onFull` gets them once all are there, and says when it is done
 * with them; then the pad is empty again. What was typed is shown to nobody, and leaves this page only
 * through `onFull`.
 */
export function PinPad({
  onFull,
  onTyping,
  wrong = false,
  disabled = false,
}: {
  onFull: (pin: string) => Promise<unknown>;
  /** The first digit of another try, so what was said about the last one can go. */
  onTyping?: () => void;
  wrong?: boolean;
  disabled?: boolean;
}) {
  const { t, tn } = useI18n();
  const [busy, setBusy] = useState(false);
  const full = (pin: string) => {
    setBusy(true);
    void onFull(pin).finally(() => {
      forget();
      setBusy(false);
    });
  };
  const off = busy || disabled;
  const { pin, add, remove, forget } = usePin({ disabled: off, onTyping, onFull: full });

  return (
    <>
      <p
        role="status"
        aria-label={tn("digitsEntered", pin.length)}
        data-testid="pin-dots"
        className={cn(
          "my-[clamp(0.5rem,2.2cqh,1.25rem)] flex shrink-0 gap-[clamp(1rem,4.5cqw,2.2rem)]",
          busy && "animate-pulse motion-reduce:animate-none",
        )}
      >
        {Array.from({ length: PIN_LENGTH }, (_, i) => (
          <span
            key={i}
            className={cn(
              "size-[clamp(1.1rem,3cqh,1.55rem)] rounded-full border-[2.5px]",
              wrong && pin === "" ? "border-destructive" : "border-[oklch(0.55_0.03_45)]",
              i < pin.length && "border-primary bg-primary",
            )}
          />
        ))}
      </p>
      <div
        role="group"
        aria-label={t("enterPin")}
        className="grid h-[clamp(14.5rem,42cqh,22.2rem)] w-full above:h-[clamp(14.5rem,35cqh,22.2rem)] beside:h-[clamp(14.5rem,42cqh,22.2rem)] max-w-[34rem] shrink-0 grid-cols-3 grid-rows-4 gap-[clamp(0.45rem,1.3cqh,0.7rem)]"
      >
        {DIGITS.map((digit) => (
          <button
            key={digit}
            type="button"
            disabled={off}
            onClick={() => add(digit)}
            className={keyClass}
          >
            {digit}
          </button>
        ))}
        <button
          type="button"
          disabled={off}
          onClick={() => remove(true)}
          className={cn(
            keyClass,
            "border-[oklch(0.84_0.05_45)] bg-secondary text-[length:clamp(1.1rem,2.8cqh,1.45rem)] text-secondary-foreground",
          )}
        >
          {t("clearPin")}
        </button>
        <button type="button" disabled={off} onClick={() => add("0")} className={keyClass}>
          0
        </button>
        <button
          type="button"
          disabled={off}
          aria-label={t("deleteDigit")}
          onClick={() => remove(false)}
          className={keyClass}
        >
          <Delete aria-hidden="true" strokeWidth={2} className="size-[1.1em]" />
        </button>
      </div>
    </>
  );
}
