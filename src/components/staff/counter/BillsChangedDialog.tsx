import { useLineText } from "@/components/OrderParts";
import { billChanges, sumOf, type CounterBill } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useClock } from "@/lib/staff-label";

import { CounterDialog, goButton, otherButton } from "./dialog";
import { Rows } from "./Rows";
import { useCouponName } from "./use-coupon-name";

/** The bills are not what they were when the cashier looked at them: nothing is charged before they agree. */
export function BillsChangedDialog({
  tableNo,
  before,
  now,
  onGo,
  onClose,
}: {
  tableNo: string;
  before: readonly CounterBill[];
  now: readonly CounterBill[];
  onGo: () => void;
  onClose: () => void;
}) {
  const { t, tn, fill } = useI18n();
  const clock = useClock();
  const lineText = useLineText();
  const couponName = useCouponName();
  const { rows, addedAt } = billChanges(before, now) ?? { rows: [], addedAt: null };
  const bills = [...new Set(rows.map(({ bill }) => bill))];
  const total = rm(sumOf(now));
  return (
    <CounterDialog
      title={
        bills.length === 1
          ? tn("heldChanged", tn("billNo", bills[0]!))
          : tn("billsChanged", bills.length)
      }
      note={
        addedAt ? fill("orderedAgain", { table: tableNo, at: clock(addedAt) }) : t("roundTakenOff")
      }
      onClose={onClose}
    >
      <Rows
        boxed
        className="mt-4"
        rows={[
          ...rows.map(({ bill, line, coupon, amount }) => ({
            label: line
              ? `${line.qty}× ${lineText(line).name}`
              : coupon
                ? couponName(coupon)
                : t("coupon"),
            note: bills.length > 1 ? tn("billNo", bill) : undefined,
            value: amount < 0 ? `−${rm(-amount)}` : `+${rm(amount)}`,
          })),
          { label: t("totalBefore"), value: rm(sumOf(before)), tone: "quiet" as const },
          { label: t("newTotal"), value: total, tone: "total" as const },
        ]}
      />
      <div className="mt-auto grid grid-cols-[minmax(0,2fr)_minmax(0,3.6fr)] gap-2.5 pt-5">
        <button type="button" onClick={onClose} className={otherButton}>
          {t("goBackAction")}
        </button>
        <button type="button" onClick={onGo} className={goButton}>
          {tn("continueWith", total)}
        </button>
      </div>
    </CounterDialog>
  );
}
