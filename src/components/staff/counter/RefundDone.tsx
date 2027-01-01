import { Check, CircleCheck, Mail, Printer } from "lucide-react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import type { Refund, RefundOrder } from "@/lib/refund";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { goButton, otherButton } from "./dialog";
import { BigNote, EmailPart, ReceiptDemo, ReceiptPage } from "./ReceiptParts";
import { Rows } from "./Rows";
import { useCouponName } from "./use-coupon-name";
import { useReceipt } from "./use-receipt";
import { REFUND_WORDS } from "./use-refund-words";

/** The money is back: what it changed, and the receipt for it. */
export function RefundDone({
  order: { orderNo, member, coupon },
  refund: { id, full, amount, method, points, pointsLeft, couponBack, approvedBy },
  onDone,
}: {
  order: RefundOrder;
  refund: Refund;
  onDone: () => void;
}) {
  const { t, tn } = useI18n();
  const clock = useClock();
  const couponName = useCouponName();
  const copies = useReceipt({ refundId: id }, false);
  const { last, busy, isCopy, hand } = copies;
  const [mailing, setMailing] = useState(false);
  const failed = last.print?.worked === false;
  const pending = member?.earned === "pending" || pointsLeft === null;
  return (
    <ReceiptPage title={t("refundReceipt")} copies={copies}>
      <div role="status" className="flex shrink-0 flex-col items-center pt-1 pb-4 text-center">
        <span className="flex size-18 items-center justify-center rounded-full bg-good-soft text-good">
          <Check aria-hidden="true" strokeWidth={2.6} className="size-9" />
        </span>
        <h2 className="mt-3 text-[1.7rem] leading-tight font-extrabold tracking-tight">
          {t("refundComplete")}
        </h2>
        <p className="text-[1.05rem] text-muted-foreground">
          {tn(REFUND_WORDS[method].returned, rmSen(amount))}
        </p>
      </div>
      <Rows
        className="mb-4"
        lined
        rows={[
          {
            label: `${t("orderNo")} #${orderNo}`,
            value: t(full ? "refundedStamp" : "partlyRefunded"),
          },
          ...(member && (points > 0 || !pending)
            ? [
                {
                  label: tn("pointsOf", member.name ?? t("memberLabel")),
                  value: pending ? tn("pointsNotAdded", points) : pointsLeft,
                },
              ]
            : []),
          ...(coupon && member
            ? [{ label: couponName(coupon), value: t(couponBack ? "readyToUse" : "staysUsed") }]
            : []),
          { label: t("approvedBy"), value: approvedBy },
        ]}
      />
      {failed && (
        <BigNote tone="warn" title={t("refundedNotPrinted")}>
          <p>{t("refundedNotPrintedNote")}</p>
        </BigNote>
      )}
      {mailing && <EmailPart copies={copies} first />}
      <div className="mt-auto shrink-0">
        <ReceiptDemo copies={copies} />
        {last.print?.worked && (
          <p role="status" className="mb-2.5 flex items-center gap-2 font-bold text-good">
            <CircleCheck aria-hidden="true" className="size-5 shrink-0" />
            {tn("printedAt", clock(last.print.at))}
          </p>
        )}
        <div className="mb-2.5 grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => void hand("print")}
            className={otherButton}
          >
            <Printer aria-hidden="true" className="size-5.5 shrink-0" />
            {t(failed ? "printAgain" : isCopy("print") ? "printCopy" : "printTheReceipt")}
          </button>
          <button
            type="button"
            aria-expanded={mailing}
            onClick={() => setMailing(!mailing)}
            className={otherButton}
          >
            <Mail aria-hidden="true" className="size-5.5 shrink-0" />
            {t("emailReceipt")}
          </button>
        </div>
        <button type="button" onClick={onDone} className={cn(goButton, "h-14.5 w-full")}>
          {t("doneAction")}
        </button>
      </div>
    </ReceiptPage>
  );
}
