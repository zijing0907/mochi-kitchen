import { RefreshCw, Undo2, WifiOff } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { undoLeft, type HandoverBoard, type HandoverOrder, type Step } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { goButton, otherButton } from "../counter/dialog";
import { backLink, DetailsCard } from "../DetailsCard";
import { Banner, Head, type Tone } from "./parts";
import type { HandoverActions } from "./use-actions";
import { numberOf, useWords } from "./use-words";

/** One pickup or delivery as it stands right now, and what somebody at the desk can do about it. */
export type Shown = {
  order: HandoverOrder;
  board: HandoverBoard;
  now: number;
  /** Its QR code was read here a moment ago. */
  matched: boolean;
  /** Since when there is no connection: what is on the page may not be true any more. */
  lostSince: number | null;
  actions: HandoverActions;
  onCollect: () => void;
  /** Where a manager who is signed in decides; null for everybody else. */
  onDecide: (() => void) | null;
  onBack: () => void;
  className?: string | undefined;
};

/** What all of them share: who it is for, what there is to know, and what can be done about it at the bottom. */
export function Frame({
  order,
  lostSince,
  onBack,
  className,
  state,
  note,
  tone = "calm",
  banners,
  children,
  hint,
  buttons,
}: Pick<Shown, "order" | "lostSince" | "onBack" | "className"> & {
  state: string;
  note?: string | null | undefined;
  tone?: Tone;
  banners?: ReactNode;
  children: ReactNode;
  /** What to do before one of the buttons is tapped. */
  hint?: string | null;
  buttons?: ReactNode;
}) {
  const { t } = useI18n();
  const words = useWords();
  const number = numberOf(order);
  return (
    <DetailsCard
      plain
      label={number}
      className={className}
      back={
        <button type="button" onClick={onBack} className={backLink}>
          {t("backToList")}
        </button>
      }
      actions={
        (hint || buttons) && (
          // Whether somebody else did it already is not known without a connection.
          <fieldset disabled={lostSince !== null} className="w-full min-w-0">
            {hint && <p className="pb-2.5 text-[1.08rem] text-muted-foreground">{hint}</p>}
            {buttons && <div className="flex flex-wrap gap-2.5">{buttons}</div>}
          </fieldset>
        )
      }
    >
      <Head number={number} who={words.whoFor(order)} state={state} note={note} tone={tone} />
      <div className="mt-3.5 space-y-3.5">
        {lostSince !== null && (
          <Banner tone="urgent" icon={WifiOff} alert>
            {words.say("handoverOffline", { n: words.clock(lostSince) })}
          </Banner>
        )}
        {order.remadeAt !== null && order.readyAt === null && (
          <Banner tone="calm" icon={RefreshCw}>
            {t("madeAgain")}
          </Banner>
        )}
        {banners}
        {children}
      </div>
    </DetailsCard>
  );
}

/** A button at the bottom. `main` is what usually comes next, and `small` leaves the room to the one beside it. */
export function FootButton({
  main = false,
  small = false,
  ...props
}: { main?: boolean; small?: boolean } & Omit<ComponentProps<"button">, "type" | "className">) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        main ? goButton : otherButton,
        "h-15 min-w-36 flex-1 basis-0 px-3 text-xl",
        small && "sm:w-47.5 sm:flex-none",
      )}
    />
  );
}

/** Takes back what was just done, for as long as that is possible, and only for whoever did it. */
export function UndoButton({
  order,
  step,
  now,
  actions,
  icon = false,
  className,
}: {
  order: HandoverOrder;
  step: Step | null;
  now: number;
  actions: HandoverActions;
  icon?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  if (!canUndo(step, now)) return null;
  return (
    <button
      type="button"
      data-testid="handover-undo"
      disabled={actions.busy}
      onClick={() => void actions.undo(order, step)}
      className={cn(otherButton, "h-15 text-xl", className)}
    >
      {icon && <Undo2 aria-hidden="true" strokeWidth={2.25} className="size-5.5 text-good" />}
      {t("undoReady")}
    </button>
  );
}
export const canUndo = (step: Step | null, now: number): step is Step =>
  step !== null && step.mine && undoLeft(step, now) > 0;
