import { Link } from "@tanstack/react-router";
import { ChevronRight, X } from "lucide-react";
import { useMemo } from "react";

import { LoadNote } from "@/components/LoadNote";
import { useI18n, type Key } from "@/lib/i18n";
import type { Load } from "@/lib/load";
import { useModeLabel, useOrderName, usePaceText } from "@/lib/staff-label";
import { isShown, SHOWN_MODES, type OrderState, type Shown, type Watched } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { PaceIcon, StaffModeIcon, StatePill, TONES, useDishes } from "./order-parts";
import { OrderLink } from "./OrderLink";
import { StepButton, useSteps } from "./OrderSteps";
import { useSteady } from "./steady";
import { card, panelTitle, quietButton } from "./styles";

/** How many fit on a tablet without scrolling. The rest is one tap away. */
const SHOWN = 5;

const STATE_NAMES: Record<OrderState, Key> = {
  new: "newOrder",
  preparing: "preparing",
  ready: "readyState",
  scheduled: "scheduled",
};

/** Which kind of orders a list shows. */
export function ModeTabs({
  shown,
  onShow,
  className,
}: {
  shown: Shown;
  onShow: (shown: Shown) => void;
  className?: string;
}) {
  const { t, tn } = useI18n();
  const modeLabel = useModeLabel();
  const { show, state } = shown;
  return (
    <div
      role="group"
      aria-label={t("liveOrders")}
      className={cn(
        "no-scrollbar flex shrink-0 items-stretch overflow-x-auto border-b border-line",
        className,
      )}
    >
      {[undefined, ...SHOWN_MODES].map((mode) => (
        <button
          key={mode ?? "all"}
          type="button"
          aria-pressed={show === mode}
          onClick={() => onShow({ show: mode, state })}
          className="relative h-11 shrink-0 px-4 whitespace-nowrap text-muted-foreground outline-hidden after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:rounded-full hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:font-extrabold aria-pressed:text-foreground aria-pressed:after:bg-primary @min-[30rem]:px-4.5"
        >
          {mode ? modeLabel(mode) : t("modeAll")}
        </button>
      ))}
      {state && (
        // Easily forgotten, and then other orders would seem to be missing.
        <button
          type="button"
          aria-label={tn("clearFilter", t(STATE_NAMES[state]))}
          onClick={() => onShow({ show })}
          className="my-1.5 ml-auto flex shrink-0 items-center gap-1.5 rounded-full bg-secondary px-3 text-sm font-bold text-secondary-foreground outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t(STATE_NAMES[state])}
          <X aria-hidden="true" className="size-4" />
        </button>
      )}
    </div>
  );
}

/** What there is to do now, most pressing first. */
export function LiveOrders({
  watched,
  now,
  load,
  shown,
  onShow,
}: {
  watched: readonly Watched[] | null;
  now: number | null;
  load: Load;
  shown: Shown;
  onShow: (shown: Shown) => void;
}) {
  const { t, tn } = useI18n();
  const matching = useMemo(
    () => watched?.filter((one) => isShown(one, shown)) ?? [],
    [watched, shown],
  );
  /** Booked, and nothing to do for yet, so they are not among the others. */
  const later =
    watched?.filter((one) => isShown(one, { ...shown, state: "scheduled" })).length ?? 0;
  const filtered = shown.show !== undefined || shown.state !== undefined;
  return (
    <section
      aria-label={t("liveOrders")}
      className={cn(
        card,
        "@container/live flex min-w-0 flex-col px-3 pt-3 pb-1.5 @min-[44rem]/page:px-3.5",
      )}
    >
      <div className="flex min-h-10 shrink-0 items-center gap-2 pl-1">
        <h2 className={cn(panelTitle, "mr-auto")}>{t("liveOrders")}</h2>
        {later > 0 && !shown.state && (
          <Link
            to="/staff/orders"
            search={{ show: shown.show, state: "scheduled" }}
            className={cn(quietButton, "px-1.5 text-[0.95rem] text-muted-foreground")}
          >
            {tn("laterCount", later)}
          </Link>
        )}
        {matching.length > 0 && (
          <Link
            to="/staff/orders"
            search={shown}
            className={cn(quietButton, "gap-1.5 px-2.5 font-bold")}
          >
            {tn("viewAll", matching.length)}
            <ChevronRight aria-hidden="true" className="size-4.5" />
          </Link>
        )}
      </div>
      <ModeTabs shown={shown} onShow={onShow} />
      {watched && now !== null ? (
        matching.length > 0 ? (
          <Rows
            // Somebody asked for other orders, so nothing of the last ones is held on to.
            key={`${shown.show} ${shown.state}`}
            first={matching.slice(0, SHOWN)}
            all={watched}
            now={now}
          />
        ) : (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-12 text-center text-muted-foreground">
            <p>{t(filtered ? "noSuchOrders" : "noOpenOrders")}</p>
            {filtered && watched.length > 0 && (
              <button
                type="button"
                onClick={() => onShow({})}
                className="h-11 rounded-xl bg-secondary px-5 font-bold text-secondary-foreground outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring"
              >
                {t("showAllOrders")}
              </button>
            )}
          </div>
        )
      ) : (
        <LoadNote load={load} failed={t("staffOrdersFailed")} className="px-8 py-12" />
      )}
    </section>
  );
}

// One line per order where there is room; on a phone the time and the button go below the rest.
const areas =
  "grid items-center gap-x-2.5 px-2.5 grid-cols-[1.75rem_minmax(0,1fr)_auto] [grid-template-areas:'icon_order_state'_'icon_time_action'] @min-[30rem]/live:grid-cols-[1.75rem_minmax(0,1fr)_8.4rem_5rem_6rem] @min-[30rem]/live:[grid-template-areas:'icon_order_time_state_action'] @min-[36rem]/live:grid-cols-[1.75rem_minmax(0,1fr)_9.4rem_5.25rem_7.75rem] @min-[39rem]/live:grid-cols-[1.75rem_minmax(0,1fr)_9.4rem_5.7rem_7.75rem_1rem] @min-[39rem]/live:[grid-template-areas:'icon_order_time_state_action_more']";

function Rows({
  first,
  all,
  now,
}: {
  first: readonly Watched[];
  all: readonly Watched[];
  now: number;
}) {
  const { t, tn } = useI18n();
  const orderName = useOrderName();
  const paceText = usePaceText();
  const dishesOf = useDishes();
  const { doing } = useSteps();
  const { rows, hands, guard } = useSteady(first, all);
  return (
    <>
      <div
        aria-hidden="true"
        className={cn(
          areas,
          "hidden h-9 shrink-0 text-[0.92rem] text-muted-foreground @min-[30rem]/live:grid",
        )}
      >
        <span className="[grid-area:order]">{t("orderNo")}</span>
        <span className="[grid-area:time]">{t("when")}</span>
        <span className="text-center [grid-area:state]">{t("colStatus")}</span>
        <span className="text-center [grid-area:action]">{t("colAction")}</span>
      </div>
      <ul {...hands} className="flex flex-1 flex-col">
        {rows.map((watched) => {
          const { order, pace, gone } = watched;
          const { dishes, more } = dishesOf(order.lines);
          const { text } = TONES[pace.tone];
          return (
            <li
              key={order.id}
              data-testid="live-order"
              className={cn(
                areas,
                "relative min-h-16 flex-auto gap-y-1.5 border-t border-line py-2.5 @min-[30rem]/live:max-h-[6.5rem] @min-[30rem]/live:flex-1 @min-[30rem]/live:border-t @min-[30rem]/live:py-1.5",
                pace.tone === "urgent" && !gone && "bg-alert-soft",
                gone && !doing.has(order.id) && "opacity-55",
              )}
            >
              <StaffModeIcon mode={order.mode} className="size-6 [grid-area:icon]" />
              <OrderLink
                id={order.id}
                className="block min-w-0 leading-snug outline-hidden [grid-area:order] after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset data-[status=active]:after:bg-foreground/5"
              >
                <span className="flex flex-wrap items-baseline gap-x-2">
                  <span className="text-[1.03rem] font-bold">{orderName(order)}</span>
                  {order.round !== null && order.round > 1 && (
                    <span className="text-sm text-muted-foreground">
                      {tn("round", order.round)}
                    </span>
                  )}
                </span>
                <span className="flex gap-1.5 text-[0.86rem] text-muted-foreground">
                  <span className="truncate">{dishes}</span>
                  {more && <span className="shrink-0">{more}</span>}
                </span>
              </OrderLink>
              <span
                data-testid="order-pace"
                className={cn(
                  "flex min-w-0 items-center gap-1.5 text-[0.92rem] leading-tight text-balance [grid-area:time]",
                  text,
                  pace.tone !== "calm" && "font-bold",
                )}
              >
                {pace.tone !== "calm" && <PaceIcon tone={pace.tone} className="size-4.5" />}
                {paceText(watched, now)}
              </span>
              <StatePill
                order={order}
                later={pace.stage === "later"}
                className="[grid-area:state] @min-[30rem]/live:w-full @min-[30rem]/live:px-1"
              />
              {!(gone && !doing.has(order.id)) && (
                <StepButton
                  watched={watched}
                  guard={guard}
                  className="relative z-10 min-w-26 [grid-area:action] @min-[30rem]/live:w-full @min-[30rem]/live:min-w-0"
                />
              )}
              <ChevronRight
                aria-hidden="true"
                className="hidden size-4.5 text-muted-foreground [grid-area:more] @min-[39rem]/live:block"
              />
            </li>
          );
        })}
      </ul>
    </>
  );
}
