import { useBlocker, type ShouldBlockFn } from "@tanstack/react-router";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import { useI18n } from "@/lib/i18n";

import { Ask } from "./dialogs";

type Guard = {
  /** Whose changes are not saved yet, if any. */
  hold: (about: string | null) => void;
  askFirst: (go: () => void) => void;
};
const GuardContext = createContext<Guard | null>(null);

type Places = Parameters<ShouldBlockFn>[0];
/** An order's details open on top of a page, which stays as it is. */
const isOtherPage = ({ current, next }: Places) =>
  [current, next]
    .map(({ pathname, search }) => pathname + JSON.stringify({ ...search, order: undefined }))
    .some((place, _, [first]) => place !== first);

/** Keeps changes that are not saved yet from getting lost: leaving them asks first, whichever way. */
export function UnsavedProvider({ children }: { children: ReactNode }) {
  const { t, tn } = useI18n();
  const [about, hold] = useState<string | null>(null);
  const [next, setNext] = useState<(() => void) | null>(null);
  const unsaved = useCallback(() => about !== null, [about]);
  // Another page, another person in the list, and the browser's own back and refresh.
  const blocker = useBlocker({
    shouldBlockFn: (places) => unsaved() && isOtherPage(places),
    enableBeforeUnload: unsaved,
    withResolver: true,
  });
  const askFirst = useCallback(
    (go: () => void) => {
      if (about === null) go();
      else setNext(() => go);
    },
    [about],
  );
  const guard = useMemo(() => ({ hold, askFirst }), [askFirst]);

  const stay = () => {
    setNext(null);
    blocker.reset?.();
  };
  const leave = () => {
    setNext(null);
    next?.();
    blocker.proceed?.();
  };

  return (
    <GuardContext.Provider value={guard}>
      {children}
      {(next !== null || blocker.status === "blocked") && (
        <Ask
          title={t("discardAsk")}
          stay={t("keepEditing")}
          onStay={stay}
          actions={[{ label: t("discard"), run: leave, danger: true }]}
        >
          <p>{tn("discardNote", about ?? "")}</p>
        </Ask>
      )}
    </GuardContext.Provider>
  );
}

function useGuard(): Guard {
  const guard = useContext(GuardContext);
  if (!guard) throw new Error("useAskFirst and useUnsaved must be used inside UnsavedProvider");
  return guard;
}

/** For what leaves the page without being another page, such as switching the branch or signing out. */
export const useAskFirst = () => useGuard().askFirst;

/** Says that the page has changes about this person that are not saved, or (null) that it has none. */
export function useUnsaved(about: string | null): void {
  const { hold } = useGuard();
  useEffect(() => {
    hold(about);
    return () => hold(null);
  }, [hold, about]);
}
