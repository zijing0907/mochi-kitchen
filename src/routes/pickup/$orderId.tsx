import { createFileRoute, Link } from "@tanstack/react-router";
import { MapPin, Navigation } from "lucide-react";
import { useEffect, useState } from "react";

import kitchenArt from "@/assets/kitchen.webp";
import { GetHelpLink } from "@/components/GetHelpLink";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { CancelSheet, OrderLineList, OrderReview } from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { PaymentSheet } from "@/components/PaymentSheet";
import { ReorderSheet } from "@/components/ReorderSheet";
import { useNow } from "@/hooks/use-now";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { receiptKind } from "@/lib/order-history";
import { useCollectLabel, useStatusLabel } from "@/lib/order-label";
import { cancellable, type Order, type Status } from "@/lib/order-types";
import { directionsUrl, mytTime, rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/pickup/$orderId")({
  head: () => ({
    meta: [
      { title: "Pickup order — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Your pick-up order at Mochi's Little Kitchen: pickup number, branch, collection time and live status.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Pickup order — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Your pick-up order at Mochi's Little Kitchen: pickup number, branch, collection time and live status.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: PickupOrderPage,
});

const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";

/** The steps a paid pick-up order goes through; a scheduled one waits in "scheduled" first. */
function stepsFor(order: Order): Status[] {
  return [order.when === "scheduled" ? "scheduled" : "confirmed", "preparing", "ready", "done"];
}

/**
 * Confirmation and live tracking for one pick-up order. The order comes from the customer's own
 * orders, which update live, so another customer's order id shows nothing here.
 */
function PickupOrderPage() {
  const { orderId } = Route.useParams();
  const { t } = useI18n();
  const { orders, loads } = useStore();
  const order = orders.find((o) => o.id === orderId && o.mode === "pickup");

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("pickupOrder")} />
      {order ? (
        <>
          <StaleNote load={loads.orders} className="mx-4 mb-3" />
          <Details order={order} />
        </>
      ) : loads.orders.state !== "ready" ? (
        <LoadNote load={loads.orders} failed={t("detailUnavailable")} />
      ) : (
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <img src={kitchenArt} alt="" className="w-full" />
          <p className="mt-8 font-hand text-2xl tracking-widest text-sky">{t("orderNotFound")}</p>
          <Link to="/orders" className={`mt-6 ${primary}`}>
            {t("backToOrders")}
          </Link>
        </div>
      )}
    </div>
  );
}

function Details({ order }: { order: Order }) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const { branches } = useStore();
  const statusLabel = useStatusLabel();
  const collectLabel = useCollectLabel();
  const now = useNow();
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [again, setAgain] = useState(false);

  const awaiting = order.status === "awaiting_payment";
  const cancelled = order.status === "cancelled";
  const branch = branches.find((b) => b.id === order.branchId);
  const branchName = order.branchWas?.name ?? branch?.name ?? null;
  const branchAddress = order.branchWas?.address ?? branch?.address ?? null;
  const closed = cancelled || order.status === "done";
  const receipt = receiptKind({ key: order.id, at: order.placedAt, visit: null, orders: [order] });
  const steps = stepsFor(order);
  const reached = steps.indexOf(order.status);

  return (
    <>
      {/* Pickup number */}
      <section className="mx-4 rounded-xl bg-blush-soft px-4 py-4 text-center text-ink">
        <p className="text-xs">{t("pickupNumber")}</p>
        <p className="font-hand text-6xl leading-none tracking-widest" data-testid="pickup-no">
          {order.pickupNo ?? "—"}
        </p>
        <p className="mt-2 inline-block rounded-full bg-card px-3 py-0.5 text-xs font-bold">
          <span data-testid="pickup-status">{statusLabel(order)}</span>
        </p>
        <p className="mt-2 text-[11px]">
          {t("orderId")} #{order.orderNo}
        </p>
      </section>

      {awaiting && (
        <section className="mx-4 mt-3 rounded-xl bg-card p-4 text-sm shadow-xs">
          <p>{t("awaitingNote")}</p>
          {order.payBy !== null && (
            <p className="mt-1 text-xs text-primary" data-testid="pay-by">
              {tn("payByNote", mytTime(order.payBy))}
            </p>
          )}
          <button type="button" onClick={() => setPaying(true)} className={`mt-3 ${primary}`}>
            {tn("payNow", rm(order.total))}
          </button>
        </section>
      )}
      {cancelled && (
        <p
          data-testid="cancelled-note"
          className="mx-4 mt-3 rounded-xl bg-card px-4 py-3 text-sm shadow-xs"
        >
          {t(
            order.cancelReason === "payment_expired"
              ? "paymentExpiredNote"
              : order.payment === "refunded"
                ? "cancelledRefundNote"
                : "cancelledNote",
          )}
        </p>
      )}

      {/* Live status */}
      {!awaiting && !cancelled && (
        <section className="mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs">
          <ol className="grid grid-cols-4 gap-1 text-center text-[11px]" data-testid="tracker">
            {steps.map((step, index) => {
              const done = index <= reached;
              return (
                <li
                  key={step}
                  aria-current={index === reached ? "step" : undefined}
                  className={cn(done ? "font-bold text-ink" : "text-muted-foreground")}
                >
                  <span
                    className={cn(
                      "mx-auto mb-1 block h-2 rounded-full",
                      done ? "bg-primary" : "bg-muted",
                    )}
                  />
                  {statusLabel({ mode: "pickup", status: step })}
                </li>
              );
            })}
          </ol>
          {order.status === "scheduled" && (
            <p className="mt-3 text-xs text-muted-foreground">{t("scheduledNote")}</p>
          )}
          {order.status === "ready" && order.readyAt !== null && (
            <p className="mt-3 text-xs text-primary" data-testid="ready-since">
              {tn("readySince", mytTime(order.readyAt))}
            </p>
          )}
        </section>
      )}

      {/* Where and when */}
      <section className="mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">{t("pickupStore")}</p>
            <p className="truncate text-sm font-bold" data-testid="pickup-branch">
              {branchName ? pick(branchName) : "—"}
            </p>
            {branchAddress && (
              <p className="mt-1 flex items-start gap-1 text-xs leading-4 text-muted-foreground">
                <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="min-w-0">{pick(branchAddress)}</span>
              </p>
            )}
          </div>
          {branch && (
            <a
              href={directionsUrl(branch)}
              target="_blank"
              rel="noopener noreferrer"
              className="flex shrink-0 items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-xs font-bold text-ink"
            >
              <Navigation className="h-3.5 w-3.5" />
              {t("directions")}
            </a>
          )}
        </div>
        <dl className="mt-3 space-y-1 border-t border-border pt-3 text-xs">
          {order.collectAt !== null && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("pickupTime")}</dt>
              <dd className="font-bold" data-testid="pickup-collect">
                {collectLabel(order.collectAt, now ?? order.placedAt)}
                {order.when === "asap" && ` (${t("whenAsap")})`}
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("payment")}</dt>
            <dd className="font-bold" data-testid="pickup-payment">
              {order.payment === "paid"
                ? `${t("paidDemo")}${order.paymentMethod ? ` · ${t(order.paymentMethod)}` : ""}`
                : order.payment === "refunded"
                  ? t("refundedDemo")
                  : t("notPaid")}
            </dd>
          </div>
          {order.customerName && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("customer")}</dt>
              <dd className="min-w-0 truncate">
                {order.customerName} · {order.customerPhone}
              </dd>
            </div>
          )}
          {order.remarks && (
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{t("remarks")}</dt>
              <dd className="min-w-0 text-right">{order.remarks}</dd>
            </div>
          )}
        </dl>
      </section>

      {/* Summary */}
      <section className="mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs">
        <h2 className="text-xs font-bold">{t("orderSummary")}</h2>
        <div className="mt-2">
          <OrderLineList lines={order.lines} />
        </div>
        <dl className="mt-3 space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <dt>{t("subtotal")}</dt>
            <dd>{rm(order.subtotal)}</dd>
          </div>
          {order.discount > 0 && (
            <div className="flex justify-between text-primary">
              <dt>{t("discount")}</dt>
              <dd>−{rm(order.discount)}</dd>
            </div>
          )}
          <div className="flex justify-between text-sm font-extrabold text-foreground">
            <dt>{t("total")}</dt>
            <dd data-testid="pickup-total">{rm(order.total)}</dd>
          </div>
        </dl>
        {user && order.pointsEarned > 0 && !cancelled && !awaiting && (
          <p className="mt-3 text-xs text-primary" data-testid="pickup-points">
            {tn(order.pointsPending ? "pointsPendingPickup" : "pointsEarned", order.pointsEarned)}
          </p>
        )}
      </section>

      {/* Collection code, for staff to scan later */}
      {order.pickupNo && !cancelled && order.status !== "done" && <PickupQr order={order} />}

      {order.status === "done" && <OrderReview order={order} className="mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs" />}

      <div className="mt-6 flex flex-col items-center gap-4">
        {closed && (
          <button type="button" onClick={() => setAgain(true)} className={primary}>
            {t("orderAgain")}
          </button>
        )}
        {receipt && (
          <Link
            to="/receipt/$orderId"
            params={{ orderId: order.id }}
            className="text-xs font-bold text-primary underline"
            data-testid="view-receipt"
          >
            {t("viewReceipt")}
          </Link>
        )}
        <Link
          to="/order/$orderId"
          params={{ orderId: order.id }}
          className="text-xs text-primary underline"
        >
          {t("orderDetails")}
        </Link>
        <GetHelpLink orderId={order.id} />
        <Link to="/orders" className="text-xs text-primary underline">
          {t("backToOrders")}
        </Link>
        {!closed && !cancellable(order) && (
          <p className="px-8 text-center text-xs text-muted-foreground" data-testid="cancel-closed">
            {t("cancelNotAvailable")}
          </p>
        )}
        {cancellable(order) && (
          <button
            type="button"
            onClick={() => setCancelling(true)}
            className="text-xs text-muted-foreground underline"
          >
            {t("cancelOrder")}
          </button>
        )}
      </div>

      <PaymentSheet
        order={paying && awaiting ? order : null}
        onClose={() => setPaying(false)}
        onPaid={() => setPaying(false)}
        onCancelled={() => setPaying(false)}
      />
      <CancelSheet order={order} open={cancelling} onClose={() => setCancelling(false)} />
      <ReorderSheet
        lines={again ? order.lines : null}
        from="pickup"
        onClose={() => setAgain(false)}
      />
    </>
  );
}

/** A QR code naming this order, so staff can check it at the counter once they have a scanner. */
function PickupQr({ order }: { order: Order }) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("qrcode")
      .then((m) =>
        ("default" in m ? (m.default as typeof m) : m).toDataURL(`MOCHI-PICKUP:${order.id}`, {
          margin: 1,
          width: 240,
        }),
      )
      .then((image) => {
        if (!cancelled) setSrc(image);
      });
    return () => {
      cancelled = true;
    };
  }, [order.id]);

  return (
    <section className="mx-4 mt-3 flex flex-col items-center rounded-xl bg-card p-4 text-center shadow-xs">
      <h2 className="text-xs font-bold">{t("pickupQr")}</h2>
      <div className="mt-2 h-32 w-32">
        {src && (
          <img
            src={src}
            alt={`${t("pickupQr")} ${order.pickupNo ?? ""}`}
            data-testid="pickup-qr"
            className="h-32 w-32 rounded-md border border-border"
          />
        )}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{t("pickupQrHint")}</p>
    </section>
  );
}
