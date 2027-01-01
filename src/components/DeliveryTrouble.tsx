import { useI18n } from "@/lib/i18n";
import { inProgress, type Order, type Trouble } from "@/lib/order-types";
import { mytTime, rmSen } from "@/lib/pickup";
import { useStore } from "@/lib/store";

/** Whether its customer still has to know: until it was delivered after all, or for good once it was not. */
const matters = ({ state, over }: Trouble, { status }: Order): boolean =>
  !over || (state === "retry" || state === "remake" ? inProgress(status) : status !== "done");

/** How it goes on with a delivery that did not reach its customer, for them. Nothing while all is well. */
export function DeliveryTrouble({ order, className }: { order: Order; className?: string }) {
  const { t, tn, fill, pick } = useI18n();
  const { branches } = useStore();
  const trouble = order.delivery?.trouble ?? null;
  const failed = order.status === "delivery_failed";
  if (trouble ? !matters(trouble, order) : !failed) return null;

  const name = order.branchWas?.name ?? branches.find(({ id }) => id === order.branchId)?.name;
  const branch = name ? pick(name) : t("pickupStore");
  const at = (time: number | null) => (time === null ? "" : mytTime(time));
  const says = (): string => {
    switch (trouble?.state) {
      case "unreached":
        return t("troubleUnreached");
      case "deciding":
        return t("troubleDeciding");
      case "coming_back":
        return fill("troubleComingBack", { branch, time: at(trouble.backAt) });
      case "hold":
        return fill("troubleKept", { branch, time: at(trouble.until) });
      case "hold_over":
        return fill("troubleKeptOver", { branch, time: at(trouble.until) });
      case "retry":
        return t("troubleRetry");
      case "remake":
        return t("troubleRemade");
      case "refund":
        return tn("troubleRefunded", rmSen(order.refundedSen));
      case "closed":
        return tn("troubleClosed", trouble.reason ? pick(trouble.reason) : "");
      case undefined:
        return t("deliveryFailedNote");
    }
  };
  return (
    <div role={failed ? "alert" : "status"} data-testid="delivery-trouble" className={className}>
      <p>{says()}</p>
      {trouble?.state === "refund" && order.deliveryFee > 0 && (
        <p className="mt-1 text-xs text-muted-foreground">{t("feeNotRefunded")}</p>
      )}
    </div>
  );
}
