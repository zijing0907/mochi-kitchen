import {
  Bike,
  ChevronRight,
  ClockAlert,
  ShoppingBag,
  TriangleAlert,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { useI18n } from "@/lib/i18n";
import { useOrderName, usePaceText } from "@/lib/staff-label";
import { needsSomebody, type Stage, type Watched } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { TONES } from "./order-parts";
import { OrderLink } from "./OrderLink";
import { card, panelTitle } from "./styles";

const SHOWN = 3;

const ICONS: Partial<Record<Stage, LucideIcon>> = {
  overdue: TriangleAlert,
  unserved: Utensils,
  uncollected: ShoppingBag,
  undispatched: Bike,
};

/** The orders that need somebody now, each once and with its reason, most pressing first. */
export function Attention({ watched, now }: { watched: readonly Watched[]; now: number }) {
  const { t, tn } = useI18n();
  const orderName = useOrderName();
  const paceText = usePaceText();
  const [all, setAll] = useState(false);
  const alerts = watched.filter(needsSomebody);
  return (
    <section
      aria-label={t("needsAttention")}
      data-testid="attention"
      className={cn(card, "min-w-0 shrink-0 px-4 pt-3 pb-1.5")}
    >
      <div className="flex min-h-10 items-center gap-2.5">
        <h2 className={panelTitle}>{t("needsAttention")}</h2>
        {alerts.length > 0 && (
          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-alert px-1.5 text-[0.85rem] font-extrabold text-card">
            {alerts.length}
          </span>
        )}
      </div>
      {alerts.length === 0 && (
        <p className="border-t border-line py-4 text-muted-foreground">{t("allCalm")}</p>
      )}
      <ul>
        {(all ? alerts : alerts.slice(0, SHOWN)).map((alert) => {
          const { order, pace } = alert;
          const Icon = ICONS[pace.stage] ?? ClockAlert;
          return (
            <li key={order.id} className="border-t border-line">
              <OrderLink
                id={order.id}
                className="-mx-2 flex min-h-[3.55rem] items-center gap-3 rounded-lg px-2 py-1.5 outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <Icon aria-hidden="true" className={cn("size-6 shrink-0", TONES[pace.tone].text)} />
                <span className="min-w-0 flex-1 leading-snug">
                  <span className="block font-bold break-words">{orderName(order)}</span>
                  <span className="block text-[0.88rem] text-muted-foreground">
                    {paceText(alert, now, true)}
                  </span>
                </span>
                <ChevronRight
                  aria-hidden="true"
                  className="size-4.5 shrink-0 text-muted-foreground"
                />
              </OrderLink>
            </li>
          );
        })}
      </ul>
      {alerts.length > SHOWN && (
        <button
          type="button"
          aria-expanded={all}
          onClick={() => setAll(!all)}
          className="flex h-11 w-full items-center justify-center border-t border-line font-bold text-secondary-foreground outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
        >
          {all ? t("showFewer") : tn("showAllCount", alerts.length)}
        </button>
      )}
    </section>
  );
}
