import { useMemo, useSyncExternalStore } from "react";

/** How far something the app loads from the server got. */
export type LoadState = "loading" | "ready" | "failed" | "offline";
/** The same, with a way to ask again. `LoadNote` and `StaleNote` show it. */
export type Load = {
  state: LoadState;
  /** It is there, but the last refresh did not work, so it may be out of date. */
  stale: boolean;
  retry: () => void;
};

/** For things that are on the device already, and for what cannot be asked for yet. */
export const READY: Load = { state: "ready", stale: false, retry: () => undefined };
export const LOADING: Load = { ...READY, state: "loading" };

/** How long to wait for an answer before telling the customer that there is none. */
export const ANSWER_MS = 15_000;

class NoAnswer extends Error {}

/**
 * Stops waiting for a server that never answers, so the page can say so and offer to try again.
 * Only for requests that may safely be sent twice.
 */
export function inTime<T>(answer: Promise<T>, waitMs = ANSWER_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new NoAnswer("No answer in time")), waitMs);
  });
  return Promise.race([answer, late]).finally(() => clearTimeout(timer));
}

/** Whether a failed load is tried again by itself: twice, but not after a long wait for nothing. */
export const retryLoad = (failures: number, error: Error): boolean =>
  failures < 2 && !(error instanceof NoAnswer);

type Tried = { dataUpdatedAt: number; errorUpdatedAt: number };
/** Whether the last try got no answer. This stays so while it tries again. */
export const isSilent = ({ dataUpdatedAt, errorUpdatedAt }: Tried): boolean =>
  errorUpdatedAt > dataUpdatedAt;

const followOnline = (heard: () => void) => {
  window.addEventListener("online", heard);
  window.addEventListener("offline", heard);
  return () => {
    window.removeEventListener("online", heard);
    window.removeEventListener("offline", heard);
  };
};
/** Whether this device has a network at all. The server may still not answer. */
export const useOnline = (): boolean =>
  useSyncExternalStore(
    followOnline,
    () => navigator.onLine,
    () => true,
  );

type Asked = {
  data: unknown;
  isError: boolean;
  isRefetchError: boolean;
  isPlaceholderData: boolean;
  fetchStatus: "fetching" | "paused" | "idle";
};

/**
 * What is already there counts first, so a later refresh that fails never takes a page away. With no
 * connection a request is held back, not failed, which would otherwise look like loading for ever.
 */
function loadState({ data, isError, isPlaceholderData, fetchStatus }: Asked): LoadState {
  const offline = fetchStatus === "paused";
  // The previous list may stand in for the next one while that loads, but not for as long as it takes.
  if (data !== undefined && !(isPlaceholderData && offline)) return "ready";
  if (offline) return "offline";
  return isError ? "failed" : "loading";
}

export function useLoad(query: Asked & { refetch: () => unknown }): Load {
  const state = loadState(query);
  const { isRefetchError: stale, refetch } = query;
  return useMemo(() => ({ state, stale, retry: () => void refetch() }), [state, stale, refetch]);
}

/** Things that are only useful together, as one: ready once all are, and trying again asks for what is missing or out of date. */
export function together(...loads: readonly Load[]): Load {
  const worst = (["failed", "offline", "loading"] as const).find((state) =>
    loads.some((load) => load.state === state),
  );
  return {
    state: worst ?? "ready",
    stale: loads.some((load) => load.stale),
    retry: () => loads.forEach((load) => (load.state === "failed" || load.stale) && load.retry()),
  };
}
