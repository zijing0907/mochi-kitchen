import { useLineText } from "@/components/OrderParts";
import type { BilledOrder } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useClock } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { useCouponName } from "./use-coupon-name";

/** What was ordered, round by round. `coupons` also says what a coupon took off each round. */
export function BillLines({
  orders,
  coupons = false,
  className,
}: {
  orders: readonly BilledOrder[];
  coupons?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const clock = useClock();
  const lineText = useLineText();
  const couponName = useCouponName();
  const line = "grid grid-cols-[2rem_minmax(0,1fr)_auto] gap-x-3 py-1";
  return (
    <div className={cn("space-y-1.5 font-semibold", className)}>
      {orders.map(({ id, orderNo, placedAt, lines, discount, coupon }) => (
        <div key={id}>
          {orders.length > 1 && (
            <p className="pt-1 text-[0.92rem] text-muted-foreground tabular-nums">
              #{orderNo}, {clock(placedAt)}
            </p>
          )}
          <ul>
            {lines.map((one) => {
              const { name, options } = lineText(one);
              return (
                <li key={one.key} data-testid="bill-line" className={line}>
                  <span className="text-center text-muted-foreground tabular-nums">{one.qty}×</span>
                  <span className="min-w-0 leading-snug">
                    {name}
                    {options && (
                      <span className="block text-[0.9rem] font-medium text-muted-foreground">
                        {options}
                      </span>
                    )}
                  </span>
                  <span className="whitespace-nowrap tabular-nums">
                    {rm(one.qty * one.unitPrice)}
                  </span>
                </li>
              );
            })}
            {coupons && discount > 0 && (
              <li className={cn(line, "text-good")}>
                <span className="col-start-2">{coupon ? couponName(coupon) : t("coupon")}</span>
                <span className="whitespace-nowrap tabular-nums">−{rm(discount)}</span>
              </li>
            )}
          </ul>
        </div>
      ))}
    </div>
  );
}
