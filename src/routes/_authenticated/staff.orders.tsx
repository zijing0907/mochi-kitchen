import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { numberOf, useWords } from "@/components/staff/handover/use-words";
import { StaffModeIcon } from "@/components/staff/order-parts";
import { OpenCards, PastCards } from "@/components/staff/OrderCards";
import { OrdersBar } from "@/components/staff/OrdersBar";
import { NotYourPage } from "@/components/staff/StaffShell";
import { card, field, plainButton } from "@/components/staff/styles";
import { useLayout, usePlace, type Layout } from "@/components/staff/use-layout";
import { useTyped } from "@/components/staff/use-typed";
import { isMeant, type Placed } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { toTable } from "@/lib/menu";
import { isOpen, PAST_MAX, PAST_STEP } from "@/lib/staff";
import { useDesk, usePastOrders } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { listOrders, readListed, sortOf, toNumber, type Listed, type Tab } from "@/lib/staff-list";
import { useHandover } from "@/lib/use-handover";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/orders")({
  validateSearch: readListed,
  head: staffHead(
    "Staff orders",
    "The orders of a branch, for the staff of Mochi's Little Kitchen.",
  ),
  component: OrdersPage,
});

/** What a tab says when nothing is in it. */
const NOTHING: Record<Tab, Key> = {
  active: "noOpenOrders",
  new: "noSuchOrders",
  preparing: "noSuchOrders",
  ready: "noSuchOrders",
  scheduled: "noBookedOrders",
  history: "noPastOrders",
};

function OrdersPage() {
  const { t, tn } = useI18n();
  const { me, can, branchId, role } = useDesk();
  const { query, watched, now } = useWatch();
  const load = useLoad(query);
  const [layout, setLayout] = useLayout();

  const { show, sort, q = "", state: asked } = Route.useSearch();
  const navigate = Route.useNavigate();
  const change = (next: Partial<Listed>) =>
    void navigate({ search: (before) => ({ ...before, ...next }), replace: true });
  const [typed, setTyped] = useTyped(q, (now) => change({ q: now || undefined }));
  // The kitchen is done with what is over.
  const withHistory = can("orders");
  const state = asked === "history" && !withHistory ? undefined : asked;
  const listed = useMemo<Listed>(
    () => ({ show, state, sort, q: typed }),
    [show, state, sort, typed],
  );
  const { rows, counts } = useMemo(() => listOrders(watched ?? [], listed), [watched, listed]);
  const { placed, now: handoverNow } = useHandover();

  const bar = useRef<HTMLDivElement>(null);
  const view = [branchId, role, show, state, sort, typed].join();
  const hold = usePlace(bar, layout, view);
  if (!can("orders", "kitchen") || query.data === null) return <NotYourPage />;

  const inHistory = state === "history";
  const searching = toNumber(typed) !== null;
  const filtered = searching || show !== undefined;
  // What its rider has is neither open here nor over, but whoever types its number has to find it.
  const away = searching
    ? (placed?.filter(
        ({ order }) => !isOpen(order) && (!show || order.mode === show) && isMeant(order, typed),
      ) ?? [])
    : [];
  const nothing = away.length === 0 && (
    <div className="flex flex-col items-center gap-5 px-6 pt-16 pb-6 text-center text-muted-foreground">
      <p>{t(searching ? "noneFound" : show ? "noSuchOrders" : NOTHING[state ?? "active"])}</p>
      <div className="flex flex-wrap justify-center gap-3 text-foreground empty:hidden">
        {searching && withHistory && !inHistory && (
          <button
            type="button"
            onClick={() => change({ state: "history", sort: undefined })}
            className={plainButton}
          >
            {t("findInHistory")}
          </button>
        )}
        {filtered && (
          <button
            type="button"
            onClick={() => {
              setTyped("");
              change({ show: undefined, q: undefined, ...(!inHistory && { state: undefined }) });
            }}
            className={plainButton}
          >
            {t("showAllOrders")}
          </button>
        )}
      </div>
    </div>
  );
  return (
    <div className="@container/page px-3 pb-6 md:px-4.5">
      <OrdersBar
        ref={bar}
        listed={listed}
        typed={typed}
        counts={watched && counts}
        withHistory={withHistory}
        layout={layout}
        onType={setTyped}
        onList={change}
        onLayout={(next) => {
          hold();
          setLayout(next);
        }}
      />
      <div className="pt-3">
        {away.length > 0 && handoverNow !== null && <Away placed={away} now={handoverNow} />}
        {inHistory ? (
          <History listed={{ show, sort, state, q }} now={now} layout={layout} nothing={nothing} />
        ) : (
          <>
            <StaleNote load={load} className="mb-3 text-sm" />
            <LoadNote load={load} failed={t("staffOrdersFailed")} />
            {watched && now !== null && (
              <>
                <OpenCards rows={rows} all={watched} now={now} layout={layout} view={view} />
                {rows.length === 0 && nothing}
                <Found>{filtered && tn("foundOrders", rows.length)}</Found>
              </>
            )}
          </>
        )}
      </div>
      {me.admin && <TableQr />}
    </div>
  );
}

/** For whoever does not see the list get shorter. */
const Found = ({ children }: { children: ReactNode }) => (
  <p role="status" className="sr-only">
    {children}
  </p>
);

/** Orders that are looked after on the page for pickups and deliveries, and nowhere else. */
function Away({ placed, now }: { placed: readonly Placed[]; now: number }) {
  const { t } = useI18n();
  const words = useWords();
  return (
    <section aria-label={t("handoverFound")} className={cn(card, "mb-3 px-4 pt-2.5 pb-1")}>
      <h2 className="text-[0.95rem] font-bold text-muted-foreground">{t("handoverFound")}</h2>
      <ul className="divide-y divide-line">
        {placed.map(({ order, sign }) => (
          <li key={order.id}>
            <Link
              to="/staff/orders/handover"
              search={{ at: order.id }}
              data-testid="away-order"
              className="-mx-2 flex min-h-14 items-center gap-3 rounded-lg px-2 py-1.5 outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              <StaffModeIcon mode={order.mode} className="size-6" />
              <span className="text-[1.1rem] font-extrabold">{numberOf(order)}</span>
              <span className="min-w-0 flex-1 truncate">{order.name}</span>
              <span className="text-right text-muted-foreground">{words.sign(sign, now)}</span>
              <ChevronRight aria-hidden="true" className="size-4.5 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What the branch has nothing left to do for, a part at a time. */
function History({
  listed,
  now,
  layout,
  nothing,
}: {
  listed: Listed;
  /** null while the server's clock is not known. */
  now: number | null;
  layout: Layout;
  nothing: ReactNode;
}) {
  const { t, tn } = useI18n();
  const { branchId, role } = useDesk();
  const { show = null, q } = listed;
  const number = toNumber(q);
  const oldestFirst = sortOf(listed) === "oldest";
  // Whoever looks for something else starts with the first part of that.
  const list = [branchId, role, show, number, oldestFirst].join();
  const [part, setPart] = useState({ list, limit: PAST_STEP });
  const limit = part.list === list ? part.limit : PAST_STEP;
  const query = usePastOrders({ show, number, oldestFirst, limit });
  const { data, isPlaceholderData: busy, dataUpdatedAt } = query;
  const load = useLoad(query);
  return (
    <>
      <StaleNote load={load} className="mb-3 text-sm" />
      <LoadNote load={load} failed={t("staffOrdersFailed")} />
      {data && load.state === "ready" && (
        <>
          <PastCards orders={data.orders} now={now ?? dataUpdatedAt} layout={layout} busy={busy} />
          {data.orders.length === 0 && !busy && nothing}
          {data.more && (
            <div className="flex justify-center pt-5 text-muted-foreground">
              {limit < PAST_MAX ? (
                <button
                  type="button"
                  aria-disabled={busy}
                  onClick={() => !busy && setPart({ list, limit: limit + PAST_STEP })}
                  className={cn(plainButton, "text-foreground aria-disabled:opacity-55")}
                >
                  {t(busy ? "loadingMore" : "loadMore")}
                </button>
              ) : (
                <p>{t("olderPast")}</p>
              )}
            </div>
          )}
          <Found>
            {(show ?? number) !== null && !busy && tn("foundOrders", data.orders.length)}
          </Found>
        </>
      )}
    </>
  );
}

/** A printable QR code that opens the menu for one table. */
function TableQr() {
  const { t, tn } = useI18n();
  const [input, setInput] = useState("A01");
  const table = toTable(input);
  const [image, setImage] = useState<{ table: string; src: string; url: string } | null>(null);

  useEffect(() => {
    if (!table) return;
    let cancelled = false;
    const url = `${window.location.origin}/menu?table=${encodeURIComponent(table)}`;
    void import("qrcode")
      .then((m) =>
        ("default" in m ? (m.default as typeof m) : m).toDataURL(url, { margin: 1, width: 320 }),
      )
      .then((src) => {
        if (!cancelled) setImage({ table, src, url });
      });
    return () => {
      cancelled = true;
    };
  }, [table]);

  return (
    <section className={cn(card, "mt-3 max-w-md p-4")}>
      <h2 className="text-lg font-bold">{t("tableQr")}</h2>
      <label className="mt-2 block text-sm font-bold">
        {t("tableNumber")}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={8}
          className={cn(field, "mt-1 px-4 font-normal")}
        />
      </label>
      {table && image?.table === table ? (
        <div className="mt-3 flex flex-col items-center text-center">
          <img
            src={image.src}
            alt={tn("table", table)}
            data-testid="table-qr"
            className="w-40 rounded-md border border-line"
          />
          <p className="mt-2 font-hand text-xl">{tn("table", table)}</p>
          <p className="mt-1 text-xs break-all text-muted-foreground">{image.url}</p>
        </div>
      ) : (
        !table && <p className="mt-2 text-sm text-muted-foreground">{t("tableInvalid")}</p>
      )}
      <p className="mt-2 text-sm text-muted-foreground">{t("tableQrHint")}</p>
    </section>
  );
}
