import { useCallback, useRef } from "react";

/**
 * One id for one attempt at something: the same again when the answer to it got lost, and a new one as soon as
 * anything about it is different.
 */
export function useRequestId(): (what: unknown) => string {
  const last = useRef<{ what: string; id: string } | null>(null);
  return useCallback((what) => {
    const now = JSON.stringify(what);
    if (last.current?.what !== now) last.current = { what: now, id: crypto.randomUUID() };
    return last.current.id;
  }, []);
}
