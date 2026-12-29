import { BillDetails } from "@/components/BillDetails";
import { LoadNote } from "@/components/LoadNote";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useOrderPlace } from "@/lib/order-label";
import { useStore } from "@/lib/store";

/**
 * What someone who is now signed in ordered at a table before that, and has not linked to their
 * account: it can still be read here in full, and linked for as long as it is open.
 */
export function GuestBills() {
  const { t } = useI18n();
  const orderPlace = useOrderPlace();
  const { user } = useAuth();
  const { guestBills, askBill, loads } = useStore();
  if (!user) return null;
  // One note is enough when the member's own bill could not be loaded either.
  const unknown = loads.orders.state === "ready" && loads.guestBills.state !== "loading";
  return (
    <>
      {unknown && (
        <LoadNote
          load={loads.guestBills}
          failed={t("guestBillFailed")}
          className="px-8 pt-6 text-xs"
        />
      )}
      {guestBills.map((bill) => (
        <section key={bill.id} data-testid="guest-bill" className="mt-4">
          <div className="mx-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl bg-blush-soft px-4 py-3 text-ink">
            <div className="min-w-0">
              <p className="font-hand text-xl tracking-wide">
                {orderPlace("dinein", bill.tableNo)}
              </p>
              <p className="mt-1 text-xs leading-5">{t("guestBillNote")}</p>
            </div>
            <button
              type="button"
              onClick={() => askBill(bill.id)}
              className="rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground"
            >
              {t("linkBill")}
            </button>
          </div>
          <BillDetails rounds={bill.rounds} />
        </section>
      ))}
    </>
  );
}
