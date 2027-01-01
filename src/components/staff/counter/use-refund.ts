import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import {
  isUnderWay,
  type AskResult,
  type PinTrouble,
  type Refund,
  type RefundAction,
  type RefundItems,
  type RefundOrder,
  type RefundReason,
} from "@/lib/refund";
import {
  approveOneRefund,
  askForRefund,
  doWithRefund,
  getRefundOrder,
} from "@/lib/refund.functions";
import { useBranchData, useDesk } from "@/lib/staff-desk";

import { useRequestId } from "./use-request-id";

/** How often the server is asked how a refund is doing, besides whenever it rings. */
const SENDING_MS = 2_500;
export const CHECKING_MS = 10_000;

/** What a refund is asked for with. */
export type Wish = {
  items: RefundItems | null;
  reason: RefundReason;
  otherOrderNo: string;
  note: string;
  expected: number;
};

/**
 * An order and the refund that this page is about: the one that is under way, whoever asked for it, or the one that
 * was just finished here. Everything about it comes from the server, whichever answer is the newest.
 */
export function useRefund(orderId: string) {
  const { t } = useI18n();
  const { can, recheck, refresh } = useDesk();
  const load = useServerFn(getRefundOrder);
  const askNow = useServerFn(askForRefund);
  const approveNow = useServerFn(approveOneRefund);
  const doNow = useServerFn(doWithRefund);
  const query = useBranchData(
    `refund ${orderId}`,
    can("payments"),
    () => load({ data: { orderId } }),
    { everyMs: (order) => waitMs(order?.refunds.find(({ state }) => state === "sending")) },
  );
  const order: RefundOrder | null = query.data ?? null;
  const [id, setId] = useState<string | null>(null);
  const [said, setSaid] = useState<Refund | null>(null);
  const [busy, setBusy] = useState(false);
  const requestId = useRequestId();

  const [refund = null] = [said, ...(order?.refunds ?? [])]
    .filter((one) => !!one && one.id === id)
    .sort((a, b) => b!.now - a!.now);
  const current = refund?.state === "cancelled" ? null : refund;
  const open = order?.refunds.find(({ state }) => isUnderWay(state));
  if (!current && open && open.id !== id) setId(open.id);

  /** Tells what went wrong, and brings the page up to date. */
  const trouble = (words: Parameters<typeof t>[0], again = false) => {
    toast.error(t(words));
    if (again) recheck();
  };
  const show = (next: Refund) => {
    setSaid(next);
    setId(next.id);
  };
  async function send<T>(what: () => Promise<T>): Promise<T | null> {
    setBusy(true);
    try {
      return await inTime(what());
    } catch {
      trouble("counterNoAnswer");
      return null;
    } finally {
      setBusy(false);
      void refresh();
    }
  }

  return {
    order,
    refund: current,
    load: useLoad(query),
    gone: query.data === null,
    /** When it was looked at last; null while that is happening. */
    lookedAt: query.isFetching ? null : query.dataUpdatedAt,
    look: () => void query.refetch(),
    busy,
    async ask(wish: Wish): Promise<AskResult["result"] | null> {
      if (!order) return null;
      // Another one after it was cancelled is another request, even when nothing about it is different.
      const answer = await send(() =>
        askNow({
          data: {
            ...wish,
            branchId: order.branchId,
            orderId,
            requestId: requestId([wish, id]),
          },
        }),
      );
      if (!answer) return null;
      if (answer.result === "asked" || answer.result === "open") show(answer.refund);
      if (answer.result === "open") trouble("refundOpenNow");
      else if (answer.result === "forbidden") trouble("notAllowedNow", true);
      else if (answer.result === "gone") trouble("noRefundOrder");
      else if (answer.result === "failed") trouble("counterNoAnswer");
      else if (["changed", "refunded", "nothing"].includes(answer.result)) trouble("refundChanged");
      return answer.result;
    },
    /** Null when it was approved, or when there is nothing to say about the PIN. */
    async approve({ id, amount }: Refund, pin: string): Promise<PinTrouble | null> {
      const answer = await send(() => approveNow({ data: { id, amount, pin } }));
      switch (answer?.result) {
        case "wrong":
        case "paused":
        case "own":
          return answer;
        case "approved":
        case "changed":
          show(answer.refund);
          if (answer.result === "changed") trouble("refundChanged");
          break;
        case "forbidden":
          trouble("notAllowedNow", true);
          break;
        case "failed":
          trouble("counterNoAnswer");
      }
      return null;
    },
    async act(action: RefundAction): Promise<void> {
      if (!id) return;
      const answer = await send(async () => ({
        refund: await doNow({ data: { id, action } }),
      }));
      if (!answer) return;
      if (!answer.refund) return trouble("notAllowedNow", true);
      setSaid(answer.refund);
      if (answer.refund.state === "cancelled") toast(t("refundCancelledNow"));
    },
  };
}
export type RefundDesk = ReturnType<typeof useRefund>;

function waitMs(sending: Refund | undefined): number | false {
  if (!sending) return false;
  return sending.silentUntil === null ? SENDING_MS : CHECKING_MS;
}
