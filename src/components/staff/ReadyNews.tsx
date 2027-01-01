import { useMemo } from "react";
import { toast } from "sonner";

import { chimeOnce } from "@/lib/chime";
import { useI18n } from "@/lib/i18n";
import { useDesk, useOpenOrders } from "@/lib/staff-desk";
import { useOrderName, useStations } from "@/lib/staff-label";
import { readyNews } from "@/lib/staff-watch";
import { useNews } from "@/lib/use-news";

import { useOpenDetails } from "./OrderLink";
import { useSound } from "./OrderSound";

/** Longer than others: whoever it is for may be busy with a customer. */
const SHOWN_MS = 8_000;

/** Tells whoever serves and hands over what the kitchen has finished, whichever staff page is open. */
export function ReadyNews() {
  const { t, tn, fill } = useI18n();
  const { can } = useDesk();
  const { data, dataUpdatedAt } = useOpenOrders();
  const { open } = useOpenDetails();
  const orderName = useOrderName();
  const stationNames = useStations();
  const sound = useSound();
  const mine = can("orders");
  const ready = useMemo(() => (mine && data ? readyNews(data.orders) : null), [mine, data]);
  useNews(ready, dataUpdatedAt, (news) => {
    for (const { id, order, stations } of news) {
      const name = orderName(order);
      toast.success(
        stations
          ? fill("stationReady", { order: name, station: stationNames(stations) })
          : tn("kitchenReady", name),
        {
          id,
          duration: SHOWN_MS,
          action: { label: t("viewOrder"), onClick: () => open(order.id) },
        },
      );
    }
    if (sound === "on")
      void chimeOnce(
        news.map(({ id }) => id),
        { tune: "ready" },
      );
  });
  return null;
}
