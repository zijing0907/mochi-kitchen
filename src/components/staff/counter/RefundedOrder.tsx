import { Link } from "@tanstack/react-router";
import { ChevronDown, CircleCheck, ReceiptText, RotateCcw } from "lucide-react";
import { useState } from "react";

import { useLineText } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import { rm, rmSen } from "@/lib/pickup";
import type { RefundOrder } from "@/lib/refund";
import { useModeLabel, useStamp } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { MemberFace } from "./MemberFace";
import { useCouponName } from "./use-coupon-name";
import { REFUND_WORDS } from "./use-refund-words";

/** The order that money is given back for: what was in it, what was paid, and what was given back before. */
export function RefundedOrder({ order }: { order: RefundOrder }) {
  const { t, tn, fill, pick } = useI18n();
  const stamp = useStamp();
  const modeLabel = useModeLabel();
  const lineText = useLineText();
  const couponName = useCouponName();
  const [open, setOpen] = useState(false);
  const { mode, tableNo, orderNo, member, coupon, base, isRefunded, paidAt, cashier } = order;
  const before = order.refunds.filter(({ state }) => state === "completed").reverse();
  const title = `${tableNo ? tn("table", tableNo) : modeLabel(mode)} #${orderNo}`;
  const [label, look] = isRefunded
    ? (["refundedStamp", "bg-busy-soft text-busy"] as const)
    : before.length > 0
      ? (["partlyRefunded", "bg-warn-soft text-warn"] as const)
      : (["paidState", "bg-good-soft text-good"] as const);
  const isPaid = base !== null || isRefunded;
  const Icon = label === "paidState" ? CircleCheck : RotateCcw;
  const method = base?.method ?? before.at(-1)?.method;
  const row = "flex items-baseline justify-between gap-4 pt-1.5 font-semibold";
  return (
    <section
      aria-label={title}
      data-testid="refund-order"
      className={cn(card, "flex min-w-0 flex-col px-4 py-4 md:px-5 panels:min-h-0")}
    >
      <div className="min-h-0 flex-1 panels:overflow-y-auto">
        <div className="flex min-h-10 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="mr-auto text-[1.42rem] leading-tight font-extrabold tracking-tight tabular-nums">
            {title}
          </h2>
          {isPaid && (
            <span
              className={cn(
                "flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.95rem] leading-tight font-bold",
                look,
              )}
            >
              <Icon aria-hidden="true" className="size-4.5" />
              {t(label)}
            </span>
          )}
        </div>
        <p className="mb-3 text-muted-foreground">
          {cashier ? fill("paidWhenBy", { when: stamp(paidAt), name: cashier }) : stamp(paidAt)}
        </p>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="-mt-2 flex min-h-11 items-center gap-1.5 rounded-lg font-bold text-secondary-foreground outline-hidden focus-visible:ring-2 focus-visible:ring-ring md:hidden"
        >
          {t(open ? "hideItems" : "showItems")}
          <ChevronDown aria-hidden="true" className={cn("size-5", open && "rotate-180")} />
        </button>
        <div className={cn(!open && "max-md:hidden")}>
          {member && (
            <p className="flex min-h-14 items-center gap-3 rounded-[0.8rem] bg-secondary/50 py-2 pr-4 pl-2.5 leading-tight font-bold">
              <MemberFace avatar={member.avatar} />
              <span className="min-w-0 flex-1 wrap-anywhere">
                {member.name ?? t("memberLabel")}
                <span className="ml-2 text-[0.95rem] font-semibold whitespace-nowrap text-muted-foreground">
                  {pick(member.tier)}
                </span>
              </span>
              <span className="shrink-0">{tn("pointsCount", member.points)}</span>
            </p>
          )}
          <ul>
            {order.lines.map((line) => {
              const { name, options, image } = lineText(line);
              return (
                <li
                  key={line.key}
                  data-testid="refund-line"
                  className="grid min-h-19 grid-cols-[3.25rem_1.7rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-line py-2 text-[1.03rem] font-bold"
                >
                  <img src={image} alt="" className="size-13 rounded-[0.55rem] object-cover" />
                  <span className="text-muted-foreground tabular-nums">{line.qty}×</span>
                  <span className="min-w-0 leading-tight">
                    {name}
                    {options && (
                      <span className="mt-0.5 block text-[0.92rem] font-medium text-muted-foreground">
                        {options}
                      </span>
                    )}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">
                    {rm(line.qty * line.unitPrice)}
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <div className="shrink-0 pt-2 text-[1.03rem] tabular-nums">
        <div className={cn(!open && "max-md:hidden")}>
          <p className={row}>
            {t("subtotal")}
            <span className="whitespace-nowrap">{rm(order.subtotal)}</span>
          </p>
          {order.discount > 0 && (
            <p className={row}>
              {coupon ? couponName(coupon) : t("coupon")}
              <span className="font-extrabold whitespace-nowrap text-good">
                −{rm(order.discount)}
              </span>
            </p>
          )}
          {order.deliveryFee > 0 && (
            <p className={row}>
              {t("deliveryFee")}
              <span className="whitespace-nowrap">{rm(order.deliveryFee)}</span>
            </p>
          )}
        </div>
        <p className={cn(row, "text-[1.2rem] font-extrabold")}>
          {t(isPaid && method ? REFUND_WORDS[method].paid : "total")}
          <strong className="text-[1.6rem] leading-tight font-extrabold tracking-tight whitespace-nowrap">
            {rm(order.total)}
          </strong>
        </p>
        {before.map(({ id, amount, endedAt }) => (
          <p key={id} data-testid="refund-before" className={cn(row, "items-center pt-0")}>
            <Link
              to="/staff/orders/$orderId/receipt"
              params={{ orderId: order.id }}
              search={{ refund: id }}
              className="flex min-h-11 items-center gap-2 rounded-lg text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ReceiptText aria-hidden="true" className="size-5 shrink-0" />
              {tn("refundedAt", endedAt ? stamp(endedAt) : "")}
            </Link>
            <span className="whitespace-nowrap">−{rmSen(amount)}</span>
          </p>
        ))}
        {before.length > 0 && base && (
          <p className={cn(row, "border-t border-line pt-2 text-[1.12rem] font-extrabold")}>
            {t("leftToRefund")}
            <span data-testid="left-to-refund" className="whitespace-nowrap">
              {rmSen(base.paid - base.refunded)}
            </span>
          </p>
        )}
      </div>
    </section>
  );
}
