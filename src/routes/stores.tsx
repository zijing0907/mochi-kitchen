import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { Heart, LocateFixed, MapPin, Navigation, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { useNow } from "@/hooks/use-now";
import { parseLineKey } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import { allDishes } from "@/lib/menu";
import {
  branchStatus,
  clockLabel,
  directionsUrl,
  distanceKm,
  unavailableLines,
  type Branch,
} from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/stores")({
  head: () => ({
    meta: [
      { title: "Select pickup store — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Choose a Mochi's Little Kitchen branch in Kuala Lumpur for pick-up: opening hours, preparation time and directions.",
      },
      { property: "og:title", content: "Select pickup store — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Choose a Mochi's Little Kitchen branch in Kuala Lumpur for pick-up: opening hours, preparation time and directions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StoresPage,
});

type Position = { lat: number; lng: number };

/** Pick, change or favourite the branch to collect from. The choice is remembered on this device. */
function StoresPage() {
  const { t, tn, pick } = useI18n();
  const navigate = useNavigate();
  const now = useNow();
  const {
    branches,
    branch,
    chooseBranch,
    favourites,
    toggleFavourite,
    cart,
    dining,
    leaveTable,
    loads,
  } = useStore();
  const [query, setQuery] = useState("");
  const [position, setPosition] = useState<Position | null>(null);
  const [locating, setLocating] = useState(false);
  // The branch the customer tapped whose menu lacks something in their cart.
  const [conflict, setConflict] = useState<Branch | null>(null);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return branches
      .filter((b) => b.active)
      .filter(
        (b) =>
          q === "" ||
          [b.name.en, b.name.zh, b.address.en, b.address.zh].some((text) =>
            text.toLowerCase().includes(q),
          ),
      )
      .map((b) => ({ branch: b, km: position ? distanceKm(position, b) : null }))
      .sort((a, b) => {
        // Favourites first, then the nearest when the customer shared where they are.
        const fav =
          Number(favourites.includes(b.branch.id)) - Number(favourites.includes(a.branch.id));
        if (fav !== 0) return fav;
        return a.km !== null && b.km !== null ? a.km - b.km : 0;
      });
  }, [branches, query, position, favourites]);

  // Location is only asked for when the customer taps the button, never on arrival.
  const locate = () => {
    if (!("geolocation" in navigator)) {
      toast(t("locationBlocked"));
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (found) => {
        setLocating(false);
        setPosition({ lat: found.coords.latitude, lng: found.coords.longitude });
      },
      () => {
        setLocating(false);
        toast(t("locationBlocked"));
      },
      { timeout: 10_000, maximumAge: 60_000 },
    );
  };

  const select = (next: Branch, dropLines: readonly string[] = []) => {
    // Ordering for pick-up ends dining in on this phone; the table's orders and bill stay.
    if (dining) leaveTable();
    chooseBranch(next.id, dropLines);
    setConflict(null);
    toast.success(tn("storeSwitched", pick(next.name)));
    void navigate({ to: "/menu", search: { mode: "pickup" } });
  };

  const choose = (next: Branch) => {
    if (unavailableLines(cart, next.unavailable).length > 0) setConflict(next);
    else select(next);
  };

  const conflictLines = conflict ? unavailableLines(cart, conflict.unavailable) : [];

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("storesTitle")} />

      <div className="px-4">
        <p
          data-testid="demo-branches-note"
          className="rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink"
        >
          {t("demoBranchesNote")}
        </p>

        <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <label className="relative block min-w-0">
            <span className="sr-only">{t("storeSearch")}</span>
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t("storeSearch")}
              className="h-10 w-full min-w-0 rounded-full border border-input bg-card pr-4 pl-9 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
            />
          </label>
          <button
            type="button"
            onClick={locate}
            disabled={locating}
            className="flex h-10 shrink-0 items-center gap-1 rounded-full bg-card px-3 text-xs font-bold text-ink shadow-xs disabled:opacity-60"
          >
            <LocateFixed className="h-4 w-4" />
            {locating ? t("locating") : t("findNearest")}
          </button>
        </div>
      </div>

      {loads.branches.state !== "ready" ? (
        <LoadNote load={loads.branches} failed={t("storesFailed")} className="px-8 pt-12" />
      ) : shown.length === 0 ? (
        <p className="px-8 pt-12 text-center text-sm text-muted-foreground">
          {t(branches.some((b) => b.active) ? "noStoresFound" : "noStoresYet")}
        </p>
      ) : (
        <ul className="space-y-3 p-4">
          {shown.map(({ branch: b, km }) => {
            const selected = branch?.id === b.id;
            const fav = favourites.includes(b.id);
            const status = now === null ? null : branchStatus(b, now);
            const name = pick(b.name);
            return (
              <li
                key={b.id}
                data-testid="branch-card"
                className={cn(
                  "rounded-xl bg-card p-4 shadow-xs",
                  selected && "ring-2 ring-primary",
                )}
              >
                <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-sm font-bold">
                      <span className="truncate">{name}</span>
                      {b.fictional && (
                        <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-[10px] font-bold text-muted-foreground">
                          {t("demo")}
                        </span>
                      )}
                    </h2>
                    <p className="mt-1 flex items-start gap-1 text-xs leading-4 text-muted-foreground">
                      <MapPin className="mt-0.5 h-3 w-3 shrink-0" />
                      <span className="min-w-0">{pick(b.address)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => toggleFavourite(b.id)}
                    aria-pressed={fav}
                    aria-label={`${t(fav ? "unfavourite" : "favourite")}: ${name}`}
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-muted text-primary"
                  >
                    <Heart className="h-4 w-4" fill={fav ? "currentColor" : "none"} />
                  </button>
                </div>

                <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-foreground/80">
                  {status && (
                    <span
                      data-testid="branch-status"
                      className={cn(
                        "rounded-full px-2 py-0.5 font-bold",
                        status === "open"
                          ? "bg-secondary text-ink"
                          : status === "closingSoon"
                            ? "bg-blush-soft text-ink"
                            : "bg-muted text-muted-foreground",
                      )}
                    >
                      {t(status)}
                    </span>
                  )}
                  <span>
                    {clockLabel(b.opensAt)} – {clockLabel(b.closesAt)}
                  </span>
                  <span>· {tn("prepTime", b.prepMinutes)}</span>
                  {km !== null && (
                    <span data-testid="branch-distance">· {tn("kmAway", km.toFixed(1))}</span>
                  )}
                </p>

                <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                  <a
                    href={directionsUrl(b)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-w-0 items-center gap-1 text-xs text-primary underline"
                  >
                    <Navigation className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t("directions")}</span>
                  </a>
                  <button
                    type="button"
                    onClick={() => choose(b)}
                    aria-label={`${t(selected ? "selectedStore" : "orderHere")}: ${name}`}
                    className={cn(
                      "shrink-0 rounded-full px-4 py-1.5 text-xs font-bold",
                      selected ? "bg-secondary text-ink" : "bg-primary text-primary-foreground",
                    )}
                  >
                    {t(selected ? "selectedStore" : "orderHere")}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <BottomSheet
        open={conflict !== null}
        onClose={() => setConflict(null)}
        title={t("switchStoreTitle")}
      >
        {conflict && (
          <div className="px-4 pb-6 text-sm leading-6">
            <p>{tn("switchStoreBody", pick(conflict.name))}</p>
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
                {branch ? tn("stayAtStore", pick(branch.name)) : t("keepCurrent")}
              </button>
              <button
                type="button"
                onClick={() => select(conflict, conflictLines)}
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
