import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, MapPin, Minus, Plus } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import bearIcon from "@/assets/avatar.webp";
import bannerArt from "@/assets/banner.webp";
import { CheckoutSheet } from "@/components/CheckoutSheet";
import { LoadNote } from "@/components/LoadNote";
import { OptionSheet } from "@/components/OptionSheet";
import { PageHeader } from "@/components/PageHeader";
import { PaymentSheet } from "@/components/PaymentSheet";
import { useNow } from "@/hooks/use-now";
import { cartCount, cartTotal, dishCount, lineKey } from "@/lib/cart";
import { BottomSheet } from "@/components/BottomSheet";
import { useI18n } from "@/lib/i18n";
import {
  allDishes,
  categories,
  ONLINE_MODES,
  toOnlineMode,
  toTable,
  type DeliveryWhen,
  type Dish,
} from "@/lib/menu";
import { deliveryCharge, type DeliveryDetails } from "@/lib/delivery";
import { useQuoteLoad, useQuoter } from "@/lib/delivery-quote";
import { READY } from "@/lib/load";
import { useOrderPlace } from "@/lib/order-label";
import { useOrderStart } from "@/lib/order-mode";
import type { Order, PickupDetails, PlaceOrderResult } from "@/lib/order-types";
import { branchStatus, clockLabel, money, rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";
import { tooMany } from "@/lib/too-many";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/menu")({
  validateSearch: (search: Record<string, unknown>): { mode?: string; table?: string } => {
    const mode = search["mode"];
    // A table's QR code opens this page with the table in the address. A bare number is read as one.
    // The code is only checked on the server, so an unknown one can be answered with a notice.
    const raw = search["table"];
    const table = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw : "";
    return {
      ...(typeof mode === "string" ? { mode } : {}),
      ...(table ? { table: table.slice(0, 64) } : {}),
    };
  },
  head: () => ({
    meta: [
      { title: "Menu — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Browse the bakery, coffee, tea, cake and rice menu and order for pick-up, delivery or at your table.",
      },
      { property: "og:title", content: "Menu — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Browse the bakery, coffee, tea, cake and rice menu and order for pick-up, delivery or at your table.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MenuPage,
});

const HEADER = 48;
/** How close, in pixels, counts as having got there when the list scrolls. */
const NEAR = 24;

function MenuPage() {
  const { t, tn, pick } = useI18n();
  const orderPlace = useOrderPlace();
  const search = Route.useSearch();
  const queryClient = useQueryClient();
  const navigate = Route.useNavigate();
  const goTo = useNavigate();
  const {
    cart,
    placeOrder,
    placePickup,
    placeDelivery,
    dining,
    tableBranch,
    loaded,
    enterTable,
    branch,
    branchPending,
    deliveryTo,
    deliveryRules,
    orderMode,
    chooseMode,
    setAskingMode,
    loads,
  } = useStore();
  const { openMenu } = useOrderStart();
  const now = useNow();
  const quoter = useQuoter();
  const coverage = useQuoteLoad();
  // At a table every order is a dine-in order. Otherwise it is the type named in the address, or the
  // one picked earlier on this visit. With neither there is no type yet, and none is assumed.
  const named = toOnlineMode(search.mode);
  const mode = dining ? "dinein" : (named ?? orderMode);
  const pickup = mode === "pickup";
  const delivery = mode === "delivery";
  // Which branch delivers to the chosen address, what it costs and when: a preview of what the
  // server decides when the order is placed. Customers never pick the delivery branch.
  const quote = delivery ? quoter(deliveryTo) : null;
  const deliveryBranch = quote?.ok ? quote.branch : null;
  // A remembered store or address is already chosen. Until what belongs to it is here, the customer
  // is told that, and not asked to choose again.
  const needs =
    pickup && branchPending ? loads.branches : delivery && deliveryTo && !quote ? coverage : READY;
  const needsFailed = t(pickup ? "storesFailed" : "coverageFailed");
  const place =
    mode &&
    orderPlace(mode, dining?.tableNo ?? null, pickup ? branch?.id : (deliveryBranch?.id ?? null));
  // The branch making the order, and what it does not sell.
  const maker = dining ? tableBranch : pickup ? branch : deliveryBranch;
  const soldOut = maker?.unavailable ?? [];

  // A scanned table is checked with the server before it is used, then taken out of the address so a
  // reload or a shared link cannot bring it back.
  const scanned = search.table;
  const handled = useRef<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [switchTo, setSwitchTo] = useState<string | null>(null);
  const join = useCallback(
    async (code: string) => {
      setChecking(true);
      const result = await enterTable(code);
      setChecking(false);
      if (result.ok) toast.success(tn("tableJoined", result.tableNo));
      else toast.error(t(result.error));
    },
    [enterTable, t, tn],
  );
  useEffect(() => {
    if (!scanned || !loaded || handled.current === scanned) return;
    handled.current = scanned;
    void navigate({
      to: ".",
      search: (prev) => (prev.mode ? { mode: prev.mode } : {}),
      replace: true,
    });
    const code = toTable(scanned)?.toUpperCase();
    if (!code) toast.error(t("tableUnavailable"));
    // Already at another table: ask first, so a stray scan cannot move the customer.
    else if (dining && dining.table !== code) setSwitchTo(code);
    else void join(code);
  }, [scanned, loaded, dining, join, navigate, t]);
  const entering = checking || Boolean(scanned);
  // Known for sure: the saved choices have been read, no table is being checked, and nothing was picked.
  const undecided = loaded && !entering && mode === null;

  // A type named in the address, by a link or by the switch below, is this visit's pick from now on.
  useEffect(() => {
    if (loaded && !dining && named) chooseMode(named);
  }, [loaded, dining, named, chooseMode]);

  // Arriving without one is the same as tapping Menu. Only on arrival: closing the question leaves the
  // customer free to look around, and a table whose time runs out does not interrupt them.
  const arrived = useRef(false);
  useEffect(() => {
    if (arrived.current || !loaded || entering) return;
    arrived.current = true;
    if (!dining && !named) openMenu({ replace: true });
  }, [loaded, entering, dining, named, openMenu]);

  const [showStore, setShowStore] = useState(false);
  const [choosing, setChoosing] = useState<Dish | null>(null);
  const [reviewing, setReviewing] = useState(false);
  // A checkout belongs to the type it was opened for, so it closes when that ends, like a table's time.
  useEffect(() => setReviewing(false), [mode]);
  const [placing, setPlacing] = useState(false);
  const [paying, setPaying] = useState<Order | null>(null);
  const [active, setActive] = useState(categories[0]?.id ?? "");
  const sections = useRef<Record<string, HTMLElement | null>>({});
  // Where the list stops for a tapped category, and whether the customer has moved the list since.
  const tapped = useRef<{ stop: number; moved: boolean } | null>(null);

  // Highlight the category whose section has reached the top of the list. The list ends before the last
  // ones get there, so they take turns just before its end.
  useEffect(() => {
    const scroller = document.getElementById("app-scroll");
    if (!scroller) return;
    const onScroll = () => {
      const end = scroller.scrollHeight - scroller.clientHeight;
      // An iPhone lets the list be pulled past its end for a moment.
      const at = Math.min(scroller.scrollTop, end);
      // A tapped category stays highlighted until the customer moves the list away from it.
      const tap = tapped.current;
      if (tap && (!tap.moved || Math.abs(at - tap.stop) <= NEAR)) return;
      tapped.current = null;

      const top = scroller.getBoundingClientRect().top + HEADER + NEAR;
      let current = categories[0]?.id ?? "";
      categories.forEach((c, i) => {
        const el = sections.current[c.id];
        const lastTurn = end - at < NEAR * (categories.length - i);
        if (el && (lastTurn || el.getBoundingClientRect().top <= top)) current = c.id;
      });
      setActive(current);
    };
    const onMove = () => {
      if (tapped.current) tapped.current.moved = true;
    };
    const moves = ["touchmove", "wheel", "keydown"];
    scroller.addEventListener("scroll", onScroll, { passive: true });
    for (const move of moves) window.addEventListener(move, onMove, { passive: true });
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      for (const move of moves) window.removeEventListener(move, onMove);
    };
  }, []);

  const jumpTo = (id: string) => {
    const scroller = document.getElementById("app-scroll");
    const el = sections.current[id];
    if (!scroller || !el) return;
    const offset = el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
    const top = scroller.scrollTop + offset - HEADER;
    const end = scroller.scrollHeight - scroller.clientHeight;
    tapped.current = { stop: Math.min(top, end), moved: false };
    scroller.scrollTo({ top, behavior: "smooth" });
    setActive(id);
  };

  const count = cartCount(cart);
  const total = cartTotal(cart, allDishes);
  // Minimum spend and free delivery look at the food in the cart, before any coupon.
  const charge =
    quote?.ok && deliveryRules ? deliveryCharge(total, quote.fee, deliveryRules) : null;
  const deliveryCheckout =
    delivery && deliveryTo && quote?.ok && deliveryRules
      ? { place: deliveryTo, quote, rules: deliveryRules }
      : null;
  const canCheckOut =
    mode !== null &&
    count > 0 &&
    (!pickup || branch !== null) &&
    (!delivery || deliveryCheckout !== null);
  // Emptying the cart ends the checkout, so a dish added later does not bring its sheet back.
  useEffect(() => {
    if (!canCheckOut) setReviewing(false);
  }, [canCheckOut]);
  const noDelivery = quote && !quote.ok ? quote.reason : null;
  const deliveryLine = !delivery
    ? ""
    : !deliveryTo
      ? t("chooseAddressHint")
      : !quote
        ? t("checkingCoverage")
        : quote.ok
          ? `${tn("deliversFrom", pick(quote.branch.name))} · ${tn("etaWindow", `${quote.etaMin}–${quote.etaMax}`)}`
          : quote.reason === "closed"
            ? t("noBranchOpen")
            : t("outOfRangeShort");

  const refuse = (refusal: Extract<PlaceOrderResult, { ok: false }>) => {
    if (refusal.error === "too_many_requests") {
      toast.error(tooMany(tn, refusal.minutes));
      return;
    }
    const { error } = refusal;
    const message = {
      coupon_not_usable: "couponNotUsable",
      session_coupon_used: "sessionCouponUsed",
      table_not_available: "tableUnavailable",
      bill_being_paid: "billPayingNow",
      branch_not_available: "branchUnavailable",
      branch_closed: "branchClosedNow",
      slot_not_available: "slotGone",
      item_unavailable: "itemUnavailable",
      contact_required: "contactRequired",
      address_required: "addressRequired",
      out_of_range: "outOfRangeShort",
      below_minimum: "belowMinimum",
      empty_order: "orderFailed",
      invalid_cart: "orderFailed",
      failed: "orderFailed",
    } as const;
    if (error === "table_not_available") setReviewing(false);
    // The menu changed meanwhile: what is not sold any more is then marked in the cart.
    if (error === "item_unavailable")
      void queryClient.invalidateQueries({ queryKey: ["branches"] });
    toast.error(t(message[error]));
  };

  const send = async (when: DeliveryWhen, couponId: string | null) => {
    setPlacing(true);
    try {
      const result = await placeOrder(when, couponId);
      if (result.ok) {
        setReviewing(false);
        toast.success(t("orderPlaced"));
        // A dine-in round goes on the customer's bill; other orders go to their orders.
        void goTo({ to: result.order.mode === "dinein" ? "/bill" : "/orders" });
      } else refuse(result);
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setPlacing(false);
    }
  };

  // A pick-up order is saved first, then paid; it is only confirmed once the payment goes through.
  const sendPickup = async (details: PickupDetails, couponId: string | null) => {
    setPlacing(true);
    try {
      const result = await placePickup(details, couponId);
      if (result.ok) {
        setReviewing(false);
        setPaying(result.order);
      } else refuse(result);
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setPlacing(false);
    }
  };

  // A delivery order is saved first, then paid, exactly like pick-up.
  const sendDelivery = async (details: DeliveryDetails, couponId: string | null) => {
    setPlacing(true);
    try {
      const result = await placeDelivery(details, couponId);
      if (result.ok) {
        setReviewing(false);
        setPaying(result.order);
      } else refuse(result);
    } catch {
      toast.error(t("orderFailed"));
    } finally {
      setPlacing(false);
    }
  };

  const belowMinimum = delivery && charge !== null && charge.toMinimum > 0;

  return (
    <div className="min-h-full bg-card">
      <PageHeader title={t("orderTitle")} />

      {/* Store info */}
      <section className="px-4 pt-1 pb-2">
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <div className="min-w-0">
            {pickup ? (
              <Link
                to="/stores"
                data-testid="branch-name"
                className="flex items-center text-lg font-extrabold tracking-wide"
              >
                <span className="truncate">
                  {branch ? pick(branch.name) : branchPending ? "MOCHI" : t("chooseStoreFirst")}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </Link>
            ) : delivery ? (
              <Link
                to="/delivery-address"
                data-testid="delivery-address"
                className="flex items-center text-lg font-extrabold tracking-wide"
              >
                <span className="truncate">
                  {deliveryTo ? deliveryTo.building || deliveryTo.line : t("chooseAddressFirst")}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </Link>
            ) : undecided ? (
              <button
                type="button"
                onClick={() => setAskingMode(true)}
                data-testid="choose-mode"
                className="flex max-w-full items-center text-lg font-extrabold tracking-wide"
              >
                <span className="truncate">{t("chooseModeFirst")}</span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </button>
            ) : (
              <p className="flex items-center text-lg font-extrabold tracking-wide">
                <span className="truncate">MOCHI</span>
                <ChevronRight className="h-4 w-4 shrink-0" />
              </p>
            )}
            {(needs.state === "ready" || needs.state === "loading") && (
              <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
                <MapPin className="h-3 w-3 shrink-0" />
                <span className="truncate" data-testid="table-label">
                  {entering
                    ? t("checkingTable")
                    : dining
                      ? t("dineInHint")
                      : undecided
                        ? t("chooseModeHint")
                        : delivery
                          ? deliveryLine
                          : !branch
                            ? t(branchPending ? "loading" : "chooseStoreHint")
                            : now === null
                              ? tn("prepTime", branch.prepMinutes)
                              : `${t(branchStatus(branch, now))} · ${tn("prepTime", branch.prepMinutes)}`}
                </span>
              </p>
            )}
          </div>
          {entering ? null : dining ? (
            // The table comes from its QR code and cannot be changed here.
            <span
              data-testid="dinein-chip"
              className="shrink-0 rounded-md bg-secondary px-2.5 py-1.5 text-sm font-bold text-ink"
            >
              {place}
            </span>
          ) : (
            <div className="flex shrink-0 rounded-md bg-muted p-0.5 text-sm" role="tablist">
              {ONLINE_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() =>
                    void navigate({
                      to: ".",
                      search: (prev) => ({ ...prev, mode: m }),
                      replace: true,
                    })
                  }
                  className={cn(
                    "rounded-sm px-2.5 py-1 whitespace-nowrap",
                    mode === m ? "bg-secondary font-bold text-ink" : "text-foreground/80",
                  )}
                >
                  {t(m)}
                </button>
              ))}
            </div>
          )}
        </div>
        {(needs.state === "failed" || needs.state === "offline") && (
          <LoadNote
            load={needs}
            failed={needsFailed}
            className="mt-3 rounded-xl bg-blush-soft px-4 py-4"
          />
        )}
        {delivery && deliveryTo && quote && (
          <div
            data-testid="delivery-banner"
            className="mt-3 rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink"
          >
            {quote.ok && charge && deliveryRules ? (
              <>
                <p>
                  {t("deliveryFee")}{" "}
                  <b data-testid="banner-fee">{charge.free ? t("freeDelivery") : rm(charge.fee)}</b>{" "}
                  · {tn("kmAway", quote.km.toFixed(1))} ·{" "}
                  {tn("minOrderNote", rm(deliveryRules.minOrder))}
                </p>
                {deliveryRules.freeFrom !== null && (
                  <>
                    <p className="font-bold" data-testid="free-progress">
                      {charge.toFree !== null
                        ? tn("addMoreForFree", rm(charge.toFree))
                        : t("freeUnlocked")}
                    </p>
                    <div
                      role="progressbar"
                      aria-label={tn("freeFromNote", rm(deliveryRules.freeFrom))}
                      aria-valuemin={0}
                      aria-valuemax={deliveryRules.freeFrom}
                      aria-valuenow={Math.min(total, deliveryRules.freeFrom)}
                      className="mt-1 h-1.5 overflow-hidden rounded-full bg-card"
                    >
                      <div
                        className="h-full rounded-full bg-primary transition-[width]"
                        style={{
                          width: `${deliveryRules.freeFrom > 0 ? Math.min((total / deliveryRules.freeFrom) * 100, 100) : 100}%`,
                        }}
                      />
                    </div>
                  </>
                )}
              </>
            ) : noDelivery ? (
              <>
                <p role="alert">
                  {noDelivery === "closed"
                    ? t("noBranchOpen")
                    : tn("outOfRange", deliveryRules?.maxKm ?? 8)}
                </p>
                <p className="flex flex-wrap gap-x-4">
                  <Link to="/stores" className="font-bold text-primary underline">
                    {t("switchToPickup")}
                  </Link>
                  <Link to="/delivery-address" className="text-primary underline">
                    {t("changeAddress")}
                  </Link>
                </p>
              </>
            ) : null}
          </div>
        )}
        {!delivery && !undecided && (
          <button
            type="button"
            onClick={() => setShowStore((v) => !v)}
            aria-expanded={showStore}
            className="mt-3 flex w-full items-center justify-between text-xs text-muted-foreground"
          >
            <span>{t("storeDetails")}</span>
            <span className="flex items-center gap-0.5">
              {t("more")}
              <ChevronDown
                className={cn("h-3 w-3 transition-transform", showStore && "rotate-180")}
              />
            </span>
          </button>
        )}
        {showStore && !delivery && !undecided && (
          <div className="mt-2 rounded-md bg-muted px-3 py-2 text-xs leading-5 text-foreground/80">
            {pickup && branch ? (
              <>
                <p>{pick(branch.address)}</p>
                <p>
                  {clockLabel(branch.opensAt)} – {clockLabel(branch.closesAt)}
                </p>
                {branch.fictional && <p>{t("demoBranchesNote")}</p>}
                <Link to="/stores" className="font-bold text-primary underline">
                  {t("changeStore")}
                </Link>
              </>
            ) : (
              <>
                <p>{t("storeAddress")}</p>
                <p>{t("storeHours")}</p>
              </>
            )}
          </div>
        )}
      </section>

      {/* Banner */}
      <section className="relative flex h-36 items-center overflow-hidden bg-background px-4 font-hand text-ink">
        <p className="relative z-10 w-[40%] text-[15px] leading-6 tracking-wider">
          {t("bannerLine1")}
          <br />
          {t("bannerLine2")}
        </p>
        <img src={bannerArt} alt="" className="absolute bottom-0 left-[36%] h-[92%]" />
        <p className="absolute right-3 bottom-4 w-[30%] text-right text-xs leading-4 tracking-wide">
          {t("bannerQuote")}
        </p>
      </section>

      {/* Categories + dishes */}
      <div className="grid grid-cols-[84px_minmax(0,1fr)]">
        <aside className="sticky top-12 self-start bg-muted">
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => jumpTo(c.id)}
              aria-current={active === c.id ? "true" : undefined}
              className={cn(
                "flex w-full flex-col items-center gap-1 px-1 py-3 text-xs",
                active === c.id ? "bg-card font-bold text-ink" : "text-foreground/80",
              )}
            >
              <img src={c.icon} alt="" className="h-7 w-7 object-contain" />
              {pick(c.name)}
            </button>
          ))}
        </aside>

        <div className="min-w-0 px-3 pb-24">
          {categories.map((c) => (
            <section
              key={c.id}
              ref={(el) => {
                sections.current[c.id] = el;
              }}
            >
              <h2 className="pt-3 pb-1 text-xs font-bold">{pick(c.name)}</h2>
              <ul>
                {c.dishes.map((d) => (
                  <DishRow
                    key={d.id}
                    dish={d}
                    soldOut={soldOut.includes(d.id)}
                    onChoose={setChoosing}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>

      {/* Cart bar */}
      {count > 0 && (
        <div className="sticky bottom-3 z-20 mx-3 flex items-center gap-3 rounded-full bg-ink py-1.5 pr-1.5 pl-3 text-primary-foreground shadow-lg">
          <span className="relative shrink-0">
            <img src={bearIcon} alt="" className="h-9 w-9 object-contain" />
            <span className="absolute -top-1 -right-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold">
              {count}
            </span>
          </span>
          <p className="min-w-0 flex-1 truncate">
            <span className="text-xs">RM </span>
            <span className="text-xl font-extrabold" data-testid="cart-total">
              {money(total)}
            </span>
            <span className="ml-2 text-xs opacity-70">
              {tn("itemsCount", count)} {place && "· "}
              <span data-testid="cart-place">{place}</span>
            </span>
          </p>
          <button
            type="button"
            disabled={belowMinimum}
            data-testid="checkout-button"
            onClick={() => {
              // Every order needs its type first, then a pick-up its branch and a delivery its address.
              if (!mode) setAskingMode(true);
              else if (needs.state === "loading") {
                toast(t(pickup ? "loading" : "checkingCoverage"));
              } else if (needs.state === "offline") toast.error(t("loadOffline"));
              else if (needs.state === "failed") {
                toast.error(needsFailed, {
                  action: { label: t("tryAgain"), onClick: needs.retry },
                });
              } else if (pickup && !branch) void goTo({ to: "/stores" });
              else if (delivery && !deliveryTo) void goTo({ to: "/delivery-address" });
              else if (delivery && noDelivery) {
                toast.error(t(noDelivery === "closed" ? "noBranchOpen" : "outOfRangeShort"));
              } else if (!delivery || deliveryCheckout) setReviewing(true);
            }}
            className={cn(
              "shrink-0 rounded-full bg-primary py-2 text-sm font-bold disabled:opacity-80",
              belowMinimum ? "px-3 text-xs" : "px-5",
            )}
          >
            {belowMinimum && charge ? tn("addMoreForMin", rm(charge.toMinimum)) : t("checkout")}
          </button>
        </div>
      )}

      <OptionSheet dish={choosing} onClose={() => setChoosing(null)} />
      {mode && (
        <CheckoutSheet
          open={reviewing && canCheckOut}
          mode={mode}
          branch={maker}
          delivery={deliveryCheckout}
          onPlaceDelivery={(details, couponId) => void sendDelivery(details, couponId)}
          onClose={() => setReviewing(false)}
          placing={placing}
          onPlace={(when, couponId) => void send(when, couponId)}
          onPlacePickup={(details, couponId) => void sendPickup(details, couponId)}
        />
      )}
      <PaymentSheet
        order={paying}
        onClose={() => {
          // Leaving without paying keeps the cart and the unpaid order, so it can be paid later.
          setPaying(null);
          toast(t("awaitingNote"));
        }}
        onPaid={(order) => {
          setPaying(null);
          void goTo({
            to: order.mode === "delivery" ? "/delivery/$orderId" : "/pickup/$orderId",
            params: { orderId: order.id },
          });
        }}
        onCancelled={() => setPaying(null)}
      />

      <BottomSheet
        open={switchTo !== null && dining !== null}
        onClose={() => setSwitchTo(null)}
        title={t("changeTableTitle")}
      >
        <div className="px-4 pb-6 text-sm leading-6">
          <p>{tn("changeTableFrom", dining?.tableNo ?? "")}</p>
          <p>{tn("changeTableTo", switchTo ?? "")}</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setSwitchTo(null)}
              className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground"
            >
              {tn("keepTable", dining?.tableNo ?? "")}
            </button>
            <button
              type="button"
              onClick={() => {
                const next = switchTo;
                setSwitchTo(null);
                if (next) void join(next);
              }}
              className="rounded-full border border-border px-4 py-2.5 text-sm text-foreground/80"
            >
              {tn("switchTable", switchTo ?? "")}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}

function DishRow({
  dish,
  soldOut,
  onChoose,
}: {
  dish: Dish;
  /** The branch making the order does not sell this dish. */
  soldOut: boolean;
  onChoose: (dish: Dish) => void;
}) {
  const { t, pick } = useI18n();
  const { cart, add, remove } = useStore();
  const qty = dishCount(cart, dish.id);
  const name = pick(dish.name);
  const key = lineKey(dish.id);

  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] gap-3 py-2.5">
      <img
        src={dish.image}
        alt={name}
        loading="lazy"
        className={cn(
          "h-[84px] w-[84px] shrink-0 rounded-md object-cover",
          soldOut && "opacity-50",
        )}
      />
      <div className="flex min-w-0 flex-col">
        <h3 className="truncate text-[15px] font-bold">{name}</h3>
        <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-muted-foreground">
          {pick(dish.desc)}
        </p>
        <div className="mt-auto flex items-center justify-between">
          <p className="font-extrabold">
            <span className="text-xs">RM </span>
            <span className="text-lg">{money(dish.price)}</span>
          </p>
          {soldOut ? (
            <span data-testid="sold-out" className="text-[11px] font-bold text-muted-foreground">
              {t("notAtBranch")}
            </span>
          ) : dish.options ? (
            // Dishes with options are chosen in a sheet; their quantities change at checkout.
            <button
              type="button"
              onClick={() => onChoose(dish)}
              aria-label={`${t("choose")} ${name}`}
              className="relative rounded-full bg-primary px-3 py-1 text-xs font-bold text-primary-foreground"
            >
              {t("choose")}
              {qty > 0 && (
                <span className="absolute -top-2 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px]">
                  {qty}
                </span>
              )}
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {qty > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => remove(key)}
                    aria-label={`${t("remove")} ${name}`}
                    className="flex h-6 w-6 items-center justify-center rounded-full border border-primary text-primary"
                  >
                    <Minus className="h-3.5 w-3.5" strokeWidth={3} />
                  </button>
                  <span className="min-w-4 text-center text-sm font-bold">{qty}</span>
                </>
              )}
              <button
                type="button"
                onClick={() => add(key)}
                aria-label={`${t("add")} ${name}`}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-primary-foreground"
              >
                <Plus className="h-3.5 w-3.5" strokeWidth={3} />
              </button>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}
