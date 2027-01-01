import { useMemo } from "react";

import { useLineText } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import {
  elsewhere,
  type AtStation,
  type KitchenLine,
  type KitchenOrder,
  type LineText,
  type Station,
} from "@/lib/kitchen";
import { MYT } from "@/lib/pickup";
import { useStations } from "@/lib/staff-label";
import type { Timing } from "@/lib/staff-watch";

/** "12:42" everywhere, as on the clock of a kitchen. */
export const clock = (at: number): string =>
  new Date(at).toLocaleTimeString("en-GB", { timeZone: MYT, hour: "2-digit", minute: "2-digit" });

/** Of a cancelled item only the names of its options are kept. */
type Line = Pick<KitchenLine, "key" | "dishId" | "qty" | "name" | "options"> &
  Partial<Pick<KitchenLine, "choices">>;

/** How the display writes orders and times: short, because it is read from across the room. */
export function useKitchenWords() {
  const { t, tn, fill, lang } = useI18n();
  const lineText = useLineText();
  const stations = useStations();
  return useMemo(() => {
    const and = lang === "zh" ? "、" : ", ";
    const station = (which: Station) => stations([which]);
    return {
      /** A dish and its options: "50% sugar, single shot". */
      line: (line: Line): LineText => {
        const { name, parts } = lineText({ choices: {}, ...line });
        const [first = "", ...others] = parts;
        const small = others.map((part) => part.charAt(0).toLowerCase() + part.slice(1));
        return { name, options: [first, ...small].join(and) };
      },
      /** What kind of order it is; `booked` adds the time that a pickup is booked for. */
      kind: ({ mode, round, collectAt }: KitchenOrder, booked: boolean): string => {
        if (mode === "dinein")
          return round && round > 1 ? tn("kitchenRound", round) : t("kitchenDinein");
        if (mode === "pickup")
          return booked && collectAt ? tn("pickupBookedFor", clock(collectAt)) : t("modePickup");
        return t(mode);
      },
      /** For how long it has been there: "18 min". */
      minutes: (minutes: number): string =>
        minutes < 1 ? t("justIn") : tn("spanMinutes", minutes),
      late: (late: NonNullable<Timing["late"]>): string =>
        late < 1 ? t("lateNow") : tn("minutesLate", late),
      station,
      /** What the other stations make for the same order: "1 hot food, 2 bakery". */
      others: (order: KitchenOrder, at: AtStation): string =>
        elsewhere(order, at)
          .map(({ station: other, qty }) => fill("stationQty", { n: qty, station: station(other) }))
          .join(and),
      /** What a ticket's items are, in one line. */
      items: (lines: readonly Line[]): string =>
        lines.map((line) => `${line.qty} ${lineText({ choices: {}, ...line }).name}`).join(and),
    };
  }, [t, tn, fill, lang, lineText, stations]);
}
export type KitchenWords = ReturnType<typeof useKitchenWords>;
