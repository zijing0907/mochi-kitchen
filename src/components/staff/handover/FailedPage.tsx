import { Bike, PhoneMissed, WifiOff } from "lucide-react";
import { useState, type ReactNode } from "react";

import { LoadNote } from "@/components/LoadNote";
import { isOver, type Failure, type HandoverBoard, type HandoverOrder } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useHandoverOrder, useLostSince } from "@/lib/use-handover";
import { cn } from "@/lib/utils";

import { CounterPage } from "../counter/CounterPage";
import { goButton } from "../counter/dialog";
import { card } from "../styles";
import { Choices, useChoice } from "./Choices";
import { HandoverDialogs, RefundDialog } from "./dialogs";
import { CalledBack, CallBox } from "./FailedDetails";
import { FootButton, UndoButton } from "./Frame";
import { Banner, Head, Items, Paid, Phone, Timeline, type Tone } from "./parts";
import { DecidedResult, Result, resultOf } from "./Results";
import { useHandoverActions, type HandoverActions } from "./use-actions";
import { numberOf, useWords } from "./use-words";

const COLUMNS = "md:grid-cols-[minmax(0,50.8fr)_minmax(0,53.7fr)]";

/** Where a manager decides about a delivery that did not arrive: what happened on the left, what comes next on the right. */
export function FailedPage({ orderId, onBack }: { orderId: string; onBack: () => void }) {
  const { t } = useI18n();
  const { query, board, now } = useHandoverOrder(orderId);
  const load = useLoad(query);
  const lostSince = useLostSince(query);
  const actions = useHandoverActions();
  const order = board?.orders[0];
  return (
    <>
      <CounterPage
        title={t("failedDelivery")}
        columns={order ? COLUMNS : ""}
        onBack={onBack}
        open={false}
        list={
          order && board && now !== null ? (
            <div className="@container md:px-2 md:pt-1 panels:min-h-0 panels:flex-1 panels:overflow-y-auto">
              <WhatHappened order={order} lostSince={lostSince} />
            </div>
          ) : query.data === null ? (
            <p className="px-4 py-12 text-center text-muted-foreground">{t("nothingToDecide")}</p>
          ) : (
            <LoadNote load={load} failed={t("staffOrdersFailed")} className="px-4 py-12" />
          )
        }
        details={
          order &&
          board &&
          now !== null && (
            <section
              aria-label={t("nextQuestion")}
              data-testid="failed-decision"
              className={cn(
                card,
                "@container flex min-w-0 flex-col p-4 md:p-6 panels:min-h-0 panels:overflow-y-auto short:md:p-4",
              )}
            >
              <WhatNext
                order={order}
                board={board}
                now={now}
                offline={lostSince !== null}
                actions={actions}
              />
            </section>
          )
        }
      />
      <HandoverDialogs
        actions={actions}
        orders={board?.orders ?? []}
        holdMinutes={board?.holdMinutes ?? 0}
      />
    </>
  );
}

/** What was decided, also while it can still be undone. */
const decisionOf = ({ step, failure }: HandoverOrder) =>
  step?.kind === "retry" || step?.kind === "hold" ? step.kind : (failure?.decision ?? null);

function WhatHappened({ order, lostSince }: { order: HandoverOrder; lostSince: number | null }) {
  const { failure, step } = order;
  const { t } = useI18n();
  const words = useWords();
  const name = words.nameOf(order);
  const rider = words.riderOf(failure?.riderName ?? order.rider);
  const decision = decisionOf(order);
  const time = (at: number) => words.clock(at);

  const look: { state: string; note?: string; tone?: Tone } = !failure
    ? { state: "" }
    : decision === "refund" && failure.refund
      ? {
          state: t("refundedState"),
          note: words.say("approvedAtTime", { n: time(failure.refund.at) }),
        }
      : decision === "closed"
        ? {
            state: t("closedState"),
            note: words.say("decidedAtTime", { n: time(failure.decidedAt ?? failure.at) }),
          }
        : decision === "retry"
          ? {
              state: t("outForDelivery"),
              note: words.say("arrivesAbout", {
                n: time(step?.eta ?? order.rider?.doorAt ?? failure.retryAt),
              }),
            }
          : decision === "hold"
            ? failure.returnedAt === null
              ? {
                  state: words.say("comingBackTo", { n: words.branchOf(order) }),
                  note: words.say("aboutTime", { n: time(step?.backAt ?? failure.backAt) }),
                }
              : {
                  state: t("keptForPickup"),
                  note: words.say("keptUntil", { n: time(failure.holdUntil ?? failure.at) }),
                }
            : decision === "remake"
              ? { state: t("inKitchen") }
              : {
                  state: t("delivery_failed"),
                  tone: "urgent",
                  note: words.say("reportedAt", { n: time(failure.at) }),
                };
  return (
    <>
      <Head number={numberOf(order)} who={words.whoFor(order)} {...look} />
      <div className="mt-4 space-y-3.5">
        {lostSince !== null && (
          <Banner tone="urgent" icon={WifiOff} alert>
            {words.say("handoverOffline", { n: time(lostSince) })}
          </Banner>
        )}
        {failure && <Banners {...{ order, failure, decision, name, rider }} />}
        <div>
          <Items order={order} />
          <Paid
            order={order}
            note={order.fee > 0 ? words.say("includesDelivery", { n: words.fee(order) }) : null}
          >
            <Phone phone={order.phone} />
          </Paid>
          <div className="border-t border-line">
            <Timeline order={order} from="way" told="whole" words={words} />
          </div>
        </div>
      </div>
    </>
  );
}

/** Whether the customer can be reached, and where the food is. */
function Banners({
  order,
  failure,
  decision,
  name,
  rider,
}: {
  order: HandoverOrder;
  failure: Failure;
  decision: ReturnType<typeof decisionOf>;
  name: string;
  rider: string;
}) {
  const words = useWords();
  const isBack = failure.rider === "back" || failure.returnedAt !== null;
  const caller = order.events.filter(({ kind }) => kind === "no_answer").at(-1);
  const food = (says: string) => (
    <Banner tone="calm" icon={Bike}>
      {isBack ? words.say("foodIsBack", { n: words.branchOf(order) }) : says}
    </Banner>
  );
  if (decision === "retry") {
    const going = words.say("hasFoodGoing", { rider, name });
    return food(failure.note ? `${going} ${words.say("meetsAt", { n: failure.note })}` : going);
  }
  if (decision === "hold") return food(words.say("hasFoodCollect", { rider, name }));
  if (decision !== null) return food(words.say("dontSellAgain", { n: rider }));
  return (
    <>
      <CalledBack order={order} failure={failure} />
      {failure.customer !== "called_back" && (
        <Banner tone="urgent" icon={PhoneMissed}>
          {failure.customer === "unknown"
            ? words.say("couldNotReach", { rider, name })
            : `${words.say("noneReached", { n: name })} ${
                failure.staffCalls > 0
                  ? words.say("bothCalled", {
                      rider: words.times(failure.riderCalls),
                      by: words.staff(caller?.by),
                      staff: words.times(failure.staffCalls),
                    })
                  : words.say("riderCalled", { n: words.times(failure.riderCalls) })
              }`}
        </Banner>
      )}
      {failure.customer !== "unknown" &&
        food(words.say("hasTheFood", { rider, time: words.clock(failure.backAt) }))}
    </>
  );
}

const title = "text-[1.75rem] leading-tight font-extrabold tracking-tight text-balance";

function WhatNext({
  order,
  board,
  now,
  offline,
  actions,
}: {
  order: HandoverOrder;
  board: HandoverBoard;
  now: number;
  offline: boolean;
  actions: HandoverActions;
}) {
  const { failure, step } = order;
  const { t } = useI18n();
  const words = useWords();
  const name = words.nameOf(order);
  const decision = decisionOf(order);
  if (!failure) return <Result title={numberOf(order)} note={t("nothingToDecide")} />;

  const undo = <UndoButton icon {...{ order, step, now, actions }} className="mt-5 w-58" />;
  const rider = words.riderOf(failure.riderName);
  // Until nobody came for it in time, which asks for another decision.
  if (decision !== null && failure.options.length === 0) {
    if (decision === "refund" || decision === "closed")
      return <DecidedResult order={order} failure={failure} />;
    const over = isOver(order) && resultOf(order, words, t);
    if (over) return <Result {...over} />;
    if (decision === "retry") {
      return (
        <Result
          title={words.say("goingBack", { n: rider })}
          note={words.say("willMeet", {
            rider,
            name,
            time: words.clock(step?.eta ?? order.rider?.doorAt ?? failure.retryAt),
          })}
        >
          {undo}
        </Result>
      );
    }
    if (decision === "remake") {
      return (
        <Result
          title={words.say("remakeNow", { n: numberOf(order) })}
          note={words.say("remakeNowNote", { n: name })}
        />
      );
    }
    return (
      <Result
        title={words.say("willCollectAt", { name, branch: words.branchOf(order) })}
        note={
          failure.holdUntil === null
            ? words.say("messageWhenBack", {
                name,
                time: words.clock(step?.backAt ?? failure.backAt),
              })
            : words.say("keptUntil", { n: words.clock(failure.holdUntil) })
        }
      >
        {undo}
      </Result>
    );
  }

  if (failure.customer === "unknown") {
    // Somebody calls them before anything is decided.
    return (
      <Foot
        offline={offline}
        body={
          <>
            <h2 className={title}>{words.say("didAnswer", { n: name })}</h2>
            <div className="mt-4">
              <CallBox phone={order.phone} label={words.say("callFromShop", { n: name })} />
            </div>
          </>
        }
      >
        <FootButton
          disabled={actions.busy}
          onClick={() => void actions.customerSaid(order, failure, "no_answer")}
        >
          {t("noAnswer")}
        </FootButton>
        <FootButton
          main
          disabled={actions.busy}
          onClick={() => void actions.customerSaid(order, failure, "answered")}
        >
          {words.say("theyAnswered", { n: name })}
        </FootButton>
      </Foot>
    );
  }
  return (
    <Deciding
      // What was chosen for one failure says nothing about the next.
      key={failure.id}
      {...{ order, failure, offline, actions }}
      holdMinutes={board.holdMinutes}
    />
  );
}

/** What can be done stays at the bottom, in reach. */
function Foot({
  offline,
  body,
  children,
}: {
  offline: boolean;
  body: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <div className="flex-1">{body}</div>
      <fieldset
        disabled={offline}
        className="mt-4 flex min-w-0 shrink-0 flex-wrap gap-2.5 bg-card shadow-[0_0.5rem_0_0.5rem_var(--card)] panels:sticky panels:bottom-0"
      >
        {children}
      </fieldset>
    </>
  );
}

function Deciding({
  order,
  failure,
  offline,
  holdMinutes,
  actions,
}: {
  order: HandoverOrder;
  failure: Failure;
  offline: boolean;
  holdMinutes: number;
  actions: HandoverActions;
}) {
  const { t } = useI18n();
  const words = useWords();
  const choice = useChoice(failure);
  const [paying, setPaying] = useState(false);
  const { made, missing } = choice;
  const { busy } = actions;
  const does =
    choice.choice === "refund"
      ? words.choice("refund", order, failure)
      : t(
          choice.choice === "retry"
            ? "doRetry"
            : choice.choice === "hold"
              ? "doKeep"
              : choice.choice === "remake"
                ? "doRemake"
                : "choiceClose",
        );
  return (
    <>
      <Foot
        offline={offline}
        body={
          <>
            <h2 className={title}>{t("nextQuestion")}</h2>
            <Choices
              own
              order={order}
              failure={failure}
              holdMinutes={holdMinutes}
              disabled={busy}
              state={choice}
              className="mt-4"
            />
          </>
        }
      >
        <button
          type="button"
          disabled={busy || made === null}
          onClick={() => {
            if (made === null) return;
            if (made.choice === "refund") setPaying(true);
            else void actions.decide(order, failure, made);
          }}
          className={cn(goButton, "h-15 w-full text-[1.15rem]")}
        >
          {missing ?? does}
        </button>
      </Foot>
      {paying && made?.choice === "refund" && (
        <RefundDialog
          order={order}
          failure={failure}
          busy={busy}
          onPin={async (pin) => {
            const answer = await actions.decide(order, failure, { ...made, pin });
            return answer !== null && typeof answer === "object" ? answer : null;
          }}
          onClose={() => setPaying(false)}
        />
      )}
    </>
  );
}
