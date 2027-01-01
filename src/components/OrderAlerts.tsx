import { useEffect, useRef } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import type { Status } from "@/lib/order-types";
import { useStore } from "@/lib/store";

/**
 * Tells the customer, wherever they are in the app, when one of their orders becomes ready for
 * pickup, arrives or is delivered. Only a change seen while the app is open is announced.
 */
export function OrderAlerts() {
  const { tn } = useI18n();
  const { orders, ordersReady } = useStore();
  const seen = useRef<Map<string, Status> | null>(null);

  useEffect(() => {
    if (!ordersReady) return;
    const before = seen.current;
    const now = new Map(orders.map((o) => [o.id, o.status]));
    seen.current = now;
    // The first look only notes where every order stands.
    if (!before) return;
    for (const order of orders) {
      const was = before.get(order.id);
      if (!was || was === order.status) continue;
      const label = `#${order.pickupNo ?? order.orderNo}`;
      const collected = order.mode === "pickup" || order.mode === "takeaway";
      if (collected && order.status === "ready") toast.success(tn("alertReady", label));
      else if (order.mode === "delivery" && order.status === "arrived") {
        toast.success(tn("alertArrived", label));
      } else if (order.mode === "delivery" && order.status === "done") {
        toast.success(tn("alertDelivered", label));
      }
    }
  }, [orders, ordersReady, tn]);

  return null;
}
