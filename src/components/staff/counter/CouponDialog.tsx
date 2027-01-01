import { Bike, Check, Lock, Plus, Star, TicketPercent } from "lucide-react";
import { useState } from "react";

import { parseLineKey } from "@/lib/cart";
import { sortCoupons, totalsOf, type CouponTrouble, type Totals } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { pointsFor } from "@/lib/membership";
import { allDishes } from "@/lib/menu";
import { rm } from "@/lib/pickup";
import type { Coupon } from "@/lib/pricing";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

import { CounterDialog, goButton, otherButton, pick as pickClass } from "./dialog";
import { MemberFace } from "./MemberFace";
import { Rows } from "./Rows";
import { useCouponName, useCouponTerms } from "./use-coupon-name";

/** The member's coupons: the best one is chosen already, and the others say why they cannot be. */
export function CouponDialog({ onClose }: { onClose: () => void }) {
  const { t, tn, pick } = useI18n();
  const { order, member, change } = useTill();
  const couponName = useCouponName();
  const terms = useCouponTerms();
  const { usable, locked } = sortCoupons(member?.coupons ?? [], order.lines, order.mode);
  const [picked, setPicked] = useState(order.couponId);
  const chosen = (usable.find(({ coupon }) => coupon.id === picked) ?? usable[0])?.coupon;
  const { subtotal, discount, total } = totalsOf(order.lines, order.mode, chosen ?? null);
  if (!member) return null;
  return (
    <CounterDialog title={t("applyCoupon")} onClose={onClose}>
      <div className="mt-3 flex items-center gap-3 rounded-[0.8rem] bg-secondary/55 py-2 pr-4 pl-2.5 font-bold">
        <MemberFace avatar={member.avatar} />
        <span className="min-w-0 flex-1 truncate">
          {member.name ?? t("memberLabel")}
          <span className="ml-2 text-[0.95rem] font-semibold text-muted-foreground">
            {pick(member.tier.name)}
          </span>
        </span>
        <span className="shrink-0">{tn("pointsCount", member.points)}</span>
      </div>
      {usable.length > 0 ? (
        <p className="my-3 font-medium text-muted-foreground">{t("chooseCoupon")}</p>
      ) : (
        <p className="my-3 font-semibold">{t("noCouponsNow")}</p>
      )}
      <div role="radiogroup" aria-label={t("applyCoupon")} className="space-y-2.5">
        {usable.map(({ coupon }) => (
          <button
            key={coupon.id}
            type="button"
            role="radio"
            aria-checked={coupon.id === chosen?.id}
            onClick={() => setPicked(coupon.id)}
            className={cn(pickClass, "group flex min-h-19 w-full items-center gap-4 px-4 py-2.5")}
          >
            <TicketPercent aria-hidden="true" strokeWidth={1.75} className="size-7 shrink-0" />
            <span className="min-w-0 flex-1 text-left leading-snug text-foreground">
              <span className="block text-[1.15rem] font-extrabold">{couponName(coupon)}</span>
              <span className="block text-[0.95rem] text-muted-foreground">
                {terms(coupon, null)}
              </span>
            </span>
            <span className="flex size-7 shrink-0 items-center justify-center rounded-full border-2 border-[oklch(0.58_0.04_45)] group-aria-checked:border-primary group-aria-checked:bg-primary group-aria-checked:text-primary-foreground">
              <Check
                aria-hidden="true"
                strokeWidth={3}
                className="size-4.5 opacity-0 group-aria-checked:opacity-100"
              />
            </span>
          </button>
        ))}
      </div>
      {locked.length > 0 && (
        <ul className={cn("space-y-2.5", usable.length > 0 && "mt-2.5")}>
          {locked.map(({ coupon, trouble }) => {
            const Icon = coupon.kind === "free_delivery" ? Bike : TicketPercent;
            return (
              <li
                key={coupon.id}
                className="flex min-h-19 items-center gap-4 rounded-[0.8rem] bg-muted px-4 py-2.5 text-muted-foreground"
              >
                <Icon aria-hidden="true" strokeWidth={1.75} className="size-7 shrink-0" />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block text-[1.15rem] font-extrabold">{couponName(coupon)}</span>
                  <span className="block text-[0.95rem]">{terms(coupon, trouble)}</span>
                </span>
                <Lock aria-hidden="true" className="size-5.5 shrink-0" />
              </li>
            );
          })}
        </ul>
      )}
      <div className="max-sm:mt-auto">
        <Rows
          className="my-3.5 border-t border-line pt-2.5"
          rows={[
            { label: t("subtotal"), value: rm(subtotal) },
            ...(discount > 0
              ? [{ label: t("coupon"), value: `−${rm(discount)}`, tone: "good" as const }]
              : []),
            { label: t("newTotal"), value: rm(total), tone: "total" },
            {
              label: t("pointsAfterPaying"),
              value: pointsFor(total, member.tier.multiplier),
              icon: Star,
            },
          ]}
        />
        <button
          type="button"
          onClick={() => {
            if (chosen) change({ couponId: chosen.id });
            onClose();
          }}
          className={cn(goButton, "w-full")}
        >
          {chosen ? tn("applyThis", couponName(chosen)) : t("goBackAction")}
        </button>
      </div>
    </CounterDialog>
  );
}

/** Which dishes make the difference between two states of an order. */
function useDifferences() {
  const { tn, pick } = useI18n();
  return (before: Totals, now: Totals) => {
    const worth = ({ lines }: Totals, dishId: string) =>
      lines
        .filter((line) => line.dishId === dishId)
        .reduce((sum, { qty, unitPrice }) => sum + qty * unitPrice, 0);
    const ids = new Set([...before.lines, ...now.lines].map(({ key }) => parseLineKey(key).dishId));
    return [...ids].flatMap((id) => {
      const [was, is] = [worth(before, id), worth(now, id)];
      if (was === is) return [];
      const name = pick(allDishes.find((dish) => dish.id === id)!.name);
      return {
        label: tn(is === 0 ? "dishRemoved" : "dishChanged", name),
        value: is < was ? `−${rm(was - is)}` : `+${rm(is - was)}`,
      };
    });
  };
}

/** The coupon that was chosen does not go with the order any more: why, what that costs, and what to do. */
export function LostCouponDialog({
  trouble,
  before,
  onAddMore,
}: {
  trouble: CouponTrouble;
  /** The coupon and what the order came to while it counted; null when that is not known any more. */
  before: { coupon: Coupon; totals: Totals } | null;
  /** They will order more, so it stays chosen. */
  onAddMore: () => void;
}) {
  const { t, tn, fill } = useI18n();
  const { order, totals, member, coupon: chosen, change } = useTill();
  const couponName = useCouponName();
  const differences = useDifferences();
  const coupon = chosen ?? before?.coupon ?? null;
  const name = coupon ? couponName(coupon) : t("thisCoupon");
  const { usable } = sortCoupons(member?.coupons ?? [], order.lines, order.mode);
  const other = usable.find((one) => one.coupon.id !== order.couponId)?.coupon;
  const why =
    trouble.why === "min"
      ? fill("lostMin", {
          coupon: name,
          min: coupon?.minSpend ?? 0,
          now: rm(totals.subtotal),
          short: rm(trouble.short),
        })
      : fill(({ mode: "lostMode", items: "lostItems", over: "lostOver" } as const)[trouble.why], {
          coupon: name,
        });
  const canWait = trouble.why === "min" || trouble.why === "items";
  return (
    <CounterDialog title={t("couponLost")} onClose={onAddMore}>
      <p
        role="alert"
        className="mt-3.5 flex gap-3 rounded-[0.8rem] bg-warn-soft p-3.5 text-[1.03rem] leading-snug font-semibold text-warn"
      >
        <TicketPercent aria-hidden="true" strokeWidth={1.75} className="size-6 shrink-0" />
        {why}
      </p>
      <Rows
        className="my-4"
        rows={[
          ...(before
            ? [
                { label: t("totalBefore"), value: rm(before.totals.total), tone: "quiet" as const },
                ...differences(before.totals, totals),
                { label: tn("dishRemoved", name), value: `+${rm(before.totals.discount)}` },
              ]
            : []),
          { label: t("newTotal"), value: rm(totals.total), tone: "total" },
        ]}
      />
      <div className="mt-auto grid gap-2.5 sm:grid-cols-2">
        {canWait && (
          <button
            type="button"
            onClick={onAddMore}
            className={cn(otherButton, !other && "sm:col-span-2")}
          >
            <Plus aria-hidden="true" className="size-5" />
            {t("addMoreItems")}
          </button>
        )}
        {other && (
          <button
            type="button"
            onClick={() => change({ couponId: other.id })}
            className={cn(otherButton, !canWait && "sm:col-span-2")}
          >
            <TicketPercent aria-hidden="true" className="size-5" />
            {tn("useInstead", couponName(other))}
          </button>
        )}
        <button
          type="button"
          onClick={() => change({ couponId: null })}
          className={cn(goButton, "sm:col-span-2")}
        >
          {t("withoutCoupon")}
        </button>
      </div>
    </CounterDialog>
  );
}
