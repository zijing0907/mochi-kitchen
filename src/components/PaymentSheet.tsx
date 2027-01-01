import { useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { CANCEL_REFUSED } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import { PAYMENT_METHODS, type PaymentMethod } from "@/lib/menu";
import type { Order } from "@/lib/order-types";
import { mytTime, rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Pays a pick-up or delivery order that is waiting for payment. Every payment here is a simulated demo
 * transaction: the customer picks how the pretend payment ends, and can try again after a failure.
 */
export function PaymentSheet({
  order,
  onClose,
  onPaid,
  onCancelled,
}: {
  /** The order being paid; null keeps the sheet closed. */
  order: Order | null;
  onClose: () => void;
  onPaid: (order: Order) => void;
  onCancelled: () => void;
}) {
  const { t } = useI18n();
  return (
    <BottomSheet open={order !== null} onClose={onClose} title={t("demoPaymentTitle")}>
      {order && <Payment order={order} onPaid={onPaid} onCancelled={onCancelled} />}
    </BottomSheet>
  );
}

function Payment({
  order,
  onPaid,
  onCancelled,
}: {
  order: Order;
  onPaid: (order: Order) => void;
  onCancelled: () => void;
}) {
  const { t, tn } = useI18n();
  const { payOrder, cancelOrder } = useStore();
  const [method, setMethod] = useState<PaymentMethod>("tng");
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const pay = async (succeed: boolean) => {
    setBusy(true);
    setFailed(false);
    try {
      const result = await payOrder(order, method, succeed);
      if (result.ok) {
        toast.success(t("paymentDone"));
        onPaid(result.order);
      } else if (result.error === "payment_failed") {
        setFailed(true);
      } else if (result.error === "expired") {
        // The time to pay ran out: the order is cancelled, and the cart is still there for a new one.
        toast.error(t("paymentExpiredToast"));
        onCancelled();
      } else {
        const message = {
          coupon_not_usable: "couponNotUsable",
          slot_not_available: "slotGone",
          branch_closed: "branchClosedNow",
          not_payable: "notPayable",
          failed: "orderFailed",
        } as const;
        toast.error(t(message[result.error]));
      }
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setBusy(false);
    }
  };

  const cancel = async () => {
    setBusy(true);
    try {
      const result = await cancelOrder(order);
      if (result.ok) {
        toast(t("orderCancelled"));
        onCancelled();
      } else toast.error(t(CANCEL_REFUSED[result.error]));
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-5">
      <p
        data-testid="demo-note"
        className="rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink"
      >
        <b>{t("demoPaymentTitle")}</b> · {t("demoPaymentNote")}
      </p>

      {order.payBy !== null && (
        <p className="mt-2 text-[11px] text-muted-foreground" data-testid="pay-by">
          {tn("payByNote", mytTime(order.payBy))}
        </p>
      )}

      <p className="mt-4 flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">
          {t("orderNo")} #{order.orderNo}
        </span>
        <span className="text-2xl font-extrabold" data-testid="payment-amount">
          {rm(order.total)}
        </span>
      </p>

      <div role="radiogroup" aria-label={t("payMethod")} className="mt-3 space-y-2">
        <p className="text-xs font-bold">{t("payMethod")}</p>
        {PAYMENT_METHODS.map((m) => (
          <button
            key={m}
            type="button"
            role="radio"
            aria-checked={method === m}
            onClick={() => setMethod(m)}
            className={cn(
              "grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border px-3 py-2.5 text-left text-sm",
              method === m ? "border-primary bg-secondary font-bold text-ink" : "border-border",
            )}
          >
            <span className="min-w-0 truncate">{t(m)}</span>
            <span className="shrink-0 rounded-full bg-card px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
              {t("demo")}
            </span>
          </button>
        ))}
      </div>

      {failed && (
        <p role="alert" data-testid="payment-failed" className="mt-3 text-xs text-destructive">
          {t("paymentFailed")}
        </p>
      )}

      <div className="mt-4 flex flex-col items-stretch gap-2">
        <button
          type="button"
          disabled={busy}
          onClick={() => void pay(true)}
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {busy ? t("paying") : tn("payDemo", rm(order.total))}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void pay(false)}
          className="rounded-full border border-border px-6 py-2.5 text-sm text-foreground/80 disabled:opacity-60"
        >
          {t("simulateFail")}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void cancel()}
          className="mt-1 text-xs text-muted-foreground underline disabled:opacity-60"
        >
          {t("cancelOrder")}
        </button>
      </div>
    </div>
  );
}
