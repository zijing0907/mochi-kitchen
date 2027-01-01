import { useServerFn } from "@tanstack/react-start";
import { useRef, useState } from "react";
import { toast } from "sonner";

import type {
  Before,
  Choice,
  CloseReason,
  Decided,
  Failure,
  HandoverOrder,
  Step,
} from "@/lib/handover";
import {
  approveOneDecision,
  askForNewRider,
  collectPickup,
  confirmOrderBack,
  decideUndelivered,
  giveToRider,
  noteCustomerAnswer,
  noteCustomerCall,
  undoHandover,
} from "@/lib/handover.functions";
import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import type { PinTrouble } from "@/lib/refund";
import type { StaffRole } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useShowStep } from "@/lib/use-handover";

import { useRequestId } from "../counter/use-request-id";
import { useWords } from "./use-words";

/** Something that has to be said or asked before anybody goes on. */
export type Notice =
  /** Somebody else handed it over. */
  | { what: "already"; order: HandoverOrder; before: Before }
  | { what: "decided"; order: HandoverOrder; decided: Decided }
  | { what: "mismatch" | "here" | "calledBack" | "pin"; order: HandoverOrder };
/** A manager's PIN was right: what they decide next counts as theirs, once. */
export type Approval = { id: string; name: string; role: StaffRole };
export type DecisionMade = { choice: Choice; reason: CloseReason | null; note: string };

export type HandoverActions = ReturnType<typeof useHandoverActions>;

/**
 * Everything that is done on the pages for pickups and deliveries. Each tap is sent with an id of its own, so that
 * one whose answer got lost can simply be sent again. Whatever the answer is, everything is loaded again after it.
 */
export function useHandoverActions() {
  const { t, tn } = useI18n();
  const words = useWords();
  const { refresh, recheck } = useDesk();
  const showStep = useShowStep();
  const requestId = useRequestId();
  /** How many taps were answered. The next one is another one, also when it is about the same. */
  const answered = useRef(0);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);

  const collect = useServerFn(collectPickup);
  const hand = useServerFn(giveToRider);
  const undo = useServerFn(undoHandover);
  const call = useServerFn(noteCustomerCall);
  const replace = useServerFn(askForNewRider);
  const note = useServerFn(noteCustomerAnswer);
  const approve = useServerFn(approveOneDecision);
  const decide = useServerFn(decideUndelivered);
  const back = useServerFn(confirmOrderBack);

  /** The answer to one tap, or null when there was none. */
  const send = async <Answer>(
    what: string,
    about: string,
    ask: (requestId: string) => Promise<Answer>,
  ): Promise<Answer | null> => {
    setBusy(true);
    try {
      const answer = await inTime(ask(requestId([what, about, answered.current])));
      answered.current += 1;
      return answer;
    } catch {
      toast.error(t("counterNoAnswer"));
      return null;
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  /** What is left to say when it did not work. */
  const explain = (result: string) => {
    if (result === "forbidden") {
      toast.error(t("notAllowedNow"));
      recheck();
    } else if (result === "failed" || result === "offline") toast.error(t("counterNoAnswer"));
    else toast.error(t("orderChanged"));
  };
  const showDecided = (order: HandoverOrder, decided: Decided) =>
    setNotice({ what: "decided", order, decided });

  return {
    busy,
    notice,
    show: setNotice,
    close: () => setNotice(null),

    /** Gives a pickup, or a delivery that was kept, to its customer. `scan` is the request that read its code. */
    async collect(order: HandoverOrder, scan: string | null) {
      const answer = await send("collect", order.id, (requestId) =>
        collect({ data: { orderId: order.id, requestId, scan } }),
      );
      if (!answer) return;
      if (answer.result === "done") showStep(order.id, answer.step);
      else if (answer.result === "already") setNotice({ what: "already", order, before: answer });
      else if (answer.result === "closed") toast.error(t("orderOverNow"));
      else explain(answer.result);
    },

    /** Gives a delivery to the rider that is on the page. `here`: somebody sees them, before their app said so. */
    async hand(order: HandoverOrder, here: boolean) {
      const assignmentId = order.rider?.id;
      if (!assignmentId) return;
      if (!here && order.rider?.arrivedAt === null) return setNotice({ what: "here", order });
      const answer = await send("hand", `${order.id} ${assignmentId}`, (requestId) =>
        hand({ data: { orderId: order.id, assignmentId, here, requestId } }),
      );
      if (!answer) return;
      // Somebody has to see the rider first, and says so here.
      if (answer.result === "not_here") return setNotice({ what: "here", order });
      setNotice(null);
      if (answer.result === "done") showStep(order.id, answer.step);
      else if (answer.result === "already") setNotice({ what: "already", order, before: answer });
      else if (answer.result === "closed") toast.error(t("orderOverNow"));
      else if (answer.result === "replaced") toast.error(t("riderChanged"));
      else explain(answer.result);
    },

    async undo(order: HandoverOrder, step: Step) {
      const answer = await send("undo", step.id, () => undo({ data: { stepId: step.id } }));
      if (!answer) return;
      if (answer === "undone") {
        showStep(order.id, null);
        toast.success(t("undoneNow"));
      } else if (answer === "too_late") toast.error(t("undoNotNow"));
      else explain(answer);
    },

    /** Somebody called the customer, so the others know. */
    async called(order: HandoverOrder) {
      const answer = await send("call", order.id, (requestId) =>
        call({ data: { orderId: order.id, requestId } }),
      );
      if (answer === "noted") toast.success(t("callNoted"));
      else if (answer) explain(answer);
    },

    async replaceRider(order: HandoverOrder, reason: "mismatch" | "late") {
      const { rider } = order;
      if (!rider) return;
      const answer = await send("replace", `${rider.id} ${reason}`, (requestId) =>
        replace({ data: { orderId: order.id, assignmentId: rider.id, reason, requestId } }),
      );
      if (!answer) return;
      setNotice(null);
      if (answer.result === "done")
        toast.success(words.say("newRiderAsked", { n: words.riderOf(rider) }));
      else if (answer.result === "already") setNotice({ what: "already", order, before: answer });
      else if (answer.result === "too_early") toast.error(t("tooEarlyForNew"));
      else if (answer.result === "replaced") toast.error(t("riderChanged"));
      else explain(answer.result);
    },

    /** What the customer of an undelivered order said on the phone. `meeting` is where they wait for the rider. */
    async customerSaid(
      order: HandoverOrder,
      failure: Failure,
      what: "answered" | "no_answer" | "called_back",
      meeting = "",
    ) {
      const answer = await send("customer", `${failure.id} ${what} ${meeting}`, (requestId) =>
        note({ data: { failureId: failure.id, what, note: meeting, requestId } }),
      );
      if (!answer) return;
      setNotice(null);
      if (answer.result === "done") {
        if ("step" in answer && answer.step) showStep(order.id, answer.step);
      } else if (answer.result === "decided") showDecided(order, answer);
      else explain(answer.result);
    },

    /** Staff have an undelivered order in their hands again. */
    async confirmBack(order: HandoverOrder, failure: Failure) {
      const answer = await send("back", failure.id, (requestId) =>
        back({ data: { failureId: failure.id, requestId } }),
      );
      if (answer && answer !== "done") explain(answer);
    },

    /** A manager's PIN at the cashier's: what was wrong with it, or what it allows. null: somebody was told already. */
    async approve(
      order: HandoverOrder,
      failure: Failure,
      pin: string,
    ): Promise<PinTrouble | Approval | null> {
      const answer = await send("approve", failure.id, () =>
        approve({ data: { failureId: failure.id, pin } }),
      );
      if (!answer) return null;
      switch (answer.result) {
        case "approved":
          return { id: answer.approval, name: answer.name, role: answer.role };
        case "wrong":
        case "paused":
        case "none":
          return answer;
        case "decided":
          showDecided(order, answer);
          return null;
        default:
          setNotice(null);
          explain(answer.result);
          return null;
      }
    },

    /**
     * What a manager decides, with their PIN for a refund. Says what was wrong with that, "done", or "expired" once a
     * PIN from before does not count any more. null: somebody was told already.
     */
    async decide(
      order: HandoverOrder,
      failure: Failure,
      { choice, reason, note, by, pin }: DecisionMade & { by?: Approval | null; pin?: string },
    ): Promise<PinTrouble | "done" | "expired" | null> {
      const approval = by?.id ?? null;
      const answer = await send(
        "decide",
        [failure.id, choice, reason, note, approval, failure.refundSen].join(" "),
        (requestId) =>
          decide({
            data: {
              failureId: failure.id,
              choice,
              reason,
              note,
              expected: failure.refundSen,
              approval,
              pin: pin ?? null,
              requestId,
            },
          }),
      );
      if (!answer) return null;
      switch (answer.result) {
        case "done":
          setNotice(null);
          if (answer.step) showStep(order.id, answer.step);
          return "done";
        case "wrong":
        case "paused":
        case "none":
          return answer;
        case "decided":
          showDecided(order, answer);
          return null;
        case "changed":
          toast.error(
            answer.amount === undefined
              ? t("choiceNotNow")
              : tn("refundAmountNow", words.sen(answer.amount)),
          );
          return null;
        case "refunding":
          toast.error(t("refundOpenNow"));
          return null;
        case "expired":
          toast.error(t("pinAgain"));
          return "expired";
        default:
          setNotice(null);
          explain(answer.result);
          return null;
      }
    },
  };
}
