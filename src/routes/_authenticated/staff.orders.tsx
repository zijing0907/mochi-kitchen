import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { useLineText } from "@/components/OrderParts";
import { ModeTabs } from "@/components/staff/LiveOrders";
import { PaceIcon, StaffModeIcon, StatePill, TONES } from "@/components/staff/order-parts";
import { OrderLink } from "@/components/staff/OrderLink";
import { StepButton, useSteps } from "@/components/staff/OrderSteps";
import { NotYourPage, PageTitle } from "@/components/staff/StaffShell";
import { useSteady } from "@/components/staff/steady";
import { card, field } from "@/components/staff/styles";
import { formatAddress } from "@/lib/delivery";
import { useI18n } from "@/lib/i18n";
import { together, useLoad } from "@/lib/load";
import { toTable } from "@/lib/menu";
import { rm } from "@/lib/pickup";
import { isOpen, type StaffOrder } from "@/lib/staff";
import { useDesk, useStaffOrders } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { useMoment, useOrderName, usePaceText } from "@/lib/staff-label";
import { isShown, readShown, type Watched } from "@/lib/staff-watch";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/orders")({
  validateSearch: readShown,
  head: staffHead(
    "Staff orders",
    "The orders of a branch, for the staff of Mochi's Little Kitchen.",
  ),
  component: OrdersPage,
});

function OrdersPage() {
  const { t } = useI18n();
  const { me, can, branchId } = useDesk();
  const { show, state } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { query, watched, now } = useWatch();
  const recent = useStaffOrders();
  const load = useLoad(query);
  const recentLoad = useLoad(recent);
  const shown = useMemo(() => ({ show, state }), [show, state]);
  if (!can("orders", "kitchen") || query.data === null || recent.data === null)
    return <NotYourPage />;

  const matching = watched?.filter(({ order }) => isShown(order, shown)) ?? [];
  const withFinished = !state;
  const finished = withFinished
    ? (recent.data?.filter((order) => !isOpen(order) && (!show || order.mode === show)) ?? [])
    : [];
  const complete = !withFinished || recentLoad.state === "ready";
  return (
    <div className="px-3 pb-6 md:px-4.5">
      <PageTitle title={t("tabOrders")} />
      <StaleNote load={together(load, recentLoad)} className="mb-3 text-sm" />
      <ModeTabs
        shown={shown}
        onShow={(search) => void navigate({ search, replace: true })}
        className="mb-3.5"
      />
      <LoadNote load={load} failed={t("staffOrdersFailed")} />
      {watched && now !== null && (
        <>
          <OpenCards
            key={`${show} ${state} ${branchId}`}
            matching={matching}
            all={watched}
            now={now}
          />
          {matching.length + finished.length === 0 && complete && (
            <p className="pt-12 text-center text-muted-foreground">
              {t(show || state ? "noSuchOrders" : "noOrders")}
            </p>
          )}
          {withFinished && (finished.length > 0 || !complete) && (
            <h2 className="mt-6 mb-3 text-lg font-extrabold">{t("finishedOrders")}</h2>
          )}
          {withFinished && (
            <LoadNote load={recentLoad} failed={t("staffOrdersFailed")} className="px-8 py-6" />
          )}
          <ul className={grid}>
            {finished.map((order) => (
              <OrderCard key={order.id} order={order} now={now} />
            ))}
          </ul>
        </>
      )}
      {me.admin && <TableQr />}
    </div>
  );
}

const grid = "grid grid-cols-[repeat(auto-fill,minmax(min(20rem,100%),1fr))] gap-3";

/** What there is still to do, most pressing first, with all that has to be made. */
function OpenCards({
  matching,
  all,
  now,
}: {
  matching: readonly Watched[];
  all: readonly Watched[];
  now: number;
}) {
  const { doing } = useSteps();
  const { rows, hands, guard } = useSteady(matching, all);
  return (
    <ul {...hands} className={grid}>
      {rows.map((watched) => {
        const { order, gone } = watched;
        const over = gone && !doing.has(order.id);
        return (
          <OrderCard key={order.id} order={order} now={now} watched={watched} faded={over}>
            {!over && <StepButton watched={watched} guard={guard} className="relative z-10 px-4" />}
          </OrderCard>
        );
      })}
    </ul>
  );
}

function OrderCard({
  order,
  now,
  watched,
  faded = !watched,
  children,
}: {
  order: StaffOrder;
  now: number;
  /** How it is doing, while there is still something to do for it. */
  watched?: Watched;
  faded?: boolean;
  children?: React.ReactNode;
}) {
  const { t, tn } = useI18n();
  const orderName = useOrderName();
  const paceText = usePaceText();
  const moment = useMoment();
  const lineText = useLineText();
  const { desk, mode } = order;
  const contact = [desk?.customerName, desk?.customerPhone].filter(Boolean).join(" ");
  const round = watched?.order.round ?? null;
  const tone = watched?.pace.tone ?? "calm";
  return (
    <li
      data-testid="staff-order"
      className={cn(
        card,
        "relative flex flex-col p-4",
        tone === "urgent" && !faded && "border-alert/50 bg-alert-soft",
        faded && "opacity-60",
      )}
    >
      <div className="flex items-start gap-2.5">
        <StaffModeIcon mode={mode} className="mt-0.5 size-6" />
        <OrderLink
          id={order.id}
          className="min-w-0 flex-1 leading-snug outline-hidden after:absolute after:inset-0 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-ring"
        >
          <span className="text-[1.05rem] font-bold break-words">{orderName(order)}</span>
          {round !== null && round > 1 && (
            <span className="ml-2 text-sm text-muted-foreground">{tn("round", round)}</span>
          )}
          <span className="block text-sm text-muted-foreground">
            #{order.orderNo} · {t(order.guest ? "guestLabel" : "memberLabel")}
          </span>
        </OrderLink>
        <StatePill order={order} later={watched?.pace.stage === "later"} />
      </div>
      {order.collectAt !== null && (
        <p className="mt-2 text-sm font-bold" data-testid="staff-pickup">
          {tn("collectAt", moment(order.collectAt, now))}
        </p>
      )}
      {(contact || desk?.address) && (
        <p className="mt-1.5 text-sm break-words" data-testid="staff-customer">
          {[contact, desk?.address && formatAddress(desk.address), desk?.pref && t(desk.pref)]
            .filter(Boolean)
            .join(" · ")}
        </p>
      )}
      {order.remarks && (
        <p className="mt-2 rounded-lg bg-warn-soft px-3 py-1.5 text-sm break-words">
          <b>{t("customerNote")}:</b> {order.remarks}
        </p>
      )}
      <ul className="mt-3 mb-3 flex-1 space-y-1">
        {order.lines.map((line) => {
          const { name, options } = lineText(line);
          return (
            <li key={line.key} className="flex gap-2.5">
              <span className="min-w-6 shrink-0 font-extrabold">{line.qty}×</span>
              <span className="min-w-0 break-words">
                <span className="font-bold">{name}</span>
                {options && <span className="ml-1.5 text-sm text-muted-foreground">{options}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line pt-3 text-sm text-muted-foreground">
        <p>
          {[
            moment(order.placedAt, now),
            desk &&
              (mode === "dinein"
                ? t("payAtCounter")
                : desk.payment === "paid"
                  ? t("paidDemo")
                  : desk.payment === "refunded"
                    ? t("refundedDemo")
                    : null),
            desk && rm(desk.total),
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {watched && (
          <div className="mt-1 flex min-h-11 items-center justify-between gap-3">
            <span
              className={cn(
                "flex min-w-0 items-center gap-1.5 text-balance",
                TONES[tone].text,
                tone !== "calm" && "font-bold",
              )}
            >
              {tone !== "calm" && <PaceIcon tone={tone} className="size-4.5" />}
              {paceText(watched, now)}
            </span>
            {children}
          </div>
        )}
      </div>
    </li>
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
