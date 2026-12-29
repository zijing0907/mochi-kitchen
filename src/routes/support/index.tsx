import { useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft, LifeBuoy } from "lucide-react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_POLL_MS } from "@/lib/live-orders";
import { useLoad } from "@/lib/load";
import {
  CATEGORY_KEYS,
  STATUS_KEYS,
  SUPPORT_KEY,
  TICKET_FILTERS,
  TICKET_PAGE,
  fill,
  supportTime,
  type TicketCursor,
  type TicketFilter,
  type TicketStatus,
} from "@/lib/support";
import { useSupport } from "@/lib/use-support";

export const Route = createFileRoute("/support/")({
  validateSearch: (s: Record<string, unknown>): { filter?: string } =>
    typeof s["filter"] === "string" ? { filter: s["filter"] } : {},
  head: () => ({
    meta: [
      { title: "My enquiries — Mochi's Little Kitchen" },
      { name: "description", content: "Your private support enquiries and replies at Mochi's Little Kitchen." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "My enquiries — Mochi's Little Kitchen" },
      { property: "og:description", content: "Your private support enquiries and replies at Mochi's Little Kitchen." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EnquiriesPage,
});

const filterKeys = { all: "supFilterAll", open: "supFilterOpen", resolved: "supFilterResolved", closed: "supFilterClosed" } as const;
const statusPill = (status: TicketStatus) =>
  `rounded-full px-2 py-0.5 text-[10px] font-bold ${
    status === "awaiting_customer"
      ? "bg-primary text-primary-foreground"
      : status === "closed"
        ? "bg-muted text-muted-foreground"
        : status === "resolved"
          ? "bg-blush-soft text-ink"
          : "bg-secondary text-ink"
  }`;

function EnquiriesPage() {
  const { t, lang } = useI18n();
  const raw = Route.useSearch().filter;
  const filter: TicketFilter = TICKET_FILTERS.find((f) => f === raw) ?? "all";
  const { owner, member, list, live, online } = useSupport();
  const tickets = useInfiniteQuery({
    queryKey: [SUPPORT_KEY, owner, "list", filter],
    queryFn: ({ pageParam }) => list(filter, pageParam, TICKET_PAGE + 1),
    initialPageParam: null as TicketCursor | null,
    getNextPageParam: (last) => {
      const edge = last.items[TICKET_PAGE - 1];
      return last.items.length > TICKET_PAGE && edge ? { at: edge.at, id: edge.id } : undefined;
    },
    enabled: owner !== null,
    refetchInterval: live ? false : FALLBACK_POLL_MS,
  });
  const load = useLoad(tickets);
  const items = [
    ...new Map((tickets.data?.pages.flatMap((p) => p.items.slice(0, TICKET_PAGE)) ?? []).map((x) => [x.id, x])).values(),
  ];

  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("supMine")} />
      <Link to="/help" className="mx-4 mt-2 flex items-center gap-1 text-xs text-primary">
        <ChevronLeft className="h-4 w-4" />
        {t("supBackHelp")}
      </Link>
      <div className="px-4 pt-3">
        <nav aria-label={t("supMine")} className="mb-3 grid grid-cols-4 gap-2">
          {TICKET_FILTERS.map((f) => (
            <Link
              key={f}
              to="/support"
              search={{ filter: f }}
              replace
              aria-current={f === filter ? "page" : undefined}
              className={`rounded-full py-2 text-center text-xs ${f === filter ? "bg-primary font-bold text-primary-foreground" : "bg-card"}`}
            >
              {t(filterKeys[f])}
            </Link>
          ))}
        </nav>
        {!member && <p className="mb-3 text-[11px] leading-5 text-muted-foreground">{t("supDeviceList")}</p>}
        {(!online || !live) && load.state === "ready" && !load.stale && (
          <p role="status" className="mb-3 rounded-xl bg-secondary p-3 text-xs">
            {t(online ? "nReconnect" : "nOffline")}
          </p>
        )}
        <LoadNote
          load={load}
          loading={t("supLoading")}
          failed={t("supError")}
          className="px-4 py-12"
        />
        <StaleNote load={load} className="mb-3" />
        {load.state === "ready" && items.length === 0 && (
          <div className="rounded-xl bg-card p-6 text-center">
            <LifeBuoy className="mx-auto mb-3 h-8 w-8 text-muted-foreground" />
            <p className="text-sm">{t("supEmpty")}</p>
          </div>
        )}
        <ul className="space-y-2">
          {items.map((x) => (
            <li key={x.id}>
              <Link
                to="/support/$ticketId"
                params={{ ticketId: x.id }}
                data-testid={`ticket-${x.reference}`}
                className={`block rounded-xl border border-border p-3 ${x.unread > 0 ? "bg-blush-soft" : "bg-card"}`}
              >
                <span className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span className="font-bold text-ink">{x.reference}</span>
                  <span className={statusPill(x.status)}>{t(STATUS_KEYS[x.status])}</span>
                  {x.unread > 0 && (
                    <span data-testid="ticket-unread" className="rounded-full bg-primary px-2 py-0.5 text-[10px] font-bold text-primary-foreground">
                      {t("supNewReply")}
                    </span>
                  )}
                </span>
                <span className="mt-1 block text-sm font-bold">{t(CATEGORY_KEYS[x.category])}</span>
                {x.order && (
                  <span className="block text-xs text-muted-foreground">
                    {fill(t("supOrderNo"), { number: x.order.pickupNo ?? x.order.orderNo })}
                  </span>
                )}
                {x.preview && (
                  <span className="mt-1 block truncate text-xs">
                    <span className="font-bold">{t(x.preview.author === "staff" ? "supTeam" : "supYou")}: </span>
                    {x.preview.body}
                  </span>
                )}
                <span className="mt-2 block text-[10px] text-muted-foreground">{supportTime(x.at, lang)}</span>
              </Link>
            </li>
          ))}
        </ul>
        {tickets.hasNextPage && (
          <button
            type="button"
            disabled={tickets.isFetchingNextPage}
            onClick={() => void tickets.fetchNextPage()}
            className="mt-3 w-full rounded-full bg-secondary py-3 text-sm font-bold"
          >
            {t("nMore")}
          </button>
        )}
        {tickets.isFetchNextPageError && (
          <p role="alert" className="mt-2 text-center text-xs text-muted-foreground">
            {t("moreFailed")}
          </p>
        )}
        <Link
          to="/support/new"
          className="mt-5 block rounded-full bg-primary py-2.5 text-center text-sm font-bold text-primary-foreground"
        >
          {t("supNew")}
        </Link>
      </div>
    </div>
  );
}
