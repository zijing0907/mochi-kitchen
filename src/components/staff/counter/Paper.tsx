import type { ReactNode } from "react";

import { useLineText } from "@/components/OrderParts";
import type { Receipt } from "@/lib/counter-pay";
import { useI18n, type Key } from "@/lib/i18n";
import type { PaidWith } from "@/lib/menu";
import { soldNo } from "@/lib/order-types";
import { rm, rmSen } from "@/lib/pickup";
import type { ReceiptInfo, RefundReceipt } from "@/lib/receipt";
import { shortBranch, useClock, useModeLabel, useStamp } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { useCouponName } from "./use-coupon-name";

/** A receipt as it comes out of the printer. The screen shows the same one, always black on white. */
export function Paper({
  paper,
  reprintAt,
  className,
}: {
  paper: ReceiptInfo["paper"];
  /** When this copy was made; null for the first one. */
  reprintAt: number | null;
  className?: string;
}) {
  const { t, tn, pick, fill } = useI18n();
  const moment = useStamp();
  const modeLabel = useModeLabel();
  const isPaid = paper.kind === "paid";
  const branch = isPaid ? paper.paid.branch : paper.refund.branch;
  const mode = isPaid ? paper.paid.bills[0]?.orders[0]?.mode : paper.refund.mode;
  const tableNo = isPaid ? paper.paid.bills[0]?.tableNo : paper.refund.tableNo;
  const kind = tableNo ? tn("table", tableNo) : mode ? modeLabel(mode) : "";
  const sold = isPaid && !tableNo ? paper.paid.bills[0]?.orders[0] : null;
  const called = sold && soldNo(sold);
  return (
    <article
      data-testid="paper"
      aria-label={t(isPaid ? "receiptTitle" : "refundReceipt")}
      className={cn(
        "bg-white px-6 pt-4 pb-5 text-[0.93rem] font-medium text-black print:px-1 print:pt-0",
        className,
      )}
    >
      <header className="mb-2 flex flex-col items-center text-center">
        <BearStamp />
        <p className="mt-1 text-[1.3rem] leading-tight font-black">{t("cafeName")}</p>
        <p>{fill("placeAndKind", { place: shortBranch(pick(branch.name)), kind })}</p>
        {called && <p className="mt-1 text-[1.9rem] leading-none font-black">{called}</p>}
      </header>
      {!isPaid && <Mark>{t("refundMark")}</Mark>}
      {reprintAt !== null && <Mark>{tn("reprintMark", moment(reprintAt))}</Mark>}
      {isPaid ? <Paid paid={paper.paid} /> : <Refunded refund={paper.refund} />}
      <p className="text-center">{t("demoReceipt")}</p>
    </article>
  );
}

const Mark = ({ children }: { children: ReactNode }) => (
  <p className="mt-2 mb-1.5 border-2 border-black p-1 text-center font-extrabold">{children}</p>
);
const Cut = () => <hr className="my-2 border-0 border-t-[1.5px] border-dashed border-[#777]" />;
function Row({ label, value, big }: { label: ReactNode; value: ReactNode; big?: boolean }) {
  return (
    <p
      className={cn(
        "flex flex-wrap items-baseline justify-between gap-x-3 py-0.5",
        big && "py-1 text-[1.3rem] font-extrabold",
      )}
    >
      <span className="min-w-0">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </p>
  );
}

type Line = Parameters<ReturnType<typeof useLineText>>[0] & { price: number };
function Lines({ lines }: { lines: readonly Line[] }) {
  const lineText = useLineText();
  return (
    <ul>
      {lines.map((line) => {
        const { name, options } = lineText(line);
        return (
          <li
            key={line.key}
            data-testid="paper-line"
            className="grid grid-cols-[1.9rem_minmax(0,1fr)_auto] py-0.5 leading-snug"
          >
            <span className="tabular-nums">{line.qty}×</span>
            <span className="min-w-0 pr-3">
              {name}
              {options && <span className="block text-[0.83rem]">{options}</span>}
            </span>
            <span className="whitespace-nowrap tabular-nums">{rm(line.qty * line.price)}</span>
          </li>
        );
      })}
    </ul>
  );
}

function Paid({ paid }: { paid: Receipt }) {
  const { t, tn } = useI18n();
  const moment = useStamp();
  const clock = useClock();
  const couponName = useCouponName();
  const { cashier, paidAt, method, amount, received, change, bills } = paid;
  const orders = bills.flatMap((bill) => bill.orders);
  const [first] = orders;
  const several = orders.length > 1;
  const sum = (of: "subtotal" | "discount" | "total") =>
    orders.reduce((all, order) => all + order[of], 0);
  const fee = sum("total") - sum("subtotal") + sum("discount");
  const earned = bills.filter(({ points }) => points && points.earned > 0);
  return (
    <>
      <Row
        label={
          <span className="whitespace-nowrap">
            {several ? tn("roundsCount", orders.length) : `#${first?.orderNo ?? ""}`}
          </span>
        }
        value={moment(paidAt)}
      />
      {cashier && <p className="py-0.5">{tn("cashierLine", cashier)}</p>}
      <Cut />
      {orders.map(({ id, orderNo, placedAt, lines }) => (
        <section key={id} className="not-first:mt-1.5">
          {several && (
            <p className="py-0.5 font-bold tabular-nums">
              #{orderNo} · {clock(placedAt)}
            </p>
          )}
          <Lines lines={lines.map((line) => ({ ...line, price: line.unitPrice }))} />
        </section>
      ))}
      <Cut />
      <Row label={t("subtotal")} value={rm(sum("subtotal"))} />
      {orders.map(
        ({ id, discount, coupon }) =>
          discount > 0 && (
            <Row
              key={id}
              label={coupon ? couponName(coupon) : t("coupon")}
              value={`−${rm(discount)}`}
            />
          ),
      )}
      {fee > 0 && <Row label={t("deliveryFee")} value={rm(fee)} />}
      <Row big label={t("totalPaid")} value={rmSen(amount)} />
      {received !== null && <Row label={t("cashReceived")} value={rmSen(received)} />}
      {change !== null && <Row label={t("changeGiven")} value={rmSen(change)} />}
      {method && method !== "cash" && <Row label={t("payMethod")} value={t(method)} />}
      <Cut />
      {earned.map(({ points, orders: [order] }, at) => (
        <Row
          key={at}
          label={
            earned.length > 1 ? `${t("receiptPoints")} · #${order?.orderNo}` : t("receiptPoints")
          }
          value={points?.earned}
        />
      ))}
      <p className="mt-2 text-center font-extrabold">{t("receiptThankYou")}</p>
    </>
  );
}

/** How a refund reached the customer. */
export const REFUNDED_BY: Record<PaidWith, Key> = {
  cash: "cashRefunded",
  card: "cardRefunded",
  duitnow: "onlineRefunded",
  tng: "onlineRefunded",
  fpx: "onlineRefunded",
};
function Refunded({ refund }: { refund: RefundReceipt }) {
  const { t } = useI18n();
  const moment = useStamp();
  const couponName = useCouponName();
  const { full, gross, coupon, used, fee, rounding, amount, points, couponBack } = refund;
  const name = used ? couponName(used) : t("coupon");
  return (
    <>
      <Row label={t("refundFor")} value={`#${refund.orderNo}`} />
      <Row label={t("refundedOn")} value={moment(refund.refundedAt)} />
      <Row label={t("cashier")} value={refund.cashier} />
      <Row label={t("approvedBy")} value={refund.approvedBy} />
      <Cut />
      <Lines
        lines={refund.items.map(({ name, options, ...item }) => ({
          ...item,
          choices: {},
          ...(name && { name }),
          options: options ?? [],
        }))}
      />
      <Cut />
      <Row label={t("subtotal")} value={rmSen(gross)} />
      {coupon > 0 && <Row label={full ? name : t("couponShare")} value={`−${rmSen(coupon)}`} />}
      {fee > 0 && <Row label={t("deliveryFee")} value={rmSen(fee)} />}
      {rounding !== 0 && (
        <Row
          label={t("cashRounding")}
          value={`${rounding > 0 ? "+" : "−"}${rmSen(Math.abs(rounding))}`}
        />
      )}
      <Row big label={t(REFUNDED_BY[refund.method])} value={rmSen(amount)} />
      <Cut />
      {points > 0 && <Row label={t("pointsRemoved")} value={points} />}
      {couponBack && <Row label={t("couponReturned")} value={name} />}
    </>
  );
}

/** Mochi in lines only, because the printer knows no colours. */
function BearStamp() {
  const ears = (
    <>
      <circle cx="39" cy="26" r="8.3" />
      <circle cx="69" cy="26" r="8.3" />
      <circle cx="54.5" cy="20.5" r="10" />
      <path d="M40 24h27v17H40z" />
    </>
  );
  const head = (
    <>
      <circle cx="24" cy="48" r="11.3" />
      <circle cx="82" cy="48" r="11.3" />
      <path d="M53 43c25 0 38.5 13 38.5 29S75 95.5 53 95.5 14 88 14 72s14-29 39-29z" />
    </>
  );
  const line = { fill: "#111", stroke: "#111", strokeWidth: 4.5, strokeLinejoin: "round" } as const;
  return (
    <svg viewBox="8 5 90 94" aria-hidden="true" className="size-19.5">
      <g {...line}>{ears}</g>
      <g fill="#fff">{ears}</g>
      <g {...line}>{head}</g>
      <g fill="#fff">{head}</g>
      <path d="M45 35.5h16" stroke="#111" strokeWidth="1.8" strokeLinecap="round" />
      <g fill="#111">
        <circle cx="38.7" cy="66.5" r="4" />
        <circle cx="67" cy="66.5" r="4" />
        <ellipse cx="52.7" cy="69" rx="4.5" ry="3" />
        <path d="M43.5 75c3 1 7 1 9-1.5 2 2.5 6 2.5 9 1.5 0 6-4 10-9 10s-9-4-9-10z" />
      </g>
    </svg>
  );
}
