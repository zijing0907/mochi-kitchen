import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import type { Before } from "@/lib/handover";
import { findOnePickup } from "@/lib/handover.functions";
import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { readPickupCode } from "@/lib/pickup";
import { useDesk } from "@/lib/staff-desk";

import type { Found } from "./FindPanels";

/** What somebody finds an order with. */
export type Way = "scan" | "number";
/** An order that was found, but not to be handed over here. */
export type Told = { number: string } & (
  | { what: "collected"; before: Before }
  | { what: "elsewhere"; branchId: string }
  | { what: "cancelled" }
);

/** A customer is waiting, so it gives up sooner than other pages. */
const ANSWER_MS = 8_000;
/** When a code that got no answer is asked about again, if the camera still sees it. */
const ASK_AGAIN_MS = 3_000;

/**
 * Finds the pickup that somebody came for, by its QR code or its number. Only the server knows whether it is one of
 * this branch, of today, and still here. Nothing is handed over by that.
 */
export function useFinder({
  branchId,
  ready,
  onFound,
}: {
  branchId: string;
  /** There is a connection. */
  ready: boolean;
  /** `scan` proves later that the code was read; null for a number that was typed. */
  onFound: (orderId: string, scan: string | null) => void;
}) {
  const { t } = useI18n();
  const { recheck, refresh } = useDesk();
  const find = useServerFn(findOnePickup);
  const [way, setWay] = useState<Way | null>(null);
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState<Told | null>(null);
  /** What was wrong with the last code. */
  const [trouble, setTrouble] = useState<string | null>(null);
  const asking = useRef(false);
  /** The code that was read last: the camera sees the same one many times a second. */
  const last = useRef<string | null>(null);

  const ask = async (what: { number: string } | { orderId: string }): Promise<Found> => {
    const requestId = crypto.randomUUID();
    asking.current = true;
    setBusy(true);
    try {
      const answer = await inTime(
        find({ data: { branchId, requestId, number: null, orderId: null, ...what } }),
        ANSWER_MS,
      );
      // The list may not know yet what became of it, or that it is there at all.
      void refresh();
      switch (answer.result) {
        case "found":
          setWay(null);
          onFound(answer.orderId, "orderId" in what ? requestId : null);
          return null;
        case "collected":
          setTold({ what: "collected", number: answer.number, before: answer });
          return null;
        case "elsewhere":
          setTold({ what: "elsewhere", number: answer.number, branchId: answer.branchId });
          return null;
        case "cancelled":
          setTold({ what: "cancelled", number: answer.number });
          return null;
        case "none":
          return "none";
        case "forbidden":
          toast.error(t("notAllowedNow"));
          recheck();
          return "unknown";
        default:
          return "unknown";
      }
    } catch {
      return "unknown";
    } finally {
      asking.current = false;
      setBusy(false);
    }
  };

  const read = (code: string) => {
    if (asking.current || told || !ready || code === last.current) return;
    last.current = code;
    const orderId = readPickupCode(code);
    if (orderId === null) return setTrouble(t("notPickupCode"));
    setTrouble(null);
    void ask({ orderId }).then((found) => {
      if (found === "none") setTrouble(t("noSuchPickup"));
      if (found !== "unknown") return;
      setTrouble(t("counterNoAnswer"));
      window.setTimeout(() => {
        if (last.current === code) last.current = null;
      }, ASK_AGAIN_MS);
    });
  };
  // The camera keeps the same listener for as long as it is on.
  const reads = useRef(read);
  useEffect(() => {
    reads.current = read;
  });
  const onCode = useCallback((code: string) => reads.current(code), []);

  const again = useCallback(() => {
    last.current = null;
    setTold(null);
    setTrouble(null);
  }, []);
  /** Opens one of the two, or null for none. */
  const open = useCallback(
    (next: Way | null) => {
      again();
      setWay(next);
    },
    [again],
  );
  return {
    way,
    busy,
    told,
    trouble,
    open,
    again,
    onCode,
    onNumber: (digits: string) => ask({ number: digits }),
  };
}
