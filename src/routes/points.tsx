import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { MemberGuest, memberBox, memberDate } from "@/components/MembershipPanel";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { useStore } from "@/lib/store";
import { getPointsHistory } from "@/lib/membership.functions";
const filters = ["all", "earned", "redeemed", "pending", "expired", "adjustments"];
export const Route = createFileRoute("/points")({
  validateSearch: (s: Record<string, unknown>): { filter?: string; page?: number } => ({
    ...(typeof s["filter"] === "string" ? { filter: s["filter"] } : {}),
    ...(typeof s["page"] === "number" ? { page: s["page"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Points history — Mochi's Little Kitchen" },
      { name: "description", content: "See earned, pending, redeemed and expiring Mochi points." },
      { property: "og:title", content: "Points history — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "See earned, pending, redeemed and expiring Mochi points.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: PointsPage,
});
function PointsPage() {
  const { t, tn, lang } = useI18n();
  const { user } = useAuth();
  const { membership, points, loads } = useStore();
  const search = Route.useSearch();
  const filter = filters.includes(search.filter ?? "") ? (search.filter ?? "all") : "all";
  const page = Math.max(1, Math.min(10000, search.page ?? 1));
  const load = useServerFn(getPointsHistory);
  const q = useQuery({
    queryKey: ["member-points", user?.id, filter, page],
    queryFn: () => inTime(load({ data: { filter, page } })),
    enabled: !!user,
  });
  const history = useLoad(q);
  const names = [
    "allTransactions",
    "earnedTransactions",
    "redeemedTransactions",
    "pendingTransactions",
    "expiredTransactions",
    "adjustmentTransactions",
  ] as const;
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("pointsHistory")} />
      {!user ? (
        <MemberGuest />
      ) : (
        <div className="space-y-4 px-4">
          <section className={memberBox}>
            <dl className="grid grid-cols-3 text-center">
              {[
                ["availablePoints", points],
                ["pendingPointsLabel", membership?.pending],
                ["expiringSoon", membership?.expiring],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px]">{t(k as "availablePoints")}</dt>
                  <dd className="mt-2 text-xl font-bold text-primary">
                    {v ?? (loads.orders.state === "loading" ? "…" : "–")}
                  </dd>
                </div>
              ))}
            </dl>
            {membership?.expiringAt && (
              <p className="mt-3 text-xs text-muted-foreground">
                {tn("expiresOn", memberDate(membership.expiringAt, lang))}
              </p>
            )}
            <p className="mt-4 text-xs leading-5 text-muted-foreground">{t("pointsRules")}</p>
          </section>
          <nav className="flex flex-wrap gap-2">
            {filters.map((f, i) => (
              <Link
                key={f}
                to="/points"
                search={{ filter: f, page: 1 }}
                className={`rounded-full px-3 py-2 text-xs ${filter === f ? "bg-primary text-primary-foreground" : "bg-card"}`}
              >
                {t(names[i] ?? "allTransactions")}
              </Link>
            ))}
          </nav>
          <StaleNote load={history} />
          {!q.data ? (
            <LoadNote load={history} failed={t("pointsFailed")} className="py-8" />
          ) : q.data.entries.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">{t("noPointHistory")}</p>
          ) : (
            <ul className="space-y-2">
              {q.data.entries.map((e) => (
                <li key={e.id} data-testid="points-entry" className={memberBox}>
                  <div className="flex justify-between gap-3">
                    <div>
                      <p className="text-sm font-bold">
                        {e.reason === "opening"
                          ? t("openingPoints")
                          : e.reason === "welcome"
                            ? t("welcomePoints")
                            : e.reason === "order"
                              ? t("earnedOrder")
                              : e.type === "redeem"
                                ? t("rewardPoints")
                                : e.type === "expire"
                                  ? t("expiredPoints")
                                  : t("adjustedPoints")}
                      </p>
                      {e.orderNo && (
                        <Link to="/orders" className="text-xs text-primary underline">
                          {t("orderNo")} #{e.orderNo}
                        </Link>
                      )}
                    </div>
                    <span className="shrink-0 font-bold text-primary">
                      {e.points > 0 ? "+" : ""}
                      {e.points}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] text-muted-foreground">
                    {memberDate(e.date, lang)} ·{" "}
                    {e.type === "pending"
                      ? t("pendingTransactions")
                      : e.type === "expire"
                        ? t("expiredTransactions")
                        : ""}
                  </p>
                  {e.expires && (
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {tn("expiresOn", memberDate(e.expires, lang))}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
          <div className="flex items-center justify-between text-xs">
            {page > 1 ? (
              <Link to="/points" search={{ filter, page: page - 1 }}>
                {t("previousPage")}
              </Link>
            ) : (
              <span />
            )}
            <span>{tn("pageNumber", page)}</span>
            {q.data?.more ? (
              <Link to="/points" search={{ filter, page: page + 1 }}>
                {t("nextPage")}
              </Link>
            ) : (
              <span />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
