import { useCallback, useState } from "react";

import type { Loudness } from "@/lib/chime";
import { STATIONS, type AtStation } from "@/lib/kitchen";

/** The display's own text, which grows with the screen. Everything on it is measured in this. */
export const SCREEN_TEXT = "text-[length:clamp(13px,min(1.356vw,1.951dvh),30px)] leading-normal";
export const TEXT_SIZES = { small: 0.88, standard: 1, large: 1.15 } as const;
export type TextSize = keyof typeof TEXT_SIZES;

/** How this screen is set. Each device remembers its own. */
export type Screen = {
  station: AtStation;
  sound: Loudness;
  text: TextSize;
  /** Somebody has read how to cross items off. */
  tipSeen: boolean;
};

const KEY = "mochi-kitchen-screen";
const isOneOf = <Value extends string>(known: readonly Value[], value: unknown): value is Value =>
  known.some((one) => one === value);

function readScreen(): Screen {
  let kept: Partial<Record<keyof Screen, unknown>> = {};
  try {
    kept = (JSON.parse(window.localStorage.getItem(KEY) ?? "{}") ?? {}) as typeof kept;
  } catch {
    // Not ours, so it begins as a new one.
  }
  return {
    station: isOneOf(STATIONS, kept.station) ? kept.station : null,
    sound: isOneOf(["low", "medium", "loud"], kept.sound) ? kept.sound : "medium",
    text: isOneOf(["small", "standard", "large"], kept.text) ? kept.text : "standard",
    tipSeen: kept.tipSeen === true,
  };
}

export function useScreen(): [Screen, (change: Partial<Screen>) => void] {
  // The page is only ever drawn in the browser, so it can start with what is kept there.
  const [screen, setScreen] = useState(readScreen);
  const change = useCallback((change: Partial<Screen>) => {
    const next = { ...readScreen(), ...change };
    window.localStorage.setItem(KEY, JSON.stringify(next));
    setScreen(next);
  }, []);
  return [screen, change];
}
