import { Bike, CookingPot, PhoneCall, TriangleAlert } from "lucide-react";

import { placeOf, riderDelay, type Rider } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";

import { textButton } from "../styles";
import { canUndo, FootButton, Frame, UndoButton, type Shown } from "./Frame";
import { KitchenBanner, useKitchenState } from "./KitchenState";
import { Banner, Items, Paid, Pair, Phone, Timeline } from "./parts";
import { numberOf, useWords } from "./use-words";

/** A delivery that is still here: until it is ready, its rider has come, and both belong together. */
export function DeliveryDetails(shown: Shown) {
  const { order, board, now, actions, lostSince } = shown;
  const { rider } = order;
  const { t } = useI18n();
  const words = useWords();
  const kitchenState = useKitchenState();
  const name = words.nameOf(order);
  const here = rider?.arrivedAt ?? null;
  const riderHere = rider &&
    here !== null && {
      state: t("riderHere"),
      note: words.say("riderArrivedAt", { rider: rider.name, time: words.clock(here) }),
    };
  const withFee = order.fee > 0 ? words.say("includesDelivery", { n: words.fee(order) }) : null;

  if (order.payment !== "paid") {
    return (
      <Frame
        {...shown}
        {...kitchenState(order, now)}
        banners={
          <Banner tone="urgent" icon={TriangleAlert}>
            {t("orderOverNow")}
          </Banner>
        }
      >
        <Items order={order} />
      </Frame>
    );
  }

  if (order.status !== "ready" && order.status !== "rider_assigned") {
    return (
      <Frame
        {...shown}
        {...(riderHere || kitchenState(order, now))}
        banners={
          riderHere ? (
            <Banner tone="calm" icon={CookingPot}>
              {t(order.startedAt === null ? "riderWaitNotBegun" : "riderWaitMaking")}
            </Banner>
          ) : (
            <KitchenBanner order={order} limits={board.limits} now={now} />
          )
        }
        buttons={
          <FootButton main disabled>
            {t("notReadyYet")}
          </FootButton>
        }
      >
        <div>
          <Items order={order} progress={order.startedAt !== null} />
          <Paid order={order} note={withFee}>
            <Phone phone={order.phone} />
          </Paid>
          <Timeline order={order} from="here" words={words} />
        </div>
      </Frame>
    );
  }

  const placed = placeOf(order, board.limits, now);
  const waiting = {
    state: placed ? words.sign(placed.sign, now) : t("readyState"),
    tone: placed?.tone ?? ("calm" as const),
    note:
      order.readyAt !== null ? words.say("readyAtTime", { n: words.clock(order.readyAt) }) : null,
  };
  const delay = riderDelay(order, board.limits, now);
  // The customer should hear that it will be late.
  const veryLate = rider ? delay === "urgent" : placed?.tone === "urgent";
  const onTheWay = ({ name: who, dueAt }: Rider) => {
    const minutes = dueAt === null ? 0 : Math.ceil((dueAt - now) / 60_000);
    return {
      state: t("riderComing"),
      note:
        minutes > 0
          ? words.say("riderInAbout", { rider: who, n: words.span(minutes) })
          : words.say("riderAnyMoment", { rider: who }),
    };
  };
  const look = riderHere || (!rider || delay !== "calm" ? waiting : onTheWay(rider));

  return (
    <Frame
      {...shown}
      {...look}
      banners={
        !rider ? (
          <Banner tone={veryLate ? "urgent" : "calm"} icon={Bike}>
            {veryLate ? words.say("stillNoRider", { n: name }) : t("lookingForRider")}
          </Banner>
        ) : (
          delay !== "calm" && (
            <Banner tone={delay} icon={Bike}>
              {words.say(veryLate ? "riderVeryLate" : "riderLate", {
                n: rider.name,
                rider: rider.name,
                name,
              })}
            </Banner>
          )
        )
      }
      hint={rider ? t("checkBothNumbers") : null}
      buttons={
        !rider ? (
          <FootButton main disabled>
            {t("noRiderYet")}
          </FootButton>
        ) : (
          <>
            {delay === "calm" ? (
              <FootButton
                small
                disabled={actions.busy}
                onClick={() => actions.show({ what: "mismatch", order })}
              >
                {t("numbersDiffer")}
              </FootButton>
            ) : (
              <FootButton
                main={veryLate}
                disabled={actions.busy}
                onClick={() => void actions.replaceRider(order, "late")}
              >
                {t("newRider")}
              </FootButton>
            )}
            <FootButton
              main={!veryLate}
              disabled={actions.busy}
              onClick={() => void actions.hand(order, false)}
            >
              {t("handToRider")}
            </FootButton>
          </>
        )
      }
    >
      {rider && (
        <Pair
          pairs={[
            { label: t("orderNumberLabel"), value: numberOf(order) },
            { label: t("plateNumber"), value: rider.plate },
          ]}
        />
      )}
      <div>
        <Items order={order} />
        <Paid order={order} note={withFee}>
          <span className="flex flex-wrap items-center justify-end gap-x-3">
            {veryLate && (
              <button
                type="button"
                disabled={actions.busy || lostSince !== null}
                onClick={() => void actions.called(order)}
                className={textButton}
              >
                {t("iHaveCalled")}
              </button>
            )}
            <Phone phone={order.phone} whole={veryLate} />
          </span>
        </Paid>
        <Timeline order={order} from="here" words={words} />
      </div>
    </Frame>
  );
}

/** A delivery that its rider has. It moves on by itself. */
export function OutDetails(shown: Shown) {
  const { order, board, now, actions } = shown;
  const { rider, step, failure } = order;
  const { t } = useI18n();
  const words = useWords();
  // The rider goes once more, because the customer answered or a manager said so.
  const again = step?.kind === "retry" || failure?.decision === "retry";
  const answered = step?.kind === "retry" ? step.answered : failure?.customer === "answered";
  const going = step?.kind === "retry";
  const at = step?.eta ?? rider?.doorAt ?? order.etaTo;
  const atDoor = order.status === "arrived" && !going;
  const riderName = words.riderOf(rider);
  const undo = canUndo(step, now);
  return (
    <Frame
      {...shown}
      state={t(atDoor ? "riderAtDoor" : "outForDelivery")}
      note={
        atDoor
          ? words.say("atTime", { n: words.clock(order.changedAt) })
          : at !== null && at !== undefined
            ? words.say("arrivesAbout", { n: words.clock(at) })
            : null
      }
      banners={
        again && (
          <Banner tone="good" icon={answered ? PhoneCall : Bike}>
            {answered
              ? words.say("answeredRetry", { name: words.nameOf(order), rider: riderName })
              : words.say("riderRetries", { n: riderName })}
          </Banner>
        )
      }
      hint={undo ? null : t("updatesItself")}
      buttons={
        undo && (
          <UndoButton order={order} step={step} now={now} actions={actions} className="flex-1" />
        )
      }
    >
      {rider && (
        <Pair
          pairs={[
            { label: t("rider"), value: rider.name },
            { label: t("plateNumber"), value: rider.plate },
          ]}
        />
      )}
      <div>
        {again ? (
          <div className="border-t border-line">
            <Timeline order={order} from="failed" words={words} />
          </div>
        ) : (
          <Items order={order} />
        )}
        <Paid
          order={order}
          note={
            again
              ? t("noRefundNeeded")
              : order.fee > 0
                ? words.say("includesDelivery", { n: words.fee(order) })
                : null
          }
        >
          {!undo && <Phone phone={order.phone} />}
        </Paid>
        {!again && (
          <div className="border-t border-line">
            <Timeline order={order} from="way" ready words={words} />
          </div>
        )}
      </div>
    </Frame>
  );
}
