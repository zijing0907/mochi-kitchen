import { ChevronDown } from "lucide-react";
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { useI18n } from "@/lib/i18n";
import {
  UNDO_MS,
  type AtStation,
  type KitchenOrder,
  type Notice,
  type Placed,
  type Ticket,
  type TicketLine,
} from "@/lib/kitchen";
import { calledNo } from "@/lib/order-types";
import { timingOf, type Limits, type Timing } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import type { Kitchen } from "./use-kitchen";
import { clock, type KitchenWords } from "./words";

/** A tap this soon after something else has come under the finger was meant for what was there before. */
const MOVED_MS = 500;
/** A double tap on Start must not finish the order as well. */
const STARTED_MS = 1_000;

// All sizes are in steps of the display's own text, so that everything grows with the screen and the setting.
const HEAD = "h-[4.88em]";
const ACTION = "h-[3.6em]";
const row =
  "grid w-full grid-cols-[1.75em_minmax(0,1fr)] border-b border-line px-[0.8em] py-[0.72em] text-left";

const itemText = "text-[1.48em] leading-[1.25] break-words";
const optionText = "text-[1.36em] leading-[1.15] font-medium break-words";
const crossedOff = "font-semibold text-muted-foreground line-through";

const isFinished = ({ crossed, done }: TicketLine) => crossed || done;

type Said = { words: KitchenWords; station: AtStation };

/** The other half of what a ticket says: which items, and what to know about them first. */
function Items({
  ticket: { order, lines, notices },
  words,
  station,
  onCross,
}: Said & {
  ticket: Ticket;
  /** Without it the items cannot be tapped. */
  onCross?: (event: MouseEvent, line: TicketLine) => void;
}) {
  const { t, tn } = useI18n();
  const others = words.others(order, station);
  return (
    <>
      {lines.map((line) => {
        const { name, options } = words.line(line);
        const what = (
          <>
            <span className={itemText}>{line.qty}</span>
            <span className="min-w-0">
              <span className={cn("block", itemText)}>{name}</span>
              {options && <span className={cn("block", optionText)}>{options}</span>}
            </span>
          </>
        );
        const off = isFinished(line) ? crossedOff : "font-bold";
        if (line.done || !onCross) {
          return (
            <div key={line.key} data-row className={cn(row, off)}>
              {what}
              {line.done && <span className="sr-only">{t("readyState")}</span>}
            </div>
          );
        }
        return (
          <button
            key={line.key}
            type="button"
            data-row
            aria-pressed={line.crossed}
            onClick={(event) => onCross(event, line)}
            className={cn(
              row,
              "touch-manipulation outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring focus-visible:ring-inset active:bg-muted",
              off,
            )}
          >
            {what}
          </button>
        );
      })}
      {notices
        .flatMap(({ id, items }) => (items ?? []).map((item) => ({ ...item, id })))
        .map((item) => {
          const { name, options } = words.line(item);
          return (
            <div key={`${item.id} ${item.key}`} data-row className={row}>
              <span className={cn(itemText, crossedOff)}>{item.qty}</span>
              <span className="flex min-w-0 items-baseline justify-between gap-[0.6em]">
                <span className={cn("min-w-0", crossedOff)}>
                  <span className={cn("block", itemText)}>{name}</span>
                  {options && <span className={cn("block", optionText)}>{options}</span>}
                </span>
                <span className="shrink-0 text-[1em] font-extrabold text-alert">
                  {t("cancelled")}
                </span>
              </span>
            </div>
          );
        })}
      {others && (
        <p className="px-[0.68em] py-[0.7em] text-[1.18em] leading-[1.25] font-medium text-muted-foreground">
          {tn("alsoStations", others)}
        </p>
      )}
    </>
  );
}

/** What has to be read before the items. */
function Bands({
  order: { note, again },
  notices,
}: {
  order: KitchenOrder;
  notices: readonly Notice[];
}) {
  const { t } = useI18n();
  return (
    <>
      {again && (
        <p className="shrink-0 border-b border-line bg-alert-soft px-[0.6em] py-[0.3em] text-[1.3em] leading-[1.25] font-bold text-alert">
          {t("ticketAgain")}
        </p>
      )}
      {notices.length > 0 && (
        <p className="shrink-0 bg-foreground px-[0.62em] py-[0.24em] text-[1.3em] leading-[1.25] font-bold text-card">
          {t("ticketChanged")}
        </p>
      )}
      {note && (
        <p className="shrink-0 border-b border-line bg-warn-soft px-[0.6em] py-[0.4em] text-[1.36em] leading-[1.25] font-semibold break-words">
          {note}
        </p>
      )}
    </>
  );
}

/** How high a ticket is when nothing of it is left out. It is measured and never seen. */
export function TicketCopy({ ticket, ...said }: Said & { ticket: Ticket }) {
  return (
    <div data-ticket={ticket.order.id} className="col-start-1 row-start-1 self-start">
      <div className={HEAD} />
      {/* A cancelled one stays as large as it was, so that nothing else moves. */}
      <Bands order={ticket.order} notices={ticket.state === "cancelled" ? [] : ticket.notices} />
      <Items ticket={ticket} {...said} />
      <div className={ACTION} />
    </div>
  );
}

const HEADS: Record<Timing["tone"], string> = {
  calm: "bg-muted",
  warn: "bg-warn",
  urgent: "bg-alert text-card",
};

function Head({
  ticket: { order },
  limits,
  now,
  words,
}: {
  ticket: Ticket;
  limits: Limits;
  now: number;
  words: KitchenWords;
}) {
  const { tn } = useI18n();
  const { minutes, late, tone } = timingOf(order.prepStartAt, limits, now);
  const { collectAt, paidAt } = order;
  return (
    <header
      data-tone={tone}
      className={cn(
        "grid shrink-0 grid-cols-[minmax(0,1fr)_auto] content-center items-baseline gap-x-[0.6em] border-b border-line px-[0.78em]",
        HEAD,
        HEADS[tone],
      )}
    >
      <h2 className="truncate text-[2.35em] leading-[1.08] font-extrabold tracking-[0.01em]">
        {calledNo(order)}
      </h2>
      <p className="text-right text-[1.86em] leading-none font-bold whitespace-nowrap">
        {words.minutes(minutes)}
      </p>
      <p className="truncate text-[1.24em] leading-[1.3] font-semibold">
        {/* A late one says how late it is on the other side. */}
        {words.kind(order, late !== null)}
      </p>
      <p
        className={cn(
          "text-right text-[1.24em] leading-[1.3] font-semibold whitespace-nowrap",
          collectAt && late === null && "font-extrabold",
        )}
      >
        {late !== null
          ? words.late(late)
          : collectAt
            ? tn("bookedFor", clock(collectAt))
            : clock(paidAt)}
      </p>
    </header>
  );
}

const LOOKS = {
  start: "bg-primary text-primary-foreground active:brightness-90",
  ready: "bg-good-soft text-good active:brightness-95",
  allDone: "bg-good text-card active:brightness-90",
  dark: "bg-foreground text-card active:brightness-125",
  quiet: "bg-secondary active:brightness-95",
};
function Action({
  look,
  disabled,
  onClick,
  children,
}: {
  look: keyof typeof LOOKS;
  disabled: boolean;
  onClick: (event: MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      data-look={look}
      className={cn(
        "w-full shrink-0 touch-manipulation outline-hidden focus-visible:ring-[0.25em] focus-visible:ring-sidebar-ring focus-visible:ring-inset disabled:bg-muted disabled:text-muted-foreground",
        ACTION,
        LOOKS[look],
      )}
    >
      <span className="text-[1.56em] font-bold">{children}</span>
    </button>
  );
}

/** Instead of the items: a ticket that is done with, or nearly. */
function Notes({
  title,
  bad = false,
  children,
}: {
  title: string;
  bad?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      role={bad ? undefined : "status"}
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[0.35em] px-[1em] text-center"
    >
      <h2
        className={cn(
          "text-[1.95em] leading-[1.15] font-extrabold text-balance",
          bad ? "text-alert" : "text-good",
        )}
      >
        {title}
      </h2>
      <p className="text-[1.36em] leading-[1.25] font-medium">{children}</p>
    </div>
  );
}

/**
 * How many of a list's items are still below what can be seen, and whether somebody has seen the last one.
 * `shown`: whether the list is there at all.
 */
function useBelow(
  list: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  shown: boolean,
) {
  const [below, setBelow] = useState(0);
  const seenAll = useRef(false);
  const look = useCallback(() => {
    const at = list.current;
    if (!at) return;
    if (at.scrollHeight - at.scrollTop - at.clientHeight <= 2) {
      seenAll.current = true;
      setBelow(0);
      return;
    }
    const seen = at.scrollTop + at.clientHeight - (bar.current?.offsetHeight ?? 0);
    const rows = [...at.querySelectorAll<HTMLElement>("[data-row]")];
    // What is only cut off a little at its lower edge can be read.
    const hidden = rows.filter((one) => one.offsetTop + one.offsetHeight * 0.75 > seen);
    setBelow(Math.max(1, hidden.length));
  }, [list, bar]);
  useLayoutEffect(() => {
    const at = list.current;
    if (!shown || !at) return;
    look();
    const watcher = new ResizeObserver(look);
    // The list itself, and all that is in it.
    for (const each of [at, at.firstElementChild!]) watcher.observe(each);
    return () => watcher.disconnect();
  }, [shown, look, list]);
  const showAll = useCallback(() => {
    seenAll.current = true;
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: "smooth" });
  }, [list]);
  return { below, look, seenAll, showAll };
}

/** One ticket in its slot. What happens to it is said right there, so nobody has to look elsewhere. */
export function TicketCard({
  placed: { ticket, column, row: line, long },
  page,
  limits,
  now,
  connected,
  taps,
  words,
  station,
}: Said & {
  placed: Placed;
  page: number;
  limits: Limits;
  now: number;
  connected: boolean;
  taps: Kitchen["taps"];
}) {
  const { t, tn, fill } = useI18n();
  const { order, state, lines, notices, started, undo } = ticket;
  const no = calledNo(order);
  const list = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLButtonElement>(null);
  const { below, look, seenAll, showAll } = useBelow(list, bar, state === "make");

  // When it came to where it is now, or began to say something else.
  const here = useRef(0);
  const place = `${page} ${column} ${line} ${state}`;
  useLayoutEffect(() => {
    here.current = performance.now();
  }, [place]);
  const wasStarted = useRef(started);
  const startedHere = useRef(-STARTED_MS);
  useLayoutEffect(() => {
    if (started && !wasStarted.current) startedHere.current = performance.now();
    wasStarted.current = started;
  }, [started]);
  /** Whoever works with a keyboard has nothing moving under their finger. */
  const isMeant = (event: MouseEvent) =>
    event.detail === 0 || performance.now() - here.current >= MOVED_MS;

  const finish = () => {
    if (performance.now() - startedHere.current < STARTED_MS) return;
    if (below > 0 && !seenAll.current) showAll();
    else taps.ready(order, station);
  };
  const gotIt = () =>
    taps.gotIt(
      order,
      notices.map(({ id }) => id),
    );
  const seconds = undo ? Math.min(UNDO_MS / 1000, Math.ceil((undo.until - now) / 1000)) : 0;
  const isAllDone = lines.length > 0 && lines.every(isFinished);

  const [says, action]: [ReactNode, { look: keyof typeof LOOKS; label: string; run: () => void }] =
    state === "cancelled"
      ? [
          <Notes title={tn("ticketCancelled", no)} bad>
            {t("dontMakeIt")}
          </Notes>,
          { look: "quiet", label: t("dismissNotice"), run: gotIt },
        ]
      : undo
        ? [
            <Notes
              title={
                station
                  ? fill("stationReady", { order: no, station: words.station(station) })
                  : tn("kitchenReady", no)
              }
            >
              {/* At a table each station's part is brought as soon as it is there. */}
              {tn(station && order.mode === "dinein" ? "tellsStaffIn" : "clearsIn", seconds)}
            </Notes>,
            { look: "quiet", label: t("undoReady"), run: () => taps.undo(order, undo.presses) },
          ]
        : [
            <>
              <Head ticket={ticket} limits={limits} now={now} words={words} />
              <Bands order={order} notices={notices} />
              <div className="relative flex min-h-0 flex-1 flex-col">
                <div
                  ref={list}
                  onScroll={look}
                  className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain"
                >
                  <div>
                    <Items
                      ticket={ticket}
                      words={words}
                      station={station}
                      onCross={(event, { key, crossed }) => {
                        if (isMeant(event)) taps.cross(order, key, !crossed);
                      }}
                    />
                  </div>
                </div>
                <button
                  ref={bar}
                  type="button"
                  onClick={() => {
                    const at = list.current;
                    at?.scrollBy({ top: at.clientHeight * 0.8, behavior: "smooth" });
                  }}
                  className={cn(
                    "absolute inset-x-0 bottom-0 flex h-[2.6em] touch-manipulation items-center justify-center gap-[0.5em] bg-foreground text-card outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-sidebar-ring focus-visible:ring-inset",
                    below === 0 && "invisible",
                  )}
                >
                  <span className="text-[1.3em] font-bold">{tn("moreItems", below)}</span>
                  <ChevronDown aria-hidden="true" className="size-[1.3em]" strokeWidth={2.5} />
                </button>
              </div>
            </>,
            notices.length > 0
              ? { look: "dark", label: t("dismissNotice"), run: gotIt }
              : started
                ? { look: isAllDone ? "allDone" : "ready", label: t("readyState"), run: finish }
                : { look: "start", label: t("startMaking"), run: () => taps.start(order) },
          ];

  return (
    <article
      aria-label={no}
      data-testid="ticket"
      data-state={state}
      data-long={long || undefined}
      style={{ gridColumn: column, gridRow: long ? "1 / span 2" : line }}
      className={cn(
        "flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[0.14em] bg-card shadow-[0_0_0_1px_var(--border)]",
        state === "cancelled" && "shadow-[0_0_0_1.5px_var(--alert)]",
      )}
    >
      {says}
      <Action
        look={action.look}
        disabled={!connected}
        onClick={(event) => {
          if (isMeant(event)) action.run();
        }}
      >
        {action.label}
      </Action>
    </article>
  );
}
