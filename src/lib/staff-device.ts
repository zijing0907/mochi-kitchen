import {
  keepPreviousData,
  queryOptions,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";

import { canChime, chimeOnce, soundWanted, wakeChime } from "./chime";
import { deskShown, showDesk } from "./desk-shown";
import { BEAT_MS, type DeviceState, type SharedDevice } from "./device";
import { getDevice } from "./device.functions";
import { STALE_ON_JOIN_MS, useLiveOrders, type RingReason } from "./live-orders";
import { inTime, retryLoad } from "./load";

// What this browser is to the café: one of its shared tablets, or somebody's own. The server says so, and
// who is at it. Locking is the one thing that happens here first, because it has to work without a
// connection too; the server hears of it as soon as it can.

const MINUTE = 60_000;
/** How soon it tries again while the server cannot be reached. */
const RETRY_MS = 5_000;
/** For how long a page asks whether somebody is still there before it locks. */
export const WARNING_MS = 30_000;

const CLOSED_KEY = "mochi-staff-closed";
/** The session that was locked here last. It never opens again, whatever the server still thinks of it. */
type Closed = { desk: string; byItself: boolean; told: boolean };
function lastClosed(): Closed | null {
  try {
    return JSON.parse(window.localStorage.getItem(CLOSED_KEY) ?? "null") as Closed | null;
  } catch {
    return null;
  }
}
const keepClosed = (closed: Closed) =>
  window.localStorage.setItem(CLOSED_KEY, JSON.stringify(closed));

const TOUCHED_KEY = "mochi-staff-touched";
let touched = 0;
/** Somebody is using the tablet. Its other windows get to know that too. */
function touch(): void {
  const now = Date.now();
  if (Math.abs(now - touched) < 1_000) return;
  touched = now;
  window.localStorage.setItem(TOUCHED_KEY, String(now));
}
/** For how long nobody has, in any window. */
function idleMs(): number {
  const now = Date.now();
  const last = Math.max(touched, Number(window.localStorage.getItem(TOUCHED_KEY)) || 0);
  if (last <= now) return now - last;
  // Its clock was set back, so it counts from here.
  touched = 0;
  touch();
  return 0;
}
const isLate = ({ lockMinutes }: SharedDevice) =>
  lockMinutes !== null && idleMs() >= lockMinutes * MINUTE;

/** What was loaded or said for somebody who is not at the tablet any more. */
async function forgetPerson(queryClient: QueryClient): Promise<void> {
  toast.dismiss();
  const theirs = { queryKey: ["staff"] };
  await queryClient.cancelQueries(theirs);
  queryClient.removeQueries(theirs);
}

const asLocked = (state: DeviceState): DeviceState =>
  state.status === "active" ? { ...state, desk: null, news: null } : state;

async function askOnce(): Promise<DeviceState> {
  const desk = deskShown();
  const closed = lastClosed();
  const news = closed && !closed.told ? closed : null;
  const state = await inTime(
    getDevice({
      data: {
        desk,
        idle: desk ? Math.floor(idleMs() / 1000) : null,
        closed: news?.desk ?? null,
        byItself: news?.byItself ?? false,
        listen: !desk && soundWanted(),
      },
    }),
  );
  const latest = lastClosed();
  if (news && latest?.desk === news.desk) keepClosed({ ...latest, told: true });
  // An answer from before it was locked, perhaps in another window, does not open it again.
  return state.status === "active" && state.desk && state.desk.id === latest?.desk
    ? asLocked(state)
    : state;
}

async function ask(queryClient: QueryClient): Promise<DeviceState> {
  let state = await askOnce();
  if (state.status === "active" && state.desk && isLate(state)) {
    // It was left open, and the page was closed or asleep when it should have been locked.
    keepClosed({ desk: state.desk.id, byItself: true, told: false });
    state = await askOnce();
  }
  const desk = state.status === "active" ? (state.desk?.id ?? null) : null;
  if (desk !== deskShown()) {
    showDesk(desk);
    await forgetPerson(queryClient);
  }
  return state;
}

export const DEVICE_KEY = ["device"] as const;
const deviceQuery = (queryClient: QueryClient) =>
  queryOptions({
    queryKey: DEVICE_KEY,
    queryFn: () => ask(queryClient),
    staleTime: STALE_ON_JOIN_MS,
    retry: (failures, error) => failures < 1 && retryLoad(failures, error),
    retryDelay: 1_000,
    // With no connection it fails and says so, instead of waiting without a word.
    networkMode: "always",
    refetchOnReconnect: true,
  });

/** The same for a page that has to know before it opens; undefined when nobody can be asked just now. */
export const deviceHere = (queryClient: QueryClient): Promise<DeviceState | undefined> =>
  queryClient.ensureQueryData({ ...deviceQuery(queryClient), revalidateIfStale: true }).catch(
    // Going from one page to the next does not wait for an answer, only the first one does.
    () => queryClient.getQueryData<DeviceState>(DEVICE_KEY),
  );

const followOnline = (heard: () => void) => {
  window.addEventListener("online", heard);
  window.addEventListener("offline", heard);
  return () => {
    window.removeEventListener("online", heard);
    window.removeEventListener("offline", heard);
  };
};

type Tried = { dataUpdatedAt: number; errorUpdatedAt: number };
/** Whether the last try got no answer. This stays so while it tries again. */
const isSilent = ({ dataUpdatedAt, errorUpdatedAt }: Tried) => errorUpdatedAt > dataUpdatedAt;

/** What this browser is, kept up to date while the page is open. */
export function useDevice(): {
  /** Undefined until the first answer. */
  device: DeviceState | undefined;
  /** Whether the server answers. What was known before stays. */
  reachable: boolean;
  asking: boolean;
  askAgain: () => void;
} {
  const queryClient = useQueryClient();
  const query = useQuery({
    ...deviceQuery(queryClient),
    // Signing out forgets all that was loaded, but not what this browser is.
    placeholderData: keepPreviousData,
    // This is also how the café knows that a tablet is there, so it goes on behind other windows.
    refetchInterval: ({ state }) =>
      isSilent(state) ? RETRY_MS : state.data && state.data.status !== "none" ? BEAT_MS : false,
    refetchIntervalInBackground: true,
  });
  const askAgain = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: DEVICE_KEY }),
    [queryClient],
  );
  const onRing = useCallback(
    (reason: RingReason) => {
      const { dataUpdatedAt = 0 } = queryClient.getQueryState(DEVICE_KEY) ?? {};
      if (reason !== "joined" || Date.now() - dataUpdatedAt >= STALE_ON_JOIN_MS) askAgain();
    },
    [queryClient, askAgain],
  );
  useLiveOrders(query.data?.status === "active" ? query.data.topic : null, onRing);

  useEffect(() => {
    // Locking one window locks them all.
    const heard = ({ key }: StorageEvent) => {
      const desk = deskShown();
      if (key === CLOSED_KEY && desk !== null && lastClosed()?.desk === desk) close(queryClient);
    };
    window.addEventListener("storage", heard);
    return () => window.removeEventListener("storage", heard);
  }, [queryClient]);

  const online = useSyncExternalStore(
    followOnline,
    () => navigator.onLine,
    () => true,
  );
  return {
    device: query.data,
    reachable: online && !isSilent(query),
    asking: query.isFetching,
    askAgain,
  };
}

/** Who approved this tablet a moment ago, for the page that says so. It is gone when that is left. */
let approver: string | null = null;
export const approvedBy = (): string | null => approver;
export const showApprover = (name: string | null): void => {
  approver = name;
};

/** Takes away everything of whoever was at the tablet, in this window. */
function close(queryClient: QueryClient): void {
  showDesk(null);
  // This is no answer of the server, so it says nothing about whether there is one.
  const { dataUpdatedAt = 0 } = queryClient.getQueryState(DEVICE_KEY) ?? {};
  queryClient.setQueryData<DeviceState>(DEVICE_KEY, (state) => state && asLocked(state), {
    updatedAt: dataUpdatedAt,
  });
  void forgetPerson(queryClient);
}

/** Locks the tablet at once. */
export function useLock(): (byItself?: boolean) => void {
  const queryClient = useQueryClient();
  return useCallback(
    (byItself = false) => {
      const desk = deskShown();
      if (desk === null) return;
      keepClosed({ desk, byItself, told: false });
      close(queryClient);
      void queryClient.invalidateQueries({ queryKey: DEVICE_KEY });
    },
    [queryClient],
  );
}

/** Lets somebody in: `enter` asks the server with what they have typed. Then the page finds out who is there now. */
export function useUnlock(): <Answer extends { result: string }>(
  enter: () => Promise<Answer>,
) => Promise<Answer | { result: "offline" }> {
  const queryClient = useQueryClient();
  return useCallback(
    async (enter) => {
      const answer = await inTime(enter()).catch((reason: unknown) => {
        console.error("Unlocking failed", reason);
        return { result: "offline" } as const;
      });
      if (answer.result === "open") touch();
      // Without an answer it may have worked all the same.
      if (answer.result !== "wrong") await queryClient.invalidateQueries({ queryKey: DEVICE_KEY });
      return answer;
    },
    [queryClient],
  );
}

const SIGNS = ["pointerdown", "pointermove", "keydown", "wheel"] as const;

/**
 * Locks the tablet once nobody has used it for `minutes`. `left` is for how many seconds it still waits,
 * from when it starts to ask whether somebody is there; then only the answer counts, not any touch.
 */
export function useIdleLock(minutes: number | null): { left: number | null; stay: () => void } {
  const lock = useLock();
  const [left, setLeft] = useState<number | null>(null);
  const asking = left !== null;

  useEffect(() => {
    if (minutes === null || asking) return;
    const options = { capture: true, passive: true };
    for (const sign of SIGNS) window.addEventListener(sign, touch, options);
    return () => {
      for (const sign of SIGNS) window.removeEventListener(sign, touch, options);
    };
  }, [minutes, asking]);

  useEffect(() => {
    if (minutes === null) return;
    const look = () => {
      const rest = minutes * MINUTE - idleMs();
      if (rest <= 0) lock(true);
      else setLeft(rest <= WARNING_MS ? Math.ceil(rest / 1000) : null);
    };
    const timer = window.setInterval(look, 1_000);
    // A tablet that was asleep looks as soon as it wakes up.
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", look);
      setLeft(null);
    };
  }, [minutes, lock]);

  const stay = useCallback(() => {
    touch();
    setLeft(null);
  }, []);
  return { left, stay };
}

/** While the tablet is locked, new orders still sound, where the sound is on. All it knows of them is a code for each. */
export function useLockedSound(news: readonly string[] | null): void {
  useEffect(() => {
    if (!canChime() || !soundWanted()) return;
    const wake = () => void wakeChime();
    window.addEventListener("click", wake);
    return () => window.removeEventListener("click", wake);
  }, []);
  const known = useRef<ReadonlySet<string>>(null);
  useEffect(() => {
    if (!news) return;
    const before = known.current;
    known.current = new Set([...(before ?? []), ...news]);
    // What was there already is no news.
    const fresh = before ? news.filter((code) => !before.has(code)) : [];
    if (fresh.length > 0) void chimeOnce(fresh);
  }, [news]);
}
