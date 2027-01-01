import { useQuery, useQueryClient, type UseQueryResult } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import type { AuthUser } from "./auth";
import type { SharedDevice } from "./device";
import { settlesIn } from "./kitchen";
import {
  FALLBACK_POLL_MS,
  memberTopic,
  STAFF_TOPIC,
  STALE_ON_JOIN_MS,
  useLiveOrders,
  type RingReason,
} from "./live-orders";
import { inTime, isSilent } from "./load";
import {
  roleAt,
  roleCan,
  type Permission,
  type StaffMe,
  type StaffRole,
  type Wanted,
} from "./staff";
import { getCustomerBill, getOpenOrders, getPastOrders, getStaffOrder } from "./staff.functions";
import { useStore } from "./store";

/** Who works on this device now, and at which branch. Every staff page starts from it. */
export type Desk = {
  user: AuthUser;
  me: StaffMe;
  /** The shared tablet they opened with their PIN; null in somebody's own browser. */
  device: SharedDevice | null;
  /** The branch the pages are about; null for the whole café, which only admins can look at. */
  branchId: string | null;
  /** Their role there; null when they have no branch yet. */
  role: StaffRole | null;
  /** Where they may switch to. */
  places: readonly (string | null)[];
  chooseBranch: (branchId: string | null) => void;
  /** Whether they may do at least one of these there. The server decides again each time. */
  can: (...any: readonly Permission[]) => boolean;
  /** Changes appear by themselves; while false, the pages check on a timer. */
  live: boolean;
  /** Asks the server again what this person may do. */
  recheck: () => void;
  /** Loads what the pages show again. Done when what is on screen is up to date. */
  refresh: () => Promise<void>;
  /** On a shared tablet this locks it. */
  signOut: () => Promise<void>;
};

const DeskContext = createContext<Desk | null>(null);

export function useDesk(): Desk {
  const desk = useContext(DeskContext);
  if (!desk) throw new Error("useDesk must be used inside DeskProvider");
  return desk;
}

const BRANCH_KEY = "mochi-staff-branch";
const WHOLE_CAFE = "all";

/** Everything loaded for a branch is kept apart by person, branch and role, so none of it outlives either. */
export const deskKey = (userId: string) => ["staff", userId, "desk"] as const;

export function DeskProvider({
  user,
  me,
  device = null,
  recheck,
  signOut,
  children,
}: Pick<Desk, "user" | "me" | "recheck" | "signOut"> & {
  device?: Desk["device"];
  children: ReactNode;
}) {
  const queryClient = useQueryClient();
  const { branches } = useStore();
  const places = useMemo<Desk["places"]>(
    () => (me.admin ? [null, ...branches.map((b) => b.id)] : me.places.map((p) => p.branchId)),
    [me, branches],
  );

  // The tablet stays where it was set up. Undefined until the browser's storage is read.
  const [picked, setPicked] = useState<string | null | undefined>(undefined);
  useEffect(() => setPicked(window.localStorage.getItem(BRANCH_KEY)), []);
  const wanted = picked === WHOLE_CAFE ? null : (picked ?? null);
  // An admin's own choice counts before the branches are there to check it against.
  const known = places.includes(wanted) || (me.admin && branches.length === 0);
  const branchId = known ? wanted : (places[0] ?? null);
  const chooseBranch = useCallback((next: string | null) => {
    window.localStorage.setItem(BRANCH_KEY, next ?? WHOLE_CAFE);
    setPicked(next ?? WHOLE_CAFE);
  }, []);

  const { id: userId } = user;
  const role = roleAt(me, branchId);
  useEffect(() => {
    // What came with a role or branch they no longer have must not stay on this device.
    queryClient.removeQueries({
      queryKey: deskKey(userId),
      predicate: ({ queryKey: [, , , branch, had] }) => roleAt(me, branch as string | null) !== had,
    });
  }, [queryClient, userId, me]);

  const onRing = useCallback(
    (reason: RingReason) => {
      void queryClient.invalidateQueries({
        queryKey: deskKey(userId),
        predicate: ({ state }) =>
          reason !== "joined" ||
          (state.fetchStatus === "idle" && Date.now() - state.dataUpdatedAt >= STALE_ON_JOIN_MS),
      });
    },
    [queryClient, userId],
  );
  const refresh = useCallback(
    () => queryClient.invalidateQueries({ queryKey: deskKey(userId) }),
    [queryClient, userId],
  );
  // A change of what they may do rings where their own orders ring. For a shared tablet there is one place
  // for everything, because nobody is signed in there who could hear the others, see `useDevice`.
  useLiveOrders(device ? null : memberTopic(userId), recheck);
  // Nobody asks for a branch they have no role at: being refused holds up their other connections.
  const here = device ? device.topic : branchId ? `${STAFF_TOPIC}:${branchId}` : STAFF_TOPIC;
  const live = useLiveOrders(role && picked !== undefined ? here : null, onRing);

  const desk = useMemo<Desk>(
    () => ({
      user,
      me,
      device,
      branchId,
      role,
      places,
      chooseBranch,
      can: (...any) => any.some((permission) => roleCan(role, permission)),
      live,
      recheck,
      refresh,
      signOut,
    }),
    [user, me, device, branchId, role, places, chooseBranch, live, recheck, refresh, signOut],
  );
  if (picked === undefined) return null;
  return <DeskContext.Provider value={desk}>{children}</DeskContext.Provider>;
}

/**
 * Loads something about the chosen branch. The answer is null once this person may not have it any more.
 * With `keep`, the last answer stands in when something else is asked, until that is there. One from
 * another branch or role never does. `everyMs` is for what changes without a word; `silent` is while the
 * last try got no answer. With `always` it also tries without a connection, and so finds out that there is none.
 */
export function useBranchData<T>(
  what: string,
  allowed: boolean,
  load: (branchId: string | null) => Promise<T | null>,
  {
    keep = false,
    everyMs = false,
    always = false,
  }: {
    keep?: boolean;
    everyMs?: number | false | ((data: T | null | undefined, silent: boolean) => number | false);
    always?: boolean;
  } = {},
): UseQueryResult<T | null> {
  const { user, branchId, role, live, recheck } = useDesk();
  const place = [...deskKey(user.id), branchId, role];
  const query = useQuery({
    queryKey: [...place, what],
    queryFn: () => inTime(load(branchId)),
    enabled: allowed,
    networkMode: always ? "always" : "online",
    refetchInterval: ({ state }) => {
      const every = typeof everyMs === "function" ? everyMs(state.data, isSilent(state)) : everyMs;
      return live ? every : Math.min(every || FALLBACK_POLL_MS, FALLBACK_POLL_MS);
    },
    placeholderData: (last, before) =>
      keep && before?.queryKey.slice(0, -1).join() === place.join() ? last : undefined,
  });
  const refused = query.data === null;
  useEffect(() => {
    if (refused) recheck();
  }, [refused, recheck]);
  return query;
}

/** Everything the branch still has to do something for: one answer for the bell and every page. */
export function useOpenOrders() {
  const { can } = useDesk();
  const load = useServerFn(getOpenOrders);
  return useBranchData(
    "open",
    can("orders", "kitchen"),
    (branchId) => load({ data: { branchId } }),
    {
      everyMs: (open) =>
        (open &&
          settlesIn(
            open.orders.flatMap(({ stations }) => stations),
            open.at,
          )) ??
        false,
    },
  );
}

/** One of the branch's orders with everything its details show; null when it is not there for them. */
export function useOrderDetails(orderId: string) {
  const { can } = useDesk();
  const load = useServerFn(getStaffOrder);
  return useBranchData(`order ${orderId}`, can("orders", "kitchen"), (branchId) =>
    load({ data: { branchId, orderId } }),
  );
}

/** The whole bill of the customer who ordered that round. */
export function useCustomerBill(orderId: string) {
  const { can } = useDesk();
  const load = useServerFn(getCustomerBill);
  return useBranchData(`bill ${orderId}`, can("payments"), (branchId) =>
    load({ data: { branchId, orderId } }),
  );
}

/** What the branch has nothing left to do for. What was found before stays until the next is there. */
export function usePastOrders(wanted: Wanted) {
  const { can } = useDesk();
  const load = useServerFn(getPastOrders);
  return useBranchData(
    `history ${JSON.stringify(wanted)}`,
    can("orders"),
    (branchId) => load({ data: { branchId, ...wanted } }),
    { keep: true },
  );
}
