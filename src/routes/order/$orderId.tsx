import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { ChevronLeft, MapPin } from "lucide-react";
import { useState } from "react";

import kitchenArt from "@/assets/kitchen.webp";
import { DeliveryTrouble } from "@/components/DeliveryTrouble";
import { GetHelpLink } from "@/components/GetHelpLink";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import {
  CancelSheet,
  ModeIcon,
  OrderLineList,
  OrderReview,
  ReviewCard,
  usePaymentLabel,
} from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { ReorderSheet } from "@/components/ReorderSheet";
import { useAuth } from "@/lib/auth";
import { formatAddress } from "@/lib/delivery";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { PAID_WITH } from "@/lib/menu";
import {
  groupTotals,
  mergeLines,
  receiptKind,
  type OrderDetail,
} from "@/lib/order-history";
import { useStatusLabel } from "@/lib/order-label";
import { cancellable, inProgress, isStuck, soldNo, type Order } from "@/lib/order-types";
import { MYT, rm, rmSen } from "@/lib/pickup";
import { DETAIL_KEY, useStore } from "@/lib/store";

export const Route = createFileRoute("/order/$orderId")({
  head: () => ({
    meta: [
      { title: "Order details — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "The details of one of your orders at Mochi's Little Kitchen: items, prices, payment, points and receipt.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Order details — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "The details of one of your orders at Mochi's Little Kitchen: items, prices, payment, points and receipt.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: OrderDetailPage,
});

const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";
const card = "mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs";

/**
 * Everything about one order, or one personal dining visit with all its rounds. The server only
 * hands it to the customer it belongs to, so someone else's order id shows "not found" here.
 */
function OrderDetailPage() {
  const { orderId } = Route.useParams();
  const { t } = useI18n();
  const router = useRouter();
  const { historyOwner, loadOrderDetail } = useStore();
  const detail = useQuery({
    queryKey: [...DETAIL_KEY, historyOwner, orderId],
    queryFn: () => loadOrderDetail(orderId),
    enabled: historyOwner !== null,
  });
  const load = useLoad(detail);

  // Going back keeps the Orders tab, filters and search that were open.
  const back = () => {
    if (window.history.length > 1) router.history.back();
    else void router.navigate({ to: "/orders" });
  };

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("orderDetails")} />
      <button
        type="button"
        onClick={back}
        className="mx-4 mt-2 flex items-center gap-1 text-xs text-primary"
      >
        <ChevronLeft className="h-4 w-4" />
        {t("backToOrders")}
      </button>
      {load.state !== "ready" ? (
        <LoadNote load={load} failed={t("detailUnavailable")} />
      ) : detail.data ? (
        <>
          <StaleNote load={load} className="mx-4 mt-3" />
          <Details detail={detail.data} />
        </>
      ) : (
        <div className="flex flex-col items-center px-8 pt-10 text-center">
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

function Details({ detail }: { detail: OrderDetail }) {
  const { t, tn, pick, lang } = useI18n();
  const { user } = useAuth();
  const { branches, dining, bill, reviewVisit } = useStore();
  const statusLabel = useStatusLabel();
  const paymentLabel = usePaymentLabel();
  const [cancelling, setCancelling] = useState(false);
  const [again, setAgain] = useState(false);

  const { group, payments, points, coupons } = detail;
  const { visit, orders } = group;
  const order = orders[orders.length - 1];
  if (!order) return null;
  const totals = groupTotals(group);
  const working = orders.find((o) => inProgress(o.status)) ?? order;
  const online = order.mode === "pickup" || order.mode === "delivery";
  const comesFor = order.pickupNo ?? soldNo(order);
  const awaiting = order.status === "awaiting_payment";
  const cancelled = order.status === "cancelled";
  const closed = orders.every((o) => !inProgress(o.status) && o.status !== "awaiting_payment");
  const branch = branches.find((b) => b.id === order.branchId);
  const branchName = order.branchWas?.name ?? branch?.name ?? null;
  const branchAddress = order.branchWas?.address ?? branch?.address ?? null;
  const receipt = receiptKind(group);
  const refunds = payments.filter((p) => p.outcome === "refunded");
  const payment = paymentLabel(group);
  const atThisTable = visit !== null && dining !== null && bill?.id === visit.id;

  const when = (at: number) =>
    new Date(at).toLocaleString(lang === "zh" ? "zh-CN" : "en-GB", {
      timeZone: MYT,
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  const row = (label: string, value: string, testId?: string) => (
    <div className="flex justify-between gap-3">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-right font-bold" data-testid={testId}>
        {value}
      </dd>
    </div>
  );

  // Points as they were actually awarded for this order, not as today's rules would work them out.
  const earned = points.filter((p) => p.type === "earn").reduce((sum, p) => sum + p.points, 0);
  const reversed = points.filter((p) => p.type === "clawback").reduce((s, p) => s - p.points, 0);
  const pending = orders
    .filter((o) => o.pointsPending && o.status !== "cancelled")
    .reduce((sum, o) => sum + o.pointsEarned, 0);
  const lostPending = orders.some(
    (o) => (o.status === "cancelled" || o.status === "delivery_failed") && o.pointsEarned > 0,
  );

  return (
    <>
      {/* What it is and where it stands */}
      <section className="mx-4 mt-2 rounded-xl bg-blush-soft px-4 py-4 text-ink">
        <p className="flex items-center gap-2 font-hand text-2xl tracking-wide">
          <ModeIcon mode={order.mode} className="h-5 w-5" />
          <span className="min-w-0 truncate" data-testid="detail-place">
            {t(order.mode)}
            {order.tableNo
              ? ` · ${tn("table", order.tableNo)}`
              : branchName
                ? ` · ${pick(branchName)}`
                : ""}
          </span>
        </p>
        <p className="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <span
            className="rounded-full bg-card px-3 py-0.5 font-bold"
            data-testid="detail-status"
          >
            {statusLabel(working)}
          </span>
          {payment && (
            <span
              className="rounded-full border border-ink/20 px-3 py-0.5"
              data-testid="detail-payment"
            >
              {payment}
            </span>
          )}
        </p>
        <p className="mt-2 text-[11px]">
          {orders.length > 1
            ? `${t("diningVisit")} · ${tn("roundsCount", orders.length)}`
            : `${t("orderId")} #${order.orderNo}`}
        </p>
      </section>

      {visit && !visit.paid && (
        <p className={`${card} text-sm`} data-testid="visit-unpaid-note">
          {t("visitLeftNote")}
        </p>
      )}
      {cancelled && (
        <p className={`${card} text-sm`} data-testid="cancelled-note">
          {t(
            order.cancelReason === "payment_expired"
              ? "paymentExpiredNote"
              : order.payment !== "refunded"
                ? "cancelledNote"
                : online
                  ? "cancelledRefundNote"
                  : "cancelledPaidBack",
          )}
        </p>
      )}
      <DeliveryTrouble order={order} className={`${card} text-sm`} />

      {/* Live orders keep their own tracking screen; this page only points to it. */}
      {online && !closed && (
        <div className="mx-4 mt-3">
          <Link
            to={order.mode === "pickup" ? "/pickup/$orderId" : "/delivery/$orderId"}
            params={{ orderId: order.id }}
            className={`block text-center ${primary}`}
          >
            {awaiting ? tn("payNow", rm(order.total)) : t("trackOrder")}
          </Link>
        </div>
      )}
      {atThisTable && (
        <div className="mx-4 mt-3">
          <Link to="/bill" className={`block text-center ${primary}`}>
            {t("viewBill")}
          </Link>
        </div>
      )}

      {/* When and where */}
      <section className={card}>
        <dl className="space-y-1 text-xs">
          {row(t("orderType"), t(order.mode))}
          {row(t("placedAtLabel"), when(orders[0]?.placedAt ?? order.placedAt), "detail-placed")}
          {order.paidAt !== null && row(t("paidAtLabel"), when(order.paidAt))}
          {visit?.paidAt != null && row(t("paidAtLabel"), when(visit.paidAt))}
          {order.completedAt !== null && row(t("completedAtLabel"), when(order.completedAt))}
          {order.cancelledAt !== null && row(t("cancelledAtLabel"), when(order.cancelledAt))}
          {order.cancelReason &&
            row(t("cancelReasonLabel"), t(`reason_${order.cancelReason}`), "detail-reason")}
          {comesFor && row(t("pickupNumber"), comesFor)}
          {order.collectAt !== null && row(t("pickupTime"), when(order.collectAt))}
          {order.paymentMethod && row(t("payMethod"), t(order.paymentMethod))}
          {order.customerName &&
            row(
              t(order.mode === "delivery" ? "recipient" : "customer"),
              `${order.customerName} · ${order.customerPhone ?? ""}`,
            )}
          {order.delivery && row(t("deliveryPref"), t(order.delivery.pref))}
          {order.remarks && row(t("remarks"), order.remarks)}
        </dl>
        {branchName && !order.tableNo && (
          <div className="mt-3 border-t border-border pt-3 text-xs">
            <p className="text-[11px] text-muted-foreground">
              {t(
                order.mode === "delivery"
                  ? "deliveredFromBranch"
                  : order.mode === "takeaway"
                    ? "branchLabel"
                    : "pickupStore",
              )}
            </p>
            <p className="font-bold" data-testid="detail-branch">
              {pick(branchName)}
            </p>
            {branchAddress && (
              <p className="mt-1 flex items-start gap-1 leading-4 text-muted-foreground">
                <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                <span className="min-w-0">{pick(branchAddress)}</span>
              </p>
            )}
          </div>
        )}
        {order.delivery && (
          <div className="mt-3 border-t border-border pt-3 text-xs">
            <p className="text-[11px] text-muted-foreground">{t("deliverTo")}</p>
            <p className="font-bold" data-testid="detail-address">
              {formatAddress(order.delivery.address)}
            </p>
          </div>
        )}
      </section>

      {/* What was ordered, as it was ordered */}
      {orders.map((round, index) => (
        <section key={round.id} className={card} data-testid="detail-round">
          <div className="mb-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
            <h2 className="min-w-0 font-bold">
              {orders.length > 1 || visit
                ? `${tn("round", index + 1)} · #${round.orderNo} · ${when(round.placedAt)}`
                : t("orderSummary")}
            </h2>
            {(orders.length > 1 || visit) && (
              <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 font-bold text-ink">
                {statusLabel(round)}
              </span>
            )}
          </div>
          <OrderLineList lines={round.lines} thumbs each />
        </section>
      ))}

      {/* What it cost */}
      <section className={card}>
        <dl className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <dt>{t("subtotal")}</dt>
            <dd data-testid="detail-subtotal">{rm(totals.subtotal)}</dd>
          </div>
          {totals.discount > 0 && (
            <div className="flex justify-between text-primary">
              <dt>
                {t("discount")}
                {coupons[0]?.title ? ` · ${pick(coupons[0].title)}` : ""}
              </dt>
              <dd data-testid="detail-discount">−{rm(totals.discount)}</dd>
            </div>
          )}
          {order.mode === "delivery" && (
            <div className="flex justify-between">
              <dt>{t("deliveryFee")}</dt>
              <dd>{totals.deliveryFee > 0 ? rm(totals.deliveryFee) : t("freeDelivery")}</dd>
            </div>
          )}
          <div className="flex justify-between text-sm font-extrabold text-foreground">
            <dt>
              {t(visit && !visit.paid ? "billDue" : order.payment === "paid" || visit?.paid ? "amountPaid" : "total")}
            </dt>
            <dd data-testid="detail-total">{rm(totals.total)}</dd>
          </div>
        </dl>
      </section>

      {/* Payment attempts and refunds, each kept apart from the order's own status */}
      {payments.length > 0 && (
        <section className={card} data-testid="payment-history">
          <h2 className="text-xs font-bold">{t("paymentHistory")}</h2>
          <ul className="mt-2 space-y-2 text-xs">
            {payments.map((p, i) => (
              <li key={i} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
                <span className="min-w-0">
                  <span className="block font-semibold">
                    {t(
                      p.outcome === "paid"
                        ? "payOutcomePaid"
                        : p.outcome === "refunded"
                          ? "payOutcomeRefunded"
                          : "payOutcomeFailed",
                    )}
                    {p.demo ? ` · ${t("demo")}` : ""}
                  </span>
                  <span className="block truncate text-[11px] text-muted-foreground">
                    {when(p.at)}
                    {p.reference ? ` · ${p.reference}` : ""}
                  </span>
                </span>
                <span className="text-right font-bold">
                  {p.outcome === "refunded" ? "−" : ""}
                  {rmSen(p.amount)}
                </span>
              </li>
            ))}
          </ul>
          {refunds.map((p, i) => (
            <dl
              key={i}
              className="mt-3 space-y-1 border-t border-border pt-3 text-xs"
              data-testid="refund-info"
            >
              {row(t("refundAmount"), rmSen(p.amount), "refund-amount")}
              {row(t("refundDate"), when(p.at))}
              {row(t("refundTo"), t(PAID_WITH.find((method) => method === p.method) ?? "card"))}
            </dl>
          ))}
        </section>
      )}

      {/* Membership: the points and coupon as they were for this order */}
      {user && (earned > 0 || pending > 0 || reversed > 0 || lostPending || coupons.length > 0) && (
        <section className={card} data-testid="detail-membership">
          <h2 className="text-xs font-bold">{t("membershipInfo")}</h2>
          <ul className="mt-2 space-y-1 text-xs text-primary">
            {earned > 0 && <li data-testid="points-earned">{tn("pointsFromOrder", earned)}</li>}
            {pending > 0 && (
              <li data-testid="points-pending">
                {tn(
                  order.mode === "dinein"
                    ? "pointsPendingDine"
                    : order.mode === "delivery"
                      ? "pointsPendingDelivery"
                      : "pointsPendingPickup",
                  pending,
                )}
              </li>
            )}
            {reversed > 0 && <li data-testid="points-reversed">{tn("pointsReversed", reversed)}</li>}
            {lostPending && earned === 0 && reversed === 0 && <li>{t("pointsCancelled")}</li>}
            {coupons.map((c) => (
              <li key={c.orderId} data-testid="coupon-note">
                {c.restored
                  ? t("couponRestored")
                  : `${t("couponApplied")}${c.title ? ` · ${pick(c.title)}` : ""}`}
              </li>
            ))}
          </ul>
          {(earned > 0 || pending > 0) && (
            <p className="mt-2 text-[11px] text-muted-foreground">
              {tn("multiplierApplied", order.pointsMultiplier)}
            </p>
          )}
          <Link to="/points" className="mt-2 inline-block text-xs text-primary underline">
            {t("seePointsHistory")}
          </Link>
        </section>
      )}

      {/* One private rating per completed order, or per paid dining visit */}
      {online && order.status === "done" && <OrderReview order={order} className={card} />}
      {visit &&
        (visit.paid && closed ? (
          <ReviewCard
            className={card}
            labels={[t("rateOrder"), t("rateDining")]}
            saved={
              visit.review
                ? {
                    first: visit.review.food,
                    second: visit.review.experience,
                    comment: visit.review.comment,
                  }
                : null
            }
            onSend={async (food, experience, comment) => {
              const result = await reviewVisit(visit.id, { food, experience, comment });
              return result.ok ? "ok" : result.error === "already" ? "already" : "failed";
            }}
          />
        ) : (
          <p className={`${card} text-xs text-muted-foreground`}>{t("reviewAfterPaid")}</p>
        ))}

      <div className="mt-6 flex flex-col items-center gap-4">
        {receipt ? (
          <Link
            to="/receipt/$orderId"
            params={{ orderId: order.id }}
            className={primary}
            data-testid="view-receipt"
          >
            {t("viewReceipt")}
          </Link>
        ) : (
          !cancelled &&
          order.status !== "delivery_failed" && (
            <p className="px-8 text-center text-xs text-muted-foreground" data-testid="no-receipt">
              {t(visit ? "receiptUnpaidDine" : "receiptUnpaid")}
            </p>
          )
        )}
        {closed && (
          <button
            type="button"
            onClick={() => setAgain(true)}
            className="rounded-full border border-primary px-6 py-2 text-sm font-bold text-primary"
          >
            {t("orderAgain")}
          </button>
        )}
        <GetHelpLink orderId={order.id} />
        {online &&
          !closed &&
          (cancellable(order) ? (
            <button
              type="button"
              onClick={() => setCancelling(true)}
              className="text-xs text-muted-foreground underline"
            >
              {t("cancelOrder")}
            </button>
          ) : (
            !isStuck(order.delivery?.trouble) && (
              <p className="px-8 text-center text-xs text-muted-foreground" data-testid="cancel-closed">
                {t("cancelNotAvailable")}
              </p>
            )
          ))}
      </div>

      {online && <CancelSheet order={order} open={cancelling} onClose={() => setCancelling(false)} />}
      <ReorderSheet
        lines={again ? mergeLines(orders as Order[]) : null}
        from={order.mode}
        onClose={() => setAgain(false)}
      />
    </>
  );
}
