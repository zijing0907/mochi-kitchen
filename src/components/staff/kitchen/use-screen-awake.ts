import { useEffect } from "react";

/** Keeps the screen from going dark: nobody touches it for a long time, and everybody looks at it. */
export function useScreenAwake(): void {
  useEffect(() => {
    if (!("wakeLock" in navigator)) return;
    let kept: WakeLockSentinel | null = null;
    let gone = false;
    // The browser lets it go whenever the page is not in front.
    const ask = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        kept = await navigator.wakeLock.request("screen");
        if (gone) await kept.release();
      } catch {
        // Not allowed, or the battery is low: then the tablet's own setting counts.
      }
    };
    void ask();
    document.addEventListener("visibilitychange", ask);
    return () => {
      gone = true;
      document.removeEventListener("visibilitychange", ask);
      void kept?.release();
    };
  }, []);
}
