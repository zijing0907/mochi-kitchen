import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import type { Refund, RefundOrder } from "@/lib/refund";

import { CounterDialog } from "./dialog";
import { ManagerPin } from "./ManagerPin";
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
  const facts = useRefundFacts(order, refund);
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
        <ManagerPin
          note={t("approvesThisOnly")}
          approve={tn("approveAmount", amount)}
          busy={busy}
          onPin={(pin) => onApprove(refund, pin)}
        />
      </div>
    </CounterDialog>
  );
}
