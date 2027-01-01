import { useNavigate } from "@tanstack/react-router";
import { useMemo } from "react";
import { toast } from "sonner";

import { chimeOnce } from "@/lib/chime";
import { handoverNews, type HandoverNews as News } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { useHandover } from "@/lib/use-handover";
import { useNews } from "@/lib/use-news";

import { numberOf, useWords } from "./handover/use-words";
import { useSound } from "./OrderSound";

/** Longer than others: whoever it is for may be busy with a customer. */
const SHOWN_MS = 12_000;

const NEWS: Record<News["kind"], Key> = {
  failed: "newsNotArrived",
  askManager: "newsDecide",
  isBack: "newsBack",
};

/**
 * Tells of deliveries that did not arrive, whichever staff page is open: the desk when that happens and when one is
 * back, and managers also when they have to decide about it.
 */
export function HandoverNews() {
  const { t } = useI18n();
  const { can } = useDesk();
  const { query, placed } = useHandover();
  const words = useWords();
  const navigate = useNavigate();
  const sound = useSound();
  const decides = can("refunds");
  const mine = useMemo(
    () =>
      placed ? handoverNews(placed).filter(({ kind }) => decides || kind !== "askManager") : null,
    [placed, decides],
  );
  useNews(mine, query.dataUpdatedAt, (news) => {
    for (const { id, order, kind } of news) {
      const number = numberOf(order);
      toast.warning(
        words.say(NEWS[kind], { n: number, order: number, name: words.nameOf(order) }),
        {
          id,
          duration: SHOWN_MS,
          action: {
            label: t("viewOrder"),
            onClick: () =>
              void (kind === "askManager"
                ? navigate({ to: "/staff/orders/$orderId/failed", params: { orderId: order.id } })
                : navigate({ to: "/staff/orders/handover", search: { at: order.id } })),
          },
        },
      );
    }
    if (sound === "on") void chimeOnce(news.map(({ id }) => id));
  });
  return null;
}
