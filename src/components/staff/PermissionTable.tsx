import {
  Banknote,
  ChartColumn,
  Check,
  CookingPot,
  Headset,
  Lock,
  ReceiptText,
  Undo2,
  Users,
  type LucideIcon,
} from "lucide-react";

import { useI18n, type Key } from "@/lib/i18n";
import { compareRoles, type Permission, type StaffRole } from "@/lib/staff";
import { cn } from "@/lib/utils";

import { CafeTable } from "./icons";

const SAYS: Record<Permission, { icon: LucideIcon; words: Key }> = {
  orders: { icon: ReceiptText, words: "permOrders" },
  kitchen: { icon: CookingPot, words: "startPreparing" },
  payments: { icon: Banknote, words: "permPayments" },
  tables: { icon: CafeTable, words: "permTables" },
  support: { icon: Headset, words: "permSupport" },
  refunds: { icon: Undo2, words: "permRefunds" },
  reports: { icon: ChartColumn, words: "permReports" },
  team: { icon: Users, words: "permTeam" },
};

/** Under which title it shows what a role allows. No role allows nothing. */
type Column = { title: Key; role: StaffRole | null };

const column = "w-36 pr-3 text-left whitespace-nowrap @max-lg:w-px @max-[22rem]:pr-1.5";
const pill = "rounded-full px-3 py-0.5 text-[0.95rem] font-bold whitespace-nowrap";

/** What someone may and may not do. That follows from their role alone, so it can only be looked at. */
export function PermissionTable({
  title,
  now,
  then,
  changing = false,
  note,
}: {
  title: string;
  now: Column;
  /** Next to it, what it will be like. */
  then?: Column | undefined;
  /** The second column is about to come true: what will be different is counted, and comes first. */
  changing?: boolean;
  note?: string | undefined;
}) {
  const { t, tn } = useI18n();
  const rows = compareRoles(now.role, then ? then.role : now.role);
  const changed = changing ? rows.filter((row) => row.now !== row.then) : [];
  const added = changed.filter((row) => row.then).length;
  const removed = changed.length - added;
  return (
    <section aria-labelledby="permissions" className="@container mt-3">
      <div className="flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1">
        <h3 id="permissions" className="text-[1.28rem] leading-tight font-extrabold tracking-tight">
          {title}
        </h3>
        {changing && (
          <>
            {added > 0 && (
              <span className={cn(pill, "bg-good-soft text-good")}>{tn("permAdded", added)}</span>
            )}
            {removed > 0 && (
              <span className={cn(pill, "bg-warn-soft text-warn")}>
                {tn("permRemoved", removed)}
              </span>
            )}
            {changed.length === 0 && (
              <span className={cn(pill, "bg-busy-soft")}>{t("permSame")}</span>
            )}
          </>
        )}
        {note && <p className="text-[0.95rem] text-muted-foreground @md:ml-auto">{note}</p>}
      </div>
      <table className="w-full border-collapse text-[1.03rem] @max-[22rem]:text-[0.95rem]">
        <thead className="sticky top-0 bg-card text-[0.95rem] text-muted-foreground">
          <tr className="h-7">
            <th scope="col" className="pl-12.5 text-left font-normal @max-[25rem]:pl-1">
              {t("colPermission")}
            </th>
            {[now, then].map(
              (shown) =>
                shown && (
                  <th key={shown.title} scope="col" className={cn(column, "font-normal")}>
                    {t(shown.title)}
                  </th>
                ),
            )}
          </tr>
        </thead>
        <tbody>
          {[...changed, ...rows.filter((row) => !changed.includes(row))].map((row) => {
            const { icon: Icon, words } = SAYS[row.permission];
            const differs = changed.includes(row);
            return (
              <tr
                key={row.permission}
                data-changed={differs || undefined}
                className="h-[clamp(1.9rem,calc(10.6dvh-3.25rem),2.75rem)] border-t border-line last:border-b data-changed:bg-warn-soft data-changed:font-bold upright:h-[2.1rem]"
              >
                <th
                  scope="row"
                  className="py-0.5 pr-2 pl-3.5 text-left [font-weight:inherit] @max-[25rem]:pl-1"
                >
                  <span className="flex items-center gap-3.5">
                    <Icon
                      aria-hidden="true"
                      strokeWidth={differs ? 2.1 : 1.75}
                      className="size-5.5 shrink-0 @max-[25rem]:hidden"
                    />
                    {t(words)}
                  </span>
                </th>
                <Answer allowed={row.now} />
                {then && <Answer allowed={row.then} lost={differs} />}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

function Answer({ allowed, lost = false }: { allowed: boolean; lost?: boolean }) {
  const { t } = useI18n();
  const Icon = allowed ? Check : Lock;
  return (
    <td
      className={cn(
        column,
        allowed ? "text-good" : lost ? "text-secondary-foreground" : "text-muted-foreground",
      )}
    >
      <span className="flex items-center gap-2 @max-[22rem]:gap-1.5">
        <Icon
          aria-hidden="true"
          strokeWidth={allowed ? 2.5 : 1.9}
          className="size-[1.15rem] shrink-0"
        />
        {t(allowed ? "allowed" : "restricted")}
      </span>
    </td>
  );
}
