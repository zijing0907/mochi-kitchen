import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";

import { supabase } from "@/integrations/supabase/client";

// Pages under this folder need a signed-in person. The sign-in session lives in the browser, so the
// check runs there. This only guards the page: every staff server function checks the caller again.
export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await supabase.auth.getUser();
    if (!data.user) throw redirect({ to: "/auth", search: { redirect: "/staff" } });
  },
  component: SignedInLayout,
});

function SignedInLayout() {
  return <Outlet />;
}
