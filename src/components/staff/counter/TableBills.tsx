import { Link } from "@tanstack/react-router";
import { ArrowRight, Check, ChevronLeft, CircleCheck, Info, ReceiptText } from "lucide-react";

import { sumOf, unpaid, type CounterBill, type OpenTable } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { backLink, DetailsCard } from "../DetailsCard";
import { BillLines } from "./BillLines";
import { goButton } from "./dialog";
import { useLeftOver, useTableNote } from "./use-bills";

/**
 * The bills of one table, each a customer's own. Some of them are chosen to be paid together, or with `add`
 * one of them for the items that are open at the counter.
 */
export function TableBills({
  table,
  picked,
  add,
  busy,
  onPick,
  onGo,
  onBack,
  className,
}: {
  table: OpenTable;
  /** The ids of those that are ticked. */
  picked: readonly string[];
  add: boolean;
  busy: boolean;
  onPick: (ids: string[]) => void;
  onGo: () => void;
  onBack: () => void;
  className?: string | undefined;
}) {
  const { t, tn, fill } = useI18n();
  const note = useTableNote();
  const leftOver = useLeftOver();
  const open = unpaid(table.bills);
  const paid = table.bills.filter(({ paidAt }) => paidAt !== null);
  const free = open.filter(({ payment }) => payment === null);
  const chosen = free.filter(({ id }) => picked.includes(id));
  const rest = open.filter((bill) => !chosen.includes(bill));
  const everything = chosen.length === free.length;
  const [first] = chosen;
  const waits = note(table).tone === "warn";
  return (
    <DetailsCard
      label={tn("table", table.tableNo)}
      className={className}
      back={
        <button type="button" onClick={onBack} className={backLink}>
          <ChevronLeft aria-hidden="true" className="size-5" />
          {t("openTables")}
        </button>
      }
      actions={
        <div className="w-full">
          {!add && (
            <>
              {chosen.length > 0 && rest.length > 0 && (
                <p className="flex items-center gap-2 font-semibold text-muted-foreground">
                  <Info aria-hidden="true" className="size-5 shrink-0" />
                  {leftOver(rest)}
                </p>
              )}
              <p className="mb-3 flex items-center justify-between gap-4 text-[1.3rem] font-extrabold">
                {t("totalToPay")}
                <strong
                  data-testid="bills-total"
                  className="text-[2.05rem] leading-tight tracking-tight whitespace-nowrap tabular-nums"
                >
                  {rm(sumOf(chosen))}
                </strong>
              </p>
            </>
          )}
          <button
            type="button"
            disabled={!first || busy}
            onClick={onGo}
            className={cn(goButton, "h-15 w-full")}
          >
            {!first ? (
              t("selectABill")
            ) : add ? (
              tn("addItemsTo", tn("billNo", first.no))
            ) : (
              <>
                {t("continueToPay")}
                <ArrowRight aria-hidden="true" className="size-5.5 shrink-0" />
              </>
            )}
          </button>
        </div>
      }
    >
      <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
        <h2 className="mr-auto text-[1.5rem] leading-tight font-extrabold tracking-tight">
          {tn("table", table.tableNo)}
        </h2>
        {(waits || paid.length > 0) && (
          <span className="flex items-center gap-1.5 rounded-full bg-warn-soft px-3.5 py-1.5 text-[0.95rem] leading-tight font-bold text-warn">
            <ReceiptText aria-hidden="true" className="size-4.5" />
            {paid.length > 0 ? tn("amountUnpaid", rm(sumOf(open))) : t("awaitingPayment")}
          </span>
        )}
      </div>
      {paid.length > 0 && (
        <p
          role="status"
          className="mt-3 flex items-center gap-2.5 rounded-xl bg-good-soft px-3.5 py-3 leading-snug font-bold text-good"
        >
          <CircleCheck aria-hidden="true" className="size-5.5 shrink-0" />
          {paid.length === 1
            ? fill("billPaidOne", { bill: tn("billNo", paid[0]!.no), table: table.tableNo })
            : fill("billsPaidSome", { count: String(paid.length), table: table.tableNo })}
        </p>
      )}
      <div className="flex min-h-11.5 items-center justify-between gap-3 font-semibold text-muted-foreground">
        {add
          ? t("chooseBillToAdd")
          : paid.length > 0
            ? tn("billsLeftToPay", open.length)
            : t("selectBills")}
        {!add && free.length > 1 && (
          <button
            type="button"
            onClick={() => onPick(everything ? [] : free.map(({ id }) => id))}
            className="min-h-11 shrink-0 rounded-lg font-bold text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t(everything ? "selectNone" : "selectAll")}
          </button>
        )}
      </div>
      <ul role={add ? "radiogroup" : undefined} className="space-y-3 pb-2">
        {table.bills.map((bill) => (
          <Bill
            key={bill.id}
            bill={bill}
            one={add}
            picked={picked.includes(bill.id)}
            onPick={() =>
              onPick(
                add
                  ? [bill.id]
                  : picked.includes(bill.id)
                    ? picked.filter((id) => id !== bill.id)
                    : [...picked, bill.id],
              )
            }
          />
        ))}
      </ul>
    </DetailsCard>
  );
}

function Bill({
  bill,
  one,
  picked,
  onPick,
}: {
  bill: CounterBill;
  /** Only one can be chosen. */
  one: boolean;
  picked: boolean;
  onPick: () => void;
}) {
  const { t, tn } = useI18n();
  const clock = useClock();
  const { no, orders, member, total, paidAt, payment } = bill;
  const about = [
    orders.length > 1
      ? `${tn("roundsCount", orders.length)}, ${clock(bill.since)}`
      : `#${orders[0]?.orderNo}, ${clock(bill.since)}`,
    member && (member.name ?? t("memberLabel")),
  ]
    .filter(Boolean)
    .join(" · ");
  const head = "grid w-full grid-cols-[2rem_minmax(0,1fr)_auto] items-center gap-x-3 text-left";
  const words = (below: string) => (
    <>
      <span className="min-w-0 leading-snug">
        <span className="block text-[1.18rem] font-extrabold">{tn("billNo", no)}</span>
        <span
          className={cn(
            "block text-[0.95rem] wrap-anywhere",
            paidAt ? "font-bold text-good" : "text-muted-foreground tabular-nums",
          )}
        >
          {below}
        </span>
      </span>
      <span className="text-[1.3rem] font-extrabold whitespace-nowrap tabular-nums">
        {rm(total)}
      </span>
    </>
  );
  if (paidAt !== null) {
    return (
      <li
        data-testid="bill"
        className={cn(head, "rounded-[0.9rem] border border-good/35 bg-good-soft/50 px-4 py-3.5")}
      >
        <CircleCheck aria-hidden="true" className="size-8 fill-good text-card" />
        {words(tn("paidAtTime", clock(paidAt)))}
      </li>
    );
  }
  return (
    <li
      data-testid="bill"
      className={cn(
        "relative rounded-[0.9rem] border border-[oklch(0.83_0.018_48)] px-4 py-3.5",
        picked && "border-primary bg-secondary/45 shadow-[inset_0_0_0_1px_var(--primary)]",
        payment && "bg-muted",
      )}
    >
      {payment ? (
        <div className={head}>
          <ReceiptText aria-hidden="true" className="mx-auto size-6 text-muted-foreground" />
          {words(about)}
          <p className="col-span-2 col-start-2 flex flex-wrap items-center justify-between gap-x-3 font-bold">
            {tn("billBeingPaid", payment.cashier)}
            <Link
              to="/staff/cashier/pay"
              search={{ payment: payment.id }}
              className="flex min-h-11 items-center rounded-lg text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              {t("seePayment")}
            </Link>
          </p>
        </div>
      ) : (
        <button
          type="button"
          role={one ? "radio" : "checkbox"}
          aria-checked={picked}
          onClick={onPick}
          // The whole card can be tapped, also below the button.
          className={cn(
            head,
            "outline-hidden after:absolute after:inset-0 after:rounded-[0.9rem] focus-visible:after:ring-2 focus-visible:after:ring-ring",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "flex size-8 items-center justify-center border-2 border-[oklch(0.59_0.034_44)] bg-card",
              one ? "rounded-full" : "rounded-lg",
              picked && "border-primary bg-primary text-primary-foreground",
            )}
          >
            {picked && <Check strokeWidth={3} className="size-5.5" />}
          </span>
          {words(about)}
        </button>
      )}
      <BillLines
        coupons
        orders={orders}
        className="mt-3 border-t border-[oklch(0.89_0.02_45)] pt-2"
      />
    </li>
  );
}
