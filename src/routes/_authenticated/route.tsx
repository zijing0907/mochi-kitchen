import { useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import type { Role } from "@/lib/order-types";
import { signOutStaff, staffHere } from "@/lib/staff-auth";

// The staff pages. The sign-in session lives in the browser, so the check starts there and the server
// answers it. This only guards the page: every staff server function checks the caller again.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async (): Promise<{ roles: Role[] }> => {
    const here = await staffHere();
    if (here.access === "granted") return { roles: here.roles };
    // A lost connection signs nobody out; the page opens, and has nothing to show until it is back.
    if (here.access === "unknown") return { roles: [] };
    throw redirect({
      to: "/staff/login",
      search: here.access === "nobody" ? {} : { reason: here.access },
    });
  },
  component: StaffLayout,
});

/** True while someone signs out on purpose; it outlives the page, which starts afresh when they do. */
let leaving = false;

function StaffLayout() {
  const { user, ready } = useAuth();
  const navigate = useNavigate();
  const gone = ready && !user;

  useEffect(() => {
    if (!gone || leaving) return;
    void navigate({ to: "/staff/login", search: { reason: "ended" }, replace: true });
  }, [gone, navigate]);

  return (
    <>
      <Outlet />
      {user && <StaffAccount email={user.email} />}
    </>
  );
}

/** Who is signed in on this tablet, and the way out. */
function StaffAccount({ email }: { email: string | null }) {
  const { t } = useI18n();
  const { roles } = Route.useRouteContext();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    leaving = true;
    setBusy(true);
    try {
      await signOutStaff(queryClient);
      await navigate({ to: "/staff/login", replace: true });
      toast(t("signedOut"));
    } finally {
      leaving = false;
    }
  };

  return (
    <div
      data-testid="staff-account"
      className="sticky bottom-0 z-20 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 border-t border-border bg-card py-1.5 pr-2 pl-4 print:hidden"
    >
      <span className="min-w-0 text-xs">
        <span className="block truncate font-bold">{email}</span>
        <span className="block text-muted-foreground">
          {roles.map((role) => t(role === "admin" ? "roleAdmin" : "roleStaff")).join(" · ")}
        </span>
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void signOut()}
        className="h-11 rounded-full px-4 text-sm font-bold text-primary disabled:opacity-60"
      >
        {t("signOut")}
      </button>
    </div>
  );
}
