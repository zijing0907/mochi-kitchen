import { useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Check, CookingPot, LoaderCircle } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { useI18n, type Key } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { nextStep, type MoveResult, type OpenOrder, type StaffStep } from "@/lib/staff";
import { updateOrderStatus } from "@/lib/staff.functions";
import { useDesk } from "@/lib/staff-desk";
import { useMoment, useOrderName } from "@/lib/staff-label";
import type { Watched } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { Ask } from "./dialogs";

/** How long a button says that it worked. The next step has to wait for that, so a second tap never takes it. */
const DONE_MS = 1_500;
/** A tap this soon after something changed under the finger was meant for what was there before. */
export const SETTLE_MS = 400;

/** What is happening to an order: its next step is being saved, or was saved a moment ago. */
type Doing = { step: StaffStep; saved: boolean };
type Steps = {
  doing: ReadonlyMap<string, Doing>;
  /** Takes an order a step further, and asks first where that matters. */
  take: (watched: Watched, step: StaffStep) => void;
};
const StepsContext = createContext<Steps | null>(null);

export function useSteps(): Steps {
  const steps = useContext(StepsContext);
  if (!steps) throw new Error("useSteps must be used inside OrderSteps");
  return steps;
}

const TROUBLE: Record<Exclude<MoveResult, "moved">, Key> = {
  changed: "orderChanged",
  forbidden: "notAllowed",
  not_found: "orderMoveFailed",
  failed: "orderMoveFailed",
};
const isCollection = ({ mode }: OpenOrder, step: StaffStep) => step === "done" && mode !== "dinein";

/** Takes orders further, one step at a time, wherever on the page that was asked for. */
export function OrderSteps({ children }: { children: ReactNode }) {
  const { t, tn } = useI18n();
  const { branchId, role, refresh, recheck } = useDesk();
  const orderName = useOrderName();
  const queryClient = useQueryClient();
  const update = useServerFn(updateOrderStatus);
  const [doing, setDoing] = useState<Steps["doing"]>(new Map());
  const [asked, setAsked] = useState<{ watched: Watched; step: StaffStep; by: string } | null>(
    null,
  );
  // Two taps can come before the page has drawn anything new.
  const busy = useRef(new Set<string>());

  const show = useCallback(
    (id: string, now: Doing | null) =>
      setDoing((before) => {
        const next = new Map(before);
        if (now) next.set(id, now);
        else next.delete(id);
        return next;
      }),
    [],
  );

  const run = useCallback(
    async ({ order }: Watched, step: StaffStep) => {
      const { id, mode } = order;
      if (busy.current.has(id)) return;
      busy.current.add(id);
      show(id, { step, saved: false });
      try {
        // Safe to send again: the same step twice changes nothing.
        const result = await inTime(update({ data: { id, status: step } })).catch(
          (reason: unknown): MoveResult => {
            console.error("Could not move the order", reason);
            return "failed";
          },
        );
        // The staff member's own orders list shows the new status too.
        void queryClient.invalidateQueries({ queryKey: ["account"] });
        if (result === "moved") {
          show(id, { step, saved: true });
          if (step === "done")
            toast.success(tn(mode === "dinein" ? "nowServed" : "nowCollected", orderName(order)));
          await Promise.all([refresh(), new Promise((resolve) => setTimeout(resolve, DONE_MS))]);
        } else {
          toast.error(t(navigator.onLine ? TROUBLE[result] : "staffOffline"));
          if (result === "forbidden") recheck();
          await refresh();
        }
      } finally {
        busy.current.delete(id);
        show(id, null);
      }
    },
    [show, update, queryClient, refresh, recheck, orderName, t, tn],
  );

  // Whoever asked may have lost this branch or role since, and what they saw there with it.
  const by = `${branchId} ${role}`;
  const take = useCallback(
    (watched: Watched, step: StaffStep) => {
      if (isCollection(watched.order, step) || watched.pace.stage === "later")
        setAsked({ watched, step, by });
      else void run(watched, step);
    },
    [run, by],
  );
  const steps = useMemo(() => ({ doing, take }), [doing, take]);

  return (
    <StepsContext.Provider value={steps}>
      {children}
      {asked?.by === by && (
        <AskFirst
          {...asked}
          onStay={() => setAsked(null)}
          onGo={() => {
            setAsked(null);
            void run(asked.watched, asked.step);
          }}
        />
      )}
    </StepsContext.Provider>
  );
}

/** Before an order is over for good, or is made hours too early. */
function AskFirst({
  watched: { order, pace },
  step,
  onStay,
  onGo,
}: {
  watched: Watched;
  step: StaffStep;
  onStay: () => void;
  onGo: () => void;
}) {
  const { t, tn } = useI18n();
  const orderName = useOrderName();
  const moment = useMoment();
  const [now] = useState(() => Date.now());
  const collected = isCollection(order, step);
  return (
    <Ask
      title={tn(collected ? "askCollected" : "askEarly", orderName(order))}
      stay={t("notYet")}
      onStay={onStay}
      actions={[{ label: t(collected ? "confirmCollection" : "startPreparing"), run: onGo }]}
    >
      {collected ? (
        <>
          {order.desk?.customerName && (
            <p className="font-bold text-foreground">{order.desk.customerName}</p>
          )}
          <p>{t("askCollectedNote")}</p>
        </>
      ) : (
        <p>
          {tn("askEarlyFor", moment(order.collectAt!, now))}{" "}
          {tn("askEarlyFrom", moment(pace.startAt!, now))}
        </p>
      )}
    </Ask>
  );
}

/** In a narrow list, on an order's card, or in its details. */
type Place = "row" | "card" | "details";
const LABELS: Record<StaffStep, Record<Place | "saved", Key>> = {
  preparing: {
    row: "startPreparing",
    card: "startPreparing",
    details: "startPreparing",
    saved: "stepStarted",
  },
  ready: { row: "markReady", card: "markReady", details: "markReady", saved: "readyState" },
  done: {
    row: "stepCollected",
    card: "markCollected",
    details: "confirmCollection",
    saved: "stepCollected",
  },
};
const SERVE = {
  row: "served",
  card: "markServed",
  details: "markServed",
  saved: "served",
} as const;

/** What staff do next with an order: nothing at all when that is not up to them. */
export function StepButton({
  watched,
  place = "row",
  guard,
  className,
}: {
  watched: Watched;
  place?: Place;
  /** Lets a tap through or not: false right after a list has moved under the finger. */
  guard?: (byHand: boolean) => boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const { can } = useDesk();
  const { doing, take } = useSteps();
  const { order, pace } = watched;
  const now = doing.get(order.id);
  const step = now?.step ?? nextStep(order, can);
  // Somebody else may take the order further just as the finger comes down.
  const says = useRef({ step, since: -SETTLE_MS });
  useEffect(() => {
    if (says.current.step !== step) says.current = { step, since: performance.now() };
  }, [step]);
  if (!step) return null;
  const label = step === "done" && order.mode === "dinein" ? SERVE : LABELS[step];
  const inDetails = place === "details";
  // In a list, what is to be started stands out from what is only to be finished.
  const main = inDetails || (step === "preparing" && pace.stage !== "later");
  const Icon = step === "preparing" ? CookingPot : Check;
  return (
    <button
      type="button"
      // Not `disabled`: that would take the focus away from whoever works with a keyboard.
      aria-disabled={now !== undefined}
      aria-busy={now?.saved === false}
      onClick={(event) => {
        const byHand = event.detail > 0;
        const early = byHand && performance.now() - says.current.since < SETTLE_MS;
        if (!now && !early && (guard?.(byHand) ?? true)) take(watched, step);
      }}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-2 rounded-[0.6rem] border border-primary font-bold outline-hidden transition-[filter,background-color] select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-default",
        inDetails
          ? "h-14 rounded-xl px-5 text-[1.15rem] whitespace-nowrap"
          : "h-11 px-1.5 text-[0.95rem] leading-tight",
        // A finger that just misses it must not open the order's details instead.
        place === "card" &&
          "relative z-10 h-11.5 before:absolute before:-inset-2 before:content-['']",
        main
          ? "bg-primary text-primary-foreground hover:brightness-95 active:brightness-90"
          : "bg-card text-secondary-foreground hover:bg-secondary/40 active:bg-secondary",
        now?.saved && "border-good-soft bg-good-soft text-good",
        className,
      )}
    >
      {now && !now.saved && (
        <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:hidden" />
      )}
      {now?.saved && <Check aria-hidden="true" className="size-5" strokeWidth={2.5} />}
      {!now && inDetails && <Icon aria-hidden="true" className="size-6" />}
      {t(label[now?.saved ? "saved" : place])}
    </button>
  );
}
