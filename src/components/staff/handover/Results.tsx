import { CircleCheck, CircleSlash2, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import type { Failure, HandoverOrder } from "@/lib/handover";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { Rows, type Row } from "../counter/Rows";
import { backLink, sidePanel } from "../DetailsCard";
import { UndoButton, type Shown } from "./Frame";
import { numberOf, useWords, type Words } from "./use-words";

/** What became of an order, in the middle of its card. */
export function Result({
  icon: Icon = CircleCheck,
  title,
  note,
  children,
}: {
  icon?: LucideIcon;
  title: string;
  note: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      data-testid="handover-result"
      className="flex flex-1 flex-col items-center justify-center px-4 pt-8 pb-16 text-center"
    >
      <Icon
        aria-hidden="true"
        strokeWidth={1.75}
        className={cn("size-15", Icon === CircleCheck ? "text-good" : "text-muted-foreground")}
      />
      <h2 className="mt-3 text-[1.8rem] leading-tight font-extrabold tracking-tight text-balance">
        {title}
      </h2>
      <p className="mt-1.5 max-w-[30rem] text-[1.1rem] leading-snug text-balance text-muted-foreground">
        {note}
      </p>
      {children}
    </div>
  );
}

const factRows = "mt-5 w-full max-w-[25.5rem] border-b text-left text-[1.08rem]";

/** What was paid, what was given back, and who said so. */
export function useRefundRows(): (
  order: HandoverOrder,
  refund: NonNullable<Failure["refund"]>,
) => Row[] {
  const { t } = useI18n();
  const words = useWords();
  return (order, { by, at }) => [
    { label: t("paidOnline"), value: words.paid(order) },
    ...(order.fee > 0 ? [{ label: t("feeKeptRow"), value: words.fee(order) }] : []),
    {
      label: t("approvedBy"),
      value: words.say("nameAndTime", { name: by, time: words.clock(at) }),
    },
  ];
}

/** An undelivered order whose money went back, or not: what was decided, by whom. */
export function DecidedResult({ order, failure }: { order: HandoverOrder; failure: Failure }) {
  const { t } = useI18n();
  const words = useWords();
  const refundRows = useRefundRows();
  const { refund, reason, reasonNote, decidedBy, decidedAt } = failure;
  if (refund) {
    return (
      <Result
        title={words.say("refundedNow", { n: words.sen(refund.amount) })}
        note={words.say("backTheWayPaid", { n: words.nameOf(order) })}
      >
        <Rows lined className={factRows} rows={refundRows(order, refund)} />
      </Result>
    );
  }
  return (
    <Result title={words.say("closedNow", { n: numberOf(order) })} note={t("nothingRefunded")}>
      <Rows
        lined
        className={factRows}
        rows={[
          { label: t("paidOnline"), value: words.paid(order) },
          ...(reason
            ? [
                {
                  label: t("refundReason"),
                  value: reason === "other" && reasonNote ? reasonNote : t(`close_${reason}`),
                },
              ]
            : []),
          {
            label: t("approvedBy"),
            value: words.say("nameAndTime", {
              name: words.staff(decidedBy),
              time: words.clock(decidedAt ?? failure.at),
            }),
          },
        ]}
      />
    </Result>
  );
}

/** What became of an order that is over, other than by a manager's decision. */
export function resultOf(
  order: HandoverOrder,
  words: Words,
  t: (key: Key) => string,
): { title: string; note: string; icon?: LucideIcon } {
  const number = numberOf(order);
  if (order.status !== "done") {
    return {
      icon: CircleSlash2,
      title: words.say("wasCancelled", { n: number }),
      note: t("wasCancelledNote"),
    };
  }
  if (order.mode === "delivery" && order.failure?.decision !== "hold") {
    return {
      title: words.say("deliveredNow", { n: number }),
      note: words.say("atTime", { n: words.clock(order.changedAt) }),
    };
  }
  const collected = order.events.filter(({ kind }) => kind === "collected").at(-1);
  return {
    title: words.say("collectedNow", { n: number }),
    note: words.say("collectedBy", {
      by: words.staff(collected?.by),
      time: words.clock(collected?.at ?? order.changedAt),
    }),
  };
}

/** An order that left the list: what happened to it, and for a few seconds the way back. */
export function ResultDetails({ order, now, actions, onBack, className }: Shown) {
  const { step, failure } = order;
  const { t } = useI18n();
  const words = useWords();
  const number = numberOf(order);
  return (
    <section
      aria-label={number}
      data-testid="staff-details"
      className={cn(sidePanel, "max-md:px-4", className)}
    >
      <button type="button" onClick={onBack} className={cn(backLink, "self-start")}>
        {t("backToList")}
      </button>
      {step?.kind === "handed" ? (
        <Result
          title={words.say("outNow", { n: number })}
          note={
            step.mine
              ? words.say("riderHasIt", { n: words.riderOf(step.rider ?? order.rider) })
              : words.say("handedBy", {
                  by: words.staff(step.by),
                  rider: words.riderOf(step.rider ?? order.rider),
                  time: words.clock(step.at),
                })
          }
        >
          <UndoButton icon {...{ order, step, now, actions }} className="mt-5 w-58" />
        </Result>
      ) : step?.kind === "collected" ? (
        <Result
          title={words.say("collectedNow", { n: number })}
          note={
            step.mine
              ? t("nextFromList")
              : words.say("collectedBy", { by: words.staff(step.by), time: words.clock(step.at) })
          }
        >
          <UndoButton icon {...{ order, step, now, actions }} className="mt-5 w-58" />
        </Result>
      ) : failure?.decision === "refund" || failure?.decision === "closed" ? (
        <DecidedResult order={order} failure={failure} />
      ) : (
        <Result {...resultOf(order, words, t)} />
      )}
    </section>
  );
}
