import { useServerFn } from "@tanstack/react-start";
import { useCallback, useState } from "react";
import { toast } from "sonner";

import type { SendResult } from "@/lib/counter";
import { holdCounterOrder, sendToKitchen } from "@/lib/counter.functions";
import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { allDishes } from "@/lib/menu";
import { useDesk } from "@/lib/staff-desk";
import { useTill } from "@/lib/till";

import { useRequestId } from "./use-request-id";

/** What the page does next: nothing (it was said already), choose a table, or say where the order is. */
export type Sent =
  { next: "none" | "table" } | { next: "sent" | "before"; orderNo: string; billId: string };

/** Tells what the server would not do, in words, and brings what is on the page up to date. */
export function useRefusal() {
  const { t, tn, pick } = useI18n();
  const { recheck, refresh } = useDesk();
  const { setMember } = useTill();
  return useCallback(
    (refused: Exclude<SendResult, { result: "sent" | "other" }>, tableNo = ""): Sent => {
      switch (refused.result) {
        case "forbidden":
          toast.error(t("notAllowedNow"));
          recheck();
          break;
        case "member":
          setMember(null);
          toast.error(t("memberGoneNow"));
          break;
        case "coupon":
          toast.error(t("couponNotNow"));
          break;
        case "changed":
          toast.error(t("totalChanged"));
          break;
        case "unsold": {
          const names = refused.dishes.flatMap((id) => {
            const dish = allDishes.find((one) => one.id === id);
            return dish ? pick(dish.name) : [];
          });
          toast.error(tn("soldOutNow", names.join(", ")));
          break;
        }
        case "table_used":
        case "table_off":
          toast.error(tn(refused.result === "table_used" ? "tableTaken" : "tableNotNow", tableNo));
          void refresh();
          return { next: "table" };
        case "gone":
        case "paid":
          toast.error(t(refused.result === "gone" ? "billGoneNow" : "billPaidNow"));
          void refresh();
          return { next: "table" };
        case "busy":
        case "paying":
          toast.error(t("billBusyNow"));
          break;
        default:
          toast.error(t("counterNoAnswer"));
      }
      void refresh();
      return { next: "none" };
    },
    [t, tn, pick, recheck, refresh, setMember],
  );
}

/** Sends the open order to the kitchen, and puts it on hold. Whatever is tapped twice happens once. */
export function useOrderActions() {
  const { t, tn } = useI18n();
  const { refresh } = useDesk();
  const { branchId, order, totals, start, setMember } = useTill();
  const refuse = useRefusal();
  const send = useServerFn(sendToKitchen);
  const hold = useServerFn(holdCounterOrder);
  const requestId = useRequestId();
  const [busy, setBusy] = useState(false);

  const sendRound = async (): Promise<Sent> => {
    if (busy) return { next: "none" };
    setBusy(true);
    try {
      const data = { branchId, order, expected: totals.total * 100 };
      const answer = await inTime(send({ data }));
      if (!("orderNo" in answer)) {
        return refuse(answer, (order.bill ?? order.table)?.tableNo);
      }
      const { orderNo, billId } = answer;
      if (answer.result === "other") return { next: "before", orderNo, billId };
      start();
      return { next: "sent", orderNo, billId };
    } catch {
      toast.error(t("counterNoAnswer"));
      return { next: "none" };
    } finally {
      setBusy(false);
    }
  };

  /** Whether it is on hold now. */
  const holdOrder = async (name: string): Promise<boolean> => {
    if (busy) return false;
    setBusy(true);
    try {
      const held = { ...order, name };
      const answer = await inTime(
        hold({ data: { branchId, hold: { requestId: requestId(held), order: held } } }),
      );
      switch (answer.result) {
        case "held":
          toast.success(tn("heldAs", answer.number));
          start();
          return true;
        case "sent":
          toast.error(t("holdNotNow"));
          return false;
        case "member":
          setMember(null);
          toast.error(t("memberGoneNow"));
          return false;
        default:
          refuse({ result: answer.result });
          return false;
      }
    } catch {
      toast.error(t("counterNoAnswer"));
      return false;
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  return { busy, sendRound, holdOrder };
}
