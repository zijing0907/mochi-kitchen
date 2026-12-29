import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { MapPin } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { AddressForm } from "@/components/AddressForm";
import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { useAuth } from "@/lib/auth";
import { parseLineKey } from "@/lib/cart";
import { formatAddress, type DeliveryPlace } from "@/lib/delivery";
import { useQuoteLoad, useQuoter } from "@/lib/delivery-quote";
import { useI18n } from "@/lib/i18n";
import { LOADING, READY, together } from "@/lib/load";
import { allDishes } from "@/lib/menu";
import { rm, unavailableLines, type Branch } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/delivery-address")({
  head: () => ({
    meta: [
      { title: "Delivery address — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Choose where Mochi's Little Kitchen should deliver in Kuala Lumpur: see the delivery fee and arrival time for your address.",
      },
      { property: "og:title", content: "Delivery address — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Choose where Mochi's Little Kitchen should deliver in Kuala Lumpur: see the delivery fee and arrival time for your address.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: DeliveryAddressPage,
});

const samePlace = (a: DeliveryPlace, b: DeliveryPlace) =>
  a.id !== null ? a.id === b.id : b.id === null && a.lat === b.lat && a.lng === b.lng;

/**
 * Where to deliver: pick a saved address, or add one with the map. The branch is never chosen
 * here; the nearest open one within range delivers.
 */
function DeliveryAddressPage() {
  const { t, tn, pick } = useI18n();
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const quoter = useQuoter();
  const coverage = useQuoteLoad();
  const {
    addresses,
    deliveryTo,
    chooseDelivery,
    removeAddress,
    deliveryRules,
    cart,
    dining,
    leaveTable,
    loaded,
    loads,
  } = useStore();
  // What the form is open on: an address being changed, "new", or nothing.
  const [editing, setEditing] = useState<DeliveryPlace | "new" | null>(null);
  // The address whose branch lacks something in the cart, waiting for the customer's answer.
  const [conflict, setConflict] = useState<{
    place: DeliveryPlace;
    kept: boolean;
    branch: Branch;
  } | null>(null);

  // An address used just this once is not in the saved list, but it is still the one in use.
  const listed =
    deliveryTo && !addresses.some((a) => samePlace(a, deliveryTo))
      ? [deliveryTo, ...addresses]
      : addresses;
  // A member's addresses come with their account, a guest's are on this device.
  const saved = !loaded || !ready ? LOADING : user ? loads.orders : READY;
  // One message for both the list and the delivery check: trying again asks for whatever is missing.
  const all = together(saved, coverage);
  // With no address yet the form opens by itself. From then on only the customer closes it, so
  // nothing that loads later can take away what they are typing.
  const none = saved.state === "ready" && listed.length === 0;
  const showForm = editing !== null || none;
  useEffect(() => {
    if (none) setEditing((open) => open ?? "new");
  }, [none]);

  const finish = (place: DeliveryPlace, kept: boolean, dropLines: readonly string[] = []) => {
    // Ordering for delivery ends dining in on this phone; the table's orders and bill stay.
    if (dining) leaveTable();
    chooseDelivery(place, { remember: kept, dropLines });
    setConflict(null);
    setEditing(null);
    toast.success(tn("addressSwitched", place.building || place.line));
    void navigate({ to: "/menu", search: { mode: "delivery" } });
  };

  const select = (place: DeliveryPlace, kept: boolean) => {
    // Once saved it is in the list below. A form left open would save it a second time.
    if (kept) setEditing(null);
    const quote = quoter(place);
    if (!quote) return;
    if (!quote.ok) {
      toast.error(
        quote.reason === "closed" ? t("noBranchOpen") : tn("outOfRange", deliveryRules?.maxKm ?? 8),
      );
      return;
    }
    // The cart is kept; anything that branch does not sell is only removed once the customer agrees.
    if (unavailableLines(cart, quote.branch.unavailable).length > 0) {
      setConflict({ place, kept, branch: quote.branch });
    } else finish(place, kept);
  };

  const remove = async (place: DeliveryPlace) => {
    if (!place.id) {
      chooseDelivery(null);
      return;
    }
    const removed = await removeAddress(place.id).catch(() => false);
    if (removed) toast(t("addressDeleted"));
    else toast.error(t("addressDeleteFailed"));
  };

  const conflictLines = conflict ? unavailableLines(cart, conflict.branch.unavailable) : [];

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("deliveryAddressTitle")} />

      {showForm ? (
        <AddressForm
          key={editing && editing !== "new" ? (editing.id ?? "once") : "new"}
          initial={editing && editing !== "new" ? editing : null}
          onDone={select}
          {...(none ? {} : { onCancel: () => setEditing(null) })}
        />
      ) : saved.state === "loading" ? (
        <LoadNote load={saved} failed={t("addressesFailed")} className="px-8 pt-12" />
      ) : (
        <div className="px-4">
          <h2 className="text-sm font-bold">
            {t(user ? "savedAddresses" : "rememberedAddresses")}
          </h2>
          {all.state !== "loading" && (
            <LoadNote
              load={all}
              failed={t(saved.state === "ready" ? "coverageFailed" : "addressesFailed")}
              className="mt-3 rounded-xl bg-card p-4 shadow-xs"
            />
          )}
          <ul className="mt-3 space-y-3">
            {listed.map((place) => {
              const quote = quoter(place);
              const current = deliveryTo !== null && samePlace(place, deliveryTo);
              return (
                <li
                  key={place.id ?? "once"}
                  data-testid="address-card"
                  className={cn(
                    "rounded-xl bg-card p-4 shadow-xs",
                    current && "ring-2 ring-primary",
                  )}
                >
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold">
                    <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] text-ink">
                      {t(place.label)}
                    </span>
                    {place.isDefault && (
                      <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] text-muted-foreground">
                        {t("defaultTag")}
                      </span>
                    )}
                    <span className="min-w-0 truncate">{place.name}</span>
                    <span className="text-xs font-normal text-muted-foreground">{place.phone}</span>
                  </p>
                  <p className="mt-1 flex items-start gap-1 text-xs leading-4 text-muted-foreground">
                    <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                    <span className="min-w-0">{formatAddress(place)}</span>
                  </p>
                  {(quote || coverage.state === "loading") && (
                    <p
                      data-testid="address-quote"
                      className={cn(
                        "mt-2 text-xs",
                        quote?.ok === false ? "text-destructive" : "text-ink",
                      )}
                    >
                      {!quote
                        ? t("checkingCoverage")
                        : quote.ok
                          ? `${tn("deliversFrom", pick(quote.branch.name))} · ${tn("kmAway", quote.km.toFixed(1))} · ${t("deliveryFee")} ${rm(quote.fee)} · ${tn("etaWindow", `${quote.etaMin}–${quote.etaMax}`)}`
                          : quote.reason === "closed"
                            ? t("noBranchOpen")
                            : tn("outOfRange", deliveryRules?.maxKm ?? 8)}
                    </p>
                  )}
                  <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                    <span className="flex min-w-0 gap-3 text-xs">
                      {/* Until the account is here it is not known whether this address is in it. */}
                      {saved.state === "ready" && (
                        <>
                          <button
                            type="button"
                            onClick={() => setEditing(place)}
                            aria-label={`${t("edit")}: ${formatAddress(place)}`}
                            className="text-primary underline"
                          >
                            {t("edit")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void remove(place)}
                            aria-label={`${t("deleteLabel")}: ${formatAddress(place)}`}
                            className="text-muted-foreground underline"
                          >
                            {t("deleteLabel")}
                          </button>
                        </>
                      )}
                    </span>
                    {quote?.ok === false ? (
                      <Link
                        to="/stores"
                        className="shrink-0 rounded-full bg-secondary px-4 py-1.5 text-xs font-bold text-ink"
                      >
                        {t("switchToPickup")}
                      </Link>
                    ) : (
                      <button
                        type="button"
                        disabled={!quote}
                        onClick={() => select(place, place.id !== null)}
                        aria-label={`${t(current ? "selectedAddress" : "deliverHere")}: ${formatAddress(place)}`}
                        className={cn(
                          "shrink-0 rounded-full px-4 py-1.5 text-xs font-bold disabled:opacity-60",
                          current ? "bg-secondary text-ink" : "bg-primary text-primary-foreground",
                        )}
                      >
                        {t(current ? "selectedAddress" : "deliverHere")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
          <button
            type="button"
            onClick={() => setEditing("new")}
            className="mt-4 w-full rounded-full border border-primary bg-card px-6 py-2.5 text-sm font-bold text-primary"
          >
            {t("addAddress")}
          </button>
        </div>
      )}

      <BottomSheet
        open={conflict !== null}
        onClose={() => setConflict(null)}
        title={t("switchStoreTitle")}
      >
        {conflict && (
          <div className="px-4 pb-6 text-sm leading-6">
            <p>{tn("switchStoreBody", pick(conflict.branch.name))}</p>
            <ul className="mt-2 space-y-1" data-testid="conflict-items">
              {conflictLines.map((key) => {
                const dish = allDishes.find((d) => d.id === parseLineKey(key).dishId);
                return (
                  <li key={key} className="font-bold">
                    {dish ? pick(dish.name) : key} × {cart[key]}
                  </li>
                );
              })}
            </ul>
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setConflict(null)}
                className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
              >
                {t(deliveryTo ? "keepAddress" : "keepCurrent")}
              </button>
              <button
                type="button"
                onClick={() => finish(conflict.place, conflict.kept, conflictLines)}
                className="rounded-full border border-border px-4 py-2.5 text-sm text-foreground/80"
              >
                {t("removeAndSwitch")}
              </button>
            </div>
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
