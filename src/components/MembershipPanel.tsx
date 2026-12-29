import { Link } from "@tanstack/react-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useI18n } from "@/lib/i18n";
import { useAuth } from "@/lib/auth";
import { adaptiveProgress, type MembershipRules } from "@/lib/membership";
import { acknowledgeMembership } from "@/lib/membership.functions";
import { accountKey, useStore } from "@/lib/store";
import { rm, MYT } from "@/lib/pickup";
export const memberBox = "rounded-xl bg-card p-4 shadow-xs";
export const memberButton =
  "rounded-full bg-primary px-5 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50";
export function memberDate(date: string, lang: string) {
  return new Date(date).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-GB", {
    timeZone: MYT,
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}
export function MemberGuest() {
  const { t } = useI18n();
  return (
    <div className="mx-4 rounded-xl bg-blush-soft p-6 text-center">
      <h2 className="font-hand text-xl text-ink">{t("memberGuestInvite")}</h2>
      <p className="my-3 text-sm leading-6 text-muted-foreground">{t("memberGuestBenefits")}</p>
      <Link to="/auth" search={{ redirect: "/me" }} className={memberButton}>
        {t("signIn")}
      </Link>
      <Link to="/menu" className="mt-5 block text-sm text-primary underline">
        {t("orderNow")}
      </Link>
    </div>
  );
}
export function MembershipProgress({ rules }: { rules: MembershipRules }) {
  const { membership } = useStore();
  const { t, tn, lang } = useI18n();
  if (!membership) return null;
  const p = adaptiveProgress(membership, rules.tiers, rules.reminderDays);
  return (
    <div data-testid="membership-progress">
      <p className="text-xs font-bold">{t(p.renewal ? "renewalProgress" : "upgradeProgress")}</p>
      <div
        role="progressbar"
        aria-label={t(p.renewal ? "renewalProgress" : "upgradeProgress")}
        aria-valuenow={Math.round(p.percent)}
        aria-valuemin={0}
        aria-valuemax={100}
        className="my-2 h-2 overflow-hidden rounded-full bg-muted"
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${p.percent}%` }} />
      </div>
      <p className="text-xs text-ink">
        {p.remaining > 0
          ? tn(p.renewal ? "renewalMore" : "upgradeMore", rm(p.remaining))
          : p.next
            ? tn("tierUnlocked", p.next.name[lang])
            : t("renewalOnTrack")}
      </p>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {membership.expires
          ? tn(
              "validUntil",
              memberDate(new Date(Date.parse(membership.expires) - 1).toISOString(), lang),
            )
          : t("entryTier")}
      </p>
      {!p.renewal &&
        membership.expires &&
        p.days <= rules.reminderDays &&
        membership.renewalSpend >= (p.current?.renewal ?? 0) && (
          <p className="mt-2 text-[11px] text-primary">{t("renewalOnTrack")}</p>
        )}
    </div>
  );
}
export function MembershipNotice() {
  const { membership } = useStore();
  const { t, tn, pick } = useI18n();
  const { user } = useAuth();
  const qc = useQueryClient();
  const fn = useServerFn(acknowledgeMembership);
  const m = useMutation({
    mutationFn: () => fn(),
    onSuccess: () => qc.invalidateQueries({ queryKey: accountKey(user?.id ?? "") }),
  });
  const event = membership?.event;
  if (!event) return null;
  const labels: { [key: string]: string } = {
    little: "Little Bear",
    honey: "Honey Bear",
    blossom: "Blossom Bear",
    royal: "Royal Bear",
  };
  return (
    <div className="rounded-xl bg-secondary p-3 text-xs text-ink" role="status">
      <p>
        {event.event === "upgrade"
          ? tn(
              "tierUnlocked",
              pick({
                en: labels[event.to] ?? event.to,
                zh:
                  { little: "小熊", honey: "蜂蜜熊", blossom: "花花熊", royal: "皇家熊" }[
                    event.to as "little"
                  ] ?? event.to,
              }),
            )
          : t(event.event === "renew" ? "tierRenewed" : "tierDowngraded")}
      </p>
      <button
        type="button"
        onClick={() => m.mutate()}
        disabled={m.isPending}
        className="mt-2 font-bold text-primary underline"
      >
        {t("dismissNotice")}
      </button>
    </div>
  );
}
