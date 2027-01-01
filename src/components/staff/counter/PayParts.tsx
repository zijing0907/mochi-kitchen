import { Banknote, CreditCard, QrCode, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { COUNTER_METHODS, type CounterMethod } from "@/lib/counter";
import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { card } from "../styles";
import { CounterHead } from "./CounterPage";
import { pick } from "./dialog";

export const METHODS: Record<CounterMethod, { label: Key; icon: LucideIcon }> = {
  cash: { label: "cashMethod", icon: Banknote },
  card: { label: "cardMethod", icon: CreditCard },
  duitnow: { label: "duitnow", icon: QrCode },
};

/** The payment page: what is paid for on the left, taking the money on the right. */
export function PayPage({
  onBack,
  due,
  children,
}: {
  /** Not while a payment is running: it has to be cancelled first. */
  onBack?: (() => void) | undefined;
  due: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <div className="flex min-h-full flex-col px-3 pb-3 md:px-4.5 md:pb-4 panels:h-full">
      <CounterHead title={t("payment")} onBack={onBack} />
      <div className="grid flex-1 gap-3.5 max-md:grid-rows-[auto_1fr] md:grid-cols-[clamp(17rem,36.5%,26.25rem)_minmax(0,1fr)] panels:min-h-0 panels:grid-rows-[minmax(0,1fr)]">
        {due}
        <section
          data-testid="pay-desk"
          className={cn(
            card,
            "flex min-w-0 flex-col px-4 py-4 md:px-5 panels:min-h-0 panels:overflow-y-auto",
          )}
        >
          {children}
        </section>
      </div>
    </div>
  );
}

/** Where it will say what is paid for. */
export const NoDue = () => <div className={cn(card, "max-md:hidden")} />;

/** How it is paid for. While a payment is running, nobody can choose another way. */
export function MethodTiles({
  method,
  locked,
  noCharge = false,
  onPick,
}: {
  method: CounterMethod;
  locked: boolean;
  /** There is no money to ask a bank for. */
  noCharge?: boolean;
  onPick?: (method: CounterMethod) => void;
}) {
  const { t } = useI18n();
  return (
    <>
      <h2 className="mb-2.5 shrink-0 text-[1.36rem] leading-tight font-extrabold tracking-tight">
        {t("payMethod")}
      </h2>
      <div
        role="radiogroup"
        aria-label={t("payMethod")}
        className="grid shrink-0 grid-cols-3 gap-2.5"
      >
        {COUNTER_METHODS.map((one) => {
          const { label, icon: Icon } = METHODS[one];
          const chosen = one === method;
          return (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={chosen}
              disabled={(locked && !chosen) || (noCharge && one !== "cash")}
              onClick={() => !locked && onPick?.(one)}
              className={cn(
                pick,
                "flex h-18 flex-col items-center justify-center gap-1 px-0.5 text-[clamp(0.85rem,3.9vw,1.03rem)] leading-tight font-bold whitespace-nowrap md:h-20",
              )}
            >
              <Icon aria-hidden="true" strokeWidth={1.8} className="size-7" />
              {t(label)}
            </button>
          );
        })}
      </div>
    </>
  );
}

const TONES = {
  soft: "bg-secondary text-secondary-foreground",
  good: "bg-good-soft text-good",
  bad: "bg-alert-soft text-alert",
  quiet: "bg-busy-soft text-busy",
};
/** What a payment is waiting for, or how it ended, in the middle of the page. */
export function Stage({
  icon: Icon,
  tone = "soft",
  title,
  children,
}: {
  icon?: LucideIcon;
  tone?: keyof typeof TONES;
  title: string;
  children?: ReactNode;
}) {
  return (
    <div
      role="status"
      className="flex flex-1 flex-col items-center justify-center py-6 text-center text-[1.08rem] leading-normal text-muted-foreground"
    >
      {Icon && (
        <span
          className={cn(
            "mb-4 flex items-center justify-center rounded-full",
            tone === "good" ? "size-20" : "size-28",
            TONES[tone],
          )}
        >
          <Icon aria-hidden="true" strokeWidth={tone === "good" ? 2.6 : 1.8} className="size-1/2" />
        </span>
      )}
      <h2 className="mb-1.5 text-[1.9rem] leading-tight font-extrabold tracking-tight text-balance text-foreground">
        {title}
      </h2>
      {children}
    </div>
  );
}

export const Pill = ({ icon: Icon, children }: { icon: LucideIcon; children: ReactNode }) => (
  <p className="mt-4 flex items-center gap-2.5 rounded-full bg-muted px-4.5 py-2.5 text-base leading-tight font-bold text-busy tabular-nums">
    <Icon aria-hidden="true" className="size-5 shrink-0" />
    {children}
  </p>
);

const ANSWERS = [
  { action: "approve", label: "demoApprove" },
  { action: "decline", label: "demoDecline" },
  { action: "lost_approve", label: "demoLostPaid" },
  { action: "lost_decline", label: "demoLostDeclined" },
] as const satisfies { action: string; label: Key }[];
type DemoAnswer = (typeof ANSWERS)[number]["action"];

/** Stands where a real terminal or bank would answer. */
export function DemoAnswers({
  busy,
  onAnswer,
}: {
  busy: boolean;
  onAnswer: (answer: DemoAnswer) => void;
}) {
  const { t } = useI18n();
  return (
    <div
      data-testid="demo-answers"
      className="mb-3 shrink-0 rounded-[0.8rem] border border-dashed border-warn/55 bg-warn-soft/60 px-3 pt-2 pb-2.5 text-warn"
    >
      <p className="mb-1.5 text-[0.95rem] leading-snug font-bold">{t("demoPanel")}</p>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        {ANSWERS.map(({ action, label }) => (
          <button
            key={action}
            type="button"
            disabled={busy}
            onClick={() => onAnswer(action)}
            className="min-h-11 rounded-[0.65rem] border border-warn/35 bg-card px-1.5 py-1 text-[0.92rem] leading-tight font-bold text-foreground outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-55"
          >
            {t(label)}
          </button>
        ))}
      </div>
    </div>
  );
}
