import type { LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useLineText } from "@/components/OrderParts";
import { maskPhone, showPhone } from "@/lib/counter";
import type { HandoverEvent, HandoverOrder } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { textButton } from "../styles";
import { useWords, type Words } from "./use-words";

export type Tone = "calm" | "good" | "warn" | "urgent";

/** What an order's state looks like. The words always say it too. */
export const SIGN_TONES: Record<Tone, string> = {
  calm: "",
  good: "bg-good-soft text-good",
  warn: "bg-[oklch(0.924_0.09_88)] text-[oklch(0.42_0.095_67)]",
  urgent: "bg-[oklch(0.932_0.033_4)] text-alert",
};
const BANNER_TONES: Record<Tone, string> = {
  calm: "bg-[oklch(0.937_0.008_61)]",
  good: SIGN_TONES.good,
  warn: SIGN_TONES.warn,
  urgent: "bg-[oklch(0.945_0.026_6)] text-[oklch(0.415_0.159_17)]",
};
/** Something that needs somebody stands out; anything else is only bold. */
const pill = "inline-flex items-center rounded-[0.5rem] px-2.5 font-bold whitespace-nowrap";

/** What stands next to an order in the list. */
export function SignText({ tone, children }: { tone: Tone; children: string }) {
  return (
    <span
      data-testid="handover-sign"
      className={cn(
        "ml-auto shrink-0 text-[1.05rem] font-semibold whitespace-nowrap tabular-nums",
        tone !== "calm" && cn(pill, "h-7 -mr-0.5", SIGN_TONES[tone]),
      )}
    >
      {children}
    </span>
  );
}

/** The number, who it is for, and how it is doing. */
export function Head({
  number,
  who,
  state,
  note,
  tone = "calm",
}: {
  number: string;
  who: string;
  state: string;
  note?: string | null | undefined;
  tone?: Tone;
}) {
  return (
    <header className="flex items-start justify-between gap-4">
      <div className="min-w-0 max-md:pt-1">
        <h2 className="text-[2.75rem] leading-none font-extrabold tracking-tight">{number}</h2>
        <p className="mt-1.5 line-clamp-2 text-[1.18rem] leading-snug font-semibold break-words">
          {who}
        </p>
      </div>
      <div className="flex max-w-[58%] shrink-0 flex-col items-end pt-1 text-right">
        <p
          data-testid="handover-state"
          className={cn(
            "text-[1.18rem] leading-8 font-extrabold",
            tone !== "calm" && cn(pill, SIGN_TONES[tone]),
          )}
        >
          {state}
        </p>
        {note && <p className="leading-snug text-muted-foreground">{note}</p>}
      </div>
    </header>
  );
}

/** Something about the order that somebody should know before they do anything. */
export function Banner({
  tone,
  icon: Icon,
  alert = false,
  children,
}: {
  tone: Tone;
  icon: LucideIcon;
  /** Read out at once: it came while the page was open. */
  alert?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      role={alert ? "alert" : undefined}
      data-testid="handover-banner"
      className={cn(
        "flex items-center gap-3.5 rounded-[0.8rem] px-4 py-3 text-[1.1rem] leading-snug",
        tone === "good" ? "font-bold" : "font-semibold",
        BANNER_TONES[tone],
      )}
    >
      <Icon aria-hidden="true" strokeWidth={1.9} className="size-6 shrink-0" />
      <span className="min-w-0 break-words">{children}</span>
    </p>
  );
}

/** Two things that somebody compares with what they are shown, such as the order number and a plate. */
export function Pair({ pairs }: { pairs: readonly { label: string; value: string }[] }) {
  return (
    <dl className="grid grid-cols-2 divide-x divide-line rounded-[0.8rem] border-2 border-foreground">
      {pairs.map(({ label, value }) => (
        <div key={label} className="min-w-0 px-4 py-2.5">
          <dt className="leading-snug font-semibold text-muted-foreground">{label}</dt>
          <dd className="text-[clamp(1.35rem,5.6cqw,1.95rem)] leading-tight font-extrabold tracking-tight break-words">
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** What was ordered. `progress` also says which of it the kitchen has finished. */
export function Items({
  order,
  progress = false,
  className,
}: {
  order: HandoverOrder;
  progress?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const { comma } = useWords();
  const lineText = useLineText();
  return (
    <ul className={cn("divide-y divide-line border-y border-line", className)}>
      {order.lines.map(({ made, ...line }) => {
        const { name, parts } = lineText(line);
        return (
          <li
            key={line.key}
            data-testid="handover-line"
            className="flex min-h-13 items-center gap-4 py-2.5"
          >
            <span className="min-w-7.5 shrink-0 self-start text-[1.31rem] leading-snug font-extrabold tabular-nums">
              {line.qty}×
            </span>
            <span className="min-w-0 flex-1 leading-snug break-words">
              <span className="block text-[1.31rem] leading-snug font-extrabold">{name}</span>
              {parts.length > 0 && (
                <span className="block text-[1.05rem] text-muted-foreground">
                  {parts.join(comma)}
                </span>
              )}
            </span>
            {progress && (
              <span
                className={cn(
                  "shrink-0 text-[1.05rem]",
                  made ? "font-semibold text-good" : "text-muted-foreground",
                )}
              >
                {t(made ? "lineDone" : "lineMaking")}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** What was paid, with a word about it, and on the right how the customer can be reached. */
export function Paid({
  order,
  note,
  children,
}: {
  order: HandoverOrder;
  note?: string | null | undefined;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const { paid, comma } = useWords();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-1.5">
      <p className="text-lg leading-snug">
        {t("paidOnline")}
        {comma}
        <strong className="font-extrabold whitespace-nowrap">{paid(order)}</strong>
        {note && <span className="block text-base text-muted-foreground">{note}</span>}
      </p>
      {children}
    </div>
  );
}

/** How to reach a customer. The whole number shows for whoever asks, or for whoever has to call (`whole`). */
export function Phone({ phone, whole = false }: { phone: string | null; whole?: boolean }) {
  const { t } = useI18n();
  const [shown, setShown] = useState(false);
  if (!phone) return null;
  const all = whole || shown;
  return (
    <span className="flex min-h-11 items-center gap-1.5 text-lg whitespace-nowrap tabular-nums">
      <span data-testid="handover-phone" className={cn(all && "text-[1.25rem] font-bold")}>
        {all ? showPhone(phone) : (maskPhone(phone) ?? `••• ${phone.slice(-4)}`)}
      </span>
      {!all && (
        <button
          type="button"
          onClick={() => setShown(true)}
          className={cn(
            textButton,
            "-mr-2 text-[oklch(0.45_0.12_40)] underline decoration-[1.5px] underline-offset-4",
          )}
        >
          {t("showNumber")}
        </button>
      )}
    </span>
  );
}

const AT_HAND: readonly HandoverEvent["kind"][] = ["called", "rider_replaced"];
/**
 * What happened to an order that matters now: since its rider got it ("way"), since it last could not be handed over
 * ("failed"), or what staff did while it waits ("here").
 */
function eventsOf(
  { events: noted, step }: HandoverOrder,
  from: "here" | "way" | "failed",
): HandoverEvent[] {
  if (from === "here") return noted.filter(({ kind }) => AT_HAND.includes(kind));
  // What can still be undone is only written down once it cannot.
  const events =
    step && (step.kind === "retry" || step.kind === "hold")
      ? [
          ...noted,
          {
            id: 0,
            at: step.at,
            by: step.by,
            ...(step.answered
              ? { kind: "answered" as const }
              : {
                  kind: "decided" as const,
                  choice: step.kind,
                  name: step.decidedName ?? step.by,
                }),
          },
        ]
      : noted;
  const since = from === "way" ? "handed" : "failed";
  // A replacement has a hand-over of its own, and what came before is over.
  const at = events.map(({ kind }) => kind).lastIndexOf(since);
  const recent = at < 0 ? [] : events.slice(at);
  // Once somebody decided, it does not matter at the desk any more who called whom.
  return from === "failed" && recent.some(({ kind }) => kind === "decided")
    ? recent.filter(({ kind }) => kind !== "no_answer" && kind !== "called_back")
    : recent;
}

/** What happened, and when, one line each. */
export function Timeline({
  order,
  from,
  told = "short",
  ready = false,
  words,
}: {
  order: HandoverOrder;
  from: "here" | "way" | "failed";
  told?: "calls" | "short" | "whole";
  /** Begins with when the kitchen was done. */
  ready?: boolean;
  words: Words;
}) {
  const { t } = useI18n();
  const events = eventsOf(order, from);
  const lines = [
    ...(ready && order.readyAt !== null
      ? [{ id: "ready", text: t("readyState"), at: order.readyAt }]
      : []),
    // Whoever reads that nobody could be reached knows that the rider was there.
    ...events
      .filter(({ kind }) => told !== "whole" || kind !== "arrived")
      .map((one) => ({ id: one.id, text: words.event(one, order, told), at: one.at })),
  ];
  if (lines.length === 0) return null;
  return (
    <ul data-testid="handover-events" className="divide-y divide-line border-b border-line">
      {lines.map(({ id, text, at }) => (
        <li key={id} className="flex min-h-11.5 items-center justify-between gap-4 py-2">
          <span className="min-w-0 text-[1.1rem] leading-snug break-words">{text}</span>
          <time
            dateTime={new Date(at).toISOString()}
            className="shrink-0 text-[1.05rem] text-muted-foreground tabular-nums"
          >
            {words.clock(at)}
          </time>
        </li>
      ))}
    </ul>
  );
}
