import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Bike, Check, CookingPot, LoaderCircle, Undo2 } from "lucide-react";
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

import type { HandResult, UndoResult } from "@/lib/handover";
import { collectPickup, undoHandover } from "@/lib/handover.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { openPresses, UNDO_MS, type KitchenResult } from "@/lib/kitchen";
import { undoKitchenReady } from "@/lib/kitchen.functions";
import { inTime } from "@/lib/load";
import { nextStep, type MoveResult, type OpenOrder, type StaffStep } from "@/lib/staff";
import { updateOrderStatus } from "@/lib/staff.functions";
import { useDesk } from "@/lib/staff-desk";
import { useMoment, useOrderName } from "@/lib/staff-label";
import type { Watched } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { useRequestId } from "./counter/use-request-id";
import { Ask } from "./dialogs";

/** How long a button says that it worked. The next step has to wait for that, so a second tap never takes it. */
const DONE_MS = 1_500;
/** Shorter where it can be taken back, because there is little time for that. */
const READY_MS = 700;
/** A tap this soon after something changed under the finger was meant for what was there before. */
export const SETTLE_MS = 400;

/** What is happening to an order: its next step is being saved, or was saved a moment ago. */
type Doing = { step: StaffStep | "undo"; saved: boolean };
type Steps = {
  doing: ReadonlyMap<string, Doing>;
  /** Takes an order a step further, and asks first where that matters. Or takes back that it is ready. */
  take: (watched: Watched, step: StaffStep | "undo") => void;
};
const StepsContext = createContext<Steps | null>(null);

export function useSteps(): Steps {
  const steps = useContext(StepsContext);
  if (!steps) throw new Error("useSteps must be used inside OrderSteps");
  return steps;
}

const TROUBLE: Record<Exclude<MoveResult | KitchenResult, "moved" | "done">, Key> = {
  changed: "orderChanged",
  too_late: "undoTooLate",
  forbidden: "notAllowed",
  not_found: "orderMoveFailed",
  failed: "orderMoveFailed",
  offline: "orderMoveFailed",
};
const isCollection = ({ mode }: OpenOrder, step: StaffStep) => step === "done" && mode !== "dinein";
/** Giving a pickup to its customer can be undone, as on the page for pickups and deliveries. */
const isHandover = ({ mode }: OpenOrder, step: StaffStep | "undo") =>
  step === "done" && mode === "pickup";
/** What became of that, in the words of the other steps. */
const asMove = ({ result }: HandResult): MoveResult => {
  if (result === "done") return "moved";
  if (result === "forbidden") return "forbidden";
  return result === "failed" || result === "offline" ? "failed" : "changed";
};

/** Takes orders further, one step at a time, wherever on the page that was asked for. */
export function OrderSteps({ children }: { children: ReactNode }) {
  const { t, tn } = useI18n();
  const { branchId, role, refresh, recheck } = useDesk();
  const orderName = useOrderName();
  const queryClient = useQueryClient();
  const update = useServerFn(updateOrderStatus);
  const takeBack = useServerFn(undoKitchenReady);
  const collect = useServerFn(collectPickup);
  const undoCollected = useServerFn(undoHandover);
  const requestId = useRequestId();
  /** How many were collected from here: the next time is another one, also for the same order. */
  const collected = useRef(0);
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

  /** For a few seconds after a pickup was given away. Until then its customer has heard nothing of it. */
  const undoCollection = useCallback(
    async (stepId: string) => {
      const answer = await inTime(undoCollected({ data: { stepId } })).catch(
        (): UndoResult => "failed",
      );
      if (answer === "undone") toast.success(t("undoneNow"));
      else if (answer === "failed" || answer === "offline") toast.error(t("counterNoAnswer"));
      else toast.error(t(answer === "forbidden" ? "notAllowed" : "undoNotNow"));
      await refresh();
    },
    [undoCollected, refresh, t],
  );

  /** Each is safe to send again: the same twice changes nothing. */
  const send = useCallback(
    async (
      order: OpenOrder,
      step: StaffStep | "undo",
      onHanded: (stepId: string) => void,
    ): Promise<MoveResult | KitchenResult> => {
      const { id, stations } = order;
      if (isHandover(order, step)) {
        const request = requestId([id, collected.current]);
        const answer = await collect({ data: { orderId: id, requestId: request, scan: null } });
        collected.current += 1;
        if (answer.result === "done") onHanded(answer.step.id);
        return asMove(answer);
      }
      if (step !== "undo") return update({ data: { id, status: step } });
      let result: KitchenResult = "done";
      for (const press of openPresses(stations)) {
        const one = await takeBack({ data: { orderId: id, press } });
        if (one !== "done") result = one;
      }
      return result;
    },
    [update, takeBack, collect, requestId],
  );

  const run = useCallback(
    async ({ order }: Watched, step: StaffStep | "undo") => {
      const { id, mode } = order;
      if (busy.current.has(id)) return;
      busy.current.add(id);
      show(id, { step, saved: false });
      try {
        let handed: string | null = null;
        const asked = send(order, step, (stepId) => (handed = stepId));
        const result = await inTime(asked).catch((reason: unknown) => {
          console.error("Could not move the order", reason);
          return "failed" as const;
        });
        // The staff member's own orders list shows the new status too.
        void queryClient.invalidateQueries({ queryKey: ["account"] });
        if (result === "done") {
          await refresh();
        } else if (result === "moved") {
          show(id, { step, saved: true });
          if (step === "done") {
            const stepId = handed;
            toast.success(tn(mode === "dinein" ? "nowServed" : "nowCollected", orderName(order)), {
              ...(stepId !== null && {
                duration: UNDO_MS,
                action: { label: t("undoReady"), onClick: () => void undoCollection(stepId) },
              }),
            });
          }
          const shown = step === "ready" ? READY_MS : DONE_MS;
          await Promise.all([refresh(), new Promise((resolve) => setTimeout(resolve, shown))]);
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
    [show, send, undoCollection, queryClient, refresh, recheck, orderName, t, tn],
  );

  // Whoever asked may have lost this branch or role since, and what they saw there with it.
  const by = `${branchId} ${role}`;
  const take = useCallback(
    (watched: Watched, step: StaffStep | "undo") => {
      if (step !== "undo" && (isCollection(watched.order, step) || watched.pace.stage === "later"))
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
          <p>{t(isHandover(order, step) ? "askPickedUpNote" : "askCollectedNote")}</p>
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
const LABELS: Record<StaffStep | "undo", Record<Place | "saved", Key>> = {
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
  undo: { row: "undoReady", card: "undoReady", details: "undoReady", saved: "undoReady" },
};
const ICONS = { preparing: CookingPot, ready: Check, done: Check, undo: Undo2 };
const SERVE = {
  row: "served",
  card: "markServed",
  details: "markServed",
  saved: "served",
} as const;

/** What staff do next with an order, or the way to where that is done. Nothing at all when it is not up to them. */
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
  const inDetails = place === "details";
  // In a list, what is to be started stands out from what is only to be finished.
  const main = step !== "undo" && (inDetails || (step === "preparing" && pace.stage !== "later"));
  const look = cn(
    "inline-flex shrink-0 items-center justify-center gap-2 rounded-[0.6rem] border border-primary font-bold outline-hidden transition-[filter,background-color] select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 aria-disabled:cursor-default",
    inDetails
      ? "h-14 rounded-xl px-5 text-[1.15rem] whitespace-nowrap"
      : "h-11 px-1.5 text-center text-[0.95rem] leading-tight",
    // A finger that just misses it must not open the order's details instead.
    place === "card" && "relative z-10 h-11.5 before:absolute before:-inset-2 before:content-['']",
    main
      ? "bg-primary text-primary-foreground hover:brightness-95 active:brightness-90"
      : "bg-card text-secondary-foreground hover:bg-secondary/40 active:bg-secondary",
    now?.saved && "border-good-soft bg-good-soft text-good",
    className,
  );
  if (!step)
    // Which rider gets it is checked on the page for that.
    return order.mode === "delivery" && order.status === "ready" && can("orders") ? (
      <Link
        to="/staff/orders/handover"
        search={{ at: order.id }}
        onClick={(event) => {
          if (!(guard?.(event.detail > 0) ?? true)) event.preventDefault();
        }}
        className={look}
      >
        {inDetails && <Bike aria-hidden="true" className="size-6" />}
        {t("handToRider")}
      </Link>
    ) : null;
  const label = step === "done" && order.mode === "dinein" ? SERVE : LABELS[step];
  const Icon = ICONS[step];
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
      className={look}
    >
      {now && !now.saved && (
        <LoaderCircle aria-hidden="true" className="size-5 animate-spin motion-reduce:hidden" />
      )}
      {now?.saved && <Check aria-hidden="true" className="size-5" strokeWidth={2.5} />}
      {!now && (inDetails || step === "undo") && (
        <Icon aria-hidden="true" className={inDetails ? "size-6" : "size-5"} />
      )}
      {t(label[now?.saved ? "saved" : place])}
    </button>
  );
}
