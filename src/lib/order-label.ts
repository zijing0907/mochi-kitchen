import { useCallback } from "react";

import { useI18n } from "./i18n";
import type { Mode } from "./menu";
import type { Order } from "./order-types";
import { mytDay, mytTime } from "./pickup";
import { useStore } from "./store";

/**
 * How an order is named everywhere: its type, and the table or pick-up branch when it has one,
 * e.g. "Dine in · Table A03" or "Pick up · Mochi's Bangsar".
 */
export function useOrderPlace(): (
  mode: Mode,
  tableNo: string | null,
  branchId?: string | null,
) => string {
  const { t, tn, pick } = useI18n();
  const { branches } = useStore();
  return useCallback(
    (mode, tableNo, branchId) => {
      if (tableNo) return `${t(mode)} · ${tn("table", tableNo)}`;
      const branch = branchId ? branches.find((b) => b.id === branchId) : undefined;
      return branch ? `${t(mode)} · ${pick(branch.name)}` : t(mode);
    },
    [t, tn, pick, branches],
  );
}

/**
 * An order's status in words. "Ready" and "done" read differently by type: a pick-up order is
 * ready for pickup, a delivery order is ready for dispatch and, once done, delivered; a dine-in
 * round is ready to serve, then served (which says nothing about the bill being paid).
 */
export function useStatusLabel(): (order: Pick<Order, "mode" | "status">) => string {
  const { t } = useI18n();
  return useCallback(
    (order) => {
      if (order.status === "ready" && order.mode === "pickup") return t("readyForPickup");
      if (order.status === "ready" && order.mode === "delivery") return t("readyForDispatch");
      if (order.status === "done" && order.mode === "delivery") return t("delivered");
      if (order.status === "ready" && order.mode === "dinein") return t("readyToServe");
      if (order.status === "done" && order.mode === "dinein") return t("served");
      return t(order.status);
    },
    [t],
  );
}

/** When a delivery arrives: the window fixed at payment ("10:25 – 10:35"), or the estimate before it ("25–35 min"). */
export function useArrivalLabel(): (delivery: NonNullable<Order["delivery"]>) => string {
  const { tn } = useI18n();
  return useCallback(
    (delivery) =>
      delivery.etaFrom !== null && delivery.etaTo !== null
        ? `${mytTime(delivery.etaFrom)} – ${mytTime(delivery.etaTo)}`
        : tn("etaWindow", `${delivery.etaMinutes.min}–${delivery.etaMinutes.max}`),
    [tn],
  );
}

/** A collection time in Malaysia time, e.g. "Today 10:15" or "Tomorrow 09:30". */
export function useCollectLabel(): (at: number, now: number) => string {
  const { t } = useI18n();
  return useCallback(
    (at, now) => {
      const day = mytDay(at, now);
      const label = day === "today" || day === "tomorrow" ? t(day) : day;
      return `${label} ${mytTime(at)}`;
    },
    [t],
  );
}
