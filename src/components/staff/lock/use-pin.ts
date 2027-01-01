import { useCallback, useEffect, useRef, useState } from "react";

import { PIN_LENGTH } from "@/lib/device";

/** Nobody finds half a PIN of somebody who was called away. */
const FORGET_MS = 15_000;

/** The digits of a PIN while they are typed, by touch or on a keyboard. Nobody is shown them. */
export function usePin({
  disabled,
  onTyping,
  onFull,
}: {
  disabled: boolean;
  /** The first digit of another try, so what was said about the last one can go. */
  onTyping?: (() => void) | undefined;
  onFull?: (pin: string) => void;
}) {
  const [pin, setPin] = useState("");
  // Quick fingers type the next digit before the page has drawn the last one.
  const typed = useRef("");
  const stopped = useRef(disabled);
  stopped.current = disabled;

  const change = useCallback((next: string) => {
    typed.current = next;
    setPin(next);
  }, []);
  const add = useCallback(
    (digit: string) => {
      if (stopped.current || typed.current.length >= PIN_LENGTH) return;
      if (typed.current === "") onTyping?.();
      change(typed.current + digit);
      if (typed.current.length === PIN_LENGTH && onFull) {
        stopped.current = true;
        onFull(typed.current);
      }
    },
    [change, onFull, onTyping],
  );
  const remove = useCallback(
    (all: boolean) => {
      if (!stopped.current) change(all ? "" : typed.current.slice(0, -1));
    },
    [change],
  );
  const forget = useCallback(() => change(""), [change]);

  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (/^\d$/.test(event.key)) add(event.key);
      else if (event.key === "Backspace") remove(false);
      else if (event.key === "Escape" || event.key === "Delete") remove(true);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [add, remove]);
  useEffect(() => {
    if (pin === "") return;
    const timer = window.setTimeout(forget, FORGET_MS);
    return () => window.clearTimeout(timer);
  }, [pin, forget]);

  return { pin, add, remove, forget };
}
