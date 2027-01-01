import { CircleCheck, Phone as PhoneIcon, TriangleAlert } from "lucide-react";

import { placeOf } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";

import { FootButton, Frame, type Shown } from "./Frame";
import { KitchenBanner, useKitchenState } from "./KitchenState";
import { Banner, Items, Paid, Phone, Timeline } from "./parts";
import { useWords } from "./use-words";

/** A pickup: ready for whoever comes for it, or how far it is. */
export function PickupDetails(shown: Shown) {
  const { order, board, now, matched, actions, onCollect } = shown;
  const { t } = useI18n();
  const words = useWords();
  const kitchenState = useKitchenState();
  const found = matched && (
    <Banner tone="good" icon={CircleCheck} alert>
      {t("qrMatched")}
    </Banner>
  );

  // It was paid back in the meantime, so it is nobody's any more.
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

  if (order.status !== "ready") {
    return (
      <Frame
        {...shown}
        {...kitchenState(order, now)}
        banners={
          <>
            {found}
            <KitchenBanner order={order} limits={board.limits} now={now} />
          </>
        }
        buttons={
          <FootButton main disabled>
            {t("notReadyYet")}
          </FootButton>
        }
      >
        <div>
          <Items order={order} progress={order.startedAt !== null} />
          <Paid order={order}>
            <Phone phone={order.phone} />
          </Paid>
          <Timeline order={order} from="here" words={words} />
        </div>
      </Frame>
    );
  }

  const placed = placeOf(order, board.limits, now);
  // Nobody has to be called who is standing there.
  const overdue = placed?.tone === "urgent" && !matched;
  return (
    <Frame
      {...shown}
      state={placed ? words.sign(placed.sign, now) : t("readyState")}
      tone={placed?.tone ?? "calm"}
      note={
        order.readyAt !== null ? words.say("readyAtTime", { n: words.clock(order.readyAt) }) : null
      }
      banners={
        <>
          {found}
          {overdue && (
            <Banner tone="urgent" icon={PhoneIcon}>
              {words.say("callOverdue", { n: words.nameOf(order) })}
            </Banner>
          )}
        </>
      }
      hint={overdue ? null : t(matched ? "checkTheItems" : "askTheirName")}
      buttons={
        <>
          {overdue && (
            <FootButton small disabled={actions.busy} onClick={() => void actions.called(order)}>
              {t("iHaveCalled")}
            </FootButton>
          )}
          <FootButton main disabled={actions.busy} onClick={onCollect}>
            {t("stepCollected")}
          </FootButton>
        </>
      }
    >
      <div>
        <Items order={order} />
        <Paid order={order}>
          <Phone phone={order.phone} whole={overdue} />
        </Paid>
        <Timeline order={order} from="here" words={words} />
      </div>
    </Frame>
  );
}
