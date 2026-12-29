import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { BearAvatar } from "@/components/BearAvatar";
import { LoadNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import {
  MemberGuest,
  MembershipProgress,
  MembershipNotice,
  memberBox,
  memberDate,
} from "@/components/MembershipPanel";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useStore } from "@/lib/store";
import { useMembershipRules } from "@/lib/use-membership";
import { rm } from "@/lib/pickup";
export const Route = createFileRoute("/membership")({
  head: () => ({
    meta: [
      { title: "Membership centre — Mochi's Little Kitchen" },
      { name: "description", content: "Meet your Mochi bear tier, membership card and benefits." },
      { property: "og:title", content: "Membership centre — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Meet your Mochi bear tier, membership card and benefits.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MembershipPage,
});
function MembershipPage() {
  const { t, tn, lang, pick } = useI18n();
  const { user } = useAuth();
  const { membership: m, displayName, points, loads } = useStore();
  const rulesQuery = useMembershipRules();
  const rules = rulesQuery.data;
  const rulesLoad = useLoad(rulesQuery);
  const [qr, setQr] = useState("");
  useEffect(() => {
    if (!m?.memberCode) return;
    let cancelled = false;
    void import("qrcode")
      .then((q) => q.toDataURL(m.memberCode, { width: 180, margin: 2 }))
      .then((url) => {
        if (!cancelled) setQr(url);
      });
    return () => {
      cancelled = true;
    };
  }, [m?.memberCode]);
  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("membershipTitle")} />
      {!user ? (
        <MemberGuest />
      ) : !m ? (
        <LoadNote
          load={loads.orders}
          loading={t("membershipLoading")}
          failed={t("membershipLoadFailed")}
        />
      ) : (
        <div className="space-y-4 px-4">
          <MembershipNotice />
          <section className="rounded-xl border-2 border-dashed border-primary/50 bg-blush-soft p-5">
            <div className="flex items-center gap-3">
              <BearAvatar avatar={m.avatar} />
              <div>
                <h1 className="font-hand text-xl">{displayName}</h1>
                <p className="text-sm font-bold">
                  {rules?.tiers.find((t) => t.code === m.tier)?.name[lang]}
                </p>
                <p className="text-xs">{m.memberCode}</p>
              </div>
            </div>
            {qr && (
              <img
                src={qr}
                alt={t("membershipCard")}
                width={180}
                height={180}
                className="mx-auto my-4 rounded-lg"
              />
            )}
            <p className="text-center text-[11px] leading-5 text-muted-foreground">
              {t("qrMemberHint")}
            </p>
            {m.since && (
              <p className="mt-3 text-xs">
                {t("memberSince")} · {memberDate(m.since, lang)}
              </p>
            )}
          </section>
          <section className={memberBox}>
            <div className="mb-5 flex justify-around text-center">
              <Link to="/points">
                <p className="text-xl font-bold text-primary">{points}</p>
                <p className="text-xs">{t("availablePoints")}</p>
              </Link>
              <Link to="/points" search={{ filter: "pending" }}>
                <p className="text-xl font-bold">{m.pending}</p>
                <p className="text-xs">{t("pendingPointsLabel")}</p>
              </Link>
            </div>
            {rules && <MembershipProgress rules={rules} />}
            <p className="mt-4 text-xs text-muted-foreground">
              {t("rollingSpend")} · {rm(m.rollingSpend)}
            </p>
          </section>
          <section className={memberBox}>
            <h2 className="font-hand text-xl">{t("tierComparison")}</h2>
            <LoadNote load={rulesLoad} failed={t("membershipLoadFailed")} className="py-6" />
            <div className="mt-3 space-y-3">
              {rules?.tiers.map((tier) => (
                <div
                  key={tier.code}
                  className={`rounded-xl border p-3 ${tier.code === m.tier ? "border-primary bg-secondary" : "border-border"}`}
                >
                  <div className="flex items-center gap-3">
                    <BearAvatar avatar={`bear${tier.rank}`} className="h-12 w-12" />
                    <h3 className="font-bold">{pick(tier.name)}</h3>
                  </div>
                  <p className="mt-2 text-xs">
                    {tn("upgradeRequirement", rm(tier.upgrade))} ·{" "}
                    {tn("pointsMultiplier", tier.multiplier)}
                  </p>
                  {tier.rank > 1 && (
                    <p className="mt-1 text-xs">{tn("renewRequirement", rm(tier.renewal))}</p>
                  )}
                  <ul className="mt-2 text-xs leading-5">
                    <li>{t("welcomeBenefit")}</li>
                    {tier.rank > 1 && (
                      <li>
                        {t("birthdayBenefit")} ·{" "}
                        {pick(
                          rules.rewards.find((r) => r.code === tier.birthday)?.title ?? {
                            en: "",
                            zh: "",
                          },
                        )}
                      </li>
                    )}
                    {tier.rank >= 3 && <li>{t("monthlyDeliveryBenefit")}</li>}
                  </ul>
                </div>
              ))}
            </div>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">{t("tierRules")}</p>
          </section>
        </div>
      )}
    </div>
  );
}
