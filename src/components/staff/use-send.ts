import { useRef } from "react";

/** Sends one thing at a time: two taps can come before the page shows that the first one counted. */
export function useSend<What>(send: (what: What) => Promise<unknown>): (what: What) => void {
  const busy = useRef(false);
  return (what) => {
    if (busy.current) return;
    busy.current = true;
    void send(what)
      // Whoever sends it says what went wrong.
      .catch(() => {})
      .finally(() => {
        busy.current = false;
      });
  };
}
