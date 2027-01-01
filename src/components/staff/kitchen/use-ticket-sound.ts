import { useEffect, useMemo, useRef, useState } from "react";

import { canChime, chimeOnce, isAwake, wakeChime, type Loudness } from "@/lib/chime";
import { isToMake, ticketsAt, type AtStation, type KitchenOrder } from "@/lib/kitchen";
import { callOf } from "@/lib/staff";

/**
 * Sounds once for each ticket that comes to this display, and not for those that were there before it was
 * opened, or for another station. Says whether it would be heard: browsers wait for a first tap.
 */
export function useTicketSound(
  orders: readonly KitchenOrder[] | null,
  station: AtStation,
  now: number | null,
  loudness: Loudness,
): boolean {
  const [awake, setAwake] = useState(() => !canChime() || isAwake());
  useEffect(() => {
    if (!canChime()) return;
    // Any tap will do, also again after the tablet was put to sleep.
    const wake = () => void wakeChime().then(setAwake);
    window.addEventListener("click", wake);
    return () => window.removeEventListener("click", wake);
  }, []);

  const [all, own] = useMemo(() => {
    const at = (which: AtStation) =>
      orders && now !== null
        ? ticketsAt(orders, which, now)
            .filter(isToMake)
            .map(({ order: { id, again, paidAt } }) =>
              callOf({ id, remadeAt: again ? paidAt : null }),
            )
            .join()
        : null;
    return [at(null), at(station)];
  }, [orders, station, now]);
  /** Every ticket this display knows, at whichever station. */
  const known = useRef<ReadonlySet<string>>(null);
  const loud = useRef(loudness);
  loud.current = loudness;
  useEffect(() => {
    if (all === null || own === null) return;
    const before = known.current;
    const here = own.split(",").filter(Boolean);
    known.current = new Set([...(before ?? []), ...all.split(",")]);
    const news = before ? here.filter((id) => !before.has(id)) : [];
    if (news.length > 0) void chimeOnce(news, { loudness: loud.current });
  }, [all, own]);
  return awake;
}
