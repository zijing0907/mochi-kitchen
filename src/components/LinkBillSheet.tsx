import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { billTotals } from "@/lib/dining";
import { useI18n } from "@/lib/i18n";
import { useOrderPlace } from "@/lib/order-label";
import { rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { refreshUnread } from "@/lib/use-notifications";

/** Why a bill stays where it is, when trying again would not help. */
const REFUSED = {
  paid: "linkBillClosed",
  paying: "linkBillPaying",
  expired: "linkBillExpired",
  not_found: "linkBillClosed",
} as const;
/** Pages for signing in, which have to be finished first. */
const SIGNING_IN = ["/auth", "/reset-password"];

/**
 * Asks someone who just signed in whether the bill they ordered at a table before that goes to their
 * account. It is mounted once, above every page. Nothing moves without a yes; after "Not now" the
 * bill stays as it is, see `GuestBills`.
 */
export function LinkBillSheet() {
  const { t } = useI18n();
  const orderPlace = useOrderPlace();
  const { pathname } = useLocation();
  const queryClient = useQueryClient();
  const { askingBill, askingMode, billLater, linkBill } = useStore();
  const open = askingBill !== null && !askingMode && !SIGNING_IN.includes(pathname);
  // What it says stays readable while the sheet slides away.
  const [bill, setBill] = useState(askingBill);
  if (askingBill && askingBill !== bill) setBill(askingBill);

  const link = useMutation({
    mutationFn: linkBill,
    onSuccess: (result, billId) => {
      if (result.ok) {
        // Two quick taps are one request, and one message.
        toast.success(t("linkBillDone"), { id: billId });
        // Enquiries and notices about the bill came along.
        void refreshUnread(queryClient);
      } else if (result.error !== "failed") {
        // Trying again would not help, so the question goes away.
        toast(t(REFUSED[result.error]));
        billLater(billId);
      }
    },
  });
  const busy = link.isPending;
  const failed = !busy && link.data?.ok === false && link.variables === bill?.id;
  const later = () => {
    if (askingBill && !busy) billLater(askingBill.id);
  };

  return (
    <BottomSheet open={open} onClose={later} title={t("linkBillTitle")}>
      {bill && (
        <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-6 text-sm leading-6">
          <div className="rounded-xl bg-blush-soft px-4 py-3 text-ink">
            <p className="font-hand text-xl tracking-wide">{orderPlace("dinein", bill.tableNo)}</p>
            <p className="mt-1 grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
              <span className="min-w-0 text-xs font-bold">{t("billDue")}</span>
              <span className="text-xl font-extrabold" data-testid="link-total">
                {rm(billTotals(bill.rounds).total)}
              </span>
            </p>
          </div>
          <p className="mt-3">{t("linkBillBody")}</p>
          {bill.joins && <p className="mt-2">{t("linkBillJoins")}</p>}
          {failed && (
            <p role="alert" className="mt-3 font-bold text-primary">
              {t("linkBillFailed")}
            </p>
          )}
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              disabled={busy || !open}
              onClick={() => link.mutate(bill.id)}
              className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
            >
              {t(busy ? "linkingBill" : "linkBill")}
            </button>
            <button
              type="button"
              disabled={busy || !open}
              onClick={later}
              className="rounded-full border border-border px-4 py-2.5 text-sm text-foreground/80 disabled:opacity-60"
            >
              {t("linkBillLater")}
            </button>
          </div>
          <p className="mt-3 text-xs leading-5 text-muted-foreground">{t("linkBillLaterNote")}</p>
        </div>
      )}
    </BottomSheet>
  );
}
