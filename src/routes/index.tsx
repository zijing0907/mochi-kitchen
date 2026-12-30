import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import bannerArt from "@/assets/banner.webp";
import riceBall from "@/assets/c-rice.webp";
import heroArt from "@/assets/hero.webp";
import deliveryIcon from "@/assets/i-delivery.webp";
import orderIcon from "@/assets/i-order.webp";
import pickupIcon from "@/assets/i-pickup.webp";
import scanIcon from "@/assets/i-scan.webp";
import kitchenArt from "@/assets/kitchen.webp";
import vipArt from "@/assets/vip.webp";
import { NotificationBell } from "@/components/NotificationBell";
import { BottomSheet } from "@/components/BottomSheet";
import { ScanSheet } from "@/components/ScanSheet";
import { couponAvailable } from "@/lib/membership";
import { useMembershipRules } from "@/lib/use-membership";
import { useAuth } from "@/lib/auth";
import { parseLineKey } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import { allDishes, type Dish, type OnlineMode } from "@/lib/menu";
import { useOrderStart } from "@/lib/order-mode";
import { rm } from "@/lib/pickup";
import { useStore } from "@/lib/store";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Mochi's Little Kitchen — bear café & bakery" },
      {
        name: "description",
        content:
          "Order coffee, tea and fresh bakes from Mochi's Little Kitchen for pick-up, delivery or at your table.",
      },
      { property: "og:title", content: "Mochi's Little Kitchen — bear café & bakery" },
      {
        property: "og:description",
        content:
          "Order coffee, tea and fresh bakes from Mochi's Little Kitchen for pick-up, delivery or at your table.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Home,
});

const collectTypes: { mode: OnlineMode; icon: string }[] = [
  { mode: "delivery", icon: deliveryIcon },
  { mode: "pickup", icon: pickupIcon },
];

const PICKS = ["latte", "shortcake", "roll"];
const picks: Dish[] = PICKS.flatMap((id) => allDishes.filter((d) => d.id === id));
const stat = "rounded-full bg-card px-3 py-0.5 text-xs text-ink";
const tile = "flex flex-col items-center px-2 py-5 transition-transform active:scale-95";

function Home() {
  const { t, tn, other, pick, lang } = useI18n();
  const { user } = useAuth();
  const { points, coupons, displayName, orders, dining, add, membership, loads } = useStore();
  const { startOrder } = useOrderStart();
  const navigate = useNavigate();
  const [choosing, setChoosing] = useState(false);
  const [scanning, setScanning] = useState(false);

  const { data: rules } = useMembershipRules();
  const unused = coupons?.filter((c) => couponAvailable(c)).length;
  // Still on its way, or not to be had just now.
  const unknown = loads.orders.state === "loading" ? "…" : "–";

  // The dishes of the latest orders, each once, exactly as they were ordered.
  const again = useMemo(() => {
    const seen = new Map<string, Dish>();
    for (const order of orders) {
      for (const line of order.lines) {
        const dish = allDishes.find((d) => d.id === parseLineKey(line.key).dishId);
        if (dish && !seen.has(line.key) && seen.size < 3) seen.set(line.key, dish);
      }
    }
    return [...seen];
  }, [orders]);

  const collect = (mode: OnlineMode) => {
    setChoosing(false);
    startOrder(mode);
  };

  const scan = () => {
    // Already at a table: straight back to its menu.
    if (dining) void navigate({ to: "/menu" });
    else setScanning(true);
  };

  return (
    <div className="bg-dots pb-0">
      <NotificationBell />
      {/* Brand + chef bear */}
      <section className="relative px-6 pt-16">
        <p className="absolute top-[4.5rem] left-7 -rotate-3 font-hand text-3xl tracking-[0.18em] text-sky">
          {t("brand")}
        </p>
        <img src={heroArt} alt={t("cafeName")} className="ml-auto w-[88%]" />
      </section>

      {/* Membership card: points and coupons */}
      <section className="mx-5 mt-5 rounded-md bg-blush p-2 shadow-sm" data-testid="member-card">
        <div className="relative grid min-h-24 grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-sm border-2 border-dashed border-card py-2 pr-2 pl-4">
          <div className="min-w-0">
            <p className="truncate font-hand text-xl tracking-wide text-ink">
              {user ? tn("hiName", displayName ?? user.email ?? "") : t("memberCardGuest")}
            </p>
            {user ? (
              <Link to="/membership" className="mt-2 flex flex-wrap gap-2">
                {membership && (
                  <span className={stat}>
                    {rules?.tiers.find((t) => t.code === membership.tier)?.name[lang] ?? ""}
                  </span>
                )}
                <span className={stat}>
                  {t("points")} <b data-testid="card-points">{points ?? unknown}</b>
                </span>
                <span className={stat}>
                  {t("coupons")} <b data-testid="card-coupons">{unused ?? unknown}</b>
                </span>
              </Link>
            ) : (
              <Link
                to="/auth"
                className="mt-2 inline-block rounded-full bg-card px-3 py-1 text-xs font-bold text-ink"
              >
                {t("signIn")}
              </Link>
            )}
          </div>
          <img src={vipArt} alt="" className="h-20 shrink-0 object-contain" />
        </div>
      </section>

      {/* Order now / Scan to order */}
      <section className="relative mx-5 mt-4 grid grid-cols-2">
        <span className="pointer-events-none absolute inset-y-3 left-1/2 border-l-2 border-dashed border-sky-soft" />
        <button type="button" onClick={() => setChoosing(true)} className={tile}>
          <img src={orderIcon} alt="" className="h-[72px] w-24 object-contain" />
          <span className="mt-2 font-hand text-xl tracking-[0.1em] text-ink">{t("orderNow")}</span>
          <span className="text-[10px] tracking-[0.12em] text-ink/80 uppercase">
            {t("orderNow", other)}
          </span>
          <span className="mt-1 text-[11px] text-muted-foreground">{t("orderNowHint")}</span>
        </button>
        <button type="button" onClick={scan} className={tile}>
          <img src={scanIcon} alt="" className="h-[72px] w-24 object-contain" />
          <span className="mt-2 font-hand text-xl tracking-[0.1em] text-ink">
            {t("scanToOrder")}
          </span>
          <span className="text-[10px] tracking-[0.12em] text-ink/80 uppercase">
            {t("scanToOrder", other)}
          </span>
          <span className="mt-1 text-[11px] text-muted-foreground">
            {dining ? tn("backToTable", dining.tableNo) : t("scanToOrderHint")}
          </span>
        </button>
      </section>

      {/* Promotion */}
      <section className="relative mx-5 mt-4 flex h-32 items-center overflow-hidden rounded-xl bg-card px-4 font-hand text-ink shadow-xs">
        <div className="relative z-10 w-[46%]">
          <p className="text-xs tracking-widest text-sky">{t("promoTitle")}</p>
          <p className="mt-1 text-[15px] leading-6 tracking-wider">
            {t("bannerLine1")}
            <br />
            {t("bannerLine2")}
          </p>
        </div>
        <img
          src={bannerArt}
          alt=""
          loading="lazy"
          className="absolute right-2 bottom-0 h-[92%] object-contain"
        />
      </section>

      {/* Our picks */}
      <section className="mx-5 mt-6">
        <h2 className="font-hand text-xl tracking-wider text-sky">{t("ourPicks")}</h2>
        <ul className="mt-2 grid grid-cols-3 gap-3">
          {picks.map((dish) => (
            <li key={dish.id} className="min-w-0">
              <Link to="/menu" className="block">
                <DishCard dish={dish} name={pick(dish.name)} />
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Order again, once there is something to order again */}
      {again.length > 0 && (
        <section className="mx-5 mt-6" data-testid="order-again">
          <h2 className="font-hand text-xl tracking-wider text-sky">{t("orderAgain")}</h2>
          <ul className="mt-2 grid grid-cols-3 gap-3">
            {again.map(([key, dish]) => (
              <li key={key} className="min-w-0">
                <button
                  type="button"
                  className="block w-full text-left"
                  onClick={() => {
                    add(key);
                    toast.success(t("added"));
                    void navigate({ to: "/menu" });
                  }}
                >
                  <DishCard dish={dish} name={pick(dish.name)} />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Little kitchen story */}
      <section className="mt-12 text-center font-hand text-sky">
        <p className="text-3xl tracking-widest">Blingbling</p>
        <p className="mt-3 text-lg leading-7 tracking-[0.2em]">
          {t("tagline1")}
          <br />
          {t("tagline2")}
        </p>
        <img src={riceBall} alt="" loading="lazy" className="mx-auto mt-6 w-28" />
        <p className="mt-8 text-2xl tracking-[0.15em]">{t("cafeName")}</p>
        <p className="mt-2 text-base tracking-widest">Mochi's</p>
        <img src={kitchenArt} alt="" loading="lazy" className="mx-auto mt-10 w-[92%]" />
      </section>

      <BottomSheet open={choosing} onClose={() => setChoosing(false)} title={t("collectType")}>
        <div className="px-4 pb-6">
          {dining && (
            <p className="mb-2 rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink">
              {tn("leaveForOnline", dining.tableNo)}
            </p>
          )}
          <div className="relative grid grid-cols-2">
            <span className="pointer-events-none absolute inset-y-3 left-1/2 border-l-2 border-dashed border-sky-soft" />
            {collectTypes.map((c) => (
              <button key={c.mode} type="button" onClick={() => collect(c.mode)} className={tile}>
                <img src={c.icon} alt="" className="h-[72px] w-24 object-contain" />
                <span className="mt-2 font-hand text-xl tracking-[0.15em] text-ink">
                  {t(c.mode)}
                </span>
                <span className="text-[10px] tracking-[0.12em] text-ink/80 uppercase">
                  {t(c.mode, other)}
                </span>
              </button>
            ))}
          </div>
        </div>
      </BottomSheet>
      <ScanSheet open={scanning} onClose={() => setScanning(false)} />
    </div>
  );
}

function DishCard({ dish, name }: { dish: Dish; name: string }) {
  return (
    <>
      <img
        src={dish.image}
        alt=""
        loading="lazy"
        className="aspect-square w-full rounded-xl object-cover"
      />
      <span className="mt-1 block truncate text-xs font-bold">{name}</span>
      <span className="block text-xs font-extrabold">{rm(dish.price)}</span>
    </>
  );
}
