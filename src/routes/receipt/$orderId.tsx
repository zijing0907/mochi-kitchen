import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Printer, Share2 } from "lucide-react";
import { toast } from "sonner";

import bearIcon from "@/assets/avatar.webp";
import { GetHelpLink } from "@/components/GetHelpLink";
import { LoadNote } from "@/components/LoadNote";
import { OrderLineList, useLineText } from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { formatAddress } from "@/lib/delivery";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { PAID_WITH } from "@/lib/menu";
import { countedOrders, groupTotals, receiptKind, type OrderDetail } from "@/lib/order-history";
import { soldNo } from "@/lib/order-types";
import { MYT, rm, rmSen } from "@/lib/pickup";
import { DETAIL_KEY, useStore } from "@/lib/store";

export const Route = createFileRoute("/receipt/$orderId")({
  head: () => ({
    meta: [
      { title: "Receipt — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "A demo receipt for one of your paid orders at Mochi's Little Kitchen, to print or save as PDF.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Receipt — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "A demo receipt for one of your paid orders at Mochi's Little Kitchen, to print or save as PDF.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: ReceiptPage,
});

const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";

/**
 * A receipt for money that was actually taken: a paid or refunded online order, or a dining visit
 * paid at the counter. It is built from what the order itself kept, so later menu, price or branch
 * changes do not alter it, and only the customer the order belongs to can open it.
 */
function ReceiptPage() {
  const { orderId } = Route.useParams();
  const { t } = useI18n();
  const { historyOwner, loadOrderDetail } = useStore();
  const detail = useQuery({
    queryKey: [...DETAIL_KEY, historyOwner, orderId],
    queryFn: () => loadOrderDetail(orderId),
    enabled: historyOwner !== null,
  });
  const load = useLoad(detail);
  const kind = detail.data ? receiptKind(detail.data.group) : null;

  return (
    <div className="bg-dots min-h-full pb-6 print:bg-none">
      <PageHeader title={t("receiptTitle")} />
      {load.state !== "ready" ? (
        <LoadNote load={load} failed={t("receiptFailed")} />
      ) : !detail.data ? (
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <p className="font-hand text-2xl tracking-widest text-sky">{t("orderNotFound")}</p>
          <Link to="/orders" className={`mt-6 ${primary}`}>
            {t("backToOrders")}
          </Link>
        </div>
      ) : !kind ? (
        <div className="flex flex-col items-center px-8 pt-16 text-center" data-testid="no-receipt">
          <p className="text-sm text-muted-foreground">
            {t(detail.data.group.visit ? "receiptUnpaidDine" : "receiptUnpaid")}
          </p>
          <Link to="/order/$orderId" params={{ orderId }} className={`mt-6 ${primary}`}>
            {t("orderDetails")}
          </Link>
        </div>
      ) : (
        <Receipt detail={detail.data} kind={kind} orderId={orderId} />
      )}
    </div>
  );
}

function Receipt({
  detail,
  kind,
  orderId,
}: {
  detail: OrderDetail;
  kind: "paid" | "refunded";
  orderId: string;
}) {
  const { t, tn, pick, lang } = useI18n();
  const { branches } = useStore();
  const lineText = useLineText();
  const { group, payments, points } = detail;
  const { visit, orders } = group;
  const order = orders[orders.length - 1];
  const first = orders[0];
  if (!order || !first) return null;

  const totals = groupTotals(group);
  const kept = countedOrders(group);
  const branch = branches.find((b) => b.id === order.branchId);
  const branchName = order.branchWas?.name ?? branch?.name ?? null;
  const branchAddress = order.branchWas?.address ?? branch?.address ?? null;
  const paid = payments.find((p) => p.outcome === "paid");
  const refunds = payments.filter((p) => p.outcome === "refunded");
  const refund = refunds.at(-1);
  const refunded = refunds.reduce((sum, p) => sum + p.amount, 0);
  const paidAt = visit?.paidAt ?? order.paidAt ?? paid?.at ?? order.placedAt;
  // Online payments are simulated. What was paid for at the counter says whether it was.
  const demo = paid?.demo ?? !visit;
  const receiptNo = `R-${visit ? "V" : ""}${first.orderNo}`;
  const comesFor = order.pickupNo ?? soldNo(order);
  const earned = points.filter((p) => p.type === "earn").reduce((sum, p) => sum + p.points, 0);
  const paidWith = PAID_WITH.find((one) => one === (order.paymentMethod ?? paid?.method));
  const method = paidWith ? t(paidWith) : visit ? t("payAtCounter") : "—";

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
      <dd className="min-w-0 text-right font-semibold" data-testid={testId}>
        {value}
      </dd>
    </div>
  );

  const share = async () => {
    const text = [
      `${t("cafeName")} · ${demo ? t("demoReceipt") : t("receiptTitle")}`,
      `${t("receiptNo")} ${receiptNo}`,
      when(paidAt),
      ...kept.flatMap((o) =>
        o.lines.map((l) => `${lineText(l).name} × ${l.qty}  ${rm(l.unitPrice * l.qty)}`),
      ),
      `${t("amountPaid")} ${rm(totals.total)}`,
      ...(refund ? [`${t("refundAmount")} ${rmSen(refunded)}`] : []),
    ].join("\n");
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ title: `${t("cafeName")} ${receiptNo}`, text });
      } else {
        await navigator.clipboard.writeText(text);
        toast.success(t("receiptCopied"));
      }
    } catch (error) {
      // Closing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        toast.error(t("receiptFailed"));
      }
    }
  };

  return (
    <>
      <article
        data-testid="receipt"
        className="relative mx-4 mt-3 rounded-xl bg-card p-5 text-xs shadow-xs print:mx-auto print:max-w-md print:shadow-none"
      >
        <header className="text-center">
          <img src={bearIcon} alt="" className="mx-auto h-12 w-12 object-contain" />
          <p className="mt-1 font-hand text-2xl tracking-wide text-ink">{t("cafeName")}</p>
          {branchName && <p className="mt-1 font-semibold">{pick(branchName)}</p>}
          {branchAddress && <p className="text-muted-foreground">{pick(branchAddress)}</p>}
          {branch?.fictional && (
            <p className="text-[11px] text-muted-foreground">{t("fictionalBranch")}</p>
          )}
          <p
            className="mt-3 inline-block rounded-full bg-blush-soft px-3 py-0.5 font-bold text-ink"
            data-testid="receipt-kind"
          >
            {demo ? t("demoReceipt") : t("receiptTitle")}
            {kind === "refunded" ? ` · ${t("refundedStamp")}` : ""}
          </p>
        </header>

        <dl className="mt-4 space-y-1 border-t border-dashed border-border pt-3">
          {row(t("receiptNo"), receiptNo, "receipt-no")}
          {row(
            t("orderId"),
            orders.length > 1
              ? `#${first.orderNo} – #${order.orderNo}`
              : `#${order.orderNo}`,
          )}
          {row(t("paidAtLabel"), when(paidAt))}
          {row(t("orderType"), t(order.mode))}
          {order.tableNo && row(t("tableNumber"), order.tableNo)}
          {comesFor && row(t("pickupNumber"), comesFor)}
          {order.delivery && row(t("deliverTo"), formatAddress(order.delivery.address))}
        </dl>

        <div className="mt-3 space-y-3 border-t border-dashed border-border pt-3">
          {kept.map((round, index) => (
            <div key={round.id}>
              {kept.length > 1 && (
                <p className="mb-1 text-[11px] text-muted-foreground">
                  {tn("round", index + 1)} · #{round.orderNo} · {when(round.placedAt)}
                </p>
              )}
              <OrderLineList lines={round.lines} each />
            </div>
          ))}
        </div>

        <dl className="mt-3 space-y-1 border-t border-dashed border-border pt-3">
          {row(t("subtotal"), rm(totals.subtotal))}
          {totals.discount > 0 && row(t("discount"), `−${rm(totals.discount)}`, "receipt-discount")}
          {order.mode === "delivery" &&
            row(t("deliveryFee"), totals.deliveryFee > 0 ? rm(totals.deliveryFee) : t("freeDelivery"))}
          <div className="flex justify-between gap-3 pt-1 text-sm font-extrabold">
            <dt>{t("amountPaid")}</dt>
            <dd data-testid="receipt-total">{rm(totals.total)}</dd>
          </div>
          {refund && (
            <>
              {row(t("refundAmount"), `−${rmSen(refunded)}`, "receipt-refund")}
              {row(t("refundDate"), when(refund.at))}
              {row(
                t("netPaid"),
                rmSen(Math.max(totals.total * 100 - refunded, 0)),
                "receipt-net",
              )}
            </>
          )}
        </dl>

        <dl className="mt-3 space-y-1 border-t border-dashed border-border pt-3">
          {row(t("payMethod"), demo ? `${method} · ${t("demo")}` : method)}
          {row(
            t("payment"),
            kind === "refunded"
              ? t(demo ? "refundedDemo" : "refundedStamp")
              : t(demo ? "paidDemo" : "paidCounter"),
            "receipt-status",
          )}
          {paid?.reference && row(t("reference"), paid.reference)}
          {refund?.reference && row(`${t("refundTitle")} · ${t("reference")}`, refund.reference)}
          {earned > 0 && kind === "paid" && row(t("points"), `+${earned}`, "receipt-points")}
        </dl>

        <footer className="mt-4 border-t border-dashed border-border pt-3 text-center text-[11px] leading-4 text-muted-foreground">
          {demo && <p data-testid="receipt-demo-note">{t("demoReceiptNote")}</p>}
          <p className="mt-1">{t("receiptThanks")}</p>
        </footer>
      </article>

      <div className="mt-5 flex flex-col items-center gap-3 print:hidden">
        <button
          type="button"
          onClick={() => window.print()}
          className={`flex items-center gap-2 ${primary}`}
        >
          <Printer className="h-4 w-4" />
          {t("printReceipt")}
        </button>
        <button
          type="button"
          onClick={() => void share()}
          className="flex items-center gap-2 rounded-full border border-primary px-6 py-2 text-sm font-bold text-primary"
        >
          <Share2 className="h-4 w-4" />
          {t("shareReceipt")}
        </button>
        <GetHelpLink orderId={orderId} />
        <Link
          to="/order/$orderId"
          params={{ orderId }}
          className="text-xs text-primary underline"
        >
          {t("orderDetails")}
        </Link>
      </div>
    </>
  );
}
