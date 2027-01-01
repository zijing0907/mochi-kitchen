import { createFileRoute, Outlet } from "@tanstack/react-router";
import { Store } from "lucide-react";

import { NotYourPage } from "@/components/staff/StaffShell";
import { card } from "@/components/staff/styles";
import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel } from "@/lib/staff-label";
import { TillProvider } from "@/lib/till";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/cashier")({
  head: staffHead(
    "Cashier",
    "Orders, bills and payments at the counter, for the staff of Mochi's Little Kitchen.",
  ),
  component: Counter,
});

/** Everything about selling at the counter of one branch. Its pages share the order that is open there. */
function Counter() {
  const { can, branchId } = useDesk();
  if (branchId === null && can("payments")) return <ChooseBranch />;
  if (branchId === null || !can("payments")) return <NotYourPage />;
  return (
    <TillProvider key={branchId} branchId={branchId}>
      <Outlet />
    </TillProvider>
  );
}

/** Nothing is sold for the whole café, so an admin says first where they are. */
function ChooseBranch() {
  const { t } = useI18n();
  const { places, chooseBranch } = useDesk();
  const branchLabel = useBranchLabel();
  return (
    <div className="mx-auto max-w-lg px-4 pt-16 pb-8 text-center">
      <h1 className="text-2xl font-extrabold">{t("chooseBranchTitle")}</h1>
      <p className="mt-2 text-muted-foreground">{t("chooseBranchHint")}</p>
      <ul className="mt-6 space-y-2.5">
        {places
          .filter((place) => place !== null)
          .map((place) => (
            <li key={place}>
              <button
                type="button"
                onClick={() => chooseBranch(place)}
                className={cn(
                  card,
                  "flex min-h-15 w-full items-center gap-3 px-5 text-left text-lg font-bold outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring",
                )}
              >
                <Store aria-hidden="true" strokeWidth={1.75} className="size-6" />
                {branchLabel(place)}
              </button>
            </li>
          ))}
      </ul>
    </div>
  );
}
