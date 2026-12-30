import {
  ChartColumn,
  Check,
  ChefHat,
  CreditCard,
  Headset,
  Lock,
  ReceiptText,
  RotateCcw,
  Users,
  type LucideIcon,
} from "lucide-react";

import { useI18n, type Key } from "@/lib/i18n";
import { PERMISSIONS, roleCan, type Permission, type StaffRole } from "@/lib/staff";
import { useBranchLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { CafeTable } from "./icons";

const SAYS: Record<Permission, { icon: LucideIcon; words: Key }> = {
  orders: { icon: ReceiptText, words: "permOrders" },
  kitchen: { icon: ChefHat, words: "permKitchen" },
  payments: { icon: CreditCard, words: "permPayments" },
  tables: { icon: CafeTable, words: "permTables" },
  support: { icon: Headset, words: "permSupport" },
  refunds: { icon: RotateCcw, words: "permRefunds" },
  reports: { icon: ChartColumn, words: "permReports" },
  team: { icon: Users, words: "permTeam" },
};

/** What a role may and may not do. It follows the role that is picked, and cannot be changed by itself. */
export function RolePermissions({
  role,
  branchId,
}: {
  role: StaffRole | null;
  /** null when it is not chosen yet, or does not matter because the role is for the whole café. */
  branchId: string | null;
}) {
  const { t, tn } = useI18n();
  const branchLabel = useBranchLabel();
  return (
    <section
      aria-labelledby="role-permissions"
      className="@container mt-[clamp(0.75rem,2dvh,1.5rem)] flex flex-col fits:min-h-0 fits:flex-1"
    >
      <h3 id="role-permissions" className="text-[1.45rem] leading-tight font-extrabold">
        {t("rolePermissions")}
      </h3>
      <p className="min-h-6 text-muted-foreground">
        {role === "admin"
          ? t("appliesEverywhere")
          : branchId && tn("appliesToBranch", branchLabel(branchId))}
      </p>
      <ul className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)_auto] gap-x-3 divide-y @md:gap-x-4 divide-line border-y border-line fits:min-h-0 fits:overflow-y-auto">
        {PERMISSIONS.map((permission) => {
          const { icon: Icon, words } = SAYS[permission];
          const allowed = roleCan(role, permission);
          return (
            <li
              key={permission}
              className="col-span-3 grid min-h-[clamp(1.875rem,11.5dvh-3.65rem,2.75rem)] grid-cols-subgrid items-center px-1 text-[1.05rem] @md:px-3"
            >
              <Icon aria-hidden="true" strokeWidth={1.75} className="size-6" />
              <span className="truncate">{t(words)}</span>
              <span
                className={cn(
                  "flex items-center gap-2 @md:gap-3",
                  allowed ? "text-good" : "text-muted-foreground",
                )}
              >
                {allowed ? (
                  <Check aria-hidden="true" strokeWidth={2.5} className="size-5 shrink-0" />
                ) : (
                  <Lock aria-hidden="true" strokeWidth={1.75} className="size-5 shrink-0" />
                )}
                {t(allowed ? "allowed" : "restricted")}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
