import { Link, useLocation } from "@tanstack/react-router";
import type { MouseEvent } from "react";

import bearIcon from "@/assets/avatar.webp";
import homeIcon from "@/assets/t-home.webp";
import meIcon from "@/assets/t-me.webp";
import ordersIcon from "@/assets/t-orders.webp";
import { useI18n } from "@/lib/i18n";
import { useOrderStart } from "@/lib/order-mode";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const regularTabs = [
  { to: "/", key: "tabHome", icon: homeIcon },
  { to: "/menu", key: "tabOrder", icon: bearIcon },
  { to: "/orders", key: "tabOrders", icon: ordersIcon },
  { to: "/me", key: "tabMe", icon: meIcon },
] as const;

// At a table the bar is about the meal: the menu, the customer's own bill and their account.
const diningTabs = [
  { to: "/menu", key: "tabOrder", icon: bearIcon },
  { to: "/bill", key: "tabBill", icon: ordersIcon },
  { to: "/me", key: "tabMe", icon: meIcon },
] as const;

export function TabBar() {
  const { t } = useI18n();
  const { pathname } = useLocation();
  const { dining } = useStore();
  const { openMenu } = useOrderStart();
  const tabs = dining ? diningTabs : regularTabs;

  // Menu opens the way this visit is ordering, or asks how first. Opened in a new browser tab it is
  // a plain link, and the menu page there does the asking.
  const onMenu = (e: MouseEvent) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    openMenu();
  };

  return (
    <nav
      data-testid="tab-bar"
      className={cn(
        "relative z-30 grid shrink-0 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] print:hidden",
        dining ? "grid-cols-3" : "grid-cols-4",
      )}
    >
      {tabs.map((tab) => {
        const active = pathname === tab.to;
        return (
          <Link
            key={tab.to}
            to={tab.to}
            onClick={tab.to === "/menu" ? onMenu : undefined}
            aria-current={active ? "page" : undefined}
            className={cn(
              "flex flex-col items-center gap-0.5 py-2 text-[11px] transition-opacity",
              active ? "font-bold text-ink" : "text-muted-foreground opacity-80",
            )}
          >
            <img src={tab.icon} alt="" className="h-7 w-7 object-contain" />
            {t(tab.key)}
          </Link>
        );
      })}
    </nav>
  );
}
