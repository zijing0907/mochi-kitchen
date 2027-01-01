import { keepPreviousData, useInfiniteQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

import kitchenArt from "@/assets/kitchen.webp";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { ModeIcon, useLineText, usePaymentLabel } from "@/components/OrderParts";
import { PageHeader } from "@/components/PageHeader";
import { ReorderSheet } from "@/components/ReorderSheet";
import { useNow } from "@/hooks/use-now";
import { useAuth } from "@/lib/auth";
import { formatAddress } from "@/lib/delivery";
import { billTotals } from "@/lib/dining";
import { useI18n } from "@/lib/i18n";
import { FALLBACK_POLL_MS } from "@/lib/live-orders";
import { useLoad } from "@/lib/load";
import type { Mode } from "@/lib/menu";
import {
  byMonth,
  groupTotals,
  HISTORY_MODES,
  HISTORY_RANGES,
  HISTORY_TABS,
  mergeLines,
  progressOf,
  type HistoryFilter,
  type OrderGroup,
} from "@/lib/order-history";
import { useArrivalLabel, useCollectLabel, useOrderPlace, useStatusLabel } from "@/lib/order-label";
import { inProgress, isStuck, soldNo } from "@/lib/order-types";
import { MYT, mytTime, rm } from "@/lib/pickup";
import type { OrderLine } from "@/lib/pricing";
import { HISTORY_KEY, useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

type OrdersSearch = { tab?: string; mode?: string; range?: string; q?: string };

export const Route = createFileRoute("/orders")({
  // The tab, filters and search live in the address, so coming back from an order keeps them.
  validateSearch: (search: Record<string, unknown>): OrdersSearch => {
    const out: OrdersSearch = {};
    const tab = search["tab"];
    const mode = search["mode"];
    const range = search["range"];
    const q = search["q"];
    if (typeof tab === "string" && tab) out.tab = tab;
    if (typeof mode === "string" && mode) out.mode = mode;
    if (typeof range === "string" && range) out.range = range;
    if (typeof q === "string" && q) out.q = q.slice(0, 40);
    else if (typeof q === "number") out.q = String(q).slice(0, 40);
    return out;
  },
  head: () => ({
    meta: [
      { title: "Your orders — Mochi's Little Kitchen" },
      {
        name: "description",
        content:
          "Your ongoing, completed and cancelled orders at Mochi's Little Kitchen, for dine-in, pick-up and delivery.",
      },
      { property: "og:title", content: "Your orders — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content:
          "Your ongoing, completed and cancelled orders at Mochi's Little Kitchen, for dine-in, pick-up and delivery.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: OrdersPage,
});

const TAB_LABELS = {
  ongoing: "tabOngoing",
  completed: "tabCompleted",
  cancelled: "tabCancelled",
} as const;
const MODE_LABELS = {
  all: "modeAll",
  dinein: "dinein",
  takeaway: "takeaway",
  pickup: "pickup",
  delivery: "delivery",
} as const;
const RANGE_LABELS = {
  all: "rangeAll",
  today: "rangeToday",
  "7d": "range7d",
  "30d": "range30d",
  "90d": "range90d",
} as const;
const primary = "rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground";
const chip = (active: boolean) =>
  cn(
    "shrink-0 rounded-full px-3 py-1.5 text-xs",
    active ? "bg-primary font-bold text-primary-foreground" : "bg-card text-foreground/80",
  );

function OrdersPage() {
  const { t, lang } = useI18n();
  const { user, ready } = useAuth();
  const { historyOwner, loadHistory, live, clockOffset, guestBills } = useStore();
  const orderPlace = useOrderPlace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();

  const tab = HISTORY_TABS.find((x) => x === search.tab) ?? "ongoing";
  const mode = HISTORY_MODES.find((x) => x === search.mode) ?? "all";
  const range = HISTORY_RANGES.find((x) => x === search.range) ?? "all";
  const query = (search.q ?? "").trim();
  const filtered = mode !== "all" || range !== "all" || query !== "";

  // Typing searches after a short pause, and the text is kept in the address.
  const [text, setText] = useState(query);
  useEffect(() => setText(query), [query]);
  useEffect(() => {
    const next = text.trim();
    if (next === query) return;
    const timer = window.setTimeout(() => {
      void navigate({
        to: ".",
        replace: true,
        search: (prev) => {
          const rest: OrdersSearch = { ...prev };
          delete rest.q;
          return next ? { ...rest, q: next } : rest;
        },
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [text, query, navigate]);

  const filter = useMemo<HistoryFilter>(
    () => ({ tab, mode, range, query }),
    [tab, mode, range, query],
  );
  const history = useInfiniteQuery({
    queryKey: [...HISTORY_KEY, historyOwner, tab, mode, range, query],
    queryFn: ({ pageParam }) => loadHistory(filter, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last, pages) => (last.more ? pages.length + 1 : undefined),
    enabled: historyOwner !== null,
    placeholderData: keepPreviousData,
    // Only while the live connection is down, and only while something is still on its way.
    refetchInterval: (q) =>
      !live && tab === "ongoing" && q.state.data?.pages.some((p) => p.groups.length > 0)
        ? FALLBACK_POLL_MS
        : false,
  });

  // A change between two pages can hand the same entry back twice; each is shown once.
  const groups = useMemo(() => {
    const seen = new Set<string>();
    const all: OrderGroup[] = [];
    for (const page of history.data?.pages ?? []) {
      for (const group of page.groups) {
        if (seen.has(group.key)) continue;
        seen.add(group.key);
        all.push(group);
      }
    }
    return all;
  }, [history.data]);

  // When an unpaid order's time to pay runs out, the list is asked again and the server cancels it.
  const nextExpiry = groups
    .flatMap((g) => g.orders.flatMap((o) => (o.payBy !== null ? [o.payBy] : [])))
    .sort((a, b) => a - b)[0];
  const { refetch } = history;
  useEffect(() => {
    if (nextExpiry === undefined) return;
    const wait = nextExpiry - (Date.now() + clockOffset) + 1500;
    const timer = window.setTimeout(() => void refetch(), Math.min(Math.max(wait, 0), 2 ** 31 - 1));
    return () => window.clearTimeout(timer);
  }, [nextExpiry, clockOffset, refetch]);

  const [again, setAgain] = useState<{ lines: OrderLine[]; from: Mode } | null>(null);
  const orderAgain = (group: OrderGroup) =>
    setAgain({ lines: mergeLines(group.orders), from: group.orders[0]?.mode ?? "pickup" });

  // Ongoing: what needs paying first, then what is being made, then what is booked for later.
  const waiting = groups.filter((g) => g.orders.some((o) => o.status === "awaiting_payment"));
  const scheduled = groups.filter((g) => g.orders.every((o) => o.status === "scheduled"));
  const active = groups.filter((g) => !waiting.includes(g) && !scheduled.includes(g));

  const monthLabel = (month: string) =>
    new Date(`${month}-15T12:00:00+08:00`).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-GB", {
      timeZone: MYT,
      month: "long",
      year: "numeric",
    });
  const card = (group: OrderGroup) => (
    <GroupCard key={group.key} group={group} onAgain={() => orderAgain(group)} />
  );
  const load = useLoad(history);

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("ordersTitle")} />

      <div className="sticky top-12 z-10 bg-background/95 px-4 pt-2 pb-2 backdrop-blur-sm">
        <nav className="grid grid-cols-3 gap-2" aria-label={t("ordersTitle")}>
          {HISTORY_TABS.map((x) => (
            <Link
              key={x}
              from={Route.fullPath}
              to="."
              replace
              search={(prev) => ({ ...prev, tab: x })}
              aria-current={x === tab ? "page" : undefined}
              data-testid={`tab-${x}`}
              className={cn(
                "rounded-full py-2 text-center text-xs",
                x === tab ? "bg-primary font-bold text-primary-foreground" : "bg-card",
              )}
            >
              {t(TAB_LABELS[x])}
            </Link>
          ))}
        </nav>

        <div className="relative mt-2">
          <Search
            aria-hidden
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value.slice(0, 40))}
            placeholder={t("searchOrders")}
            aria-label={t("searchOrders")}
            className="h-9 w-full min-w-0 rounded-full border border-input bg-card pr-9 pl-9 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-search-cancel-button]:hidden"
          />
          {text && (
            <button
              type="button"
              aria-label={t("clearSearch")}
              onClick={() => setText("")}
              className="absolute top-1/2 right-2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full bg-muted text-muted-foreground"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div
          className="no-scrollbar mt-2 flex gap-2 overflow-x-auto"
          role="group"
          aria-label={t("orderType")}
        >
          {HISTORY_MODES.map((x) => (
            <Link
              key={x}
              from={Route.fullPath}
              to="."
              replace
              search={(prev) => ({ ...prev, mode: x })}
              aria-current={x === mode ? "true" : undefined}
              data-testid={`mode-${x}`}
              className={chip(x === mode)}
            >
              {t(MODE_LABELS[x])}
            </Link>
          ))}
        </div>
        <div
          className="no-scrollbar mt-2 flex gap-2 overflow-x-auto"
          role="group"
          aria-label={t("dateFilter")}
        >
          {HISTORY_RANGES.map((x) => (
            <Link
              key={x}
              from={Route.fullPath}
              to="."
              replace
              search={(prev) => ({ ...prev, range: x })}
              aria-current={x === range ? "true" : undefined}
              data-testid={`range-${x}`}
              className={chip(x === range)}
            >
              {t(RANGE_LABELS[x])}
            </Link>
          ))}
        </div>
      </div>

      <div className="px-4">
        {ready && !user ? (
          <p
            className="mt-2 rounded-xl bg-blush-soft px-4 py-3 text-xs leading-5 text-ink"
            data-testid="history-owner"
          >
            <b>{t("deviceHistory")}</b> · {t("deviceHistoryHint")}{" "}
            <Link
              to="/auth"
              search={{ redirect: "/orders" }}
              className="font-bold text-primary underline"
            >
              {t("signIn")}
            </Link>
          </p>
        ) : (
          ready && (
            <p className="mt-2 text-[11px] text-muted-foreground" data-testid="history-owner">
              {t("accountHistory")}
            </p>
          )
        )}
        {guestBills.map((bill) => (
          <p
            key={bill.id}
            data-testid="guest-bill-note"
            className="mt-2 rounded-xl bg-blush-soft px-4 py-3 text-xs leading-5 text-ink"
          >
            <b>
              {orderPlace("dinein", bill.tableNo)} · {rm(billTotals(bill.rounds).total)}
            </b>{" "}
            · {t("guestBillNote")}{" "}
            <Link to="/bill" className="font-bold text-primary underline">
              {t("viewBill")}
            </Link>
          </p>
        ))}
        <StaleNote load={load} className="mt-2" />
        {!live && !load.stale && tab === "ongoing" && groups.length > 0 && (
          <p role="status" className="mt-2 text-[11px] text-muted-foreground">
            {t("liveOff")}
          </p>
        )}

        {load.state !== "ready" ? (
          <LoadNote load={load} failed={t("historyFailed")} className="px-4 pt-12" />
        ) : groups.length === 0 ? (
          <div
            className="flex flex-col items-center px-4 pt-8 text-center"
            data-testid="orders-empty"
          >
            {filtered ? (
              <>
                <p className="mt-8 font-hand text-2xl tracking-widest text-sky">
                  {t("noMatches")}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">{t("noMatchesHint")}</p>
                <Link
                  from={Route.fullPath}
                  to="."
                  replace
                  search={{ tab }}
                  className={`mt-6 ${primary}`}
                >
                  {t("clearFilters")}
                </Link>
              </>
            ) : (
              <>
                <img src={kitchenArt} alt="" className="w-full" />
                <p className="mt-6 font-hand text-2xl tracking-widest text-sky">
                  {t(
                    tab === "ongoing"
                      ? "noOngoing"
                      : tab === "completed"
                        ? "noCompleted"
                        : "noCancelled",
                  )}
                </p>
                <p className="mt-1 text-sm text-muted-foreground">
                  {t(tab === "ongoing" ? "noOngoingHint" : "noOrdersHint")}
                </p>
                <Link to="/menu" className={`mt-6 ${primary}`}>
                  {t("goOrder")}
                </Link>
                {tab === "ongoing" && (
                  <Link
                    from={Route.fullPath}
                    to="."
                    replace
                    search={{ tab: "completed" }}
                    className="mt-4 text-xs text-primary underline"
                  >
                    {t("seeCompleted")}
                  </Link>
                )}
              </>
            )}
          </div>
        ) : tab === "ongoing" ? (
          <>
            <ul className="mt-3 space-y-3">{[...waiting, ...active].map(card)}</ul>
            {scheduled.length > 0 && (
              <section className="mt-5" data-testid="scheduled-section">
                <h2 className="font-hand text-xl tracking-wider text-sky">
                  {t("scheduledOrders")}
                </h2>
                <ul className="mt-2 space-y-3">{scheduled.map(card)}</ul>
              </section>
            )}
          </>
        ) : (
          byMonth(groups).map(({ month, groups: inMonth }) => (
            <section key={month} className="mt-4" data-testid="month-group">
              <h2 className="font-hand text-xl tracking-wider text-sky">{monthLabel(month)}</h2>
              <ul className="mt-2 space-y-3">{inMonth.map(card)}</ul>
            </section>
          ))
        )}

        {history.isFetchNextPageError && (
          <p role="alert" className="mt-5 text-center text-xs text-muted-foreground">
            {t("moreFailed")}
          </p>
        )}
        {load.state === "ready" && history.hasNextPage && (
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              disabled={history.isFetchingNextPage}
              onClick={() => void history.fetchNextPage()}
              data-testid="load-more"
              className="rounded-full border border-primary px-6 py-2 text-sm font-bold text-primary disabled:opacity-60"
            >
              {t(history.isFetchingNextPage ? "loadingMore" : "loadMore")}
            </button>
          </div>
        )}
      </div>

      <ReorderSheet
        lines={again?.lines ?? null}
        from={again?.from ?? "pickup"}
        onClose={() => setAgain(null)}
      />
    </div>
  );
}

/** One entry of the list: a single order, or a personal dining visit with all its rounds. */
function GroupCard({ group, onAgain }: { group: OrderGroup; onAgain: () => void }) {
  const { t, tn, pick, lang } = useI18n();
  const { branches, dining, bill } = useStore();
  const statusLabel = useStatusLabel();
  const paymentLabel = usePaymentLabel();
  const collectLabel = useCollectLabel();
  const arrivalLabel = useArrivalLabel();
  const lineText = useLineText();
  const now = useNow();

  // The newest round speaks for a visit; a single order is its own newest round.
  const order = group.orders[group.orders.length - 1];
  if (!order) return null;
  const totals = groupTotals(group);
  const lines = mergeLines(group.orders);
  const shown = lines.length > 0 ? lines : order.lines;
  const working = group.orders.find((o) => inProgress(o.status)) ?? order;
  const progress = progressOf(working);
  const awaiting = order.status === "awaiting_payment";
  const online = order.mode === "pickup" || order.mode === "delivery";
  const comesFor = order.pickupNo ?? soldNo(order);
  const closed = group.orders.every((o) => !inProgress(o.status) && o.status !== "awaiting_payment");
  const settled = closed && (!group.visit || group.visit.paid);
  const branchName =
    order.branchWas?.name ?? branches.find((b) => b.id === order.branchId)?.name ?? null;
  const place = order.tableNo
    ? tn("table", order.tableNo)
    : branchName
      ? pick(branchName)
      : null;
  const payment = paymentLabel(group);
  const atThisTable = group.visit !== null && dining !== null && bill?.id === group.visit.id;

  return (
    <li data-testid="order-card" className="rounded-xl bg-card p-4 shadow-xs">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
        <span className="flex min-w-0 items-center gap-1.5 font-bold text-ink">
          <ModeIcon mode={order.mode} />
          <span className="min-w-0 truncate" data-testid="order-place">
            {t(order.mode)}
            {place ? ` · ${place}` : ""}
          </span>
        </span>
        <span className="shrink-0 rounded-full bg-secondary px-2 py-0.5 font-bold text-ink">
          <span data-testid="order-status">{statusLabel(working)}</span>
        </span>
      </div>
      <p className="mt-1 truncate text-[11px] text-muted-foreground">
        {group.orders.length > 1
          ? `${tn("roundsCount", group.orders.length)} · #${group.orders[0]?.orderNo} – #${order.orderNo}`
          : `${t("orderNo")} #${order.orderNo}`}
        {" · "}
        {new Date(order.placedAt).toLocaleString(lang === "zh" ? "zh-CN" : "en-GB", {
          timeZone: MYT,
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })}
      </p>

      {progress && !settled && (
        <div
          role="progressbar"
          aria-valuemin={1}
          aria-valuemax={progress.total}
          aria-valuenow={progress.step}
          aria-label={statusLabel(working)}
          data-testid="order-progress"
          className="mt-2 flex gap-1"
        >
          {Array.from({ length: progress.total }, (_, i) => (
            <span
              key={i}
              className={cn("h-1.5 flex-1 rounded-full", i < progress.step ? "bg-primary" : "bg-muted")}
            />
          ))}
        </div>
      )}

      <div className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
        <span className="flex -space-x-2">
          {shown.slice(0, 3).map((line) => (
            <img
              key={line.key}
              src={lineText(line).image}
              alt=""
              loading="lazy"
              className="h-10 w-10 rounded-md border-2 border-card object-cover"
            />
          ))}
        </span>
        <span className="min-w-0 text-xs">
          <span className="block truncate font-semibold text-foreground">
            {shown
              .slice(0, 2)
              .map((line) => lineText(line).name)
              .join(", ")}
            {shown.length > 2 ? ` +${shown.length - 2}` : ""}
          </span>
          <span className="block truncate text-muted-foreground" data-testid="order-context">
            {tn("itemsCount", totals.items)}
            {comesFor && (
              <>
                {" · "}
                <b className="text-ink" data-testid="order-pickup-no">
                  {comesFor}
                </b>
              </>
            )}
            {order.mode === "pickup" &&
              order.collectAt !== null &&
              !closed &&
              ` · ${tn("collectAt", collectLabel(order.collectAt, now ?? order.placedAt))}`}
            {order.delivery &&
              (closed
                ? ` · ${formatAddress(order.delivery.address)}`
                : !isStuck(order.delivery.trouble)
                  ? ` · ${t("estimatedArrival")} ${arrivalLabel(order.delivery)}`
                  : order.delivery.trouble.state === "hold" && order.delivery.trouble.until !== null
                    ? ` · ${tn("keptUntil", mytTime(order.delivery.trouble.until))}`
                    : "")}
          </span>
        </span>
      </div>

      {awaiting && order.payBy !== null && (
        <p className="mt-2 text-[11px] text-primary" data-testid="order-pay-by">
          {tn("payBy", mytTime(order.payBy))}
        </p>
      )}
      {order.cancelReason === "payment_expired" && (
        <p className="mt-2 text-[11px] text-muted-foreground">{t("paymentExpiredNote")}</p>
      )}

      <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border pt-3">
        <span className="min-w-0 text-xs">
          <span className="text-base font-extrabold text-foreground" data-testid="order-total">
            {rm(totals.total)}
          </span>
          {payment && (
            <span
              className="mt-0.5 block truncate text-[11px] text-muted-foreground"
              data-testid="order-payment"
            >
              {payment}
            </span>
          )}
        </span>
        <span className="flex shrink-0 items-center gap-3 text-xs">
          <Link
            to="/order/$orderId"
            params={{ orderId: order.id }}
            className="text-muted-foreground underline"
          >
            {t("viewDetails")}
          </Link>
          {online && !closed ? (
            <Link
              to={order.mode === "pickup" ? "/pickup/$orderId" : "/delivery/$orderId"}
              params={{ orderId: order.id }}
              className="rounded-full bg-primary px-3 py-1.5 font-bold text-primary-foreground"
            >
              {awaiting ? tn("payNow", rm(order.total)) : t("trackOrder")}
            </Link>
          ) : atThisTable ? (
            <Link
              to="/bill"
              className="rounded-full bg-primary px-3 py-1.5 font-bold text-primary-foreground"
            >
              {t("viewBill")}
            </Link>
          ) : (
            closed && (
              <button
                type="button"
                onClick={onAgain}
                className="rounded-full border border-primary px-3 py-1.5 font-bold text-primary"
              >
                {t("orderAgain")}
              </button>
            )
          )}
        </span>
      </div>
    </li>
  );
}
