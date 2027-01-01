import {
  CircleCheck,
  CreditCard,
  Hourglass,
  KeyRound,
  LoaderCircle,
  QrCode,
  RefreshCw,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";

import { useNow } from "@/hooks/use-now";
import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import type { Refund, RefundOrder } from "@/lib/refund";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { goButton, otherButton } from "./dialog";
import { DemoAnswers, Pill, Stage } from "./PayParts";
import { RefundCard } from "./RefundCard";
import { Rows, type Row } from "./Rows";
import { CHECKING_MS, type RefundDesk } from "./use-refund";
import { REFUND_WORDS, useRefundWords } from "./use-refund-words";

/** Everything that whoever approves it has to know. */
export function useRefundFacts(order: RefundOrder, refund: Refund): Row[] {
  const { t } = useI18n();
  const { items, reason, effects } = useRefundWords();
  return [
    { label: t("orderNo"), value: `#${order.orderNo}` },
    { label: t("requestedBy"), value: refund.askedBy },
    ...(refund.full ? [] : [{ label: t("refundedItems"), value: items(refund) }]),
    { label: t("refundReason"), value: reason(refund), note: refund.note },
    { label: t("refundMethod"), value: t(REFUND_WORDS[refund.method].label) },
    ...effects(order, refund),
  ];
}

/** A refund that was asked for and is not over yet. Any cashier of the branch can go on with it. */
export function RefundStep({
  order,
  refund,
  desk: { busy, act, look, lookedAt },
  onNext,
}: {
  order: RefundOrder;
  refund: Refund;
  desk: RefundDesk;
  /** Opens what comes next: the manager's PIN, or handing over the cash. */
  onNext: () => void;
}) {
  const { t, tn, fill } = useI18n();
  const clock = useClock();
  const facts = useRefundFacts(order, refund);
  const { state, method, amount, approvedBy, approvedAt, silentUntil } = refund;
  if (state === "sending") {
    return (
      <Desk>
        {silentUntil === null ? (
          <>
            <Stage
              icon={method === "card" ? CreditCard : QrCode}
              title={tn("refundSending", rmSen(amount))}
            >
              <Pill icon={LoaderCircle}>{t("refundSendingNote")}</Pill>
            </Stage>
            <DemoAnswers busy={busy} onAnswer={(answer) => void act(answer)} />
          </>
        ) : (
          <Checking lookedAt={lookedAt} onLook={look} />
        )}
      </Desk>
    );
  }
  const waits = state === "asked";
  const cancel = (
    <button
      type="button"
      disabled={busy}
      onClick={() => void act("cancel")}
      className={cn(otherButton, "flex-1")}
    >
      {t(waits ? "cancelRequest" : "cancelRefund")}
    </button>
  );
  if (state === "failed") {
    return (
      <Desk>
        <Stage icon={method === "card" ? CreditCard : QrCode} tone="bad" title={t("refundNotDone")}>
          <p>{t("refundNotDoneNote")}</p>
        </Stage>
        <div className="flex shrink-0 gap-2.5">
          {cancel}
          <button
            type="button"
            disabled={busy}
            onClick={() => void act("again")}
            className={cn(goButton, "flex-1")}
          >
            <RefreshCw aria-hidden="true" className="size-5.5 shrink-0" />
            {t("tryAgain")}
          </button>
        </div>
      </Desk>
    );
  }
  const Icon = waits ? Hourglass : CircleCheck;
  return (
    <RefundCard
      amount={amount}
      badge={
        <span
          data-testid="refund-state"
          className={cn(
            "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.95rem] leading-tight font-bold",
            waits ? "bg-warn-soft text-warn" : "bg-good-soft text-good",
          )}
        >
          <Icon aria-hidden="true" className="size-4.5 shrink-0" />
          {waits
            ? t("waitingApproval")
            : fill("approvedAt", { name: approvedBy ?? "", time: clock(approvedAt ?? 0) })}
        </span>
      }
      actions={
        <div className="flex gap-2.5">
          {cancel}
          <button
            type="button"
            disabled={busy}
            onClick={onNext}
            className={cn(goButton, "flex-[1.6]")}
          >
            {waits && <KeyRound aria-hidden="true" className="size-5.5 shrink-0 max-sm:hidden" />}
            {t(waits ? "enterManagerPin" : "returnCash")}
          </button>
        </div>
      }
    >
      <Rows className="mt-3" lined rows={facts} />
    </RefundCard>
  );
}

const Desk = ({ children }: { children: ReactNode }) => (
  <section
    data-testid="refund-desk"
    className={cn(
      card,
      "flex min-w-0 flex-col px-4 py-4 md:px-5 panels:min-h-0 panels:overflow-y-auto",
    )}
  >
    {children}
  </section>
);

/** Nobody knows whether the bank gave it back. */
function Checking({ lookedAt, onLook }: { lookedAt: number | null; onLook: () => void }) {
  const { t, tn } = useI18n();
  const now = useNow(500);
  const seconds =
    lookedAt === null || now === null
      ? null
      : Math.max(1, Math.ceil((lookedAt + CHECKING_MS - now) / 1000));
  return (
    <>
      <Stage icon={WifiOff} tone="quiet" title={t("checkingRefund")}>
        <p>{t("checkingRefundNote")}</p>
        <p className="font-bold text-alert">{t("dontRefundAgain")}</p>
        <Pill icon={LoaderCircle}>
          {seconds === null ? t("checkingNow") : tn("checkingAgainIn", seconds)}
        </Pill>
      </Stage>
      <button
        type="button"
        disabled={seconds === null}
        onClick={onLook}
        className={cn(goButton, "w-full shrink-0")}
      >
        <RefreshCw aria-hidden="true" className="size-5.5 shrink-0" />
        {t("checkNow")}
      </button>
    </>
  );
}
