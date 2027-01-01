import { useSyncExternalStore } from "react";

// While a browser is the kitchen's display, every address of the app leads back to it, see `KitchenGuard`.
// On a shared tablet the server knows it as well, and lets whoever is there do only what the kitchen does.

export const KITCHEN_PAGE = "/staff/kitchen";

const KEY = "mochi-kitchen";
let leaving = false;
const heardHere = new Set<() => void>();
const tell = () => heardHere.forEach((hear) => hear());

export const isKitchen = (): boolean => window.localStorage.getItem(KEY) === "on";
export function keepKitchen(on: boolean): void {
  if (on === isKitchen()) return;
  if (on) window.localStorage.setItem(KEY, "on");
  else window.localStorage.removeItem(KEY);
  tell();
}

/** From the right PIN on the display does not begin again, until somebody opens its page anew. */
export function leaveKitchen(): void {
  leaving = true;
  keepKitchen(false);
  tell();
}
export function comeToKitchen(): void {
  leaving = false;
  tell();
}

const follow = (hear: () => void) => {
  heardHere.add(hear);
  // What another window does only comes this way.
  window.addEventListener("storage", hear);
  return () => {
    heardHere.delete(hear);
    window.removeEventListener("storage", hear);
  };
};
/** False on the server too, which cannot know. */
export const useIsKitchen = (): boolean => useSyncExternalStore(follow, isKitchen, () => false);
export const useIsLeavingKitchen = (): boolean =>
  useSyncExternalStore(
    follow,
    () => leaving,
    () => false,
  );
