import { RotateCcw } from "lucide-react";
import { useState } from "react";

import { LoadNote } from "@/components/LoadNote";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { ApprovalDialog } from "./ApprovalDialog";
import { CounterHead } from "./CounterPage";
import { goButton } from "./dialog";
import { Stage } from "./PayParts";
import { RefundDone } from "./RefundDone";
import { RefundedOrder } from "./RefundedOrder";
import { NEW_DRAFT, RefundForm } from "./RefundForm";
import { RefundStep } from "./RefundStep";
import { ReturnCashDialog } from "./ReturnCashDialog";
import { useRefund } from "./use-refund";

/** Gives money back for an order: what and why, a manager's PIN, returning it, and the receipt. */
export function RefundPage({ orderId, onBack }: { orderId: string; onBack: () => void }) {
  const { t } = useI18n();
  const desk = useRefund(orderId);
  const { order, refund, load, gone, busy, act } = desk;
  const [draft, setDraft] = useState(NEW_DRAFT);
  /** Whether the window for the next step is open: a manager's PIN, or handing over the cash. */
  const [next, setNext] = useState(false);
  if (order && refund?.state === "completed")
    return <RefundDone order={order} refund={refund} onDone={onBack} />;
  return (
    <div className="flex min-h-full flex-col px-3 pb-3 md:px-4.5 md:pb-4 panels:h-full">
      <CounterHead title={t("refundOrder")} onBack={onBack} />
      {!order ? (
        <div className={cn(card, "flex flex-1 px-5 py-8")}>
          {gone ? (
            <p className="m-auto text-center text-muted-foreground">{t("noRefundOrder")}</p>
          ) : (
            <LoadNote load={load} failed={t("orderLoadFailed")} className="m-auto" />
          )}
        </div>
      ) : (
        <div className="grid flex-1 gap-3.5 max-md:grid-rows-[auto_1fr] md:grid-cols-[minmax(0,1fr)_clamp(20rem,48.5%,35rem)] panels:min-h-0 panels:grid-rows-[minmax(0,1fr)]">
          <RefundedOrder order={order} />
          {refund ? (
            <RefundStep order={order} refund={refund} desk={desk} onNext={() => setNext(true)} />
          ) : order.base && order.base.paid > order.base.refunded ? (
            <RefundForm
              order={order}
              base={order.base}
              draft={draft}
              onDraft={setDraft}
              busy={busy}
              onAsk={async (wish) => {
                const result = await desk.ask(wish);
                setNext(result === "asked");
                return result;
              }}
            />
          ) : (
            <section className={cn(card, "flex min-w-0 flex-col px-4 py-4 md:px-5")}>
              <Stage
                icon={RotateCcw}
                tone="quiet"
                title={t(order.isRefunded ? "alreadyRefunded" : "nothingToRefund")}
              >
                <p>{t(order.isRefunded ? "alreadyRefundedNote" : "nothingToRefundNote")}</p>
              </Stage>
              <button type="button" onClick={onBack} className={cn(goButton, "w-full shrink-0")}>
                {t("back")}
              </button>
            </section>
          )}
        </div>
      )}
      {next && order && refund?.state === "asked" && (
        <ApprovalDialog
          key={refund.id}
          order={order}
          refund={refund}
          busy={busy}
          onApprove={desk.approve}
          onClose={() => setNext(false)}
        />
      )}
      {next && order && refund?.state === "approved" && (
        <ReturnCashDialog
          refund={refund}
          to={order.member?.name ?? null}
          busy={busy}
          onReturned={() => void act("returned")}
          onCancel={() => void act("cancel")}
          onClose={() => setNext(false)}
        />
      )}
    </div>
  );
}
