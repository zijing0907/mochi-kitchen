import { createFileRoute, Outlet } from "@tanstack/react-router";

import { ChooseBranch } from "@/components/staff/ChooseBranch";
import { NotYourPage } from "@/components/staff/StaffShell";
import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { TillProvider } from "@/lib/till";

export const Route = createFileRoute("/_authenticated/staff/cashier")({
  head: staffHead(
    "Cashier",
    "Orders, bills and payments at the counter, for the staff of Mochi's Little Kitchen.",
  ),
  component: Counter,
});

/** Everything about selling at the counter of one branch. Its pages share the order that is open there. */
function Counter() {
  const { t } = useI18n();
  const { can, branchId } = useDesk();
  // Nothing is sold for the whole café.
  if (branchId === null && can("payments"))
    return <ChooseBranch title={t("chooseBranchTitle")} hint={t("chooseBranchHint")} />;
  if (branchId === null || !can("payments")) return <NotYourPage />;
  return (
    <TillProvider key={branchId} branchId={branchId}>
      <Outlet />
    </TillProvider>
  );
}
