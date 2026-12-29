import { createFileRoute, Link } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { BearAvatar } from "@/components/BearAvatar";
import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { MemberGuest, memberBox, memberButton, memberDate } from "@/components/MembershipPanel";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { accountKey, useStore } from "@/lib/store";
import { useMembershipRules } from "@/lib/use-membership";
import type { Reward } from "@/lib/membership";
import { redeemReward, getRedemptions } from "@/lib/membership.functions";
import { rm } from "@/lib/pickup";
export const Route = createFileRoute("/rewards")({
  validateSearch: (s: Record<string, unknown>): { tab?: string; page?: number } => ({
    ...(typeof s["tab"] === "string" ? { tab: s["tab"] } : {}),
    ...(typeof s["page"] === "number" ? { page: s["page"] } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Points Mall — Mochi's Little Kitchen" },
      { name: "description", content: "Exchange Mochi points for vouchers and rewards." },
      { property: "og:title", content: "Points Mall — Mochi's Little Kitchen" },
      { property: "og:description", content: "Exchange Mochi points for vouchers and rewards." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RewardsPage,
});
function RewardsPage() {
  const { t, tn, pick, lang } = useI18n();
  const { user } = useAuth();
  const { membership, points, loads } = useStore();
  const rulesQuery = useMembershipRules();
  const rules = rulesQuery.data;
  const rulesLoad = useLoad(rulesQuery);
  const [selected, setSelected] = useState<Reward | null>(null);
  const [success, setSuccess] = useState(false);
  const request = useRef("");
  const qc = useQueryClient();
  const fn = useServerFn(redeemReward);
  const search = Route.useSearch();
  const tab = search.tab === "history" ? "history" : "catalogue";
  const page = Math.max(1, Math.min(10000, search.page ?? 1));
  const read = useServerFn(getRedemptions);
  const history = useQuery({
    queryKey: ["member-redemptions", user?.id, page],
    queryFn: () => inTime(read({ data: { page } })),
    enabled: !!user && tab === "history",
  });
  const historyLoad = useLoad(history);
  const redeem = useMutation({
    mutationFn: () => fn({ data: { code: selected?.code ?? "", requestId: request.current } }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: accountKey(user?.id ?? "") });
      await qc.invalidateQueries({ queryKey: ["member-redemptions"] });
      await qc.invalidateQueries({ queryKey: ["member-points"] });
      if (r.status === "redeemed" || r.status === "already") {
        setSuccess(true);
      } else
        toast.error(
          t(
            r.status === "insufficient_points"
              ? "notEnoughPoints"
              : r.status === "tier_required"
                ? "tierRequired"
                : r.status === "limit_reached"
                  ? "redemptionLimit"
                  : r.status === "not_available"
                    ? "rewardUnavailable"
                    : "rewardFailed",
          ),
        );
    },
    onError: () => toast.error(t("rewardFailed")),
  });
  const rank = rules?.tiers.find((t) => t.code === membership?.tier)?.rank ?? 1;
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("pointsMall")} />
      {!user ? (
        <MemberGuest />
      ) : (
        <div className="px-4">
          <section className={`${memberBox} flex items-center gap-3`}>
            <BearAvatar avatar={membership?.avatar ?? "bear1"} className="h-14 w-14" />
            <div>
              <p className="text-xs">{t("availablePoints")}</p>
              <p className="font-hand text-2xl text-primary" data-testid="mall-points">
                {tn("pointsUnit", points ?? (loads.orders.state === "loading" ? "…" : "–"))}
              </p>
            </div>
            <Link to="/points" className="ml-auto text-xs text-primary underline">
              {t("pointsHistory")}
            </Link>
          </section>
          <nav className="my-4 grid grid-cols-2 gap-2">
            {(["catalogue", "history"] as const).map((x) => (
              <Link
                key={x}
                to="/rewards"
                search={{ tab: x, page: 1 }}
                className={`rounded-full py-2 text-center text-xs ${x === tab ? "bg-primary text-primary-foreground" : "bg-card"}`}
              >
                {t(x === "catalogue" ? "pointsMall" : "redemptionHistory")}
              </Link>
            ))}
          </nav>
          {tab === "catalogue" && !rules ? (
            <LoadNote load={rulesLoad} failed={t("rewardsFailed")} className="py-12" />
          ) : tab === "catalogue" ? (
            <ul className="grid grid-cols-2 gap-3">
              {rules?.rewards
                .filter((r) => r.cost !== null)
                .map((r, i) => (
                  <li
                    key={r.code}
                    className={`${memberBox} flex flex-col items-start`}
                    data-testid="reward-card"
                  >
                    <BearAvatar avatar={`bear${i + 1}`} className="mx-auto h-20 w-20" />
                    <h2 className="mt-3 font-hand text-lg">{pick(r.title)}</h2>
                    <p className="mt-1 text-sm font-bold text-primary">
                      {tn("pointsUnit", r.cost ?? 0)}
                    </p>
                    <p className="mt-2 text-[11px] text-muted-foreground">
                      {tn("redemptionNote", r.days)}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSelected(r);
                        setSuccess(false);
                        request.current = crypto.randomUUID();
                      }}
                      className="mt-auto pt-3 text-xs font-bold text-primary underline"
                    >
                      {t("rewardDetails")}
                    </button>
                  </li>
                ))}
            </ul>
          ) : !history.data ? (
            <LoadNote load={historyLoad} failed={t("redemptionsFailed")} className="py-12" />
          ) : (
            <>
              <ul className="space-y-3">
                {history.data.entries.map((r) => (
                  <li key={r.id} className={memberBox}>
                    <h2 className="font-bold">{pick(r.title)}</h2>
                    <p className="mt-2 text-xs">
                      −{tn("pointsUnit", r.points)} · {memberDate(r.date, lang)}
                    </p>
                    <Link
                      to="/coupons"
                      className="mt-2 inline-block text-xs text-primary underline"
                    >
                      {t("myCoupons")}
                    </Link>
                  </li>
                ))}
              </ul>
              {history.data.entries.length === 0 && (
                <p className="py-8 text-center text-sm">{t("noRedemptions")}</p>
              )}
              <div className="mt-4 flex justify-between text-xs">
                {page > 1 && (
                  <Link to="/rewards" search={{ tab, page: page - 1 }}>
                    {t("previousPage")}
                  </Link>
                )}
                {history.data.more && (
                  <Link to="/rewards" search={{ tab, page: page + 1 }}>
                    {t("nextPage")}
                  </Link>
                )}
              </div>
            </>
          )}
        </div>
      )}
      <BottomSheet
        open={selected !== null}
        onClose={() => {
          if (!redeem.isPending) setSelected(null);
        }}
        title={t(success ? "redemptionDone" : "rewardDetails")}
      >
        {selected && (
          <div className="overflow-y-auto px-5 pb-6">
            <BearAvatar avatar="bear2" className="mx-auto h-24 w-24" />
            <h2 className="mt-3 text-center font-hand text-xl">{pick(selected.title)}</h2>
            <p className="mt-2 text-center font-bold text-primary">
              {tn("pointsUnit", selected.cost ?? 0)}
            </p>
            <p className="mt-4 text-xs leading-5">{tn("redemptionNote", selected.days)}</p>
            <p className="mt-2 text-xs leading-5">{t("rewardOneCoupon")}</p>
            {selected.kind === "free_item" && (
              <p className="mt-2 text-xs leading-5">{t("rewardBaseOnly")}</p>
            )}
            {selected.kind === "free_topping" && (
              <p className="mt-2 text-xs leading-5">
                {tn("rewardToppingOnly", rm(selected.cap ?? 3))}
              </p>
            )}
            {selected.kind === "free_delivery" && (
              <p className="mt-2 text-xs leading-5">{t("rewardDeliveryOnly")}</p>
            )}
            {selected.limit && <p className="mt-2 text-xs">{tn("monthlyLimit", selected.limit)}</p>}
            {success ? (
              <Link to="/coupons" className={`${memberButton} mt-5 block text-center`}>
                {t("myCoupons")}
              </Link>
            ) : !membership ? (
              // Without the account it is not known whether there are enough points.
              <LoadNote
                load={loads.orders}
                loading={t("membershipLoading")}
                failed={t("membershipLoadFailed")}
                className="mt-5"
              />
            ) : (
              <>
                <p className="mt-3 text-xs text-primary">
                  {rank < selected.minRank
                    ? t("tierRequired")
                    : (points ?? 0) < (selected.cost ?? 0)
                      ? t("notEnoughPoints")
                      : ""}
                </p>
                <button
                  type="button"
                  disabled={
                    redeem.isPending ||
                    rank < selected.minRank ||
                    (points ?? 0) < (selected.cost ?? 0)
                  }
                  onClick={() => redeem.mutate()}
                  className={`${memberButton} mt-5 w-full`}
                >
                  {redeem.isPending ? t("loading") : t("confirmRedemption")}
                </button>
              </>
            )}
          </div>
        )}
      </BottomSheet>
    </div>
  );
}
