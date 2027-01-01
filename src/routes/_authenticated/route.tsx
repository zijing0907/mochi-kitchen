import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createFileRoute,
  Outlet,
  redirect,
  useLocation,
  useMatches,
  useMatchRoute,
  useNavigate,
} from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { LoadNote } from "@/components/LoadNote";
import { StaffFrame, StaffShell } from "@/components/staff/StaffShell";
import { StillThere } from "@/components/staff/StillThere";
import { useAuth, type AuthUser } from "@/lib/auth";
import type { DeskSession, SharedDevice } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { isKitchen, KITCHEN_PAGE } from "@/lib/kitchen-mode";
import { LOADING, useLoad } from "@/lib/load";
import { signOutStaff, staffAccessQuery, staffHere } from "@/lib/staff-auth";
import { DeskProvider, useDesk } from "@/lib/staff-desk";
import { deviceHere, useDevice, useIdleLock, useLock } from "@/lib/staff-device";

type Reason = "denied" | "unconfirmed" | "ended";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The staff pages, for whoever opened this shared tablet with their PIN, or signed in to their own browser.
// Both live in the browser, so the check starts there and the server answers it. This only guards the
// page: every staff server function checks the caller again.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  /** `order` is the one whose details are open on top of the page, whichever that is. */
  validateSearch: ({ order }: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof order === "string" && UUID.test(order) ? order : undefined,
  }),
  beforeLoad: async ({ context: { queryClient }, location: { pathname } }) => {
    const [device, { access }] = await Promise.all([
      deviceHere(queryClient),
      staffHere(queryClient),
    ]);
    /** The kitchen's display has no way to the other pages but its own. */
    const stay = (kitchen: boolean) => {
      if (kitchen && pathname !== KITCHEN_PAGE) throw redirect({ to: KITCHEN_PAGE, replace: true });
    };
    if (device?.status === "active") {
      if (device.desk) return stay(device.desk.kitchen);
      throw redirect({ to: "/staff/lock", replace: true });
    }
    // A lost connection signs nobody out; the page opens, and says so until it is back.
    if (access === "granted" || access === "unknown") return stay(isKitchen());
    // A tablet that was taken back says so, and one that cannot be asked waits until it can.
    if (access === "nobody" && device?.status !== "none") {
      throw redirect({ to: "/staff/lock", replace: true });
    }
    throw redirect({ to: "/staff/login", search: access === "nobody" ? {} : { reason: access } });
  },
  pendingComponent: StaffFrame,
  component: StaffLayout,
});

function StaffLayout() {
  const { device, askAgain } = useDevice();
  if (device?.status === "active") return <OnTablet device={device} askAgain={askAgain} />;
  return <InOwnBrowser takenBack={device !== undefined && device.status !== "none"} />;
}

/** The pages on a shared tablet. Once it is locked, nothing of whoever was there stays on it. */
function OnTablet({ device, askAgain }: { device: SharedDevice; askAgain: () => void }) {
  const navigate = useNavigate();
  const { desk } = device;
  const locked = desk === null;
  useEffect(() => {
    if (locked) void navigate({ to: "/staff/lock", replace: true, ignoreBlocker: true });
  }, [locked, navigate]);
  // Somebody else took over, or a PIN ended the kitchen's display, here or in another window of this tablet.
  // Whoever that is begins at their own first page, and until it is there nothing of the last one is shown.
  const [before, setBefore] = useState(desk);
  const isOther =
    desk !== null &&
    before !== null &&
    (desk.userId !== before.userId || (before.kitchen && !desk.kitchen));
  useEffect(() => {
    if (!isOther) return setBefore(desk);
    void navigate({ to: "/staff", replace: true, ignoreBlocker: true }).finally(() =>
      setBefore(desk),
    );
  }, [isOther, desk, navigate]);
  if (!desk || isOther) return <StaffFrame />;
  return <AtDesk key={desk.id} device={device} desk={desk} askAgain={askAgain} />;
}

/** The page in the staff pages' frame. The kitchen's display has the whole screen. */
function Framed() {
  const { can } = useDesk();
  // What is shown and not where the address leads, so that the display never appears inside the frame.
  const inKitchen = useMatches({
    select: (open) => open.some(({ routeId }) => routeId === "/_authenticated/staff/kitchen"),
  });
  if (inKitchen && can("kitchen")) return <Outlet />;
  return (
    <StaffShell>
      <Outlet />
    </StaffShell>
  );
}

function AtDesk({
  device,
  desk: { userId, me, kitchen },
  askAgain,
}: {
  device: SharedDevice;
  desk: DeskSession;
  askAgain: () => void;
}) {
  const lock = useLock();
  const { left, stay } = useIdleLock(device.lockMinutes);
  const user = useMemo(() => ({ id: userId, email: null, hasPassword: false }), [userId]);
  const leave = useCallback(async () => lock(), [lock]);
  // Another window of this tablet became the kitchen's display, and with it this one.
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const elsewhere = kitchen && pathname !== KITCHEN_PAGE;
  useEffect(() => {
    if (elsewhere) void navigate({ to: KITCHEN_PAGE, replace: true, ignoreBlocker: true });
  }, [elsewhere, navigate]);
  return (
    <DeskProvider user={user} me={me} device={device} recheck={askAgain} signOut={leave}>
      <Framed />
      {left !== null && <StillThere seconds={left} onStay={stay} onLock={() => lock()} />}
    </DeskProvider>
  );
}

/** True while someone signs out on purpose; it outlives the page, which starts afresh when they do. */
let leaving = false;

/** `takenBack`: it was one of the café's tablets, which says so itself once nobody is signed in. */
function InOwnBrowser({ takenBack }: { takenBack: boolean }) {
  const { user, ready } = useAuth();
  const { t } = useI18n();
  const navigate = useNavigate();
  const sendOut = useCallback(
    (reason: Reason) => {
      if (leaving) return;
      // Whatever they had open is no longer theirs to finish, so nothing asks about it.
      void navigate({
        to: "/staff/login",
        search: { reason },
        replace: true,
        ignoreBlocker: true,
      });
    },
    [navigate],
  );
  const gone = ready && !user;
  useEffect(() => {
    if (!gone) return;
    if (takenBack) void navigate({ to: "/staff/lock", replace: true, ignoreBlocker: true });
    else sendOut("ended");
  }, [gone, takenBack, navigate, sendOut]);

  if (!user) {
    return (
      <StaffFrame>
        <LoadNote load={LOADING} failed={t("staffOffline")} />
      </StaffFrame>
    );
  }
  return <AtWork key={user.id} user={user} sendOut={sendOut} />;
}

/** The pages for whoever is signed in, for as long as the server says that they are staff. */
function AtWork({ user, sendOut }: { user: AuthUser; sendOut: (reason: Reason) => void }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const access = useQuery(staffAccessQuery(user.id));
  const load = useLoad(access);

  const refused = access.data && access.data.access !== "granted" ? access.data.access : null;
  useEffect(() => {
    if (refused) sendOut(refused);
  }, [refused, sendOut]);

  const recheck = useCallback(
    () => void queryClient.invalidateQueries({ queryKey: staffAccessQuery(user.id).queryKey }),
    [queryClient, user.id],
  );
  const signOut = useCallback(async () => {
    leaving = true;
    try {
      await signOutStaff(queryClient);
      await navigate({ to: "/staff/login", replace: true, ignoreBlocker: true });
      toast(t("signedOut"));
    } finally {
      leaving = false;
    }
  }, [navigate, queryClient, t]);

  // Approving a tablet looks like the tablet's own pages.
  const bare = useMatchRoute()({ to: "/staff/device" }) !== false;
  if (access.data?.access !== "granted") {
    return (
      <StaffFrame>
        <LoadNote load={refused ? LOADING : load} failed={t("staffOffline")} />
      </StaffFrame>
    );
  }
  return (
    <DeskProvider user={user} me={access.data.me} recheck={recheck} signOut={signOut}>
      {bare ? <Outlet /> : <Framed />}
    </DeskProvider>
  );
}
