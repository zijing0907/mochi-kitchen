import { Check, CircleCheck, History } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import type { ReceiptOf, ReceiptWay } from "@/lib/receipt";
import { cn } from "@/lib/utils";

import { goButton } from "./dialog";
import {
  BigNote,
  EmailPart,
  PrintPart,
  ReceiptDemo,
  ReceiptMembers,
  ReceiptPage,
} from "./ReceiptParts";
import { useReceipt } from "./use-receipt";

/** A receipt to look at, print and send. `later` is for one that is opened from the order history. */
export function ReceiptDesk({
  of,
  later = false,
  way,
  onBack,
  onDone,
}: {
  of: ReceiptOf;
  later?: boolean;
  /** What somebody came here for. */
  way?: ReceiptWay | undefined;
  onBack: () => void;
  onDone: () => void;
}) {
  const { t } = useI18n();
  const copies = useReceipt(of, later);
  const { info, last } = copies;
  const isRefund = info?.paper.kind === "refund";
  return (
    <ReceiptPage
      title={t(isRefund ? "refundReceipt" : "receiptTitle")}
      badge={
        <span className="ml-1.5 flex items-center gap-1.5 rounded-full bg-good-soft px-3.5 py-1.5 leading-tight font-bold text-good">
          <CircleCheck aria-hidden="true" className="size-5" />
          {t(isRefund ? "refundedStamp" : "paidState")}
        </span>
      }
      onBack={onBack}
      copies={copies}
    >
      {last.print?.worked === false ? (
        <BigNote tone="warn" title={t(isRefund ? "refundedNotPrinted" : "paidNotPrinted")}>
          <p>{t(isRefund ? "refundedNotPrintedNote" : "paidNotPrintedNote")}</p>
        </BigNote>
      ) : later ? (
        <BigNote tone="quiet" icon={History} title={t("fromHistory")}>
          <p>{t("fromHistoryNote")}</p>
        </BigNote>
      ) : (
        <ReceiptMembers members={info?.members ?? []} />
      )}
      <PrintPart copies={copies} first={way === "print"} />
      <EmailPart copies={copies} first={way === "email"} />
      <div className="mt-auto shrink-0">
        <ReceiptDemo copies={copies} />
        <button type="button" onClick={onDone} className={cn(goButton, "h-14.5 w-full")}>
          <Check aria-hidden="true" className="size-5.5 shrink-0" />
          {t("doneAction")}
        </button>
      </div>
    </ReceiptPage>
  );
}
