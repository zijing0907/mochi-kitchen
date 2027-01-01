import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { useState, type ComponentProps, type ReactNode } from "react";

import {
  MAX_MEETING_NOTE,
  type Before,
  type Decided,
  type Failure,
  type HandoverOrder,
} from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { CounterDialog, goButton, otherButton } from "../counter/dialog";
import { ManagerPin } from "../counter/ManagerPin";
import { Rows } from "../counter/Rows";
import { box, overlay, useFocusBack } from "../dialogs";
import { field, fieldLabel } from "../styles";
import { Choices, useChoice } from "./Choices";
import type { Approval, HandoverActions } from "./use-actions";
import { numberOf, useWords } from "./use-words";

type Action = { label: string; run: () => void };

/** A window that somebody has to answer before they go on, with one or two large buttons. */
function Window({
  title,
  note,
  wide = false,
  onClose,
  children,
}: {
  title: string;
  note: ReactNode;
  wide?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const focusBack = useFocusBack();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content
          onCloseAutoFocus={focusBack}
          className={cn(
            box,
            "top-1/2 -translate-y-1/2 rounded-[1.4rem] sm:p-7.5",
            wide ? "max-w-[36rem]" : "max-w-[33.75rem]",
          )}
        >
          <AlertDialog.Title className="text-[1.5rem] leading-tight font-extrabold tracking-tight">
            {title}
          </AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 text-[1.1rem] leading-snug text-muted-foreground">{note}</div>
          </AlertDialog.Description>
          {children}
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** `stay` is the way back; what usually comes next is on the right. */
function Say({
  title,
  children,
  stay,
  next,
  busy = false,
}: {
  title: string;
  children: ReactNode;
  stay: Action;
  next?: Action;
  busy?: boolean;
}) {
  return (
    <Window title={title} note={children} onClose={stay.run}>
      <div className="mt-5 flex flex-wrap gap-2.5">
        <AlertDialog.Cancel
          className={cn(next ? otherButton : goButton, "min-w-36 flex-1 basis-0 px-3")}
        >
          {stay.label}
        </AlertDialog.Cancel>
        {next && (
          <button
            type="button"
            disabled={busy}
            onClick={next.run}
            className={cn(goButton, "min-w-36 flex-1 basis-0 px-3")}
          >
            {next.label}
          </button>
        )}
      </div>
    </Window>
  );
}

/** Somebody handed it over before, so nobody hands over a second one. */
export function AlreadyDialog({
  number,
  before: { by, at, device, rider },
  again,
  onClose,
}: {
  number: string;
  before: Before;
  /** Goes on to look for another order, where somebody was doing that. */
  again?: Action | undefined;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const words = useWords();
  const values = { by: words.staff(by), time: words.clock(at), device: device ?? "" };
  if (rider !== null) {
    return (
      <Say
        title={words.say("alreadyHanded", { n: number })}
        stay={{ label: t("backToList"), run: onClose }}
      >
        {words.say(device ? "handedByOn" : "handedBy", { ...values, rider })} {t("dontGiveSecond")}
      </Say>
    );
  }
  return (
    <Say
      title={words.say("alreadyCollected", { n: number })}
      stay={{ label: t("close"), run: onClose }}
      {...(again && { next: again })}
    >
      {words.say(device ? "collectedByOn" : "collectedBy", values)} {t("dontGiveAnother")}
    </Say>
  );
}

/** What was found cannot be handed over here: it belongs to another branch, or to nobody any more. */
export function NotHereDialog({
  number,
  branch,
  again,
  onClose,
}: {
  number: string;
  /** Where it is; null for one that was cancelled. */
  branch: string | null;
  again: Action;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const words = useWords();
  return (
    <Say
      title={
        branch === null
          ? words.say("wasCancelled", { n: number })
          : words.say("otherBranchOrder", { n: branch })
      }
      stay={{ label: t("close"), run: onClose }}
      next={again}
    >
      {branch === null
        ? t("wasCancelledNote")
        : words.say("otherBranchOrderNote", { number, branch })}
    </Say>
  );
}

/** Somebody decided first, and that stays. */
function DecidedDialog({
  order,
  decided: { by, role, choice, at },
  onClose,
}: {
  order: HandoverOrder;
  decided: Decided;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const words = useWords();
  return (
    <Say
      title={words.say("alreadyDecided", { n: numberOf(order) })}
      stay={{ label: t("seeTheOrder"), run: onClose }}
    >
      {choice && at
        ? words.say("decidedByOther", {
            what: words.chose(
              choice,
              by ? words.whoAndRoleDid(by, role ?? null) : t("somebody"),
              order.failure?.refund?.amount ?? order.failure?.refundSen ?? 0,
            ),
            time: words.clock(at),
          })
        : t("decidedBefore")}
    </Say>
  );
}

/** The customer called back: a manager hears of it, and where the rider would find them. */
function CalledBackDialog({
  order,
  failure,
  busy,
  onSave,
  onClose,
}: {
  order: HandoverOrder;
  failure: Failure;
  busy: boolean;
  onSave: (meeting: string) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const words = useWords();
  const [meeting, setMeeting] = useState(failure.note ?? "");
  const name = words.nameOf(order);
  return (
    <CounterDialog
      title={words.say("theyCalledBack", { n: name })}
      note={words.say("meetingAsk", { n: name })}
      onClose={onClose}
      className="max-w-[33.75rem]"
    >
      <form
        className="mt-4 flex flex-1 flex-col"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(meeting.trim());
        }}
      >
        <label className={fieldLabel}>
          {t("meetingField")}
          <input
            autoFocus
            value={meeting}
            onChange={(event) => setMeeting(event.target.value)}
            maxLength={MAX_MEETING_NOTE}
            autoComplete="off"
            className={cn(field, "mt-1.5 h-13 bg-card px-4 font-normal")}
          />
        </label>
        <div className="mt-5 flex flex-wrap gap-2.5 max-sm:mt-auto">
          <button
            type="button"
            onClick={onClose}
            className={cn(otherButton, "min-w-36 flex-1 basis-0")}
          >
            {t("cancel")}
          </button>
          <button type="submit" disabled={busy} className={cn(goButton, "min-w-36 flex-1 basis-0")}>
            {t("noteIt")}
          </button>
        </div>
      </form>
    </CounterDialog>
  );
}

/** A manager comes to the cashier's tablet: first their PIN, then what they decide. Nobody is signed in or out. */
function ManagerDecides({
  order,
  failure,
  holdMinutes,
  actions,
}: {
  order: HandoverOrder;
  failure: Failure;
  holdMinutes: number;
  actions: HandoverActions;
}) {
  const { t } = useI18n();
  const words = useWords();
  const [approval, setApproval] = useState<Approval | null>(null);
  const choice = useChoice(failure);
  const { busy, close } = actions;
  if (approval === null) {
    return (
      <CounterDialog title={t("enterManagerPin")} onClose={close} className="max-w-[27rem]">
        <div className="mt-4">
          <ManagerPin
            note={t("approvesDecision")}
            approve={t("continueAction")}
            busy={busy}
            onPin={async (pin) => {
              const answer = await actions.approve(order, failure, pin);
              if (answer === null || "result" in answer) return answer;
              setApproval(answer);
              return null;
            }}
          />
        </div>
      </CounterDialog>
    );
  }
  return (
    <Window
      wide
      title={words.say("whatWith", { n: numberOf(order) })}
      note={words.whoAndRole(approval.name, approval.role)}
      onClose={close}
    >
      <Choices
        order={order}
        failure={failure}
        holdMinutes={holdMinutes}
        own={false}
        disabled={busy}
        state={choice}
        className="mt-4"
      />
      <div className="mt-4 flex flex-wrap gap-2.5">
        <AlertDialog.Cancel className={cn(otherButton, "min-w-32 flex-2 basis-0")}>
          {t("cancel")}
        </AlertDialog.Cancel>
        <button
          type="button"
          disabled={busy || choice.made === null}
          onClick={() =>
            choice.made &&
            void actions.decide(order, failure, { ...choice.made, by: approval }).then((done) => {
              if (done === "expired") setApproval(null);
            })
          }
          className={cn(goButton, "min-w-40 flex-3 basis-0")}
        >
          {t("confirmChoice")}
        </button>
      </div>
    </Window>
  );
}

/** A manager approves a refund with their own PIN, on their own page. */
export function RefundDialog({
  order,
  failure,
  busy,
  onPin,
  onClose,
}: {
  order: HandoverOrder;
  failure: Failure;
  busy: boolean;
  onPin: ComponentProps<typeof ManagerPin>["onPin"];
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const words = useWords();
  const amount = words.sen(failure.refundSen);
  return (
    <CounterDialog title={t("approveRefund")} onClose={onClose} className="max-w-[47.5rem]">
      <div className="mt-4 grid gap-x-6 gap-y-4 md:grid-cols-[minmax(0,1fr)_21rem]">
        <div className="min-w-0">
          <p className="rounded-[0.9rem] bg-[oklch(0.959_0.02_50)] px-4.5 py-3.5 text-[1.05rem] font-bold max-md:flex max-md:items-center max-md:justify-between max-md:gap-3 max-md:py-2">
            {words.say("refundForOrder", { n: numberOf(order) })}
            <strong className="block text-[2rem] leading-tight font-extrabold tracking-tight whitespace-nowrap tabular-nums">
              {amount}
            </strong>
          </p>
          <Rows
            lined
            className="mt-2 border-t-0 border-b"
            rows={[
              { label: t("paidOnline"), value: words.paid(order) },
              ...(order.fee > 0 ? [{ label: t("feeKeptRow"), value: words.fee(order) }] : []),
              {
                label: t("goesTo"),
                value: words.say("howTheyPaid", { n: words.nameOf(order) }),
              },
              { label: t("refundReason"), value: t("delivery_failed") },
            ]}
          />
        </div>
        <ManagerPin
          own
          note={t("approvesThisOnly")}
          approve={tn("approveAmount", amount)}
          busy={busy}
          onPin={onPin}
        />
      </div>
    </CounterDialog>
  );
}

/** Whatever the page has to say or to ask about an order before somebody goes on. */
export function HandoverDialogs({
  actions,
  orders,
  holdMinutes,
}: {
  actions: HandoverActions;
  /** How they stand now, which may not be how they stood when the window opened. */
  orders: readonly HandoverOrder[];
  holdMinutes: number;
}) {
  const { t } = useI18n();
  const words = useWords();
  const { notice, close, busy } = actions;
  if (!notice) return null;
  const order = orders.find(({ id }) => id === notice.order.id) ?? notice.order;
  const { rider, failure } = order;
  switch (notice.what) {
    case "already":
      return <AlreadyDialog number={numberOf(order)} before={notice.before} onClose={close} />;
    case "decided":
      return <DecidedDialog order={order} decided={notice.decided} onClose={close} />;
    case "mismatch":
      return (
        <Say
          title={t("keepItHere")}
          stay={{ label: t("checkAgain"), run: close }}
          next={{
            label: t("newRider"),
            run: () => void actions.replaceRider(order, "mismatch"),
          }}
          busy={busy}
        >
          {t("keepItHereNote")}
        </Say>
      );
    case "here":
      return (
        <Say
          title={words.say("isRiderHere", { n: words.riderOf(rider) })}
          stay={{ label: t("notHereYet"), run: close }}
          next={{ label: t("handToRider"), run: () => void actions.hand(order, true) }}
          busy={busy}
        >
          {t("isRiderHereNote")}
        </Say>
      );
    case "calledBack":
      return (
        failure && (
          <CalledBackDialog
            order={order}
            failure={failure}
            busy={busy}
            onSave={(meeting) => void actions.customerSaid(order, failure, "called_back", meeting)}
            onClose={close}
          />
        )
      );
    case "pin":
      return (
        failure && (
          <ManagerDecides
            key={failure.id}
            order={order}
            failure={failure}
            holdMinutes={holdMinutes}
            actions={actions}
          />
        )
      );
  }
}
