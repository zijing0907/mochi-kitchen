import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from "react";

import { useDesk } from "@/lib/staff-desk";

export type Layout = "list" | "grid";
const KEY = "mochi-staff-orders";
/** Between two orders, or an order and the bar. */
const AIR = 10;

/**
 * How the orders page is laid out. Each person's own choice is remembered on each device; until they have
 * made one, the kitchen starts with the grid and everyone else with the list.
 */
export function useLayout(): [Layout, (layout: Layout) => void] {
  const { user, role } = useDesk();
  const key = `${KEY}-${user.id}`;
  const [chosen, setChosen] = useState<string | null>(null);
  // Read before anything is drawn, so nothing jumps.
  useLayoutEffect(() => setChosen(window.localStorage.getItem(key)), [key]);
  const choose = useCallback(
    (layout: Layout) => {
      window.localStorage.setItem(key, layout);
      setChosen(layout);
    },
    [key],
  );
  const usual = role === "kitchen" ? "grid" : "list";
  return [chosen === "list" || chosen === "grid" ? chosen : usual, choose];
}

/** The part of the page that scrolls, and the orders in it. How far down each is counts from below the bar. */
function partsOf(bar: HTMLElement | null) {
  const scroller = bar?.closest("main");
  if (!bar || !scroller) return null;
  const { bottom } = bar.getBoundingClientRect();
  const cards = [...scroller.querySelectorAll<HTMLElement>("[data-card]")].map((card) => {
    const place = card.getBoundingClientRect();
    return { id: card.dataset["card"]!, from: place.top - bottom, to: place.bottom - bottom };
  });
  return { scroller, cards };
}

/**
 * Keeps the place in the list. With another layout the first order that was in sight is still there; with
 * other orders to show, the list begins at its start. `bar` is what stays on top, `view` says which orders
 * somebody asked for.
 */
export function usePlace(bar: RefObject<HTMLElement | null>, layout: Layout, view: string) {
  const mark = useRef<{ id: string; from: number } | null>(null);
  /** To be called just before the layout changes. */
  const hold = useCallback(() => {
    const parts = partsOf(bar.current);
    const scrolled = parts && parts.scroller.scrollTop > 0;
    mark.current = (scrolled && parts.cards.find(({ to }) => to > 0)) || null;
  }, [bar]);
  useLayoutEffect(() => {
    const was = mark.current;
    mark.current = null;
    const parts = was && partsOf(bar.current);
    const now = parts?.cards.find(({ id }) => id === was!.id);
    // Where it was, but with all of it in sight.
    if (now) parts!.scroller.scrollTop += now.from - Math.max(was!.from, AIR);
  }, [bar, layout]);

  const shown = useRef(view);
  useLayoutEffect(() => {
    if (shown.current === view) return;
    shown.current = view;
    const scroller = bar.current?.closest("main");
    // Where the bar has its place, which on a phone is with its upper part out of sight.
    if (scroller)
      scroller.scrollTop = Math.min(
        scroller.scrollTop,
        Math.max(0, -parseFloat(getComputedStyle(bar.current!).top) || 0),
      );
  }, [bar, view]);
  return hold;
}
