import { ChevronDown, CircleCheck, Info, LoaderCircle, ReceiptText } from "lucide-react";
import { useState } from "react";

import type { CounterMethod } from "@/lib/counter";
import { sumOf, type BilledOrder, type CounterBill, type CounterPayment } from "@/lib/counter-pay";
import { useI18n, type Key } from "@/lib/i18n";
import { soldNo } from "@/lib/order-types";
import { rm, rmSen } from "@/lib/pickup";
import type { Coupon, OrderLine } from "@/lib/pricing";
import { useClock, useModeLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { BillLines } from "./BillLines";
import { useCouponName } from "./use-coupon-name";

/** What is being paid for. */
export type Due = {
  title: string;
  parts: { title: string | null; note: string | null; orders: BilledOrder[] }[];
  subtotal: number;
  discount: number;
  /** What the coupon is called. */
  coupon: string | null;
  /** In sen, like every payment. */
  amount: number;
  /** Which bills of the same table are not in it. */
  leftOver: string | null;
};

/** Puts together what a payment is for, from bills or from an order that has no number yet. */
export function useDue() {
  const { t, tn } = useI18n();
  const clock = useClock();
  const couponName = useCouponName();
  const modeLabel = useModeLabel();
  /** One customer's rounds. Of several, each says its own number. */
  const part = (title: string | null, orders: BilledOrder[], name: string | null) => {
    const [first] = orders;
    const note = [
      first && orders.length === 1 && `#${first.orderNo}, ${clock(first.placedAt)}`,
      name,
    ].filter(Boolean);
    return { title, note: note.join(" · ") || null, orders };
  };
  const together = (parts: Due["parts"]): Pick<Due, "subtotal" | "discount" | "coupon"> => {
    const orders = parts.flatMap((one) => one.orders);
    const used = orders.filter(({ discount }) => discount > 0);
    const [only] = used;
    return {
      subtotal: orders.reduce((sum, { subtotal }) => sum + subtotal, 0),
      discount: orders.reduce((sum, { discount }) => sum + discount, 0),
      coupon: used.length === 1 && only?.coupon ? couponName(only.coupon) : null,
    };
  };
  return {
    ofBills: (tableNo: string, bills: readonly CounterBill[], leftOver: string | null): Due => {
      const parts = bills.map(({ no, orders, member }) =>
        part(tn("billNo", no), orders, member && (member.name ?? t("memberLabel"))),
      );
      const amount = sumOf(bills) * 100;
      return { title: tn("table", tableNo), parts, ...together(parts), amount, leftOver };
    },
    ofCart: (
      cart: { lines: OrderLine[]; subtotal: number; discount: number },
      name: string | null,
      coupon: Coupon | null,
    ): Due => {
      const { lines, subtotal, discount } = cart;
      const total = subtotal - discount;
      const order = { id: "", orderNo: "", mode: "takeaway" as const, placedAt: 0, lines };
      return {
        title: modeLabel("takeaway"),
        parts: [
          { title: name, note: null, orders: [{ ...order, subtotal, discount, total, coupon }] },
        ],
        subtotal,
        discount,
        coupon: coupon && couponName(coupon),
        amount: total * 100,
        leftOver: null,
      };
    },
    /** What was paid for, as the receipt has it. `numbers` says which bill of the table each one was. */
    ofReceipt: (
      { receipt, members, amount }: CounterPayment,
      numbers: ReadonlyMap<string, number>,
      leftOver: string | null,
    ): Due => {
      const paid = receipt?.bills ?? [];
      const parts = paid.map(({ orders }, at) => {
        const [first] = orders;
        const no = (first && numbers.get(first.id)) ?? (paid.length > 1 ? at + 1 : null);
        return part(no ? tn("billNo", no) : null, orders, (first && members?.[first.id]) || null);
      });
      const tableNo = receipt?.bills[0]?.tableNo;
      const sold = paid[0]?.orders[0];
      return {
        title: tableNo
          ? tn("table", tableNo)
          : [modeLabel("takeaway"), sold && soldNo(sold)].filter(Boolean).join(" "),
        parts,
        ...together(parts),
        amount,
        leftOver,
      };
    },
  };
}

const PAID: Record<CounterMethod, Key> = {
  cash: "paidByCash",
  card: "paidByCard",
  duitnow: "paidByQr",
};

/** The left side of the payment page: what is paid for and how much that is. */
export function DuePanel({
  due,
  state,
  method,
}: {
  due: Due;
  state: "open" | "checking" | "paid";
  /** What it was paid with. */
  method?: CounterMethod;
}) {
  const { t, tn } = useI18n();
  const [open, setOpen] = useState(false);
  const { title, parts, subtotal, discount, coupon, amount, leftOver } = due;
  const pill = {
    open: { icon: ReceiptText, label: "awaitingPayment", look: "bg-warn-soft text-warn" },
    checking: { icon: LoaderCircle, label: "checkingState", look: "bg-busy-soft text-busy" },
    paid: { icon: CircleCheck, label: "paidState", look: "bg-good-soft text-good" },
  } as const;
  const { icon: Icon, label, look } = pill[state];
  const row =
    "flex items-baseline justify-between gap-4 pt-2.5 font-semibold text-muted-foreground";
  return (
    <section
      aria-label={title}
      data-testid="due"
      className={cn(card, "flex min-w-0 flex-col px-4 py-4 md:px-5 panels:min-h-0")}
    >
      <div className="min-h-0 flex-1 panels:overflow-y-auto">
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="mr-auto text-[1.5rem] leading-tight font-extrabold tracking-tight">
            {title}
          </h2>
          <span
            className={cn(
              "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.95rem] leading-tight font-bold",
              look,
            )}
          >
            <Icon
              aria-hidden="true"
              className={cn("size-4.5", state === "checking" && "motion-safe:animate-spin")}
            />
            {t(label)}
          </span>
        </div>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex min-h-11 items-center gap-1.5 rounded-lg font-bold text-secondary-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:hidden"
        >
          {t(open ? "hideItems" : "showItems")}
          <ChevronDown aria-hidden="true" className={cn("size-5", open && "rotate-180")} />
        </button>
        <div className={cn(!open && "max-md:hidden")}>
          {parts.map((part, at) => (
            <div key={at}>
              {(part.title ?? part.note) && (
                <p className="border-b border-line py-3">
                  {part.title && (
                    <span className="block text-[1.12rem] leading-snug font-extrabold wrap-anywhere">
                      {part.title}
                    </span>
                  )}
                  {part.note && (
                    <span className="block text-[0.95rem] text-muted-foreground tabular-nums">
                      {part.note}
                    </span>
                  )}
                </p>
              )}
              <BillLines
                orders={part.orders}
                className="border-b border-line py-2 text-[1.03rem]"
              />
            </div>
          ))}
          <p className={row}>
            {t("subtotal")}
            <span className="whitespace-nowrap tabular-nums">{rm(subtotal)}</span>
          </p>
          <p className={row}>
            {coupon ? tn("couponLine", coupon) : t("coupon")}
            {discount > 0 ? (
              <span className="font-extrabold whitespace-nowrap text-good tabular-nums">
                −{rm(discount)}
              </span>
            ) : (
              <span>{t("noneUsed")}</span>
            )}
          </p>
        </div>
        {leftOver && (
          <p className="mt-4 flex items-center gap-2.5 rounded-[0.7rem] bg-muted px-3.5 py-3 leading-tight font-semibold text-busy">
            <Info aria-hidden="true" className="size-5 shrink-0" />
            {leftOver}
          </p>
        )}
      </div>
      <p className="shrink-0 pt-3 text-[1.12rem] leading-tight font-bold max-md:flex max-md:items-center max-md:justify-between">
        {t(state === "paid" && method ? PAID[method] : "amountDue")}
        <strong
          data-testid="amount-due"
          className="block text-[2rem] leading-tight font-extrabold tracking-tight whitespace-nowrap tabular-nums md:text-[clamp(2.2rem,4.2vw,3.1rem)]"
        >
          {rmSen(amount)}
        </strong>
      </p>
    </section>
  );
}
