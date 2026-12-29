import { useCallback } from "react";

import { useNow } from "@/hooks/use-now";

import { deliveryQuote, type DeliveryQuote, type Point } from "./delivery";
import { together, type Load } from "./load";
import { useStore } from "./store";

/**
 * Says which branch would deliver to a map position, the fee and the arrival estimate; null while
 * the branches and rules are not there, see `useQuoteLoad`. Only a preview: the server decides
 * again when ordering.
 */
export function useQuoter(): (point: Point | null) => DeliveryQuote | null {
  const { branches, deliveryRules, loads } = useStore();
  const now = useNow();
  const known = loads.branches.state === "ready";
  return useCallback(
    (point) =>
      !point || !deliveryRules || !known || now === null
        ? null
        : deliveryQuote(point, branches, deliveryRules, now),
    [branches, known, deliveryRules, now],
  );
}

/** Whether what `useQuoter` needs is there, so "still checking" and "could not check" are told apart. */
export function useQuoteLoad(): Load {
  const { loads } = useStore();
  return together(loads.branches, loads.rules);
}
