import { createFileRoute, Link } from "@tanstack/react-router";
import { MapPin, Navigation, Phone } from "lucide-react";
import { lazy, useState } from "react";
import { toast } from "sonner";

import bearIcon from "@/assets/avatar.webp";
import kitchenArt from "@/assets/kitchen.webp";
import { DeliveryTrouble } from "@/components/DeliveryTrouble";
import { GetHelpLink } from "@/components/GetHelpLink";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { MapArea } from "@/components/MapArea";
import { CancelSheet, OrderLineList, OrderReview } from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { PaymentSheet } from "@/components/PaymentSheet";
import { PickupQr } from "@/components/PickupQr";
import { ReorderSheet } from "@/components/ReorderSheet";
import { useNow } from "@/hooks/use-now";
import { useAuth } from "@/lib/auth";
import {
  DELIVERY_STEPS,
  formatAddress,
  riderProgress,
  type DeliveryStep,
  type DemoTrouble,
} from "@/lib/delivery";
import { useI18n, type Key } from "@/lib/i18n";
import { receiptKind } from "@/lib/order-history";
import { useArrivalLabel, useStatusLabel } from "@/lib/order-label";
import {
  calledNo,
  cancellable,
  inProgress,
  isStuck,
  type Order,
  type OrderDelivery,
} from "@/lib/order-types";
import { directionsUrl, mytTime, rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// The map library only works in the browser, so it is loaded there and nowhere else.
const TrackMap = lazy(() => import("@/components/TrackMap"));

export const Route = createFileRoute("/delivery/$orderId")({
  head: () => ({
    meta: [
      { title: "Delivery order — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Your delivery order from Mochi's Little Kitchen: arrival time, live status and a simulated rider on the map.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Delivery order — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Your delivery order from Mochi's Little Kitchen: arrival time, live status and a simulated rider on the map.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DeliveryOrderPage,
});

const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";
const card = "mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs";
const demoButton =
  "rounded-full border border-primary px-4 py-1.5 text-xs font-bold text-primary disabled:opacity-60";
const RIDER_STEPS: readonly string[] = ["rider_assigned", "picked_up", "on_the_way", "arrived"];
/** What the demo's own controls can let go wrong, and while an order is at which step. */
const DEMO: readonly { what: DemoTrouble; at: readonly string[]; label: Key }[] = [
  { what: "late", at: ["confirmed", "preparing", "ready"], label: "demoLate" },
  { what: "unreached", at: ["on_the_way", "arrived"], label: "demoUnreached" },
];

/**
 * Confirmation and tracking for one delivery order. The order comes from the customer's own
 * orders, which update live, so another customer's order id shows nothing here.
 */
function DeliveryOrderPage() {
  const { orderId } = Route.useParams();
  const { t } = useI18n();
  const { orders, loads } = useStore();
  const order = orders.find((o) => o.id === orderId && o.mode === "delivery");

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("deliveryOrder")} />
      {order?.delivery ? (
        <>
          <StaleNote load={loads.orders} className="mx-4 mb-3" />
          <Details order={order} delivery={order.delivery} />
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

function Details({ order, delivery }: { order: Order; delivery: OrderDelivery }) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const { branches, advanceDelivery, clockOffset } = useStore();
  const statusLabel = useStatusLabel();
  const arrivalLabel = useArrivalLabel();
  // The rider moves by the server's clock: this device's time plus how far it is off.
  const tick = useNow(1000);
  const serverNow = tick === null ? null : tick + clockOffset;
  const [paying, setPaying] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [again, setAgain] = useState(false);
  const [advancing, setAdvancing] = useState(false);

  const branch = branches.find((b) => b.id === order.branchId);
  const awaiting = order.status === "awaiting_payment";
  const cancelled = order.status === "cancelled";
  const failed = order.status === "delivery_failed";
  const delivered = order.status === "done";
  const closed = cancelled || failed || delivered;
  const receipt = receiptKind({ key: order.id, at: order.placedAt, visit: null, orders: [order] });
  const branchName = order.branchWas?.name ?? branch?.name ?? null;
  // A rider is found while the kitchen is still busy, but is only waited for once it has finished.
  const step: string =
    order.status === "ready" && delivery.rider
      ? ("rider_assigned" satisfies DeliveryStep)
      : order.status;
  const reached = DELIVERY_STEPS.findIndex((s) => s === step);
  const withRider = RIDER_STEPS.includes(order.status);
  const way =
    serverNow === null
      ? 0
      : riderProgress(order.status, delivery.stageAt, delivery.travelMinutes, serverNow);
  // Whoever tries again was close to the door already.
  const progress = delivery.trouble?.state === "retry" ? 0.8 + way * 0.2 : way;
  /** It did not reach its customer, and nobody brings it there any more unless somebody decides so. */
  const stuck = isStuck(delivery.trouble) ? delivery.trouble.state : null;
  const backAt = (stuck !== null && delivery.trouble?.backAt) || null;
  const atDoor =
    stuck === null || (backAt === null && (stuck === "unreached" || stuck === "deciding"));
  const collects = stuck === "hold" || stuck === "hold_over";
  const collected = delivered && delivery.trouble?.state === "hold";
  const tracked = !awaiting && !cancelled && !failed && atDoor && !collected;
  // Once nobody opened the door it is only the way back that goes on by itself.
  const moves =
    delivery.simulated &&
    !awaiting &&
    inProgress(order.status) &&
    (stuck === null || (backAt !== null && serverNow !== null && serverNow < backAt));

  const advance = async (demo?: DemoTrouble) => {
    setAdvancing(true);
    const moved = await advanceDelivery(order.id, demo);
    setAdvancing(false);
    if (!moved) toast.error(t("demoAdvanceFailed"));
  };

  return (
    <>
      {/* Status and arrival */}
      <section className="mx-4 rounded-xl bg-blush-soft px-4 py-4 text-center text-ink">
        <p
          className="font-hand text-4xl leading-tight tracking-wider"
          data-testid="delivery-status"
        >
          {statusLabel(order)}
        </p>
        {!cancelled && !failed && stuck === null && (
          <p className="mt-1 text-sm font-bold" data-testid="delivery-eta">
            {delivered
              ? tn(collected ? "collectedAt" : "deliveredAt", mytTime(delivery.stageAt))
              : `${t("estimatedArrival")} ${arrivalLabel(delivery)}`}
          </p>
        )}
        <p className="mt-2 text-[11px]">
          {t("orderId")} #{order.orderNo}
        </p>
        {delivery.simulated && (
          <p
            data-testid="simulated-badge"
            className="mt-2 inline-block rounded-full bg-card px-3 py-0.5 text-[11px] font-bold"
          >
            {t("simulatedTracking")}
          </p>
        )}
      </section>

      {awaiting && (
        <section className={`${card} text-sm`}>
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
        <p data-testid="cancelled-note" className={`${card} text-sm`}>
          {t(
            order.cancelReason === "payment_expired"
              ? "paymentExpiredNote"
              : order.payment === "refunded"
                ? "cancelledRefundNote"
                : "cancelledNote",
          )}
        </p>
      )}
      <DeliveryTrouble order={order} className={`${card} text-sm`} />
      {stuck === "hold" && <PickupQr orderId={order.id} number={calledNo(order)} />}
      {collects && branch && (
        <p className="mt-3 text-center">
          <a
            href={directionsUrl(branch)}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 rounded-full bg-secondary px-4 py-1.5 text-xs font-bold text-ink"
          >
            <Navigation className="h-3.5 w-3.5" />
            {t("directions")}
          </a>
        </p>
      )}
      {delivered && !collected && (
        <p data-testid="delivered-note" className={`${card} text-sm font-bold text-ink`}>
          {t("deliveredNote")}
        </p>
      )}

      {/* Map with the simulated rider */}
      {!awaiting && !cancelled && atDoor && !collected && branch && (
        <section className={card}>
          <MapArea failed={t("trackMapFailed")}>
            <TrackMap
              from={branch}
              to={delivery}
              progress={progress}
              showRider={withRider}
              labels={{
                branch: pick(branch.name),
                door: t("deliverTo"),
                rider: t("demoRider"),
              }}
            />
          </MapArea>
          <p className="mt-2 text-[11px] text-muted-foreground">{t("simulatedRoute")}</p>
          {delivery.simulated && (
            <p className="mt-1 text-[11px] leading-4 text-muted-foreground">{t("simulatedNote")}</p>
          )}
        </section>
      )}

      {/* Progress */}
      {(tracked || moves) && (
        <section className={card}>
          {tracked && (
            <ol className="space-y-2 text-sm" data-testid="tracker">
              {DELIVERY_STEPS.map((step, index) => {
                const done = index <= reached;
                return (
                  <li
                    key={step}
                    aria-current={index === reached ? "step" : undefined}
                    className={cn(
                      "grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3",
                      index === reached
                        ? "font-bold text-ink"
                        : done
                          ? "text-foreground/80"
                          : "text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "h-3 w-3 rounded-full",
                        done ? "bg-primary" : "bg-muted",
                        index === reached && "ring-4 ring-secondary",
                      )}
                    />
                    <span className="truncate">
                      {statusLabel({ mode: "delivery", status: step })}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
          {moves && (
            <div className={cn(tracked && "mt-4 border-t border-border pt-3")}>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={advancing}
                  onClick={() => void advance()}
                  data-testid="demo-advance"
                  className={demoButton}
                >
                  {t("demoAdvance")}
                </button>
                {DEMO.filter(
                  ({ at }) => stuck === null && delivery.rider && at.includes(order.status),
                ).map(({ what, label }) => (
                  <button
                    key={what}
                    type="button"
                    disabled={advancing}
                    onClick={() => void advance(what)}
                    data-testid={`demo-${what}`}
                    className={demoButton}
                  >
                    {t(label)}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-[11px] leading-4 text-muted-foreground">
                {t("demoAdvanceHint")}
              </p>
            </div>
          )}
        </section>
      )}

      {/* Rider */}
      {tracked && !delivered && (
        <section className={card} data-testid="rider-card">
          <h2 className="text-xs font-bold">{t("riderTitle")}</h2>
          {delivery.rider ? (
            <div className="mt-2 grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3">
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-blush-soft">
                <img src={bearIcon} alt="" className="h-8 w-8 object-contain" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2 text-sm font-bold">
                  <span className="truncate" data-testid="rider-name">
                    {delivery.rider.name}
                  </span>
                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                    {t("demoRider")}
                  </span>
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  {delivery.rider.plate}
                </span>
              </span>
              <button
                type="button"
                onClick={() => toast(t("callRiderDemo"))}
                className="flex shrink-0 items-center gap-1 rounded-full bg-secondary px-3 py-1.5 text-xs font-bold text-ink"
              >
                <Phone className="h-3.5 w-3.5" />
                {t("callRider")}
              </button>
            </div>
          ) : (
            <p className="mt-2 text-xs text-muted-foreground">{t("riderPending")}</p>
          )}
        </section>
      )}

      {/* Where to */}
      <section className={card}>
        <p className="text-[11px] text-muted-foreground">
          {t("deliverTo")} · {t(delivery.address.label)}
        </p>
        <p className="mt-1 flex items-start gap-1 text-sm leading-5 font-bold">
          <MapPin className="mt-1 h-3.5 w-3.5 shrink-0" />
          <span className="min-w-0" data-testid="delivery-address">
            {formatAddress(delivery.address)}
          </span>
        </p>
        <dl className="mt-3 space-y-1 border-t border-border pt-3 text-xs">
          {order.customerName && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted-foreground">{t("recipient")}</dt>
              <dd className="min-w-0 truncate">
                {order.customerName} · {order.customerPhone}
              </dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("deliveryPref")}</dt>
            <dd className="font-bold">{t(delivery.pref)}</dd>
          </div>
          {order.remarks && (
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">{t("remarks")}</dt>
              <dd className="min-w-0 text-right">{order.remarks}</dd>
            </div>
          )}
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("deliveredFromBranch")}</dt>
            <dd className="min-w-0 truncate font-bold" data-testid="delivery-branch">
              {branchName ? pick(branchName) : "—"} · {tn("kmAway", delivery.km.toFixed(1))}
            </dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted-foreground">{t("payment")}</dt>
            <dd className="font-bold" data-testid="delivery-payment">
              {order.payment === "paid"
                ? `${t(order.refundedSen > 0 ? "partlyRefunded" : "paidDemo")}${order.paymentMethod ? ` · ${t(order.paymentMethod)}` : ""}`
                : order.payment === "refunded"
                  ? t("refundedDemo")
                  : t("notPaid")}
            </dd>
          </div>
        </dl>
      </section>

      {/* Summary */}
      <section className={card}>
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
          <div className="flex justify-between">
            <dt>{t("deliveryFee")}</dt>
            <dd data-testid="delivery-fee">
              {order.deliveryFee > 0 ? rm(order.deliveryFee) : t("freeDelivery")}
            </dd>
          </div>
          <div className="flex justify-between text-sm font-extrabold text-foreground">
            <dt>{t("total")}</dt>
            <dd data-testid="delivery-total">{rm(order.total)}</dd>
          </div>
        </dl>
        {user && order.pointsEarned > 0 && !cancelled && !awaiting && !failed && (
          <p className="mt-3 text-xs text-primary" data-testid="delivery-points">
            {tn(order.pointsPending ? "pointsPendingDelivery" : "pointsEarned", order.pointsEarned)}
          </p>
        )}
      </section>

      {delivered && <OrderReview order={order} className={card} />}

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
        {!closed && stuck === null && !cancellable(order) && (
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
        from="delivery"
        onClose={() => setAgain(false)}
      />
    </>
  );
}
