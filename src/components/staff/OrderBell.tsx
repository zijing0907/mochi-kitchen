import { Link } from "@tanstack/react-router";
import { Bell } from "lucide-react";
import { useState } from "react";

import { LoadNote } from "@/components/LoadNote";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useClock, useOrderName } from "@/lib/staff-label";
import { stateOf } from "@/lib/staff-watch";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

import { OrderLink } from "./OrderLink";
import { menu, quietButton } from "./styles";

const SHOWN = 5;

/**
 * The orders somebody has to start on, whichever page is open, most pressing first: one entry each, also
 * for every round at a table. The same ones are under "New" on the orders page.
 */
export function OrderBell() {
  const { t, tn } = useI18n();
  const orderName = useOrderName();
  const clock = useClock();
  const { query, watched } = useWatch();
  const load = useLoad(query);
  const [open, setOpen] = useState(false);
  const waiting = watched?.filter((one) => stateOf(one) === "new") ?? [];
  const later = watched?.filter((one) => stateOf(one) === "scheduled").length ?? 0;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        aria-label={waiting.length > 0 ? tn("newOrdersCount", waiting.length) : t("newOrders")}
        className={cn(quietButton, "relative w-11 shrink-0 justify-center")}
      >
        <Bell aria-hidden="true" strokeWidth={1.75} className="size-6" />
        {waiting.length > 0 && (
          <span
            aria-hidden="true"
            className="absolute top-0.5 right-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-alert px-1 text-xs font-extrabold text-card"
          >
            {waiting.length > 99 ? "99+" : waiting.length}
          </span>
        )}
      </PopoverTrigger>
      <PopoverContent align="end" className={cn(menu, "w-80 max-w-[calc(100vw-1rem)] p-4")}>
        <h2 className="text-lg font-extrabold">{t("newOrders")}</h2>
        <LoadNote load={load} failed={t("staffOrdersFailed")} className="py-4" />
        {load.state === "ready" && waiting.length === 0 && (
          <p className="py-4 text-sm text-muted-foreground">{t("noNewOrders")}</p>
        )}
        <ul className="mt-1 divide-y divide-line">
          {waiting.slice(0, SHOWN).map(({ order: o }) => (
            <li key={o.id}>
              <OrderLink
                id={o.id}
                onClick={() => setOpen(false)}
                className="-mx-2 flex min-h-12 items-center justify-between gap-3 rounded-lg px-2 py-1.5 text-sm outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="min-w-0">
                  <b className="block text-base leading-snug">{orderName(o)}</b>
                  <span className="text-muted-foreground">#{o.orderNo}</span>
                </span>
                <span className="shrink-0 text-muted-foreground">{clock(o.placedAt)}</span>
              </OrderLink>
            </li>
          ))}
        </ul>
        {waiting.length > 0 && (
          <Link
            to="/staff/orders"
            search={{ state: "new" }}
            onClick={() => setOpen(false)}
            className="mt-1 flex h-11 items-center justify-center rounded-xl bg-secondary font-bold text-secondary-foreground outline-hidden hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring"
          >
            {tn("viewAll", waiting.length)}
          </Link>
        )}
        {later > 0 && (
          <Link
            to="/staff/orders"
            search={{ state: "scheduled" }}
            onClick={() => setOpen(false)}
            className={cn(quietButton, "mt-1 justify-center text-sm text-muted-foreground")}
          >
            {tn("laterCount", later)}
          </Link>
        )}
      </PopoverContent>
    </Popover>
  );
}
