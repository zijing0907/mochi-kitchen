import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import kitchenArt from "@/assets/kitchen.webp";
import { BillDetails } from "@/components/BillDetails";
import { GetHelpLink } from "@/components/GetHelpLink";
import { BottomSheet } from "@/components/BottomSheet";
import { GuestBills } from "@/components/GuestBills";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { ScanSheet } from "@/components/ScanSheet";
import { useAuth } from "@/lib/auth";
import { billRounds } from "@/lib/dining";
import { useI18n } from "@/lib/i18n";
import { LOADING } from "@/lib/load";
import { useOrderPlace } from "@/lib/order-label";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/bill")({
  head: () => ({
    meta: [
      { title: "My bill — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Your own bill for this visit at Mochi's Little Kitchen: every round you ordered at your table, paid at the counter.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "My bill — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Your own bill for this visit at Mochi's Little Kitchen: every round you ordered at your table, paid at the counter.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: BillPage,
});

const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";

/** The customer's own bill for this visit: their rounds only, never the whole table's. */
function BillPage() {
  const { t, tn } = useI18n();
  const orderPlace = useOrderPlace();
  const { user, ready } = useAuth();
  const { dining, bill, orders, guestBills, leaveTable, loaded, loads } = useStore();
  const navigate = useNavigate();
  const [leaving, setLeaving] = useState(false);
  const [scanning, setScanning] = useState(false);

  // Which table this is, is only known once the browser's own memory has been read.
  if (!loaded) {
    return (
      <div className="bg-dots min-h-full">
        <PageHeader title={t("tabBill")} />
        <LoadNote load={LOADING} failed={t("billFailed")} />
      </div>
    );
  }
  if (!dining) {
    return (
      <div className="bg-dots min-h-full">
        <PageHeader title={t("tabBill")} />
        <GuestBills />
        <div className="flex flex-col items-center px-8 pt-16 text-center">
          <img src={kitchenArt} alt="" className="w-full" />
          <p className="mt-8 font-hand text-2xl tracking-widest text-sky">{t("noTable")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("noTableHint")}</p>
          <button type="button" onClick={() => setScanning(true)} className={`mt-6 ${primary}`}>
            {t("scanToOrder")}
          </button>
        </div>
        <ScanSheet open={scanning} onClose={() => setScanning(false)} />
      </div>
    );
  }

  const rounds = bill ? billRounds(orders, bill.id) : [];

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("tabBill")} />

      <section className="mx-4 rounded-xl bg-blush-soft px-4 py-3 text-ink">
        <p className="font-hand text-xl tracking-wide" data-testid="bill-place">
          {orderPlace("dinein", dining.tableNo)}
        </p>
        <p className="mt-1 text-xs leading-5">{t("billPersonalNote")}</p>
      </section>

      <StaleNote load={loads.orders} className="mx-4 mt-3" />
      {loads.orders.state !== "ready" ? (
        <LoadNote load={loads.orders} failed={t("billFailed")} className="px-8 pt-10" />
      ) : rounds.length > 0 ? (
        <BillDetails rounds={rounds} />
      ) : (
        guestBills.length === 0 && (
          <div className="px-8 pt-10 text-center">
            <p className="font-hand text-2xl tracking-widest text-sky">{t("billEmpty")}</p>
            <p className="mt-1 text-sm text-muted-foreground">{t("billEmptyHint")}</p>
          </div>
        )
      )}
      <GuestBills />

      {ready && !user && (
        <p className="mx-4 mt-3 rounded-xl bg-card px-4 py-3 text-xs leading-5 text-ink shadow-xs">
          {t("guestOrdersHint")}{" "}
          <Link
            to="/auth"
            search={{ redirect: "/bill" }}
            className="font-bold text-primary underline"
          >
            {t("signIn")}
          </Link>
        </p>
      )}

      <div className="mt-6 flex flex-col items-center gap-4">
        <Link to="/menu" className={primary}>
          {t("orderMore")}
        </Link>
        {/* Without the bill, help could only be asked for without saying which order it is about. */}
        {loads.orders.state === "ready" && <GetHelpLink orderId={rounds.at(-1)?.id ?? null} />}
        <button
          type="button"
          onClick={() => setLeaving(true)}
          className="text-xs text-muted-foreground underline"
        >
          {t("leaveTable")}
        </button>
      </div>

      <BottomSheet
        open={leaving}
        onClose={() => setLeaving(false)}
        title={tn("leaveTableTitle", dining.tableNo)}
      >
        <div className="px-4 pb-6 text-sm leading-6">
          <p>{t("leaveTableBody")}</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setLeaving(false)}
              className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
            >
              {t("stay")}
            </button>
            <button
              type="button"
              onClick={() => {
                setLeaving(false);
                leaveTable();
                toast(t("leftTable"));
                void navigate({ to: "/" });
              }}
              className="rounded-full border border-border px-4 py-2.5 text-sm text-foreground/80"
            >
              {t("leaveTable")}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
