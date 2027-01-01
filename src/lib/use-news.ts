import { useEffect, useRef } from "react";

import { useDesk } from "./staff-desk";

/**
 * Tells what came since this page was opened, each once. What was there already is no news, also not at a branch
 * that somebody switches to. `updatedAt` is when the server last answered.
 */
export function useNews<Of extends { id: string }>(
  things: readonly Of[] | null,
  updatedAt: number,
  onNews: (news: readonly Of[]) => void,
): void {
  const { branchId, role } = useDesk();
  const place = `${branchId} ${role}`;
  const tell = useRef(onNews);
  tell.current = onNews;
  /** What this page has seen there, once it has the first answer from after it was opened. */
  const seen = useRef<{ place: string; since: number; ids: ReadonlySet<string> | null }>(null);
  useEffect(() => {
    if (seen.current?.place !== place) seen.current = { place, since: Date.now(), ids: null };
    const { since, ids } = seen.current;
    if (!things || updatedAt < since) return;
    seen.current.ids = new Set([...(ids ?? []), ...things.map(({ id }) => id)]);
    const news = ids ? things.filter(({ id }) => !ids.has(id)) : [];
    if (news.length > 0) tell.current(news);
  }, [things, updatedAt, place]);
}
