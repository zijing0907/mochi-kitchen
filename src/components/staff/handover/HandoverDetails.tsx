import { isOut, isOver } from "@/lib/handover";

import { DeliveryDetails, OutDetails } from "./DeliveryDetails";
import { FailedDetails } from "./FailedDetails";
import type { Shown } from "./Frame";
import { PickupDetails } from "./PickupDetails";
import { ResultDetails } from "./Results";

/** Everything about one pickup or delivery, whatever state it is in. */
export function HandoverDetails(shown: Shown) {
  const { order } = shown;
  const { step, failure } = order;
  if (isOver(order)) return <ResultDetails {...shown} />;
  if (failure && !failure.ended && step?.kind !== "retry")
    return <FailedDetails {...shown} failure={failure} />;
  if (order.mode === "pickup") return <PickupDetails {...shown} />;
  return isOut(order) ? <OutDetails {...shown} /> : <DeliveryDetails {...shown} />;
}
