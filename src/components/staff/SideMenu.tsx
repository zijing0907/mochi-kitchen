import { Link, type LinkProps } from "@tanstack/react-router";
import {
  Banknote,
  ChefHat,
  LayoutGrid,
  ReceiptText,
  Tablet,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { MochiBear } from "@/components/CafeBrand";
import { useI18n, type Key } from "@/lib/i18n";
import type { Permission } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { cn } from "@/lib/utils";

/** The staff pages, each for whoever may do one of these things. A page is listed once it is there. */
const PARTS: readonly {
  label: Key;
  icon: LucideIcon;
  needs: readonly Permission[];
  to: Extract<LinkProps["to"], "/staff" | `/staff/${string}`>;
}[] = [
  { label: "overview", icon: LayoutGrid, needs: ["orders", "kitchen"], to: "/staff" },
  { label: "tabOrders", icon: ReceiptText, needs: ["orders", "kitchen"], to: "/staff/orders" },
  { label: "kitchenPage", icon: ChefHat, needs: ["kitchen"], to: "/staff/kitchen" },
  { label: "cashier", icon: Banknote, needs: ["payments"], to: "/staff/cashier" },
  { label: "team", icon: Users, needs: ["team"], to: "/staff/team" },
  { label: "devices", icon: Tablet, needs: ["team"], to: "/staff/devices" },
];

/** What is in the menu: the icon above its word, or in front of it where there is room. */
export const partClass =
  "flex min-h-[4.7rem] w-full flex-col items-center justify-center gap-1.5 rounded-[0.6rem] px-1 text-center text-[0.9rem] leading-tight font-semibold outline-hidden hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-sidebar-ring roomy:min-h-13 roomy:flex-row roomy:justify-start roomy:gap-3.5 roomy:px-3.5 roomy:text-left roomy:text-[1.05rem]";
export const partIcon = { "aria-hidden": true, strokeWidth: 1.75, className: "size-6 shrink-0" };

export function SideBrand() {
  const { t } = useI18n();
  // The first word large and the others below it; the Chinese name is one word.
  const [first = "", ...others] = t("cafeName").split(" ");
  return (
    <p className="flex shrink-0 flex-col items-center px-2 pt-4 text-center font-extrabold">
      <MochiBear className="h-16 roomy:h-[5.2rem]" />
      <span
        className={cn(
          "hidden leading-none tracking-tight roomy:block",
          others.length > 0 ? "text-[2.05rem]" : "mt-1 text-xl",
        )}
      >
        {first}
      </span>
      {others.length > 0 && (
        <span className="mt-1 hidden text-[1.12rem] leading-tight roomy:block">
          {others.join(" ")}
        </span>
      )}
    </p>
  );
}

/** Where this person can go. `children` is what belongs at the bottom. */
export function SideMenu({ onGo, children }: { onGo?: () => void; children?: ReactNode }) {
  const { t } = useI18n();
  const { can } = useDesk();
  return (
    <>
      <SideBrand />
      <nav
        aria-label={t("staffPages")}
        className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-[0.45rem] py-5 roomy:px-2.5"
      >
        <ul className="space-y-2">
          {PARTS.filter(({ needs }) => can(...needs)).map(({ label, icon: Icon, to }) => (
            <li key={label}>
              <Link
                to={to}
                onClick={onGo}
                // The overview's address is the beginning of all the others.
                activeOptions={{ exact: to === "/staff", includeSearch: false }}
                className={cn(
                  partClass,
                  "data-[status=active]:bg-sidebar-primary data-[status=active]:text-sidebar-primary-foreground",
                )}
              >
                <Icon {...partIcon} />
                {t(label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {children}
    </>
  );
}
