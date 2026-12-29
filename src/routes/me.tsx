import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import profileArt from "@/assets/profile.webp";
import { NotificationBadge } from "@/components/NotificationBell";
import { useNotifications } from "@/lib/use-notifications";
import { useSupportUnread } from "@/lib/use-support";
import { BearAvatar } from "@/components/BearAvatar";
import { LoadNote } from "@/components/LoadNote";
import {
  MemberGuest,
  MembershipProgress,
  MembershipNotice,
  memberBox,
} from "@/components/MembershipPanel";
import { ChangePasswordButton, SignOutButton } from "@/components/AccountButtons";
import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { useMembershipRules } from "@/lib/use-membership";
import { couponAvailable } from "@/lib/membership";
export const Route = createFileRoute("/me")({
  head: () => ({
    meta: [
      { title: "Me — Mochi's Little Kitchen" },
      { name: "description", content: "Your bear membership, points, coupons and profile." },
      { property: "og:title", content: "Me — Mochi's Little Kitchen" },
      { property: "og:description", content: "Your bear membership, points, coupons and profile." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: MePage,
});
const row =
  "flex w-full items-center justify-between border-b border-border py-4 text-left text-sm last:border-0";
function MePage() {
  const { t, lang, setLang } = useI18n();
  const { user } = useAuth();
  const { membership, points, coupons, displayName, roles, loads } = useStore();
  const { data: rules } = useMembershipRules();
  const {counts} = useNotifications();
  // The same count the Help Centre shows: enquiries with a reply not opened yet.
  const supportUnread = useSupportUnread();
  // Still on its way, or not to be had just now.
  const unknown = loads.orders.state === "loading" ? "…" : "–";
  return (
    <div className="min-h-full bg-muted pb-6">
      <section className="relative h-48 overflow-hidden bg-linear-to-b from-blush-soft to-blush">
        <img src={profileArt} alt="" className="absolute right-0 bottom-0 h-36" />
        <div className="absolute bottom-6 left-4 flex items-center gap-3">
          <BearAvatar avatar={membership?.avatar ?? "bear1"} />
          <div className="max-w-48">
            <p data-testid="member-name" className="truncate font-bold">
              {user ? (displayName ?? user.email) : t("guestName")}
            </p>
            {membership && (
              <>
                <p className="mt-1 text-[11px]">{membership.memberCode}</p>
                <span className="mt-1 inline-block rounded-full bg-card px-2 py-1 text-xs">
                  {rules?.tiers.find((t) => t.code === membership.tier)?.name[lang]}
                </span>
              </>
            )}
          </div>
        </div>
      </section>
      {!user ? (
        <div className="mt-4">
          <MemberGuest />
          <section className="mx-3 mt-3 rounded-xl bg-card px-4"><h2 className="pt-4 text-xs font-bold text-muted-foreground">{t("settingsAccount")}</h2><Link to="/notifications" className={row}>{t("notifications")}<NotificationBadge count={counts.all}/><ChevronRight className="h-4 w-4"/></Link><Link to="/help" className={row}>{t("helpCentre")}<span className="flex items-center gap-2"><span data-testid="help-unread"><NotificationBadge count={supportUnread}/></span><ChevronRight className="h-4 w-4"/></span></Link></section>
        </div>
      ) : (
        <div className="mx-3 -mt-2 relative space-y-3">
          <section className={memberBox}>
            <div className="mb-4 flex items-center justify-between">
              <h1 className="font-hand text-xl text-ink">{t("memberCenter")}</h1>
              <Link to="/profile" className="text-xs font-bold text-primary underline">
                {t("editProfile")}
              </Link>
            </div>
            <dl className="grid grid-cols-3 divide-x divide-border text-center">
              {[
                ["availablePoints", points ?? unknown],
                ["pendingPointsLabel", membership?.pending ?? unknown],
                ["coupons", coupons?.filter((c) => couponAvailable(c)).length ?? unknown],
              ].map(([k, v]) => (
                <div key={k}>
                  <dt className="text-[11px]">{t(k as "availablePoints")}</dt>
                  <dd data-testid={`stat-${k}`} className="mt-2 text-lg font-bold text-primary">
                    {v}
                  </dd>
                </div>
              ))}
            </dl>
            {loads.orders.state !== "loading" && (
              <LoadNote load={loads.orders} failed={t("membershipLoadFailed")} className="mt-5" />
            )}
            <div className="mt-5">{rules && <MembershipProgress rules={rules} />}</div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Link
                to="/rewards"
                className="rounded-full bg-primary py-2 text-center text-xs font-bold text-primary-foreground"
              >
                {t("pointsMall")}
              </Link>
              <Link
                to="/membership"
                className="rounded-full bg-secondary py-2 text-center text-xs font-bold text-ink"
              >
                {t("membershipCard")}
              </Link>
            </div>
          </section>
          <MembershipNotice />
          <section className={memberBox}>
            <Link to="/orders" className="flex items-center justify-between text-sm font-bold">
              {t("viewOrders")}
              <ChevronRight className="h-4 w-4" />
            </Link>
          </section>
          <section className="rounded-xl bg-card px-4 shadow-xs">
            <h2 className="pt-4 text-xs font-bold text-muted-foreground">{t("myServices")}</h2>
            {(
              [
                { to: "/profile", key: "personalInfo" },
                { to: "/coupons", key: "myCoupons" },
                { to: "/points", key: "pointsHistory" },
                { to: "/rewards", key: "redemptionHistory", search: { tab: "history" } },
                { to: "/delivery-address", key: "myAddress" },
                { to: "/stores", key: "favouriteStores" },
                { to: "/help", key: "helpCentre" },
              ] as const
            ).map((r) => (
              <Link
                key={r.key}
                to={r.to}
                {...("search" in r ? { search: r.search } : {})}
                className={row}
              >
                {t(r.key)}
                <span className="flex items-center gap-2">
                  {r.key === "helpCentre" && (
                    <span data-testid="help-unread">
                      <NotificationBadge count={supportUnread} />
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-muted-foreground" />
                </span>
              </Link>
            ))}
          </section>
          <section className="rounded-xl bg-card px-4 shadow-xs">
            <h2 className="pt-4 text-xs font-bold text-muted-foreground">{t("settingsAccount")}</h2>
            <Link to="/notifications" className={row}>{t("notifications")}<span className="flex items-center gap-2"><NotificationBadge count={counts.all}/><ChevronRight className="h-4 w-4"/></span></Link>
            <div className={row}>
              {t("switchLanguage")}
              <button
                type="button"
                onClick={() => setLang(lang === "en" ? "zh" : "en")}
                className="rounded-full bg-secondary px-3 py-1 text-xs"
              >
                {lang === "en" ? "中文" : "English"}
              </button>
            </div>
            <ChangePasswordButton className={row}>
              {t("manageAccount")}
              <ChevronRight className="h-4 w-4" />
            </ChangePasswordButton>
            <p className="pb-3 text-[11px] leading-5 text-muted-foreground">
              {t("manageAccountHint")}
            </p>
            <Link to="/profile" className={row}>
              {t("erasePersonalData")}
              <ChevronRight className="h-4 w-4" />
            </Link>
          </section>
          {roles.length > 0 && (
            <Link to="/staff" className="block rounded-xl bg-card p-4 text-sm font-bold">
              {t("staffDesk")}
            </Link>
          )}
          <SignOutButton className="w-full rounded-xl bg-card py-4 text-sm font-bold text-primary" />
        </div>
      )}
    </div>
  );
}
