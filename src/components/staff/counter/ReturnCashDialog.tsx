import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { Check, CircleCheck } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import type { Refund } from "@/lib/refund";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { box, overlay, useFocusBack } from "../dialogs";
import { goButton, otherButton } from "./dialog";

/** It was approved, so the cash can be handed over. Only when somebody says that it was, the refund is complete. */
export function ReturnCashDialog({
  refund: { amount, approvedBy, approvedAt },
  to,
  busy,
  onReturned,
  onCancel,
  onClose,
}: {
  refund: Refund;
  /** Who gets it; null for a guest. */
  to: string | null;
  busy: boolean;
  onReturned: () => void;
  onCancel: () => void;
  /** Leaves it as it is, to go on later. */
  onClose: () => void;
}) {
  const { t, tn, fill } = useI18n();
  const clock = useClock();
  const focusBack = useFocusBack();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content
          onCloseAutoFocus={focusBack}
          className={cn(
            box,
            "top-1/2 max-w-[35rem] -translate-y-1/2 items-center rounded-[1.4rem] text-center sm:p-7",
          )}
        >
          <p className="mb-3 flex items-center gap-2 rounded-full bg-good-soft px-4 py-1.5 font-bold text-good">
            <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
            {fill("approvedAt", { name: approvedBy ?? "", time: clock(approvedAt ?? 0) })}
          </p>
          <AlertDialog.Title className="text-[1.75rem] leading-tight font-extrabold tracking-tight">
            {t("returnCash")}
          </AlertDialog.Title>
          <p className="mt-4 w-full rounded-[1.1rem] bg-warn-soft px-4 py-4 text-[1.2rem] font-bold text-warn">
            {to ? tn("giveTo", to) : t("giveCustomer")}
            <strong
              data-testid="give-back"
              className="block text-[clamp(3rem,14vw,4.4rem)] leading-tight font-extrabold tracking-tight text-foreground tabular-nums"
            >
              {rmSen(amount)}
            </strong>
          </p>
          <AlertDialog.Description className="mt-3.5 max-w-96 text-[1.05rem] leading-snug text-balance text-muted-foreground">
            {t("countCash")}
          </AlertDialog.Description>
          <div className="mt-5 flex w-full gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={onCancel}
              className={cn(otherButton, "w-40 shrink-0 max-sm:w-auto max-sm:flex-1")}
            >
              {t("cancelRefund")}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={onReturned}
              className={cn(goButton, "flex-1")}
            >
              <Check aria-hidden="true" className="size-5.5 shrink-0" />
              {t("cashReturned")}
            </button>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
