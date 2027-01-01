import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { useI18n, type Key } from "@/lib/i18n";
import { cancelRoundItems } from "@/lib/kitchen.functions";
import { inTime } from "@/lib/load";
import type { PinTrouble } from "@/lib/refund";
import type { CancelItemsResult, OpenOrder } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useOrderName } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { CounterDialog, pick } from "./counter/dialog";
import { ItemChoice } from "./counter/ItemChoice";
import { ManagerPin } from "./counter/ManagerPin";
import { useRequestId } from "./counter/use-request-id";

/** What it says when nothing was cancelled, and whether there is still something to choose. */
const TROUBLE: Record<
  Exclude<CancelItemsResult["result"], "cancelled" | "wrong" | "paused">,
  { says: Key; stays: boolean }
> = {
  made: { says: "cancelMade", stays: true },
  changed: { says: "cancelChanged", stays: true },
  failed: { says: "counterNoAnswer", stays: true },
  paid: { says: "cancelPaid", stays: false },
  paying: { says: "cancelPaying", stays: false },
  gone: { says: "orderMoveFailed", stays: false },
  forbidden: { says: "notAllowed", stays: false },
};

/**
 * Takes items off a round that is not paid for yet, or all of it. The kitchen is making it already, so a manager
 * approves that with their PIN. What the kitchen has finished stays.
 */
export function CancelItemsDialog({
  order,
  branchId,
  onClose,
}: {
  order: OpenOrder;
  branchId: string;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { refresh, recheck } = useDesk();
  const orderName = useOrderName();
  const cancel = useServerFn(cancelRoundItems);
  const requestId = useRequestId();
  const [wantsAll, setWantsAll] = useState(true);
  const [wanted, setWanted] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);

  const { id, lines, made, round } = order;
  const there = ({ key, qty }: { key: string; qty: number }) => (made.includes(key) ? 0 : qty);
  const canAll = made.length === 0;
  const all = canAll && wantsAll;
  // What is still there of what was chosen: the kitchen may have finished some of it since.
  const chosen = Object.fromEntries(
    lines
      .map((line) => [line.key, Math.min(wanted[line.key] ?? 0, there(line))] as const)
      .filter(([, qty]) => qty > 0),
  );

  const send = async (pin: string): Promise<PinTrouble | null> => {
    const items = all ? null : chosen;
    setBusy(true);
    try {
      const answer = await inTime(
        cancel({ data: { branchId, orderId: id, items, requestId: requestId(items), pin } }),
      ).catch((reason: unknown): CancelItemsResult => {
        console.error("The items could not be cancelled", reason);
        return { result: "failed" };
      });
      const { result } = answer;
      if (result === "wrong" || result === "paused") return answer as PinTrouble;
      if (result === "cancelled") toast.success(tn("itemsCancelled", orderName(order)));
      else toast.error(t(navigator.onLine ? TROUBLE[result].says : "staffOffline"));
      if (result === "forbidden") recheck();
      await refresh();
      if (result === "cancelled" || !TROUBLE[result].stays) onClose();
      return null;
    } finally {
      setBusy(false);
    }
  };

  return (
    <CounterDialog
      title={t("cancelItems")}
      note={[orderName(order), round !== null && tn("round", round)].filter(Boolean).join(" · ")}
      onClose={onClose}
      className="max-w-[52rem]"
    >
      <div className="mt-4 grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,1fr)_21.5rem]">
        <div className="min-w-0">
          {canAll && (
            <div
              role="radiogroup"
              aria-label={t("cancelItems")}
              className="grid grid-cols-2 gap-2.5"
            >
              {([true, false] as const).map((whole) => (
                <button
                  key={String(whole)}
                  type="button"
                  role="radio"
                  aria-checked={all === whole}
                  onClick={() => setWantsAll(whole)}
                  className={cn(pick, "h-14 px-2 text-[1.05rem] leading-tight font-bold")}
                >
                  {t(whole ? "cancelRound" : "cancelSome")}
                </button>
              ))}
            </div>
          )}
          {!all && (
            <ItemChoice
              lines={lines}
              there={there}
              none={t("readyState")}
              chosen={chosen}
              onChange={setWanted}
            />
          )}
          <p className="mt-3 leading-snug text-muted-foreground">{t("cancelItemsHint")}</p>
        </div>
        <ManagerPin
          note={t("approvesCancel")}
          approve={t("cancelItems")}
          missing={all || Object.keys(chosen).length > 0 ? null : t("chooseItems")}
          busy={busy}
          onPin={send}
        />
      </div>
    </CounterDialog>
  );
}
