import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import { cn } from "@/lib/utils";

import { card } from "../styles";

/** The right side of the refund page. What it comes to and what can be done stay in sight. */
export function RefundCard({
  badge,
  amount,
  actions,
  children,
}: {
  badge?: ReactNode;
  /** In sen. */
  amount: number;
  actions: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-label={t("refundDetails")}
      data-testid="refund-desk"
      className={cn(card, "flex min-w-0 flex-col panels:min-h-0")}
    >
      <div className="min-h-0 flex-1 px-4 pt-4 pb-3 md:px-5 panels:overflow-y-auto">
        <div className="flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1">
          <h2 className="mr-auto text-[1.42rem] leading-tight font-extrabold tracking-tight">
            {t("refundDetails")}
          </h2>
          {badge}
        </div>
        {children}
      </div>
      <div className="sticky bottom-0 shrink-0 rounded-b-2xl border-t border-line bg-card px-4 pt-2.5 pb-4 md:px-5 [@media(max-height:26rem)]:static">
        <p className="mb-2.5 flex items-center justify-between gap-4 text-[1.15rem] leading-tight font-bold">
          {t("toRefund")}
          <strong
            data-testid="to-refund"
            className="text-[2.05rem] leading-tight font-extrabold tracking-tight whitespace-nowrap tabular-nums"
          >
            {rmSen(amount)}
          </strong>
        </p>
        {actions}
      </div>
    </section>
  );
}
