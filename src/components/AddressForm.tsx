import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { LocateFixed, Search } from "lucide-react";
import { lazy, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LoadNote } from "@/components/LoadNote";
import { MapArea } from "@/components/MapArea";
import { useAuth } from "@/lib/auth";
import {
  ADDRESS_LABELS,
  type AddressLabel,
  type DeliveryPlace,
  type FoundPlace,
  type Point,
} from "@/lib/delivery";
import { useQuoteLoad, useQuoter } from "@/lib/delivery-quote";
import { lookUpPosition, searchAddress } from "@/lib/delivery.functions";
import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { rm, toMyMobile } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

// The map library only works in the browser, so it is loaded there and nowhere else.
const AddressMap = lazy(() => import("@/components/AddressMap"));

const field =
  "mt-1 w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-2 text-sm font-normal outline-hidden focus-visible:ring-2 focus-visible:ring-ring";
const chip = (active: boolean) =>
  cn(
    "rounded-full border px-3 py-1.5 text-xs",
    active ? "border-primary bg-secondary font-bold text-ink" : "border-border text-foreground/80",
  );
/** How long to wait after the last keystroke before searching, so the search service is used fairly. */
const SEARCH_WAIT_MS = 450;

type Fields = {
  name: string;
  phone: string;
  line: string;
  building: string;
  unit: string;
  postcode: string;
  city: string;
  state: string;
  note: string;
};
/** The fields a map lookup may fill in, as long as the customer has not typed in them. */
const FROM_MAP = ["line", "postcode", "city", "state"] as const;

/**
 * Add or change a delivery address: optional GPS, a search, a pin on the map, and every detail
 * editable by hand. Nothing is saved until "Deliver here".
 */
export function AddressForm({
  initial,
  onDone,
  onCancel,
}: {
  /** The address being changed; null for a new one. */
  initial: DeliveryPlace | null;
  /** The address is valid and delivery reaches it. `kept` says whether it was saved or remembered. */
  onDone: (place: DeliveryPlace, kept: boolean) => void;
  /** Absent when there is nothing to go back to. */
  onCancel?: () => void;
}) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const {
    displayName,
    contactName,
    phone: savedPhone,
    addresses,
    saveAddress,
    deliveryRules,
  } = useStore();
  const quoter = useQuoter();
  const coverage = useQuoteLoad();

  const [point, setPoint] = useState<Point | null>(
    initial ? { lat: initial.lat, lng: initial.lng } : null,
  );
  const [fields, setFields] = useState<Fields>({
    name: initial?.name ?? displayName ?? contactName ?? "",
    phone: initial?.phone ?? savedPhone ?? "",
    line: initial?.line ?? "",
    building: initial?.building ?? "",
    unit: initial?.unit ?? "",
    postcode: initial?.postcode ?? "",
    city: initial?.city ?? "",
    state: initial?.state ?? "",
    note: initial?.note ?? "",
  });
  const [label, setLabel] = useState<AddressLabel>(initial?.label ?? "home");
  const [isDefault, setIsDefault] = useState(initial?.isDefault ?? false);
  // Members save by default; a guest's address stays off the device unless they ask for it.
  const [remember, setRemember] = useState(initial ? initial.id !== null : Boolean(user));
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [locating, setLocating] = useState(false);
  // What the customer typed themselves is never overwritten by the map.
  const touched = useRef(new Set<keyof Fields>(initial ? FROM_MAP : []));

  const set = (key: keyof Fields, value: string) => {
    touched.current.add(key);
    setFields((f) => ({ ...f, [key]: value }));
  };
  const fill = (found: FoundPlace, everything: boolean) => {
    setFields((f) => {
      const next = { ...f };
      for (const key of FROM_MAP) {
        if (!everything && touched.current.has(key)) continue;
        // A new spot replaces what the last one filled in, even with nothing; the street is kept
        // rather than blanked.
        if (found[key] || key !== "line") next[key] = found[key];
      }
      if (everything && found.building) next.building = found.building;
      return next;
    });
    if (everything) for (const key of FROM_MAP) touched.current.delete(key);
  };

  // Moving the pin looks up the street under it. Only the position is sent.
  const lookUp = useServerFn(lookUpPosition);
  const lookups = useRef(0);
  const moveTo = (next: Point) => {
    setPoint(next);
    lookups.current += 1;
    const mine = lookups.current;
    void lookUp({ data: next })
      .then((result) => {
        if (result.place && mine === lookups.current) fill(result.place, false);
      })
      .catch(() => undefined);
  };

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
        moveTo({ lat: found.coords.latitude, lng: found.coords.longitude });
      },
      () => {
        setLocating(false);
        toast(t("locationBlocked"));
      },
      // The customer asked for where they are now, so an earlier reading is not reused.
      { timeout: 10_000, maximumAge: 0 },
    );
  };

  // Search waits for a pause in typing and at least three characters; only the typed text is sent.
  const [typed, setTyped] = useState("");
  const [query, setQuery] = useState("");
  useEffect(() => {
    const text = typed.trim();
    const timer = window.setTimeout(() => setQuery(text.length >= 3 ? text : ""), SEARCH_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [typed]);
  const search = useServerFn(searchAddress);
  const results = useQuery({
    queryKey: ["address-search", query],
    queryFn: async () => {
      const { places } = await inTime(search({ data: { query } }));
      if (!places) throw new Error("The address search is not available");
      return places;
    },
    enabled: query !== "",
    staleTime: 10 * 60_000,
    retry: false,
  });
  const searching = useLoad(results);
  const choose = (found: FoundPlace) => {
    lookups.current += 1;
    setPoint({ lat: found.lat, lng: found.lng });
    fill(found, true);
    setTyped("");
    setQuery("");
  };

  const quote = quoter(point);
  const phoneOk = toMyMobile(fields.phone) !== null;
  const lineOk = fields.line.trim().length >= 3;
  const postcodeOk = /^(\d{5})?$/.test(fields.postcode.trim());
  const ready =
    point !== null &&
    quote?.ok === true &&
    fields.name.trim() !== "" &&
    phoneOk &&
    lineOk &&
    postcodeOk;

  const submit = async () => {
    setTried(true);
    if (!ready || !point) return;
    setSaving(true);
    try {
      const place: DeliveryPlace = {
        id: initial?.id ?? null,
        label,
        name: fields.name.trim(),
        phone: fields.phone.trim(),
        line: fields.line.trim(),
        building: fields.building.trim(),
        unit: fields.unit.trim(),
        postcode: fields.postcode.trim(),
        city: fields.city.trim(),
        state: fields.state.trim(),
        note: fields.note.trim(),
        lat: point.lat,
        lng: point.lng,
        isDefault: remember && isDefault,
      };
      const result = await saveAddress(place, remember);
      if (result.ok) {
        if (result.place.id) toast.success(t("addressSaved"));
        onDone(result.place, result.place.id !== null);
      } else {
        const message = {
          contact_required: "contactRequired",
          address_required: "addressRequired",
          too_many_addresses: "tooManyAddresses",
          failed: "addressFailed",
        } as const;
        toast.error(t(message[result.error]));
      }
    } catch {
      toast.error(t("addressFailed"));
    } finally {
      setSaving(false);
    }
  };

  const found = results.data;

  return (
    <form
      noValidate
      data-testid="address-form"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      className="space-y-3 px-4"
    >
      <h2 className="text-sm font-bold">{t(initial ? "editAddress" : "newAddress")}</h2>

      <button
        type="button"
        onClick={locate}
        disabled={locating}
        className="flex h-10 w-full items-center justify-center gap-2 rounded-full bg-card text-xs font-bold text-ink shadow-xs disabled:opacity-60"
      >
        <LocateFixed className="h-4 w-4" />
        {locating ? t("locating") : t("useMyLocation")}
      </button>

      <div>
        <label className="relative block">
          <span className="sr-only">{t("addressSearch")}</span>
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            maxLength={80}
            autoComplete="off"
            placeholder={t("addressSearch")}
            className="h-10 w-full min-w-0 rounded-full border border-input bg-card pr-4 pl-9 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        {query !== "" && (
          <div
            className="mt-2 rounded-xl bg-card p-2 text-xs shadow-xs"
            data-testid="address-results"
          >
            {!found ? (
              <LoadNote
                load={searching}
                loading={t("searching")}
                failed={t("searchUnavailable")}
                className="px-2 py-2"
              />
            ) : found.length === 0 ? (
              <p className="px-2 py-1 text-muted-foreground">{t("noAddressFound")}</p>
            ) : (
              <ul>
                {found.map((place) => (
                  <li key={`${place.lat},${place.lng},${place.title}`}>
                    <button
                      type="button"
                      onClick={() => choose(place)}
                      data-testid="address-result"
                      className="block w-full rounded-lg px-2 py-1.5 text-left hover:bg-muted"
                    >
                      <span className="block truncate font-bold text-ink">{place.title}</span>
                      <span className="block truncate text-muted-foreground">{place.subtitle}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div>
        <MapArea failed={t("mapFailed")}>
          <AddressMap point={point} label={t("deliverTo")} onMove={moveTo} />
        </MapArea>
        <p className="mt-1 text-[11px] text-muted-foreground">{t("mapHint")}</p>
        <div
          data-testid="address-coverage"
          className={cn(
            "mt-2 rounded-xl px-3 py-2 text-xs leading-5",
            quote?.ok === false ? "bg-card text-destructive shadow-xs" : "bg-blush-soft text-ink",
          )}
        >
          {!point ? (
            <p>{t("pinMissing")}</p>
          ) : !quote ? (
            <LoadNote
              load={coverage}
              loading={t("checkingCoverage")}
              failed={t("coverageFailed")}
              className="py-1"
            />
          ) : quote.ok ? (
            <p>
              <b>{tn("deliversFrom", pick(quote.branch.name))}</b> ·{" "}
              {tn("kmAway", quote.km.toFixed(1))} · {t("deliveryFee")} {rm(quote.fee)} ·{" "}
              {tn("etaWindow", `${quote.etaMin}–${quote.etaMax}`)}
            </p>
          ) : (
            <>
              <p role="alert">
                {quote.reason === "closed"
                  ? t("noBranchOpen")
                  : tn("outOfRange", deliveryRules?.maxKm ?? 8)}
              </p>
              <Link to="/stores" className="font-bold text-primary underline">
                {t("switchToPickup")}
              </Link>
            </>
          )}
        </div>
      </div>

      <label className="block text-xs">
        {t("streetLabel")}
        <input
          value={fields.line}
          onChange={(e) => set("line", e.target.value)}
          maxLength={120}
          autoComplete="address-line1"
          placeholder={t("streetPlaceholder")}
          aria-invalid={tried && !lineOk}
          className={field}
        />
      </label>
      <label className="block text-xs">
        {t("buildingLabel")}
        <input
          value={fields.building}
          onChange={(e) => set("building", e.target.value)}
          maxLength={80}
          autoComplete="address-line2"
          className={field}
        />
      </label>
      <label className="block text-xs">
        {t("unitLabel")}
        <input
          value={fields.unit}
          onChange={(e) => set("unit", e.target.value)}
          maxLength={40}
          autoComplete="address-line3"
          className={field}
        />
      </label>
      <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-2">
        <label className="block text-xs">
          {t("postcodeLabel")}
          <input
            value={fields.postcode}
            onChange={(e) => set("postcode", e.target.value)}
            maxLength={5}
            inputMode="numeric"
            autoComplete="postal-code"
            aria-invalid={tried && !postcodeOk}
            className={field}
          />
        </label>
        <label className="block text-xs">
          {t("cityLabel")}
          <input
            value={fields.city}
            onChange={(e) => set("city", e.target.value)}
            maxLength={60}
            autoComplete="address-level2"
            className={field}
          />
        </label>
      </div>
      <label className="block text-xs">
        {t("stateLabel")}
        <input
          value={fields.state}
          onChange={(e) => set("state", e.target.value)}
          maxLength={60}
          autoComplete="address-level1"
          className={field}
        />
      </label>

      <label className="block text-xs">
        {t("recipientName")}
        <input
          value={fields.name}
          onChange={(e) => set("name", e.target.value)}
          maxLength={60}
          autoComplete="name"
          placeholder={t("recipientPlaceholder")}
          className={field}
        />
      </label>
      <label className="block text-xs">
        {t("phoneLabel")}
        <input
          value={fields.phone}
          onChange={(e) => set("phone", e.target.value)}
          type="tel"
          inputMode="tel"
          maxLength={20}
          autoComplete="tel"
          placeholder="012-345 6789"
          aria-invalid={tried && !phoneOk}
          className={field}
        />
      </label>
      <label className="block text-xs">
        {t("addressNoteLabel")}
        <textarea
          value={fields.note}
          onChange={(e) => set("note", e.target.value)}
          maxLength={200}
          rows={2}
          placeholder={t("addressNotePlaceholder")}
          className={cn(field, "resize-none")}
        />
      </label>

      <div>
        <p className="text-xs font-bold" id="address-label-title">
          {t("addressLabelTitle")}
        </p>
        <div role="radiogroup" aria-labelledby="address-label-title" className="mt-2 flex gap-2">
          {ADDRESS_LABELS.map((l) => (
            <button
              key={l}
              type="button"
              role="radio"
              aria-checked={label === l}
              onClick={() => setLabel(l)}
              className={chip(label === l)}
            >
              {t(l)}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2 rounded-xl bg-card px-3 py-2 text-xs shadow-xs">
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={remember}
            // A saved address stays saved while it is being changed. One chosen before signing in is
            // not in the account yet, so the member still decides.
            disabled={Boolean(user) && addresses.some((a) => a.id === initial?.id)}
            onChange={(e) => setRemember(e.target.checked)}
            className="mt-0.5 h-4 w-4 accent-primary"
          />
          <span className="min-w-0">
            <span className="font-bold text-ink">
              {t(user ? "saveToAccount" : "rememberOnDevice")}
            </span>
            {!user && <span className="block text-muted-foreground">{t("rememberHint")}</span>}
          </span>
        </label>
        {remember && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(e) => setIsDefault(e.target.checked)}
              className="h-4 w-4 accent-primary"
            />
            <span>{t("setDefault")}</span>
          </label>
        )}
      </div>

      {tried && !ready && (
        <p role="alert" data-testid="address-error" className="text-xs text-destructive">
          {!point
            ? t("pinMissing")
            : !quote
              ? t(
                  coverage.state === "offline"
                    ? "loadOffline"
                    : coverage.state === "failed"
                      ? "coverageFailed"
                      : "checkingCoverage",
                )
              : !quote.ok
                ? t(quote.reason === "closed" ? "noBranchOpen" : "outOfRangeShort")
                : !lineOk
                  ? t("streetRequired")
                  : !postcodeOk
                    ? t("postcodeInvalid")
                    : fields.name.trim() === ""
                      ? t("contactRequired")
                      : t("phoneInvalid")}
        </p>
      )}

      <div
        className={cn("grid gap-3", onCancel ? "grid-cols-[auto_minmax(0,1fr)]" : "grid-cols-1")}
      >
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-border px-5 py-2.5 text-sm text-foreground/80"
          >
            {t("back")}
          </button>
        )}
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {saving ? t("savingAddress") : t("deliverHere")}
        </button>
      </div>
    </form>
  );
}
