import { Check, CircleX } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { MAX_CASH, quickCash } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import { cn } from "@/lib/utils";

import { goButton, pick } from "./dialog";
import { Keypad } from "./Keypad";

/** What the customer gave, typed as at every till: 5, 0, 00 is RM 50.00. */
export function CashPad({
  amount,
  busy,
  onConfirm,
}: {
  /** In sen, like everything here. */
  amount: number;
  busy: boolean;
  onConfirm: (received: number) => void;
}) {
  const { t, tn } = useI18n();
  const [{ received, whole }, setCash] = useState({ received: 0, whole: false });
  const enough = received >= amount;
  const type = useCallback(
    (digits: string) =>
      setCash((cash) => {
        // An amount that was tapped as a whole is not added to.
        const next = Number(`${cash.whole ? 0 : cash.received}${digits}`);
        return next > MAX_CASH ? cash : { received: next, whole: false };
      }),
    [],
  );
  const erase = useCallback(
    () =>
      setCash((cash) => ({
        received: cash.whole ? 0 : Math.floor(cash.received / 10),
        whole: false,
      })),
    [],
  );

  // A till can also have real keys.
  useEffect(() => {
    if (busy) return;
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector("[role=dialog],[role=alertdialog]")) return;
      if (/^\d$/.test(event.key)) type(event.key);
      else if (event.key === "Backspace") erase();
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [busy, type, erase]);

  const box = "@container flex h-15 items-center justify-between rounded-[0.8rem] px-3.5 md:h-16";
  // Thousands fit in half a phone too.
  const size = (sen: number) =>
    cn(
      "font-extrabold whitespace-nowrap tabular-nums",
      sen < 1000_00 ? "text-[clamp(1.1rem,14cqw,1.85rem)]" : "text-[clamp(1rem,11cqw,1.7rem)]",
    );
  const rest = enough ? received - amount : received > 0 ? amount - received : 0;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mt-3.5 mb-2.5 grid shrink-0 grid-cols-2 gap-3 font-bold">
        <div>
          <p className="mb-1">{t("cashReceived")}</p>
          <div className={cn(box, "border-[1.5px] border-[oklch(0.59_0.034_44)] pr-1.5")}>
            <output
              aria-label={t("cashReceived")}
              className={cn(size(received), received === 0 && "text-muted-foreground")}
            >
              {rmSen(received)}
            </output>
            {received > 0 && (
              <button
                type="button"
                disabled={busy}
                aria-label={t("clearAmount")}
                onClick={() => setCash({ received: 0, whole: false })}
                className="hidden size-11 shrink-0 items-center justify-center rounded-xl text-muted-foreground outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring @[14rem]:flex"
              >
                <CircleX aria-hidden="true" className="size-6.5" />
              </button>
            )}
          </div>
        </div>
        <div>
          <p className="mb-1">{t(enough || received === 0 ? "changeDue" : "stillNeeded")}</p>
          <div
            className={cn(
              box,
              enough
                ? "bg-good-soft text-good"
                : received > 0
                  ? "bg-alert-soft text-alert"
                  : "bg-muted text-muted-foreground",
            )}
          >
            <output
              aria-label={t(enough || received === 0 ? "changeDue" : "stillNeeded")}
              className={size(rest)}
            >
              {rmSen(rest)}
            </output>
          </div>
        </div>
      </div>
      <div className="grid shrink-0 grid-cols-4 gap-2 md:gap-2.5">
        {[amount, ...quickCash(amount)].map((cash, at) => (
          <button
            key={cash}
            type="button"
            aria-pressed={received === cash && received > 0}
            disabled={busy}
            onClick={() => setCash({ received: cash, whole: true })}
            className={cn(
              pick,
              "h-12 px-1 text-[1.03rem] font-bold whitespace-nowrap aria-pressed:border-primary aria-pressed:bg-secondary/60 aria-pressed:text-secondary-foreground aria-pressed:shadow-[inset_0_0_0_1px_var(--primary)]",
            )}
          >
            {at === 0 ? t("exactCash") : rmSen(cash).replace(/\.00$/, "")}
          </button>
        ))}
      </div>
      <Keypad
        label={t("cashReceived")}
        disabled={busy}
        onDigits={type}
        onDelete={erase}
        left={{ label: "00", run: () => type("00") }}
        className="my-3 min-h-52 flex-1"
      />
      <button
        type="button"
        disabled={!enough || busy}
        onClick={() => onConfirm(received)}
        className={cn(goButton, "h-15 w-full shrink-0")}
      >
        {enough && !busy && <Check aria-hidden="true" strokeWidth={2.6} className="size-5.5" />}
        {busy
          ? t("confirmingPayment")
          : enough
            ? t("confirmCash")
            : received === 0
              ? t("enterCash")
              : tn("amountShort", rmSen(amount - received))}
      </button>
    </div>
  );
}
