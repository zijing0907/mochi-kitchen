import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { Minus, Plus } from "lucide-react";
import { useState, useEffect } from "react";

import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { useNow } from "@/hooks/use-now";
import { useAuth } from "@/lib/auth";
import { cartTotal, parseLineKey, unitPrice } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import { allDishes, choiceNames, type DeliveryWhen, type Mode } from "@/lib/menu";
import { useCollectLabel, useOrderPlace } from "@/lib/order-label";
import {
  DELIVERY_PREFS,
  deliveryCharge,
  deliveryTotals,
  formatAddress,
  type DeliveryDetails,
  type DeliveryPlace,
  type DeliveryPref,
  type DeliveryQuote,
  type DeliveryRules,
} from "@/lib/delivery";
import type { PickupDetails } from "@/lib/order-types";
import {
  asapCollectAt,
  money,
  mytTime,
  pickupSlots,
  rm,
  toMyMobile,
  unavailableLines,
  type Branch,
} from "@/lib/pickup";
import { priceCart, type Coupon } from "@/lib/pricing";
import { bestCoupon, couponAvailable, couponSavings, pointsFor } from "@/lib/membership";
import { useMembershipRules } from "@/lib/use-membership";
import { accountKey, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const chip = (active: boolean) =>
  cn(
    "rounded-full border px-3 py-1.5 text-xs disabled:opacity-50",
    active ? "border-primary bg-secondary font-bold text-ink" : "border-border text-foreground/80",
  );
const field =
  "mt-1 w-full min-w-0 rounded-2xl border border-input bg-card px-4 py-2 text-sm font-normal outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

type OkQuote = Extract<DeliveryQuote, { ok: true }>;

/** Review the cart, change quantities, pick a time and a coupon, and place the order. */
export function CheckoutSheet({
  open,
  mode,
  branch,
  delivery,
  placing,
  onClose,
  onPlace,
  onPlacePickup,
  onPlaceDelivery,
}: {
  open: boolean;
  mode: Mode;
  /** The branch making the order: the one at the table, picked up from, or delivering. */
  branch: Branch | null;
  /** Delivery only: where to, what the preview says it costs, and the rules behind it. */
  delivery: { place: DeliveryPlace; quote: OkQuote; rules: DeliveryRules } | null;
  placing: boolean;
  onClose: () => void;
  onPlace: (when: DeliveryWhen, couponId: string | null) => void;
  onPlacePickup: (details: PickupDetails, couponId: string | null) => void;
  onPlaceDelivery: (details: DeliveryDetails, couponId: string | null) => void;
}) {
  const { t } = useI18n();
  const { dining } = useStore();
  const { user } = useAuth();
  const qc = useQueryClient();
  useEffect(() => {
    if (open && user) void qc.invalidateQueries({ queryKey: accountKey(user.id) });
  }, [open, user?.id, qc]);
  const orderPlace = useOrderPlace();
  const dinein = mode === "dinein";

  return (
    <BottomSheet
      open={open}
      onClose={onClose}
      title={`${t("yourOrder")} · ${orderPlace(mode, dinein ? (dining?.tableNo ?? null) : null)}`}
    >
      {mode === "pickup" && branch ? (
        <PickupCheckout branch={branch} placing={placing} onPlace={onPlacePickup} />
      ) : mode === "delivery" && delivery ? (
        <DeliveryCheckout {...delivery} placing={placing} onPlace={onPlaceDelivery} />
      ) : dinein ? (
        <CounterCheckout branch={branch} placing={placing} onPlace={onPlace} />
      ) : null}
    </BottomSheet>
  );
}

/** Dine-in: a round on the customer's bill, paid at the counter. */
function CounterCheckout({
  branch,
  placing,
  onPlace,
}: {
  branch: Branch | null;
  placing: boolean;
  onPlace: (when: DeliveryWhen, couponId: string | null) => void;
}) {
  const { t, tn } = useI18n();
  const { user } = useAuth();
  const { cart, coupons, bill, membership } = useStore();
  const { data: memberRules } = useMembershipRules();
  // One coupon per dining session: once this bill has one, no other can be chosen.
  const couponSpent = bill?.couponUsed === true;
  const [couponId, setCouponId] = useState<string | null | undefined>(undefined);

  const subtotal = cartTotal(cart, allDishes);
  const unused = couponSpent ? [] : (coupons ?? []).filter((c) => couponAvailable(c));
  // A coupon stays chosen only while the order still reaches its minimum spend.
  const lines = priceCart(cart, allDishes)?.lines ?? [];
  const chosen = selectCoupon(unused, couponId, subtotal, "dinein", lines);
  const discount = chosen ? couponSavings(chosen, subtotal, "dinein", lines).product : 0;
  const total = Math.max(subtotal - discount, 0);
  const multiplier = memberRules?.tiers.find((t) => t.code === membership?.tier)?.multiplier ?? 1;
  const blocked = unavailableLines(cart, branch?.unavailable ?? []);

  return (
    <>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <CartLines blocked={blocked} />

        <p
          data-testid="pay-at-counter"
          className="mt-4 rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink"
        >
          <b>{t("payAtCounter")}</b> · {t("payAtCounterHint")}
        </p>

        <CouponPicker
          mode="dinein"
          lines={lines}
          unused={unused}
          chosen={chosen}
          subtotal={subtotal}
          spent={couponSpent}
          onChoose={setCouponId}
        />

        <dl className="mt-4 space-y-1 text-xs text-muted-foreground">
          <Totals subtotal={subtotal} discount={discount} />
          {user && total > 0 && (
            <div className="flex justify-between">
              <dt>{t("points")}</dt>
              <dd data-testid="checkout-pending-points">
                {tn("pendingPoints", pointsFor(total, multiplier))}
              </dd>
            </div>
          )}
        </dl>
      </div>

      <Footer total={total}>
        <button
          type="button"
          disabled={placing || blocked.length > 0}
          onClick={() => onPlace("asap", chosen?.id ?? null)}
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {placing ? t("placing") : t("placeOrder")}
        </button>
      </Footer>
    </>
  );
}

/** Pick-up: the branch, when to collect, who collects, then payment before the order is confirmed. */
function PickupCheckout({
  branch,
  placing,
  onPlace,
}: {
  branch: Branch;
  placing: boolean;
  onPlace: (details: PickupDetails, couponId: string | null) => void;
}) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const { cart, coupons, displayName, contactName, phone: savedPhone, membership } = useStore();
  const { data: memberRules } = useMembershipRules();
  const collectLabel = useCollectLabel();
  // The sheet only opens in the browser, so the clock is always available here.
  const now = useNow() ?? Date.now();
  const asap = asapCollectAt(branch, now);
  const slots = pickupSlots(branch, now);

  const [when, setWhen] = useState<"asap" | "scheduled">(() =>
    asapCollectAt(branch, Date.now()) === null ? "scheduled" : "asap",
  );
  const [day, setDay] = useState<"today" | "tomorrow">(() =>
    pickupSlots(branch, Date.now()).today.length > 0 ? "today" : "tomorrow",
  );
  const [slot, setSlot] = useState<number | null>(null);
  // What the customer typed. Until then the current customer's own details are shown, never a copy.
  const [typedName, setName] = useState<string | null>(null);
  const [typedPhone, setPhone] = useState<string | null>(null);
  const name = typedName ?? displayName ?? contactName ?? "";
  const phone = typedPhone ?? savedPhone ?? "";
  const [remarks, setRemarks] = useState("");
  const [couponId, setCouponId] = useState<string | null | undefined>(undefined);
  const [tried, setTried] = useState(false);

  const subtotal = cartTotal(cart, allDishes);
  const unused = (coupons ?? []).filter((c) => couponAvailable(c));
  const lines = priceCart(cart, allDishes)?.lines ?? [];
  const chosen = selectCoupon(unused, couponId, subtotal, "pickup", lines);
  const discount = chosen ? couponSavings(chosen, subtotal, "pickup", lines).product : 0;
  const total = Math.max(subtotal - discount, 0);
  const multiplier = memberRules?.tiers.find((t) => t.code === membership?.tier)?.multiplier ?? 1;

  const daySlots = slots[day];
  // A time that has passed while the sheet was open is no longer chosen.
  const chosenSlot = slot !== null && daySlots.includes(slot) ? slot : null;
  const collectAt = when === "asap" ? asap : chosenSlot;
  const blocked = unavailableLines(cart, branch.unavailable);
  const phoneOk = toMyMobile(phone) !== null;
  const ready = collectAt !== null && name.trim() !== "" && phoneOk && blocked.length === 0;

  const pay = () => {
    setTried(true);
    if (!ready) return;
    onPlace(
      {
        branchId: branch.id,
        when,
        collectAt: when === "scheduled" ? chosenSlot : null,
        name: name.trim(),
        phone: phone.trim(),
        remarks: remarks.trim(),
      },
      chosen?.id ?? null,
    );
  };

  return (
    <>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <section
          data-testid="checkout-branch"
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-xl bg-blush-soft px-3 py-2 text-ink"
        >
          <div className="min-w-0">
            <p className="text-[11px]">{t("pickupStore")}</p>
            <p className="truncate text-sm font-bold">{pick(branch.name)}</p>
            <p className="text-[11px] leading-4">{pick(branch.address)}</p>
          </div>
          <Link to="/stores" className="shrink-0 text-xs font-bold text-primary underline">
            {t("changeStore")}
          </Link>
        </section>

        <CartLines blocked={blocked} />

        <div className="mt-4">
          <p className="text-xs font-bold" id="pickup-time-label">
            {t("pickupTime")}
          </p>
          <div role="radiogroup" aria-labelledby="pickup-time-label" className="mt-2 flex gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={when === "asap"}
              disabled={asap === null}
              onClick={() => setWhen("asap")}
              className={chip(when === "asap")}
            >
              {t("whenAsap")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={when === "scheduled"}
              onClick={() => setWhen("scheduled")}
              className={chip(when === "scheduled")}
            >
              {t("whenScheduled")}
            </button>
          </div>

          {when === "asap" ? (
            <p className="mt-2 text-xs text-muted-foreground" data-testid="asap-estimate">
              {asap === null
                ? t("asapClosed")
                : `${tn("prepTime", branch.prepMinutes)} · ${tn("readyAbout", mytTime(asap))}`}
            </p>
          ) : (
            <>
              <div role="radiogroup" aria-label={t("pickupTime")} className="mt-2 flex gap-2">
                {(["today", "tomorrow"] as const).map((d) => (
                  <button
                    key={d}
                    type="button"
                    role="radio"
                    aria-checked={day === d}
                    onClick={() => setDay(d)}
                    className={chip(day === d)}
                  >
                    {t(d)}
                  </button>
                ))}
              </div>
              {daySlots.length === 0 ? (
                <p className="mt-2 text-xs text-muted-foreground">{t("noSlots")}</p>
              ) : (
                <div
                  role="radiogroup"
                  aria-label={t(day)}
                  data-testid="pickup-slots"
                  className="mt-2 flex max-h-28 flex-wrap gap-2 overflow-y-auto"
                >
                  {daySlots.map((at) => (
                    <button
                      key={at}
                      type="button"
                      role="radio"
                      aria-checked={chosenSlot === at}
                      onClick={() => setSlot(at)}
                      className={chip(chosenSlot === at)}
                    >
                      {mytTime(at)}
                    </button>
                  ))}
                </div>
              )}
              {tried && chosenSlot === null && daySlots.length > 0 && (
                <p role="alert" className="mt-2 text-xs text-destructive">
                  {t("slotGone")}
                </p>
              )}
            </>
          )}
          {collectAt !== null && (
            <p className="mt-2 text-xs font-bold text-ink" data-testid="collect-time">
              {tn("collectAt", collectLabel(collectAt, now))}
            </p>
          )}
        </div>

        <div className="mt-4 space-y-2">
          <p className="text-xs font-bold">{t("yourDetails")}</p>
          <label className="block text-xs">
            {t("nameLabel")}
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={60}
              autoComplete="name"
              placeholder={t("namePlaceholder")}
              className={field}
            />
          </label>
          <label className="block text-xs">
            {t("phoneLabel")}
            <input
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              type="tel"
              inputMode="tel"
              maxLength={20}
              autoComplete="tel"
              placeholder="012-345 6789"
              aria-invalid={tried && !phoneOk}
              className={field}
            />
          </label>
          {tried && (name.trim() === "" || !phoneOk) && (
            <p role="alert" className="text-xs text-destructive">
              {name.trim() === "" ? t("contactRequired") : t("phoneInvalid")}
            </p>
          )}
          <label className="block text-xs">
            {t("remarksLabel")}
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder={t("remarksPlaceholder")}
              className={cn(field, "resize-none")}
            />
          </label>
        </div>

        <CouponPicker
          mode="pickup"
          lines={lines}
          unused={unused}
          chosen={chosen}
          subtotal={subtotal}
          spent={false}
          onChoose={setCouponId}
        />

        <dl className="mt-4 space-y-1 text-xs text-muted-foreground">
          <Totals subtotal={subtotal} discount={discount} />
          {user && total > 0 && (
            <div className="flex justify-between">
              <dt>{t("points")}</dt>
              <dd data-testid="checkout-pending-points">
                {tn("pointsAfterPickup", pointsFor(total, multiplier))}
              </dd>
            </div>
          )}
        </dl>
      </div>

      <Footer total={total}>
        <button
          type="button"
          disabled={placing}
          onClick={pay}
          data-testid="pay-button"
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {placing ? t("placing") : tn("payNow", rm(total))}
        </button>
      </Footer>
    </>
  );
}

/**
 * Delivery: where to, how to hand it over, the fee, then payment before the order is confirmed.
 * Every amount here is a preview; the server works the order out again from the address and the cart.
 */
function DeliveryCheckout({
  place,
  quote,
  rules,
  placing,
  onPlace,
}: {
  place: DeliveryPlace;
  quote: OkQuote;
  rules: DeliveryRules;
  placing: boolean;
  onPlace: (details: DeliveryDetails, couponId: string | null) => void;
}) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const { cart, coupons, membership } = useStore();
  const { data: memberRules } = useMembershipRules();
  const [pref, setPref] = useState<DeliveryPref>("hand");
  const [remarks, setRemarks] = useState(place.note);
  const [couponId, setCouponId] = useState<string | null | undefined>(undefined);

  const subtotal = cartTotal(cart, allDishes);
  const unused = (coupons ?? []).filter((c) => couponAvailable(c));
  const lines = priceCart(cart, allDishes)?.lines ?? [];
  // Minimum spend and automatic free delivery use the pre-discount subtotal.
  const charge = deliveryCharge(subtotal, quote.fee, rules);
  const chosen = selectCoupon(unused, couponId, subtotal, "delivery", lines, charge.fee);
  const saving = chosen
    ? couponSavings(chosen, subtotal, "delivery", lines, charge.fee)
    : { product: 0, fee: 0 };
  const discount = saving.product;
  const payableFee = charge.fee - saving.fee;
  const { total, points } = deliveryTotals(subtotal, discount, payableFee);
  const multiplier = memberRules?.tiers.find((t) => t.code === membership?.tier)?.multiplier ?? 1;
  const blocked = unavailableLines(cart, quote.branch.unavailable);
  const ready = blocked.length === 0 && charge.toMinimum === 0;

  return (
    <>
      <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-3">
        <section
          data-testid="checkout-address"
          className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-xl bg-blush-soft px-3 py-2 text-ink"
        >
          <div className="min-w-0">
            <p className="text-[11px]">
              {t("deliverTo")} · {t(place.label)}
            </p>
            <p className="truncate text-sm font-bold">
              {place.name} · {place.phone}
            </p>
            <p className="text-[11px] leading-4">{formatAddress(place)}</p>
          </div>
          <Link
            to="/delivery-address"
            className="shrink-0 text-xs font-bold text-primary underline"
          >
            {t("changeAddress")}
          </Link>
        </section>
        <p className="mt-2 text-xs text-ink" data-testid="checkout-eta">
          <b>{tn("deliversFrom", pick(quote.branch.name))}</b> · {t("deliverAsap")} ·{" "}
          {tn("etaWindow", `${quote.etaMin}–${quote.etaMax}`)}
        </p>

        <CartLines blocked={blocked} />

        <div className="mt-4">
          <p className="text-xs font-bold" id="delivery-pref-label">
            {t("deliveryPref")}
          </p>
          <div
            role="radiogroup"
            aria-labelledby="delivery-pref-label"
            className="mt-2 flex flex-wrap gap-2"
          >
            {DELIVERY_PREFS.map((p) => (
              <button
                key={p}
                type="button"
                role="radio"
                aria-checked={pref === p}
                onClick={() => setPref(p)}
                className={chip(pref === p)}
              >
                {t(p)}
              </button>
            ))}
          </div>
          <label className="mt-3 block text-xs">
            {t("addressNoteLabel")}
            <textarea
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder={t("addressNotePlaceholder")}
              className={cn(field, "resize-none")}
            />
          </label>
        </div>

        <CouponPicker
          mode="delivery"
          lines={lines}
          fee={charge.fee}
          unused={unused}
          chosen={chosen}
          subtotal={subtotal}
          spent={false}
          onChoose={setCouponId}
        />

        <dl className="mt-4 space-y-1 text-xs text-muted-foreground">
          <Totals subtotal={subtotal} discount={discount} />
          <div className="flex justify-between">
            <dt>
              {t("deliveryFee")} · {tn("kmAway", quote.km.toFixed(1))}
            </dt>
            <dd data-testid="checkout-delivery-fee">
              {charge.free || saving.fee > 0 ? (
                <>
                  <s className="mr-1">{rm(quote.fee)}</s>
                  <b className="text-primary">{t("freeDelivery")}</b>
                </>
              ) : (
                rm(payableFee)
              )}
            </dd>
          </div>
          {user && points > 0 && (
            <div className="flex justify-between">
              <dt>{t("points")}</dt>
              <dd data-testid="checkout-pending-points">
                {tn("pointsAfterDelivery", pointsFor(points, multiplier))}
              </dd>
            </div>
          )}
        </dl>
        {charge.toMinimum > 0 && (
          <p role="alert" data-testid="checkout-minimum" className="mt-2 text-xs text-destructive">
            {tn("addMoreForMin", rm(charge.toMinimum))}
          </p>
        )}
      </div>

      <Footer total={total}>
        <button
          type="button"
          disabled={placing || !ready}
          onClick={() => onPlace({ place, pref, remarks: remarks.trim() }, chosen?.id ?? null)}
          data-testid="pay-button"
          className="rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-60"
        >
          {placing ? t("placing") : tn("payNow", rm(total))}
        </button>
      </Footer>
    </>
  );
}

/** What is in the cart. `blocked` are the lines the branch does not sell: they have to go first. */
function CartLines({ blocked }: { blocked: readonly string[] }) {
  const { t, pick } = useI18n();
  const { cart, add, remove } = useStore();
  return (
    <>
      <ul>
        {Object.entries(cart).map(([key, qty]) => {
          const { dishId, choices } = parseLineKey(key);
          const dish = allDishes.find((d) => d.id === dishId);
          if (!dish) return null;
          const name = pick(dish.name);
          const options = choiceNames(dish, choices).map(pick).join(" · ");
          const off = blocked.includes(key);
          return (
            <li
              key={key}
              data-testid="checkout-line"
              className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 border-b border-border py-2.5"
            >
              <img
                src={dish.image}
                alt=""
                className={cn("h-12 w-12 rounded-md object-cover", off && "opacity-50")}
              />
              <div className="min-w-0">
                <p className="truncate text-sm font-bold">{name}</p>
                {options && <p className="truncate text-[11px] text-muted-foreground">{options}</p>}
                {off ? (
                  <p className="text-[11px] font-bold text-destructive">{t("notAtBranch")}</p>
                ) : (
                  <p className="text-sm font-extrabold">{rm(unitPrice(dish, choices))}</p>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => remove(key)}
                  aria-label={`${t("remove")} ${name}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full border border-primary text-primary"
                >
                  <Minus className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
                <span className="min-w-4 text-center text-sm font-bold">{qty}</span>
                <button
                  type="button"
                  onClick={() => add(key)}
                  disabled={off}
                  aria-label={`${t("add")} ${name}`}
                  className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
                >
                  <Plus className="h-3.5 w-3.5" strokeWidth={3} />
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {blocked.length > 0 && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {t("cartHasUnavailable")}
        </p>
      )}
    </>
  );
}

function CouponPicker({
  mode,
  lines,
  fee = 0,
  unused,
  chosen,
  subtotal,
  spent,
  onChoose,
}: {
  mode: string;
  lines: import("@/lib/pricing").OrderLine[];
  fee?: number;
  unused: Coupon[];
  chosen: Coupon | null;
  subtotal: number;
  /** Dine-in only: this visit's one coupon has already been used. */
  spent: boolean;
  onChoose: (id: string | null) => void;
}) {
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const { loads } = useStore();
  return (
    <div className="mt-4">
      <p className="text-xs font-bold">{t("coupon")}</p>
      {spent ? (
        <p data-testid="coupon-spent" className="mt-2 text-xs text-muted-foreground">
          {t("sessionCouponUsed")}
        </p>
      ) : !user ? (
        <Link
          to="/auth"
          search={{ redirect: "/menu" }}
          className="mt-2 inline-block text-xs text-primary underline"
        >
          {t("signInForCoupons")}
        </Link>
      ) : loads.orders.state !== "ready" ? (
        <LoadNote load={loads.orders} failed={t("couponsFailed")} className="mt-2" />
      ) : unused.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{t("noCoupons")}</p>
      ) : (
        <div role="radiogroup" aria-label={t("coupon")} className="mt-2 space-y-2">
          <p className="text-[11px] text-muted-foreground">{t("bestCouponHint")}</p>
          <button
            type="button"
            role="radio"
            aria-checked={chosen === null}
            onClick={() => onChoose(null)}
            className={chip(chosen === null)}
          >
            {t("noCoupon")}
          </button>
          {unused.map((c) => {
            const saving = couponSavings(c, subtotal, mode, lines, fee);
            const usable = saving.product + saving.fee > 0;
            const active = chosen?.id === c.id;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={!usable}
                data-testid="coupon-option"
                onClick={() => onChoose(c.id)}
                className={cn(
                  "grid w-full grid-cols-[auto_minmax(0,1fr)] items-center gap-3 rounded-xl border border-dashed px-3 py-2 text-left",
                  active ? "border-primary bg-secondary" : "border-border bg-background",
                  !usable && "opacity-50",
                )}
              >
                <span className="font-hand text-xl text-primary">
                  {c.title ? pick(c.title) : tn("couponOff", c.amountOff)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-xs font-bold">
                    {tn("couponMin", c.minSpend)}
                  </span>
                  {!usable && (
                    <span className="block truncate text-[11px] text-muted-foreground">
                      {c.minSpend > subtotal
                        ? tn("couponNeed", c.minSpend - subtotal)
                        : t("couponNotUsable")}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function Totals({ subtotal, discount }: { subtotal: number; discount: number }) {
  const { t } = useI18n();
  return (
    <>
      <div className="flex justify-between">
        <dt>{t("subtotal")}</dt>
        <dd data-testid="checkout-subtotal">{rm(subtotal)}</dd>
      </div>
      {discount > 0 && (
        <div className="flex justify-between text-primary">
          <dt>{t("discount")}</dt>
          <dd data-testid="checkout-discount">−{rm(discount)}</dd>
        </div>
      )}
    </>
  );
}

function Footer({ total, children }: { total: number; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border px-4 py-3">
      <p className="truncate">
        <span className="mr-2 text-xs text-muted-foreground">{t("total")}</span>
        <span className="text-xs font-extrabold">RM </span>
        <span className="text-2xl font-extrabold" data-testid="checkout-total">
          {money(total)}
        </span>
      </p>
      {children}
    </div>
  );
}

function selectCoupon(
  coupons: Coupon[],
  selection: string | null | undefined,
  subtotal: number,
  mode: string,
  lines: import("@/lib/pricing").OrderLine[],
  fee = 0,
): Coupon | null {
  if (selection === undefined) return bestCoupon(coupons, subtotal, mode, lines, fee);
  const chosen = coupons.find((c) => c.id === selection);
  if (!chosen) return null;
  const saving = couponSavings(chosen, subtotal, mode, lines, fee);
  return saving.product + saving.fee > 0 ? chosen : null;
}
