import { Clock3, CookingPot } from "lucide-react";

import { progressOf, type HandoverOrder } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { timingOf, type Limits } from "@/lib/staff-watch";

import { Banner } from "./parts";
import { useWords } from "./use-words";

/** How far the kitchen is with an order, next to its number. */
export function useKitchenState(): (
  order: HandoverOrder,
  now: number,
) => { state: string; note: string } {
  const { t } = useI18n();
  const words = useWords();
  return (order, now) => {
    const { collectAt, startedAt, prepStartAt, paidAt } = order;
    const when = words.sign(
      collectAt !== null ? { kind: "for", at: collectAt } : { kind: "ordered", at: paidAt },
      now,
    );
    if (startedAt !== null) return { state: t("stillMaking"), note: when };
    return prepStartAt > now
      ? { state: when, note: t("scheduled") }
      : { state: t("notStarted"), note: when };
  };
}

/** What the kitchen is doing about it, for whoever has to tell a customer or a rider. */
export function KitchenBanner({
  order,
  limits,
  now,
}: {
  order: HandoverOrder;
  limits: Limits;
  now: number;
}) {
  const { t } = useI18n();
  const words = useWords();
  const { startedAt, prepStartAt } = order;
  if (startedAt === null) {
    return prepStartAt > now ? (
      <Banner tone="calm" icon={Clock3}>
        {words.say("kitchenBeginsAt", { n: words.clock(prepStartAt) })}
      </Banner>
    ) : (
      <Banner tone="calm" icon={CookingPot}>
        {t("kitchenNotBegun")}
      </Banner>
    );
  }
  const { minutes } = timingOf(startedAt, limits, now);
  const { made, all } = progressOf(order);
  return (
    <Banner tone="calm" icon={CookingPot}>
      {minutes < 1 ? t("kitchenJustBegan") : words.count("kitchenBusySince", minutes)}
      {all > 1 && ` ${words.count("itemsMade", made, { all })}`}
    </Banner>
  );
}
