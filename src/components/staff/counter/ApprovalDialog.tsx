import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PIN_LENGTH } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import type { PinTrouble, Refund, RefundOrder } from "@/lib/refund";
import { useDesk } from "@/lib/staff-desk";
import { cn } from "@/lib/utils";

import { usePin } from "../lock/use-pin";
import { CounterDialog, goButton } from "./dialog";
import { Keypad } from "./Keypad";
import { useRefundFacts } from "./RefundStep";
import { Rows } from "./Rows";
import type { RefundDesk } from "./use-refund";

/** A manager looks at what is asked for, and approves just that with their PIN. The cashier stays signed in. */
export function ApprovalDialog({
  order,
  refund,
  busy,
  onApprove,
  onClose,
}: {
  order: RefundOrder;
  refund: Refund;
  busy: boolean;
  onApprove: RefundDesk["approve"];
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { device } = useDesk();
  const facts = useRefundFacts(order, refund);
  const [trouble, setTrouble] = useState<PinTrouble | null>(
    device?.paused ? { result: "paused" } : null,
  );
  const paused = trouble?.result === "paused";
  const { pin, add, remove, forget } = usePin({
    disabled: busy || paused,
    onTyping: () => setTrouble(null),
  });
  const isFull = pin.length === PIN_LENGTH;
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isFull) button.current?.focus();
  }, [isFull]);
  const amount = rmSen(refund.amount);
  return (
    <CounterDialog title={t("managerApproval")} onClose={onClose} className="max-w-[52rem]">
      <div className="mt-4 grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,1fr)_21.5rem]">
        <div className="min-w-0">
          <p className="rounded-[0.9rem] bg-secondary/50 px-4.5 py-3.5 text-[1.05rem] font-bold text-secondary-foreground max-md:flex max-md:items-center max-md:justify-between max-md:gap-3 max-md:py-2">
            {t(refund.full ? "fullRefund" : "partialRefund")}
            <strong className="block text-[2.1rem] leading-tight font-extrabold tracking-tight whitespace-nowrap text-foreground tabular-nums md:text-[2.9rem]">
              {amount}
            </strong>
          </p>
          <Rows className="mt-2 border-t-0 max-md:mt-1 max-md:*:py-2" lined rows={facts} />
        </div>
        <div className="flex min-w-0 flex-col">
          <h3 className="text-center text-[1.2rem] leading-tight font-extrabold">
            {t("managerPin")}
          </h3>
          <p
            role="status"
            aria-label={tn("digitsEntered", pin.length)}
            data-testid="pin-dots"
            className={cn("mt-3 flex justify-center gap-4.5", busy && "motion-safe:animate-pulse")}
          >
            {Array.from({ length: PIN_LENGTH }, (_, at) => (
              <span
                key={at}
                className={cn(
                  "size-5 rounded-full border-[2.3px]",
                  trouble && pin === "" ? "border-destructive" : "border-[oklch(0.55_0.03_45)]",
                  at < pin.length && "border-primary bg-primary",
                )}
              />
            ))}
          </p>
          <p
            role={trouble ? "alert" : undefined}
            data-testid="pin-message"
            className={cn(
              "mt-2.5 text-center leading-snug text-balance",
              trouble ? "font-bold text-alert" : "text-muted-foreground",
            )}
          >
            {!trouble
              ? t("approvesThisOnly")
              : trouble.result === "wrong"
                ? tn("wrongPin", trouble.left)
                : trouble.result === "own"
                  ? t("approvalOwn")
                  : t(device ? "approvalPaused" : "approvalPausedOwn")}
          </p>
          <Keypad
            label={t("managerPin")}
            disabled={busy || paused}
            onDigits={add}
            onDelete={() => remove(false)}
            left={{ label: t("clearPin"), run: () => remove(true), quiet: true }}
            className="my-3 grid-rows-[repeat(4,3.6rem)] max-md:grid-rows-[repeat(4,3.1rem)] max-md:gap-2"
          />
          <button
            ref={button}
            type="button"
            disabled={!isFull || busy || paused}
            onClick={() =>
              void onApprove(refund, pin).then((next) => {
                forget();
                setTrouble(next);
              })
            }
            className={cn(goButton, "mt-auto w-full")}
          >
            {isFull && <ShieldCheck aria-hidden="true" className="size-6 shrink-0" />}
            {isFull ? tn("approveAmount", amount) : t("enterManagerPin")}
          </button>
        </div>
      </div>
    </CounterDialog>
  );
}
