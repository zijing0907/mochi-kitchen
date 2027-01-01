import { useCallback } from "react";

import type { CouponTrouble } from "@/lib/counter";
import type { UsedCoupon } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import type { Mode } from "@/lib/menu";
import { rm } from "@/lib/pickup";
import type { Coupon } from "@/lib/pricing";
import { useDate, useModeLabel } from "@/lib/staff-label";

/** What a coupon is called: its title, or what it takes off. */
export function useCouponName(): (coupon: UsedCoupon) => string {
  const { pick, tn } = useI18n();
  return useCallback(
    ({ title, amountOff, source }) =>
      title ? pick(title) : tn(source === "welcome" ? "welcomeCoupon" : "couponOff", amountOff),
    [pick, tn],
  );
}

const DAY = 86_400_000;
/** From here on, the days that are left are counted. */
const SOON_DAYS = 30;

/** What has to be known about a coupon before it is used, or why it cannot be. */
export function useCouponTerms(): (
  coupon: Coupon,
  trouble: CouponTrouble | null,
  now?: number,
) => string {
  const { t, tn } = useI18n();
  const modeLabel = useModeLabel();
  const date = useDate();
  return useCallback(
    (coupon, trouble, now = Date.now()) => {
      if (trouble?.why === "min") return tn("couponShort", rm(trouble.short));
      if (trouble?.why === "mode") {
        const modes = coupon.modes?.map((mode) => modeLabel(mode as Mode)).join(" · ") ?? "";
        return tn("couponOnlyFor", modes);
      }
      if (trouble?.why === "items") return t("couponNoItem");
      const left = coupon.expiresAt ? Date.parse(coupon.expiresAt) - now : null;
      const days = left === null ? null : Math.floor(left / DAY);
      return [
        coupon.source === "redeemed" && t("fromPoints"),
        coupon.minSpend > 0 ? tn("minSpend", coupon.minSpend) : t("noMinSpend"),
        days !== null &&
          (days < 1
            ? t("expiresToday")
            : days <= SOON_DAYS
              ? tn("expiresInDays", days)
              : tn("expiresOn", date(Date.parse(coupon.expiresAt!)))),
      ]
        .filter(Boolean)
        .join(" · ");
    },
    [t, tn, modeLabel, date],
  );
}
