import { Link } from "@tanstack/react-router";
import {
  Bike,
  ChevronRight,
  ClockAlert,
  MapPinX,
  ShoppingBag,
  TriangleAlert,
  Undo2,
  UserCheck,
  Utensils,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { handoverNews, type HandoverNews, type Placed } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { useOrderName, usePaceText } from "@/lib/staff-label";
import { needsSomebody, type Pace, type Stage, type Watched } from "@/lib/staff-watch";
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
/** What did not reach its customer is no open order any more, but needs somebody all the same. */
const NOT_ARRIVED: Record<
  HandoverNews["kind"],
  { icon: LucideIcon; tone: Pace["tone"]; why: Key }
> = {
  failed: { icon: MapPinX, tone: "urgent", why: "whyFailed" },
  askManager: { icon: UserCheck, tone: "warn", why: "whyAskManager" },
  isBack: { icon: Undo2, tone: "warn", why: "whyBack" },
};

type Alert = {
  id: string;
  icon: LucideIcon;
  tone: Pace["tone"];
  name: string;
  why: string;
  /** Where something can be done about it: its details, the page for pickups and deliveries, or the manager's own. */
  at: "details" | "handover" | "failed";
};

const row =
  "-mx-2 flex min-h-[3.55rem] items-center gap-3 rounded-lg px-2 py-1.5 outline-hidden hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** The orders that need somebody now, each once and with its reason, most pressing first. */
export function Attention({
  watched,
  placed,
  now,
}: {
  watched: readonly Watched[];
  /** Pickups and deliveries; null for whoever does not look after them, and until they are known. */
  placed: readonly Placed[] | null;
  now: number;
}) {
  const { t, tn } = useI18n();
  const { can } = useDesk();
  const orderName = useOrderName();
  const paceText = usePaceText();
  const [all, setAll] = useState(false);
  const notArrived = handoverNews(placed ?? []).map(({ order, kind }): Alert => {
    const { why, ...look } = NOT_ARRIVED[kind];
    return {
      ...look,
      id: order.id,
      name: orderName({ ...order, tableNo: null }),
      why: t(why),
      at: kind === "askManager" && can("refunds") ? "failed" : "handover",
    };
  });
  const waiting = watched.filter(needsSomebody).map((alert): Alert => {
    const { order, pace } = alert;
    const online = order.mode === "pickup" || order.mode === "delivery";
    return {
      id: order.id,
      icon: ICONS[pace.stage] ?? ClockAlert,
      tone: pace.tone,
      name: orderName(order),
      why: paceText(alert, now, true),
      // There the customer can be called, and another rider asked for.
      at: online && order.status === "ready" && can("orders") ? "handover" : "details",
    };
  });
  const alerts = (["urgent", "warn"] as const).flatMap((tone) =>
    [...notArrived, ...waiting].filter((alert) => alert.tone === tone),
  );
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
        {(all ? alerts : alerts.slice(0, SHOWN)).map(({ id, icon: Icon, tone, name, why, at }) => {
          const says = (
            <>
              <Icon aria-hidden="true" className={cn("size-6 shrink-0", TONES[tone].text)} />
              <span className="min-w-0 flex-1 leading-snug">
                <span className="block font-bold break-words">{name}</span>
                <span className="block text-[0.88rem] text-muted-foreground">{why}</span>
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-4.5 shrink-0 text-muted-foreground"
              />
            </>
          );
          return (
            <li key={id} className="border-t border-line">
              {at === "details" ? (
                <OrderLink id={id} className={row}>
                  {says}
                </OrderLink>
              ) : at === "failed" ? (
                <Link to="/staff/orders/$orderId/failed" params={{ orderId: id }} className={row}>
                  {says}
                </Link>
              ) : (
                <Link to="/staff/orders/handover" search={{ at: id }} className={row}>
                  {says}
                </Link>
              )}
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
