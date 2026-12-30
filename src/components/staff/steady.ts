import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Watched } from "@/lib/staff-watch";

import { SETTLE_MS, useSteps } from "./OrderSteps";

/** How long the orders stay where they are after somebody last touched the list. */
const HOLD_MS = 3_000;

/**
 * Keeps orders from moving away under somebody's finger: while the list is being touched, and while a
 * step is being saved, each stays where it is and only what it says changes. `gone` is one that has left
 * the list in the meantime. Spread `hands` on the list, and give `guard` to its buttons. `view` says what
 * somebody asked to see: once that is something else, nothing of the last list is held on to.
 */
export function useSteady(wanted: readonly Watched[], all: readonly Watched[], view = "") {
  const { doing } = useSteps();
  const [touched, setTouched] = useState(false);
  const letGo = useRef<number | undefined>(undefined);
  const hands = useMemo(() => {
    const touch = () => {
      setTouched(true);
      window.clearTimeout(letGo.current);
      letGo.current = window.setTimeout(() => setTouched(false), HOLD_MS);
    };
    return { onPointerDown: touch, onPointerMove: touch, onKeyDown: touch, onFocus: touch };
  }, []);
  useEffect(() => () => window.clearTimeout(letGo.current), []);

  const [kept, setKept] = useState({ view, list: wanted });
  const mine = kept.view === view;
  const held = mine && (touched || kept.list.some(({ order }) => doing.has(order.id)));
  const same =
    mine && kept.list.length === wanted.length && kept.list.every((one, at) => one === wanted[at]);
  if (!held && !same) setKept({ view, list: wanted });
  const rows = (held ? kept.list : wanted).map((one) => {
    const fresh = all.find(({ order }) => order.id === one.order.id);
    return { ...(fresh ?? one), gone: !fresh };
  });

  const places = rows.map(({ order }) => order.id).join();
  const movedAt = useRef(0);
  useEffect(() => {
    movedAt.current = performance.now();
  }, [places]);
  const guard = useCallback(
    (byHand: boolean) => !byHand || performance.now() - movedAt.current >= SETTLE_MS,
    [],
  );
  return { rows, hands, guard };
}
