import { useMemo } from "react";

import type { Choice, Failure, HandoverEvent, HandoverOrder, Rider, Sign } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { calledNo } from "@/lib/order-types";
import { rmSen } from "@/lib/pickup";
import { plural } from "@/lib/plural";
import type { StaffRole } from "@/lib/staff";
import { useBranchLabel, useClock, useMoment, useRoleLabel, useSpan } from "@/lib/staff-label";

/** A name that stands in for one nobody knows can begin a sentence. */
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The number somebody says for it: "P052", "#0043". */
export const numberOf = (order: Pick<HandoverOrder, "mode" | "orderNo" | "pickupNo">): string =>
  calledNo({ ...order, tableNo: null });

export type Words = ReturnType<typeof useWords>;

/** How a pickup or a delivery, and what happened to it, reads. Nobody's sex is known, so no text says "he" or "she". */
export function useWords() {
  const { t, tn, fill, lang } = useI18n();
  const branchLabel = useBranchLabel();
  const roleLabel = useRoleLabel();
  const clock = useClock();
  const moment = useMoment();
  const span = useSpan();
  return useMemo(() => {
    const say = (key: Key, values: Record<string, string | number> = {}) =>
      capital(fill(key, values));
    /** With words that go with a count. */
    const count = (key: Key, n: number, values: Record<string, string | number> = {}) =>
      capital(plural(fill(key, { n, ...values }), n));
    const nameOf = ({ name }: Pick<HandoverOrder, "name">) => name ?? t("theCustomer");
    const riderOf = (rider: Pick<Rider, "name"> | string | null | undefined) =>
      (typeof rider === "string" ? rider : rider?.name) ?? t("theRider");
    const staff = (name: string | null | undefined) => name ?? t("somebody");
    /** How often somebody called. */
    const times = (n: number) => (n === 1 ? t("once") : n === 2 ? t("twice") : tn("manyTimes", n));
    const sign = (one: Sign, now: number): string => {
      switch (one.kind) {
        case "waiting":
          return tn("paceWaiting", span(one.minutes));
        case "for":
          return tn("bookedFor", moment(one.at, now));
        case "ordered":
          return tn("orderedAtTime", clock(one.at));
        case "about":
          return tn("aboutTime", clock(one.at));
        case "back":
          return tn("backAbout", clock(one.at));
        case "until":
          return tn("untilTime", clock(one.at));
        default:
          return t(SIGNS[one.kind]);
      }
    };
    /** What a manager can choose, as its title. */
    const choice = (one: Choice, order: HandoverOrder, failure: Failure): string => {
      const reached = failure.customer === "called_back" || failure.customer === "answered";
      const branch = branchLabel(order.branchId);
      switch (one) {
        case "retry":
          return say("choiceRetry", { n: riderOf(failure.riderName) });
        case "hold":
          return reached
            ? say("choiceCollect", { name: nameOf(order), branch })
            : say("choiceKeep", { n: branch });
        case "remake":
          return t("choiceRemake");
        case "refund":
          return tn("choiceRefund", rmSen(failure.refundSen));
        case "closed":
          return t("choiceClose");
      }
    };
    /** That somebody chose something. `collects`: the customer said they come for it. */
    const chose = (one: Choice, who: string, amount: number, collects = false) =>
      one === "refund"
        ? say("evRefund", { who, amount: rmSen(amount) })
        : say(one === "hold" && collects ? "evCollectHere" : DECIDED[one], { n: who });
    /** One line of what happened. `told` says for a failed delivery how it was, not only that it was. */
    const event = (one: HandoverEvent, order: HandoverOrder, told: "calls" | "short" | "whole") => {
      const name = nameOf(order);
      const by = staff(one.by);
      const rider = riderOf(one.rider);
      switch (one.kind) {
        case "called":
          return say("evCalled", { by, name });
        case "collected":
          return say("evCollected", { n: by });
        case "rider_found":
          return say("evRiderFound", { n: rider });
        case "rider_here":
          return say("evRiderHere", { rider, branch: branchLabel(order.branchId) });
        case "rider_replaced":
          return say("evRiderReplaced", { by });
        case "handed":
          return one.by ? say("evHanded", { n: one.by }) : t("evHandedOver");
        case "arrived":
          return say("evArrived", { n: rider });
        case "delivered":
          return t("evDelivered");
        case "failed":
          return told === "calls"
            ? say("evCalledRider", { name, times: times(one.calls ?? 1) })
            : told === "whole"
              ? say("evNotReached", { rider, name })
              : t("delivery_failed");
        case "answered":
          return say("evAnswered", { by, name });
        case "no_answer":
          return say("evNoAnswer", { n: by });
        case "called_back":
          return say("evCalledBack", { n: name });
        case "returned":
          return say("evReturned", { n: branchLabel(order.branchId) });
        case "decided":
          return chose(
            one.choice ?? "retry",
            staff(one.name ?? one.by),
            one.amount ?? 0,
            order.failure?.customer === "called_back",
          );
      }
    };
    const comma = lang === "zh" ? "，" : ", ";
    return {
      comma,
      /** Between two sentences. */
      gap: lang === "zh" ? "" : " ",
      say,
      count,
      times,
      sign,
      choice,
      chose,
      event,
      staff,
      nameOf,
      riderOf,
      clock,
      span,
      /** "1 hour" */
      hours: (minutes: number) =>
        minutes % 60 === 0 ? tn("wholeHours", minutes / 60) : span(minutes),
      branchOf: (order: Pick<HandoverOrder, "branchId">) => branchLabel(order.branchId),
      /** "Farah, Jalan Ampang" */
      whoFor: (order: HandoverOrder) =>
        [capital(nameOf(order)), order.mode === "delivery" && order.street]
          .filter(Boolean)
          .join(comma),
      /** "Aisha, branch manager" */
      whoAndRole: (name: string, role: StaffRole | null) =>
        role ? fill("whoAndRole", { name, role: small(roleLabel(role)) }) : name,
      /** The same before what they did: "Aisha, branch manager," */
      whoAndRoleDid: (name: string, role: StaffRole | null) =>
        role ? fill("whoAndRoleDid", { name, role: small(roleLabel(role)) }) : name,
      paid: ({ total }: Pick<HandoverOrder, "total">) => rmSen(total * 100),
      fee: ({ fee }: Pick<HandoverOrder, "fee">) => rmSen(fee * 100),
      sen: rmSen,
    };
  }, [t, tn, fill, lang, branchLabel, roleLabel, clock, moment, span]);
}

/** In the middle of a sentence. */
const small = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

const SIGNS: Record<"notStarted" | "atDoor" | "failed" | "askManager" | "isBack", Key> = {
  notStarted: "notStarted",
  atDoor: "riderAtDoor",
  failed: "delivery_failed",
  askManager: "signAskManager",
  isBack: "backHere",
};
const DECIDED: Record<Exclude<Choice, "refund">, Key> = {
  retry: "evRetry",
  hold: "evHold",
  remake: "evRemake",
  closed: "evClosed",
};
