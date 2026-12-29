import { OrderLineList } from "@/components/OrderParts";
import { billTotals } from "@/lib/dining";
import { useI18n } from "@/lib/i18n";
import { useStatusLabel } from "@/lib/order-label";
import type { Order } from "@/lib/order-types";
import { money, rm } from "@/lib/pickup";

/** The rounds of one personal bill, first round first, and what they add up to. */
export function BillDetails({ rounds }: { rounds: readonly Order[] }) {
  const { t, tn } = useI18n();
  const statusLabel = useStatusLabel();
  const { subtotal, discount, total, pendingPoints } = billTotals(rounds);
  return (
    <>
      <ul className="space-y-3 p-4">
        {rounds.map((round, index) => (
          <li key={round.id} data-testid="bill-round" className="rounded-xl bg-card p-4 shadow-xs">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">
                {tn("round", index + 1)} · #{round.orderNo}
              </span>
              <span className="rounded-full bg-secondary px-2 py-0.5 font-bold text-ink">
                <span data-testid="round-status">{statusLabel(round)}</span>
              </span>
            </div>
            <div className="mt-3">
              <OrderLineList lines={round.lines} />
            </div>
          </li>
        ))}
      </ul>

      <section className="mx-4 rounded-xl bg-card p-4 shadow-xs">
        <dl className="space-y-1 text-xs text-muted-foreground">
          <div className="flex justify-between">
            <dt>{t("subtotal")}</dt>
            <dd data-testid="bill-subtotal">{rm(subtotal)}</dd>
          </div>
          {discount > 0 && (
            <div className="flex justify-between text-primary">
              <dt>{t("discount")}</dt>
              <dd data-testid="bill-discount">−{rm(discount)}</dd>
            </div>
          )}
        </dl>
        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3 border-t border-border pt-3">
          <p className="min-w-0 text-xs">
            <span className="block font-bold text-ink">{t("billDue")}</span>
            <span className="mt-1 inline-block rounded-full bg-secondary px-2 py-0.5 font-bold text-ink">
              {t("unpaid")} · {t("payAtCounter")}
            </span>
          </p>
          <p>
            <span className="text-xs font-extrabold">RM </span>
            <span className="text-2xl font-extrabold" data-testid="bill-total">
              {money(total)}
            </span>
          </p>
        </div>
        {pendingPoints > 0 && (
          <p className="mt-3 text-xs text-primary" data-testid="bill-pending-points">
            {tn("pendingPoints", pendingPoints)}
          </p>
        )}
      </section>
    </>
  );
}
