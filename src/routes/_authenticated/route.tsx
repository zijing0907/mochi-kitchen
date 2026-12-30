import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect } from "react";
import { toast } from "sonner";

import { LoadNote } from "@/components/LoadNote";
import { StaffFrame, StaffShell } from "@/components/staff/StaffShell";
import { useAuth, type AuthUser } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { LOADING, useLoad } from "@/lib/load";
import { signOutStaff, staffAccessQuery, staffHere } from "@/lib/staff-auth";
import { DeskProvider } from "@/lib/staff-desk";

type Reason = "denied" | "unconfirmed" | "ended";
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// The staff pages. The sign-in session lives in the browser, so the check starts there and the server
// answers it. This only guards the page: every staff server function checks the caller again.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  /** `order` is the one whose details are open on top of the page, whichever that is. */
  validateSearch: ({ order }: Record<string, unknown>): { order?: string | undefined } => ({
    order: typeof order === "string" && UUID.test(order) ? order : undefined,
  }),
  beforeLoad: async ({ context: { queryClient } }) => {
    const { access } = await staffHere(queryClient);
    // A lost connection signs nobody out; the page opens, and says so until it is back.
    if (access === "granted" || access === "unknown") return;
    throw redirect({ to: "/staff/login", search: access === "nobody" ? {} : { reason: access } });
  },
  pendingComponent: StaffFrame,
  component: StaffLayout,
});

/** True while someone signs out on purpose; it outlives the page, which starts afresh when they do. */
let leaving = false;

function StaffLayout() {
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
    if (gone) sendOut("ended");
  }, [gone, sendOut]);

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

  if (access.data?.access !== "granted") {
    return (
      <StaffFrame>
        <LoadNote load={refused ? LOADING : load} failed={t("staffOffline")} />
      </StaffFrame>
    );
  }
  return (
    <DeskProvider user={user} me={access.data.me} recheck={recheck} signOut={signOut}>
      <StaffShell>
        <Outlet />
      </StaffShell>
    </DeskProvider>
  );
}
