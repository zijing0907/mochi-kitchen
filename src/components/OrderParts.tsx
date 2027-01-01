import { Bike, CupSoda, ShoppingBag, Star, UtensilsCrossed, Zap } from "lucide-react";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import bearIcon from "@/assets/avatar.webp";
import { BottomSheet } from "@/components/BottomSheet";
import { useI18n } from "@/lib/i18n";
import { allDishes, choiceNames, type Mode } from "@/lib/menu";
import { refundOf, type OrderGroup } from "@/lib/order-history";
import { CANCEL_REASONS, type CancelReason, type Order } from "@/lib/order-types";
import { rm } from "@/lib/pickup";
import type { OrderLine } from "@/lib/pricing";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const MODE_ICONS = {
  dinein: UtensilsCrossed,
  pickup: ShoppingBag,
  delivery: Bike,
  takeaway: CupSoda,
  express: Zap,
};

export function ModeIcon({ mode, className }: { mode: Mode; className?: string }) {
  const Icon = MODE_ICONS[mode];
  return <Icon aria-hidden className={cn("h-4 w-4 shrink-0", className)} />;
}

/**
 * How one ordered line reads: the names kept with the order when it has them, today's menu for
 * older orders, and a plain note when the dish has since left the menu. A line is never hidden.
 */
export function useLineText(): (line: Omit<OrderLine, "unitPrice">) => {
  name: string;
  options: string;
  /** The same options, each by itself. */
  parts: string[];
  image: string;
} {
  const { t, pick } = useI18n();
  return useCallback(
    (line) => {
      const dish = allDishes.find((d) => d.id === line.dishId);
      const parts = (line.options ?? (dish ? choiceNames(dish, line.choices) : [])).map(pick);
      return {
        name: line.name ? pick(line.name) : dish ? pick(dish.name) : t("itemArchived"),
        options: parts.join(" · "),
        parts,
        image: dish?.image ?? bearIcon,
      };
    },
    [t, pick],
  );
}

/** The lines of an order with their options, quantities and what each line cost when ordered. */
export function OrderLineList({
  lines,
  thumbs = false,
  each = false,
}: {
  lines: readonly OrderLine[];
  thumbs?: boolean;
  /** Also show the price of one serving, as a receipt does. */
  each?: boolean;
}) {
  const { tn } = useI18n();
  const lineText = useLineText();
  return (
    <ul className="space-y-2">
      {lines.map((line) => {
        const text = lineText(line);
        return (
          <li
            key={line.key}
            data-testid="order-line"
            className={cn(
              "grid items-center gap-3 text-sm",
              thumbs
                ? "grid-cols-[auto_minmax(0,1fr)_auto_auto]"
                : "grid-cols-[minmax(0,1fr)_auto_auto]",
            )}
          >
            {thumbs && (
              <img
                src={text.image}
                alt=""
                loading="lazy"
                className="h-11 w-11 rounded-md object-cover"
              />
            )}
            <span className="min-w-0">
              <span className="block truncate font-semibold">{text.name}</span>
              {text.options && (
                <span className="block truncate text-[11px] text-muted-foreground">
                  {text.options}
                </span>
              )}
              {each && line.qty > 1 && (
                <span className="block text-[11px] text-muted-foreground">
                  {tn("qtyEach", rm(line.unitPrice))}
                </span>
              )}
            </span>
            <span className="text-muted-foreground">× {line.qty}</span>
            <span className="min-w-16 text-right font-bold">{rm(line.unitPrice * line.qty)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/**
 * How an entry's money stands, kept apart from how far the order itself has got: a cancelled
 * order may be refunded or never charged, and a served dine-in round may still be unpaid.
 */
export function usePaymentLabel(): (group: OrderGroup) => string | null {
  const { t } = useI18n();
  return useCallback(
    (group) => {
      const { visit, orders } = group;
      const order = orders.at(-1);
      if (!order) return null;
      const refund = refundOf(group);
      const atCounter = visit !== null || order.mode === "takeaway";
      if (refund === "some") return t("partlyRefunded");
      if (refund === "all") return t(atCounter ? "refundedStamp" : "refundedDemo");
      if (visit) return t(visit.paid ? "paidCounter" : "unpaidCounter");
      if (order.payment === "paid") return t(atCounter ? "paidCounter" : "paidDemo");
      if (order.cancelReason === "payment_expired") return t("reason_payment_expired");
      if (order.payment === "pending" || order.payment === "void") return t("notPaid");
      return order.mode === "dinein" ? t("payAtCounter") : null;
    },
    [t],
  );
}

/** Why an order is still there after the customer wanted to cancel it. */
export const CANCEL_REFUSED = {
  too_late: "cancelTooLate",
  refunding: "cancelRefunding",
  failed: "orderFailed",
} as const;

/**
 * Asks before cancelling a pick-up or delivery order, says what happens to the money, and lets the
 * customer give a reason. The server decides whether the order can still be cancelled.
 */
export function CancelSheet({
  order,
  open,
  onClose,
}: {
  order: Order;
  open: boolean;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { cancelOrder } = useStore();
  const [reason, setReason] = useState<CancelReason | null>(null);
  const [busy, setBusy] = useState(false);

  const cancel = async () => {
    // One request at a time: a second tap while the first is on its way does nothing.
    if (busy) return;
    setBusy(true);
    try {
      const result = await cancelOrder(order, reason);
      if (result.ok) toast(t("orderCancelled"));
      else toast.error(t(CANCEL_REFUSED[result.error]));
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setBusy(false);
      onClose();
    }
  };

  return (
    <BottomSheet open={open} onClose={onClose} title={t("cancelOrderTitle")}>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-6 text-sm leading-6">
        <p data-testid="cancel-body">
          {order.payment === "paid"
            ? tn(order.mode === "delivery" ? "cancelDeliveryPaidBody" : "cancelPaidBody", rm(order.total))
            : t("cancelUnpaidBody")}
        </p>
        <div role="radiogroup" aria-label={t("cancelReasonAsk")} className="mt-3">
          <p className="text-xs font-bold">{t("cancelReasonAsk")}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {CANCEL_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={reason === r}
                onClick={() => setReason(reason === r ? null : r)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs",
                  reason === r ? "border-primary bg-secondary font-bold text-ink" : "border-border",
                )}
              >
                {t(`reason_${r}`)}
              </button>
            ))}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
          >
            {t("keepOrder")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void cancel()}
            className="rounded-full border border-border px-4 py-2.5 text-sm text-foreground/80 disabled:opacity-60"
          >
            {t("cancelOrder")}
          </button>
        </div>
      </div>
    </BottomSheet>
  );
}

function Stars({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  /** Absent for a rating that is only shown. */
  onChange?: (value: number) => void;
}) {
  const { tn } = useI18n();
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 text-sm">
      <span className="min-w-0 truncate">{label}</span>
      {onChange ? (
        <span role="radiogroup" aria-label={label} className="flex gap-1">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={value === n}
              aria-label={tn("rateStars", n)}
              onClick={() => onChange(n)}
              className="text-primary"
            >
              <Star className="h-6 w-6" fill={n <= value ? "currentColor" : "none"} />
            </button>
          ))}
        </span>
      ) : (
        <span role="img" aria-label={tn("rateStars", value)} className="flex gap-1 text-primary">
          {[1, 2, 3, 4, 5].map((n) => (
            <Star key={n} className="h-5 w-5" fill={n <= value ? "currentColor" : "none"} />
          ))}
        </span>
      )}
    </div>
  );
}

/**
 * A private rating given once: two star rows (food, and the experience of that kind of order) and
 * an optional note. Shows the saved rating afterwards; the server refuses a second one.
 */
export function ReviewCard({
  labels,
  saved,
  onSend,
  className,
}: {
  labels: [string, string];
  saved: { first: number; second: number; comment: string | null } | null;
  onSend: (first: number, second: number, comment: string) => Promise<"ok" | "already" | "failed">;
  className?: string;
}) {
  const { t } = useI18n();
  const [first, setFirst] = useState(0);
  const [second, setSecond] = useState(0);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  if (saved) {
    return (
      <section className={className} data-testid="review-done">
        <h2 className="text-xs font-bold">{t("yourRating")}</h2>
        <div className="mt-2 space-y-2">
          <Stars label={labels[0]} value={saved.first} />
          <Stars label={labels[1]} value={saved.second} />
        </div>
        {saved.comment && <p className="mt-2 text-xs text-muted-foreground">{saved.comment}</p>}
        <p className="mt-3 text-[11px] text-muted-foreground">{t("reviewPrivate")}</p>
      </section>
    );
  }

  const send = async () => {
    setTried(true);
    if (first === 0 || second === 0 || busy) return;
    setBusy(true);
    try {
      const result = await onSend(first, second, comment.trim());
      if (result === "failed") toast.error(t("rateFailed"));
      else toast.success(t("rateThanks"));
    } catch {
      toast.error(t("rateFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={className} data-testid="review-form">
      <h2 className="font-hand text-2xl tracking-wider text-sky">{t("rateTitle")}</h2>
      <div className="mt-2 space-y-2">
        <Stars label={labels[0]} value={first} onChange={setFirst} />
        <Stars label={labels[1]} value={second} onChange={setSecond} />
      </div>
      <label className="mt-3 block text-xs">
        {t("rateComment")}
        <textarea
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          maxLength={500}
          rows={2}
          className="mt-1 w-full min-w-0 resize-none rounded-2xl border border-input bg-card px-4 py-2 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        />
      </label>
      {tried && (first === 0 || second === 0) && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {t("rateNeedStars")}
        </p>
      )}
      <button
        type="button"
        disabled={busy}
        onClick={() => void send()}
        className="mt-3 rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground disabled:opacity-60"
      >
        {t("rateSubmit")}
      </button>
      <p className="mt-3 text-[11px] text-muted-foreground">{t("reviewPrivate")}</p>
    </section>
  );
}

/** Rates a collected or delivered order: food, then the pick-up or delivery itself. */
export function OrderReview({ order, className }: { order: Order; className?: string }) {
  const { t } = useI18n();
  const { reviewDelivery } = useStore();
  return (
    <ReviewCard
      {...(className ? { className } : {})}
      labels={[t("rateOrder"), t(order.mode === "pickup" ? "ratePickup" : "rateDelivery")]}
      saved={
        order.review
          ? {
              first: order.review.order,
              second: order.review.delivery,
              comment: order.review.comment,
            }
          : null
      }
      onSend={async (first, second, comment) => {
        const result = await reviewDelivery(order.id, { order: first, delivery: second, comment });
        return result.ok ? "ok" : result.error === "already" ? "already" : "failed";
      }}
    />
  );
}
