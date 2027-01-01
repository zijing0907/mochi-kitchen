import {
  Bike,
  CircleCheck,
  Phone as PhoneIcon,
  PhoneIncoming,
  Store,
  TriangleAlert,
  UserCheck,
} from "lucide-react";

import { showPhone } from "@/lib/counter";
import type { Failure } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";

import { canUndo, FootButton, Frame, UndoButton, type Shown } from "./Frame";
import { Banner, Items, Paid, Phone, Timeline } from "./parts";
import { useWords } from "./use-words";

/** When the customer called back, and where they said they wait. */
export function CalledBack({ order, failure }: { order: Shown["order"]; failure: Failure }) {
  const words = useWords();
  if (failure.customer !== "called_back" || failure.customerAt === null) return null;
  return (
    <Banner tone="good" icon={PhoneIncoming}>
      {words.say("calledBackAt", {
        name: words.nameOf(order),
        time: words.clock(failure.customerAt),
      })}
      {failure.note && ` ${words.say("meetsAt", { n: failure.note })}`}
    </Banner>
  );
}

/** A delivery that its rider could not hand over, at the cashier's: somebody calls the customer first. */
export function FailedDetails(shown: Shown & { failure: Failure }) {
  const { order, failure, actions } = shown;
  const { t } = useI18n();
  const words = useWords();
  const name = words.nameOf(order);
  if (order.step?.kind === "hold" || failure.decision === "hold") return <KeptDetails {...shown} />;

  if (failure.customer === "unknown") {
    return (
      <Frame
        {...shown}
        state={t("delivery_failed")}
        tone="urgent"
        note={words.say("reportedAt", { n: words.clock(failure.at) })}
        banners={
          <Banner tone="urgent" icon={TriangleAlert}>
            {words.say("couldNotReach", { rider: words.riderOf(failure.riderName), name })}
          </Banner>
        }
        hint={words.say("didAnswer", { n: name })}
        buttons={
          <>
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
          </>
        }
      >
        <CallBox phone={order.phone} label={words.say("callFromShop", { n: name })} />
        <div>
          <div className="border-t border-line">
            <Timeline order={order} from="way" told="calls" words={words} />
          </div>
          <Paid order={order} note={t("noRefundYet")} />
        </div>
      </Frame>
    );
  }

  const who = failure.askedName ?? t("aManager");
  return (
    <Frame
      {...shown}
      state={t("waitingManager")}
      note={
        failure.askedAt !== null
          ? words.say("askedAtTime", { name: who, time: words.clock(failure.askedAt) })
          : null
      }
      banners={
        <>
          <CalledBack order={order} failure={failure} />
          <Banner tone="warn" icon={UserCheck}>
            {failure.rider === "back"
              ? words.say("foodIsBack", { n: words.branchOf(order) })
              : words.say("bringingBack", {
                  rider: words.riderOf(failure.riderName),
                  time: words.clock(failure.backAt),
                })}
            {words.gap}
            {words.say("needsToDecide", { n: who })}
          </Banner>
        </>
      }
      buttons={
        <>
          <FootButton
            disabled={actions.busy}
            onClick={() => actions.show({ what: "calledBack", order })}
          >
            {words.say("theyCalledBack", { n: name })}
          </FootButton>
          <DecideButton {...shown} />
        </>
      }
    >
      <div>
        <div className="border-t border-line">
          <Timeline order={order} from="failed" words={words} />
        </div>
        <Items order={order} className="border-t-0" />
        <Paid order={order} note={t("noRefundYet")} />
      </div>
    </Frame>
  );
}

/** A manager decides with their PIN right here, or, when it is them who is signed in, on a page of their own. */
function DecideButton({ order, actions, onDecide }: Pick<Shown, "order" | "actions" | "onDecide">) {
  const { t } = useI18n();
  return (
    <FootButton
      main
      disabled={actions.busy}
      onClick={onDecide ?? (() => actions.show({ what: "pin", order }))}
    >
      {t(onDecide ? "decideNow" : "enterManagerPin")}
    </FootButton>
  );
}

/** The number to call, large enough to read from the phone on the wall. */
export function CallBox({ phone, label }: { phone: string | null; label: string }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-[0.8rem] border-2 border-foreground px-4.5 py-2.5">
      <p className="min-w-0">
        <span className="block leading-snug font-semibold text-muted-foreground">{label}</span>
        <strong
          data-testid="handover-phone"
          className="block text-[clamp(1.45rem,6cqw,1.95rem)] leading-tight font-extrabold tracking-tight tabular-nums"
        >
          {showPhone(phone) ?? "–"}
        </strong>
      </p>
      <PhoneIcon aria-hidden="true" strokeWidth={1.75} className="size-7.5 shrink-0" />
    </div>
  );
}

/** One that its customer collects here instead: on its way back, back, or not collected in time. */
function KeptDetails(shown: Shown & { failure: Failure }) {
  const { order, board, now, matched, failure, actions, onCollect } = shown;
  const { step } = order;
  const { t } = useI18n();
  const words = useWords();
  const name = words.nameOf(order);
  const rider = words.riderOf(failure.riderName);
  const { returnedAt, holdUntil } = failure;
  const until = (at: number) => words.say("keptUntil", { n: words.clock(at) });
  const body = (
    <div>
      <Items order={order} />
      <Paid order={order} note={t("noRefundMade")}>
        {returnedAt !== null && <Phone phone={order.phone} />}
      </Paid>
      <div className="border-t border-line">
        <Timeline order={order} from="failed" words={words} />
      </div>
    </div>
  );

  if (returnedAt === null || holdUntil === null) {
    const backAt = step?.backAt ?? failure.backAt;
    if (step === null && failure.rider === "back") {
      return (
        <Frame
          {...shown}
          state={t("backHere")}
          tone="warn"
          note={words.say("atTime", { n: words.clock(backAt) })}
          banners={
            <Banner tone="warn" icon={Bike}>
              {words.say("confirmBack", { rider, name, hours: words.hours(board.holdMinutes) })}
            </Banner>
          }
          buttons={
            <FootButton
              main
              disabled={actions.busy}
              onClick={() => void actions.confirmBack(order, failure)}
            >
              {t("itIsBack")}
            </FootButton>
          }
        >
          {body}
        </Frame>
      );
    }
    return (
      <Frame
        {...shown}
        state={words.say("comingBackTo", { n: words.branchOf(order) })}
        note={words.say("aboutTime", { n: words.clock(backAt) })}
        banners={
          <Banner tone="calm" icon={Store}>
            {words.say("canCollectUntil", {
              name,
              time: words.clock(backAt + board.holdMinutes * 60_000),
            })}
          </Banner>
        }
        buttons={
          canUndo(step, now) ? (
            <UndoButton order={order} step={step} now={now} actions={actions} className="flex-1" />
          ) : (
            <FootButton main disabled>
              {t("notBackYet")}
            </FootButton>
          )
        }
      >
        {body}
      </Frame>
    );
  }

  const over = holdUntil <= now;
  return (
    <Frame
      {...shown}
      state={t(over ? "notCollectedYet" : "keptForPickup")}
      tone={over ? "warn" : "calm"}
      note={until(holdUntil)}
      banners={
        <>
          {matched && (
            <Banner tone="good" icon={CircleCheck} alert>
              {t("qrMatched")}
            </Banner>
          )}
          {over && (
            <Banner tone="warn" icon={UserCheck}>
              {words.say("holdIsOver", {
                name,
                time: words.clock(holdUntil),
                who: failure.askedName ?? t("aManager"),
              })}
            </Banner>
          )}
        </>
      }
      hint={over ? null : t(matched ? "checkTheItems" : "askTheirName")}
      buttons={
        <>
          <FootButton main={!over} disabled={actions.busy} onClick={onCollect}>
            {t("stepCollected")}
          </FootButton>
          {over && <DecideButton {...shown} />}
        </>
      }
    >
      {body}
    </Frame>
  );
}
