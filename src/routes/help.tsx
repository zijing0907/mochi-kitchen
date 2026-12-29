import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronDown, ChevronRight, Search, X } from "lucide-react";
import { useEffect } from "react";

import { NotificationBadge } from "@/components/NotificationBell";
import { PageHeader } from "@/components/PageHeader";
import { useI18n } from "@/lib/i18n";
import {
  FAQ,
  FAQ_CATEGORIES,
  FAQ_CATEGORY_KEYS,
  FAQ_SUB_KEYS,
  FAQ_SUGGESTED,
  faqById,
  searchFaq,
  type FaqArticle,
} from "@/lib/support-faq";
import { useSupportUnread } from "@/lib/use-support";

export const Route = createFileRoute("/help")({
  validateSearch: (s: Record<string, unknown>): { q?: string; a?: string } => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"].slice(0, 60) } : {}),
    ...(typeof s["a"] === "string" && s["a"] ? { a: s["a"].slice(0, 40) } : {}),
  }),
  head: () => ({
    meta: [
      { title: "Help Centre — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Answers about ordering, payments, refunds, membership and your account at Mochi's Little Kitchen, and a private way to ask for help.",
      },
      { property: "og:title", content: "Help Centre — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Answers about ordering, payments, refunds, membership and your account at Mochi's Little Kitchen, and a private way to ask for help.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: HelpPage,
});

function HelpPage() {
  const { t, pick, lang } = useI18n();
  const { q = "", a } = Route.useSearch();
  const navigate = Route.useNavigate();
  const unread = useSupportUnread();
  const results = q.trim() ? searchFaq(q, lang) : null;

  // A related question may sit further down the page.
  useEffect(() => {
    if (a) document.getElementById(`faq-${a}`)?.scrollIntoView({ block: "nearest" });
  }, [a]);

  const article = (item: FaqArticle) => {
    const open = a === item.id;
    return (
      <li key={item.id} id={`faq-${item.id}`} className="rounded-xl bg-card shadow-xs">
        <Link
          to="/help"
          search={{ ...(q ? { q } : {}), ...(open ? {} : { a: item.id }) }}
          replace
          resetScroll={false}
          aria-expanded={open}
          className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 p-4 text-sm font-bold"
        >
          <span>
            {item.sub && (
              <span className="mr-2 rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-ink">
                {t(FAQ_SUB_KEYS[item.sub])}
              </span>
            )}
            {pick(item.q)}
          </span>
          <ChevronDown className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        </Link>
        {open && (
          <div className="px-4 pb-4 text-sm leading-6" data-testid="faq-answer">
            <p>{pick(item.a)}</p>
            {item.link && (
              <Link to={item.link.to} className="mt-2 inline-block text-xs font-bold text-primary underline">
                {t(item.link.label)}
              </Link>
            )}
            {item.related.length > 0 && (
              <div className="mt-3 border-t border-border pt-3">
                <p className="text-[11px] font-bold text-muted-foreground">{t("helpRelated")}</p>
                <ul className="mt-1 space-y-1">
                  {item.related.flatMap((id) => {
                    const other = faqById(id);
                    return other
                      ? [
                          <li key={id}>
                            <Link to="/help" search={{ a: id }} replace resetScroll={false} className="text-xs text-primary underline">
                              {pick(other.q)}
                            </Link>
                          </li>,
                        ]
                      : [];
                  })}
                </ul>
              </div>
            )}
          </div>
        )}
      </li>
    );
  };

  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("helpCentre")} />
      <div className="space-y-5 px-4 pt-3">
        <label className="flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            type="search"
            value={q}
            maxLength={60}
            onChange={(e) => void navigate({ search: e.target.value ? { q: e.target.value } : {}, replace: true, resetScroll: false })}
            placeholder={t("helpSearch")}
            aria-label={t("helpSearch")}
            className="min-w-0 flex-1 bg-transparent text-sm outline-hidden"
          />
          {q && (
            <Link to="/help" replace aria-label={t("helpClear")} className="text-muted-foreground">
              <X className="h-4 w-4" />
            </Link>
          )}
        </label>

        {results ? (
          results.length > 0 ? (
            <ul className="space-y-2" data-testid="faq-results">
              {results.map(article)}
            </ul>
          ) : (
            <p className="rounded-xl bg-card p-4 text-sm" role="status">
              {t("helpNoResults")}
            </p>
          )
        ) : (
          <>
            <section>
              <h2 className="mb-2 text-xs font-bold text-muted-foreground">{t("helpSuggested")}</h2>
              <ul className="flex flex-wrap gap-2">
                {FAQ_SUGGESTED.flatMap((id) => {
                  const item = faqById(id);
                  return item
                    ? [
                        <li key={id}>
                          <Link
                            to="/help"
                            search={{ a: id }}
                            replace
                            resetScroll={false}
                            className="block rounded-full bg-blush-soft px-3 py-1.5 text-xs text-ink"
                          >
                            {pick(item.q)}
                          </Link>
                        </li>,
                      ]
                    : [];
                })}
              </ul>
            </section>
            {FAQ_CATEGORIES.map((category) => (
              <section key={category}>
                <h2 className="mb-2 text-xs font-bold text-muted-foreground">{t(FAQ_CATEGORY_KEYS[category])}</h2>
                <ul className="space-y-2">{FAQ.filter((x) => x.category === category).map(article)}</ul>
              </section>
            ))}
          </>
        )}

        <section className="rounded-xl bg-blush-soft p-4">
          <h2 className="text-sm font-bold">{t("helpStill")}</h2>
          <p className="mt-1 text-xs leading-5">{t("helpStillBody")}</p>
          <Link
            to="/support/new"
            className="mt-3 block rounded-full bg-primary py-2.5 text-center text-sm font-bold text-primary-foreground"
          >
            {t("supNew")}
          </Link>
          <Link to="/support" className="mt-3 flex items-center justify-between rounded-xl bg-card px-4 py-3 text-sm font-bold">
            {t("supMine")}
            <span className="flex items-center gap-2">
              <NotificationBadge count={unread} />
              <ChevronRight className="h-4 w-4 text-muted-foreground" />
            </span>
          </Link>
          <Link to="/feedback" className="mt-2 flex items-center justify-between rounded-xl bg-card px-4 py-3 text-sm font-bold">
            {t("fbShare")}
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </Link>
        </section>
      </div>
    </div>
  );
}
