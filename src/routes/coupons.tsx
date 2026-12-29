import { createFileRoute, Link } from "@tanstack/react-router";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { MemberGuest, memberBox, memberDate } from "@/components/MembershipPanel";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { couponAvailable } from "@/lib/membership";
import { rm } from "@/lib/pickup";
export const Route = createFileRoute("/coupons")({
  validateSearch: (s: Record<string, unknown>): { tab?: string } =>
    typeof s["tab"] === "string" ? { tab: s["tab"] } : {},
  head: () => ({
    meta: [
      { title: "My Coupons — Mochi's Little Kitchen" },
      { name: "description", content: "Your Mochi welcome, birthday and redeemed vouchers." },
      { property: "og:title", content: "My Coupons — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Your Mochi welcome, birthday and redeemed vouchers.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: CouponsPage,
});
function CouponsPage() {
  const { t, tn, pick, lang } = useI18n();
  const { user } = useAuth();
  const { coupons, loads } = useStore();
  const { tab: asked = "available" } = Route.useSearch();
  const tab = ["available", "used", "expired"].includes(asked) ? asked : "available";
  const shown = (coupons ?? []).filter((c) =>
    tab === "used"
      ? c.usedAt !== null
      : tab === "available"
        ? couponAvailable(c)
        : c.usedAt === null && !couponAvailable(c),
  );
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("myCoupons")} />
      {!user ? (
        <MemberGuest />
      ) : (
        <div className="px-4">
          <nav className="mb-4 grid grid-cols-3 gap-2">
            {(["available", "used", "expired"] as const).map((x, i) => (
              <Link
                key={x}
                to="/coupons"
                search={{ tab: x }}
                className={`rounded-full py-2 text-center text-xs ${x === tab ? "bg-primary text-primary-foreground" : "bg-card"}`}
              >
                {t(
                  (["couponsAvailable", "couponsUsed", "couponsExpired"] as const)[i] ??
                    "couponsAvailable",
                )}
              </Link>
            ))}
          </nav>
          <ul className="space-y-3">
            {shown.map((c) => (
              <li
                key={c.id}
                data-testid="my-coupon"
                className={`${memberBox} border border-dashed border-primary/50`}
              >
                <h2 className="font-hand text-xl text-primary">
                  {c.title ? pick(c.title) : tn("couponOff", c.amountOff)}
                </h2>
                <p className="mt-2 text-xs">{tn("couponMin", c.minSpend)}</p>
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {c.modes?.map((m) => t(m as "delivery")).join(" · ") ?? t("couponAllModes")}
                </p>
                <p className="mt-1 text-[11px]">
                  {c.expiresAt ? tn("expiresOn", memberDate(c.expiresAt, lang)) : t("noExpiry")}
                </p>
                {c.voidedAt && (
                  <p className="text-xs text-muted-foreground">{t("couponReplaced")}</p>
                )}
                <details className="mt-3 text-xs">
                  <summary className="cursor-pointer text-primary">{t("couponTerms")}</summary>
                  <p className="mt-2 leading-5">{t("rewardOneCoupon")}</p>
                  {c.kind === "free_item" && (
                    <p className="mt-2 leading-5">{t("rewardBaseOnly")}</p>
                  )}
                  {c.kind === "free_topping" && (
                    <p className="mt-2 leading-5">
                      {tn("rewardToppingOnly", rm(c.maxDiscount ?? 3))}
                    </p>
                  )}
                  {c.kind === "free_delivery" && (
                    <p className="mt-2 leading-5">{t("rewardDeliveryOnly")}</p>
                  )}
                </details>
                {tab === "available" && (
                  <Link
                    to="/menu"
                    className="mt-3 inline-block rounded-full bg-secondary px-4 py-2 text-xs font-bold text-ink"
                  >
                    {t("useNow")}
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <LoadNote load={loads.orders} failed={t("couponsFailed")} className="py-12" />
          {loads.orders.state === "ready" && shown.length === 0 && (
            <p className="py-12 text-center text-sm text-muted-foreground">{t("noCouponTab")}</p>
          )}
        </div>
      )}
    </div>
  );
}
