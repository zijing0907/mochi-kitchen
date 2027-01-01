import { Star, Ticket, type LucideIcon } from "lucide-react";

import { useLineText } from "@/components/OrderParts";
import { useI18n, type Key } from "@/lib/i18n";
import type { PaidWith } from "@/lib/menu";
import { rmSen } from "@/lib/pickup";
import type { Quote, Refund, RefundOrder, RefundReason } from "@/lib/refund";

import type { Row } from "./Rows";
import { useCouponName } from "./use-coupon-name";

/** What was paid with, and how it goes back. */
export const REFUND_WORDS: Record<PaidWith, { label: Key; paid: Key; returned: Key }> = {
  cash: { label: "cashMethod", paid: "paidByCash", returned: "returnedInCash" },
  card: { label: "cardMethod", paid: "paidByCard", returned: "returnedToCard" },
  duitnow: { label: "duitnow", paid: "paidByQr", returned: "returnedOnline" },
  tng: { label: "tng", paid: "paidOnline", returned: "returnedOnline" },
  fpx: { label: "fpx", paid: "paidOnline", returned: "returnedOnline" },
};
export const reasonKey = (reason: RefundReason) => `refund_${reason}` as const;

/** What a refund is and does, in the words that every step of it uses. */
export function useRefundWords() {
  const { t, tn, fill } = useI18n();
  const lineText = useLineText();
  const couponName = useCouponName();
  const icon = (icon: LucideIcon, wanted: boolean) => (wanted ? { icon } : {});
  return {
    /** Which items: "1× Peach Oolong, 2× Little Bear Latte". */
    items: ({ items }: Pick<Refund, "items">): string =>
      items
        .map(({ name, options, ...item }) => {
          const line = { ...item, choices: {}, ...(name && { name }), options: options ?? [] };
          return `${item.qty}× ${lineText(line).name}`;
        })
        .join(", "),
    reason: ({ reason, otherOrderNo }: Pick<Refund, "reason" | "otherOrderNo">): string =>
      otherOrderNo ? tn("duplicateOf", otherOrderNo) : t(reasonKey(reason)),
    /** What the money for some of the items is made of. */
    sums({ items, gross, coupon, fee, rounding }: Quote): Row[] {
      const [only] = items;
      const count = items.reduce((sum, { qty }) => sum + qty, 0);
      const less = (sen: number) => `−${rmSen(sen)}`;
      return [
        {
          label: only && count === 1 ? lineText(only.line).name : tn("itemsCount", count),
          value: rmSen(gross),
        },
        ...(coupon > 0 ? [{ label: t("couponShare"), value: less(coupon) }] : []),
        ...(fee > 0 ? [{ label: t("deliveryFee"), value: rmSen(fee) }] : []),
        ...(rounding !== 0
          ? [
              {
                label: t("cashRounding"),
                value: rounding > 0 ? `+${rmSen(rounding)}` : less(-rounding),
              },
            ]
          : []),
      ];
    },
    /** The member's points and the coupon: what becomes of them. */
    effects(
      { member, coupon }: RefundOrder,
      { points, couponBack }: Pick<Refund, "points" | "couponBack">,
      withIcons = false,
    ): Row[] {
      if (!member) return [];
      const name = member.name ?? t("memberLabel");
      return [
        ...(member.earned === "none"
          ? []
          : [
              {
                ...icon(Star, withIcons),
                label: tn("pointsOf", name),
                value:
                  member.earned === "pending"
                    ? tn("pointsNotAdded", points)
                    : fill("pointsFromTo", {
                        from: member.points,
                        to: Math.max(member.points - points, 0),
                      }),
              },
            ]),
        ...(coupon
          ? [
              {
                ...icon(Ticket, withIcons),
                label: couponName(coupon),
                value: couponBack ? tn("returnedTo", name) : t("staysUsed"),
              },
            ]
          : []),
      ];
    },
  };
}
