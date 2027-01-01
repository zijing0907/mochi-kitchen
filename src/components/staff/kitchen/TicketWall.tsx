import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";

import { useI18n } from "@/lib/i18n";
import { pagesOf, type AtStation, type Ticket } from "@/lib/kitchen";
import type { Limits } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { TicketCard, TicketCopy } from "./TicketCard";
import type { Kitchen } from "./use-kitchen";
import type { KitchenWords } from "./words";

/** The oldest orders are on the first page, so the display goes back there when nobody uses it. */
const BACK_MS = 20_000;
const SIGNS = ["pointerdown", "keydown", "wheel"] as const;

function usePage(): [number, (page: number) => void] {
  const [page, setPage] = useState(0);
  useEffect(() => {
    if (page === 0) return;
    let timer = 0;
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setPage(0), BACK_MS);
    };
    wait();
    const options = { capture: true, passive: true };
    for (const sign of SIGNS) window.addEventListener(sign, wait, options);
    return () => {
      window.clearTimeout(timer);
      for (const sign of SIGNS) window.removeEventListener(sign, wait, options);
    };
  }, [page]);
  return [page, setPage];
}

/** Which tickets do not fit in one slot. `slot` is an empty one, `copies` are all tickets in full. */
function useLong(
  tickets: readonly Ticket[],
  slot: RefObject<HTMLElement | null>,
  copies: RefObject<HTMLElement | null>,
): (ticket: Ticket) => boolean {
  const [long, setLong] = useState<ReadonlySet<string>>(new Set());
  const which = tickets.map(({ order }) => order.id).join();
  useLayoutEffect(() => {
    if (!slot.current || !copies.current) return;
    const [room, all] = [slot.current, [...copies.current.children] as HTMLElement[]];
    const look = () => {
      const high = all
        .filter((copy) => copy.offsetHeight > room.offsetHeight + 1)
        .map((copy) => copy.dataset["ticket"]!);
      setLong((before) =>
        before.size === high.length && high.every((id) => before.has(id)) ? before : new Set(high),
      );
    };
    look();
    // The screen, the text size, the font that has just arrived, an item that was cancelled: all of it counts.
    const watcher = new ResizeObserver(look);
    for (const each of [room, ...all]) watcher.observe(each);
    return () => watcher.disconnect();
  }, [which, slot, copies]);
  return useCallback(({ order }) => long.has(order.id), [long]);
}

/** All tickets, in eight slots a page, and the pages below them. `children` is what the last bar says besides. */
export function TicketWall({
  tickets,
  size,
  children,
  ...shared
}: {
  tickets: readonly Ticket[];
  /** How large the tickets' text is, as a part of the display's own. */
  size: number;
  limits: Limits;
  now: number;
  connected: boolean;
  taps: Kitchen["taps"];
  words: KitchenWords;
  station: AtStation;
  children?: ReactNode;
}) {
  const { t, tn } = useI18n();
  const slot = useRef<HTMLDivElement>(null);
  const copies = useRef<HTMLDivElement>(null);
  const pages = pagesOf(tickets, useLong(tickets, slot, copies));
  const [wanted, setPage] = usePage();
  // The last page may have become empty.
  const page = Math.min(wanted, Math.max(0, pages.length - 1));
  const { words, station } = shared;
  const columns = "grid grid-cols-4 gap-x-[0.56em] px-[0.5em]";
  return (
    <>
      <div className="relative min-h-0 flex-1" style={{ fontSize: `${size}em` }}>
        <div
          className={cn(
            columns,
            "h-full grid-rows-[repeat(2,minmax(0,1fr))] gap-y-[0.56em] py-[0.5em]",
          )}
        >
          <div ref={slot} aria-hidden="true" className="col-start-1 row-start-1" />
          {pages[page]?.map((placed) => (
            <TicketCard key={placed.ticket.order.id} placed={placed} page={page} {...shared} />
          ))}
        </div>
        <div
          ref={copies}
          aria-hidden="true"
          inert
          className={cn(columns, "invisible absolute inset-x-0 top-0 h-0 overflow-hidden")}
        >
          {tickets.map((ticket) => (
            <TicketCopy key={ticket.order.id} ticket={ticket} words={words} station={station} />
          ))}
        </div>
      </div>
      <footer className="flex h-[2.75em] shrink-0 bg-sidebar text-sidebar-foreground">
        <nav aria-label={t("kitchenPages")} className="flex min-w-0 overflow-x-auto">
          {pages.map((_, at) => (
            <button
              key={at}
              type="button"
              aria-current={at === page ? "page" : undefined}
              onClick={() => setPage(at)}
              className="min-w-[7.4em] shrink-0 touch-manipulation px-[1em] outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-[current=page]:bg-background aria-[current=page]:text-foreground"
            >
              <span className="text-[1.2em] font-semibold">{tn("pageNumber", at + 1)}</span>
            </button>
          ))}
        </nav>
        {children}
      </footer>
    </>
  );
}
