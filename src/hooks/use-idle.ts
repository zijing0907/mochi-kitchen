import { useEffect, useRef } from "react";

const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

/** Calls `onIdle` once nobody has touched the page for this long, or never for null. */
export function useIdle(ms: number | null, onIdle: () => void): void {
  const act = useRef(onIdle);
  useEffect(() => {
    act.current = onIdle;
  }, [onIdle]);
  useEffect(() => {
    if (ms === null) return;
    let timer = window.setTimeout(() => act.current(), ms);
    const again = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => act.current(), ms);
    };
    const options = { capture: true, passive: true };
    for (const sign of SIGNS) window.addEventListener(sign, again, options);
    return () => {
      window.clearTimeout(timer);
      for (const sign of SIGNS) window.removeEventListener(sign, again, options);
    };
  }, [ms]);
}
