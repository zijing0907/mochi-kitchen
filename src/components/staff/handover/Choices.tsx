import { CircleCheck } from "lucide-react";
import { useState } from "react";

import {
  CLOSE_REASONS,
  MAX_CLOSE_NOTE,
  type Choice,
  type CloseReason,
  type Failure,
  type HandoverOrder,
} from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { field } from "../styles";
import type { DecisionMade } from "./use-actions";
import { useWords } from "./use-words";

/** What is being chosen, and whether it is complete. The first option is chosen until somebody takes another. */
export function useChoice(failure: Failure) {
  const { t } = useI18n();
  const [picked, pick] = useState<Choice | null>(null);
  const [reason, setReason] = useState<CloseReason | null>(null);
  const [note, setNote] = useState("");
  const { options } = failure;
  const choice = picked && options.includes(picked) ? picked : (options[0] ?? null);
  const missing =
    choice !== "closed"
      ? null
      : reason === null
        ? t("closeWhy")
        : reason === "other" && note.trim() === ""
          ? t("enterTheReason")
          : null;
  const made: DecisionMade | null =
    choice === null || missing !== null
      ? null
      : {
          choice,
          reason: choice === "closed" ? reason : null,
          note: choice === "closed" && reason === "other" ? note.trim() : "",
        };
  return { choice, pick, reason, setReason, note, setNote, missing, made };
}

const option =
  "flex w-full items-center gap-3.5 rounded-[0.8rem] border border-[oklch(0.825_0.017_53)] bg-card px-4 text-left outline-hidden hover:bg-secondary/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-checked:border-primary aria-checked:bg-[oklch(0.959_0.02_50)] aria-checked:shadow-[inset_0_0_0_1px_var(--primary)]";

/** What can become of an undelivered order. Closing it without a refund also asks why, because the customer is told. */
export function Choices({
  order,
  failure,
  holdMinutes,
  own,
  disabled,
  state: { choice, pick, reason, setReason, note, setNote },
  className,
}: {
  order: HandoverOrder;
  failure: Failure;
  holdMinutes: number;
  /** The manager is signed in, and enters their PIN for a refund. At the cashier's they did already. */
  own: boolean;
  disabled: boolean;
  state: ReturnType<typeof useChoice>;
  className?: string;
}) {
  const { t } = useI18n();
  const words = useWords();
  const name = words.nameOf(order);
  const fee = words.fee(order);
  const reached = failure.customer === "called_back" || failure.customer === "answered";
  const isBack = failure.rider === "back" || failure.returnedAt !== null;
  const says: Record<Choice, string> = {
    retry: failure.note
      ? `${words.say("choiceRetryNote", { name, time: words.clock(failure.retryAt) })} ${words.say("meetsAt", { n: failure.note })}`
      : words.say("choiceRetryNote", { name, time: words.clock(failure.retryAt) }),
    hold: reached
      ? isBack
        ? t("choiceCollectNow")
        : words.say("choiceCollectNote", { n: words.clock(failure.backAt) })
      : words.say("choiceKeepNote", {
          hours: words.hours(holdMinutes),
          time: words.clock(failure.backAt + holdMinutes * 60_000),
          name,
        }),
    remake: words.say("choiceRemakeNote", { n: name }),
    refund:
      order.fee > 0
        ? words.say(own ? "feeKeptPin" : "feeKept", { n: fee })
        : t(own ? "needsYourPin" : "refundsAll"),
    closed: words.say("choiceCloseNote", { n: name }),
  };
  return (
    <div
      role="radiogroup"
      aria-label={t("nextQuestion")}
      className={cn("flex flex-col gap-2.5", className)}
    >
      {failure.options.map((one) => {
        const isOn = one === choice;
        return (
          <div key={one}>
            <button
              type="button"
              role="radio"
              aria-checked={isOn}
              disabled={disabled}
              data-testid={`choice-${one}`}
              onClick={() => pick(one)}
              className={cn(option, "min-h-20 py-3")}
            >
              <span
                aria-hidden="true"
                className={cn(
                  "flex size-6.5 shrink-0 items-center justify-center rounded-full border-2",
                  isOn ? "border-primary bg-primary" : "border-[oklch(0.55_0.03_45)]",
                )}
              >
                {isOn && <span className="size-2.5 rounded-full bg-card" />}
              </span>
              <span className="min-w-0 leading-snug">
                <span className="block text-[1.18rem] leading-snug font-extrabold">
                  {words.choice(one, order, failure)}
                </span>
                <span className="block text-[1.05rem] text-muted-foreground">{says[one]}</span>
              </span>
            </button>
            {one === "closed" && isOn && (
              <div className="px-1 pt-3">
                <h3 className="font-bold">{t("closeWhy")}</h3>
                <div
                  role="radiogroup"
                  aria-label={t("closeWhy")}
                  className="mt-2 grid gap-2 sm:grid-cols-2"
                >
                  {CLOSE_REASONS.map((why) => (
                    <button
                      key={why}
                      type="button"
                      role="radio"
                      aria-checked={why === reason}
                      disabled={disabled}
                      onClick={() => setReason(why)}
                      className={cn(
                        option,
                        "min-h-12 justify-between gap-2 px-3.5 py-2 leading-tight font-bold",
                      )}
                    >
                      {t(`close_${why}`)}
                      {why === reason && (
                        <CircleCheck aria-hidden="true" className="size-5 shrink-0 text-primary" />
                      )}
                    </button>
                  ))}
                </div>
                {reason === "other" && (
                  <label className="mt-3 block font-bold">
                    {t("closeNote")}
                    <textarea
                      value={note}
                      onChange={(event) => setNote(event.target.value)}
                      maxLength={MAX_CLOSE_NOTE}
                      rows={2}
                      disabled={disabled}
                      className={cn(
                        field,
                        "mt-1.5 h-auto resize-none bg-card px-3.5 py-2.5 leading-snug font-normal",
                      )}
                    />
                    <span className="block text-base font-normal text-muted-foreground">
                      {t("closeNoteHint")}
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
