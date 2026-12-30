import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import type { Watched } from "@/lib/staff-watch";

import { useSteps } from "./OrderSteps";

/** How long the orders stay where they are after somebody last touched the list. */
const HOLD_MS = 3_000;
/** A tap this soon after they moved was meant for the one that was there before. */
const SETTLE_MS = 400;

/**
 * Keeps orders from moving away under somebody's finger: while the list is being touched, and while a
 * step is being saved, each stays where it is and only what it says changes. `gone` is one that has left
 * the list in the meantime. Spread `hands` on the list, and give `guard` to its buttons.
 */
export function useSteady(wanted: readonly Watched[], all: readonly Watched[]) {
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

  const [kept, setKept] = useState(wanted);
  const held = touched || kept.some(({ order }) => doing.has(order.id));
  const same = kept.length === wanted.length && kept.every((one, at) => one === wanted[at]);
  if (!held && !same) setKept(wanted);
  const rows = (held ? kept : wanted).map((one) => {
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
