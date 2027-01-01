import { useEffect, useRef, useState } from "react";

/** How long somebody has to stop typing before the address, and with it the history, follows. */
const PAUSE_MS = 250;

/** What somebody is typing. It is there at once; `save` puts it in the address after a pause. */
export function useTyped(
  saved: string,
  save: (typed: string) => void,
): [string, (typed: string) => void] {
  const [typed, setTyped] = useState(saved);
  const last = useRef(saved);
  useEffect(() => {
    if (saved === last.current) return;
    // Not from here: somebody followed a link.
    last.current = saved;
    setTyped(saved);
  }, [saved]);
  const keep = useRef(save);
  useEffect(() => {
    keep.current = save;
  });
  useEffect(() => {
    if (typed === last.current) return;
    const timer = window.setTimeout(() => {
      last.current = typed;
      keep.current(typed);
    }, PAUSE_MS);
    return () => window.clearTimeout(timer);
  }, [typed]);
  return [typed, setTyped];
}
