import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Banknote,
  Check,
  Clock,
  CreditCard,
  LoaderCircle,
  Mail,
  Nfc,
  Printer,
  QrCode,
  RefreshCw,
  TimerOff,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { LoadNote } from "@/components/LoadNote";
import { useNow } from "@/hooks/use-now";
import { useQrImage } from "@/hooks/use-qr-image";
import { isRunning, type CounterMethod } from "@/lib/counter";
import { unpaid, type CounterPayment, type PaymentAction } from "@/lib/counter-pay";
import { lookAtCounterPayment } from "@/lib/counter-pay.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { rmSen } from "@/lib/pickup";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

import { goButton, otherButton } from "./dialog";
import { DuePanel, useDue, type Due } from "./DuePanel";
import { DemoAnswers, MethodTiles, NoDue, PayPage, Pill, Stage } from "./PayParts";
import { Unclear } from "./Unclear";
import { useLeftOver, useOpenBills } from "./use-bills";

/** How often the server is asked how a payment is doing, besides whenever it rings. */
const WAITING_MS = 2_500;
const CHECKING_MS = 10_000;

/** What a payment is called when two people talk about it. */
export const paymentCode = (id: string): string => id.slice(0, 8).toUpperCase();

/** One payment, from the moment it runs until it is over. Everything it says comes from the server. */
export function PaymentView({
  id,
  started,
  onAgain,
}: {
  id: string;
  /** What starting it answered, so there is nothing to wait for. */
  started: CounterPayment | null;
  /** No money was taken: choose again, or try this at once. */
  onAgain: (payment: CounterPayment, method: CounterMethod) => void;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { can, refresh } = useDesk();
  const { order, start } = useTill();
  const look = useServerFn(lookAtCounterPayment);
  const query = useBranchData(
    `payment ${id}`,
    can("payments"),
    () => look({ data: { id, action: "look" } }),
    {
      everyMs: (payment) =>
        payment?.state === "waiting"
          ? WAITING_MS
          : payment?.state === "checking"
            ? CHECKING_MS
            : false,
    },
  );
  const load = useLoad(query);
  const [said, setSaid] = useState(started);
  const payment =
    [query.data, said].filter((one) => !!one && one.id === id).sort((a, b) => b!.now - a!.now)[0] ??
    null;
  const [busy, setBusy] = useState(false);
  const act = async (action: PaymentAction) => {
    setBusy(true);
    try {
      const answer = await inTime(look({ data: { id, action } }));
      if (answer) setSaid(answer);
    } catch {
      toast.error(t("counterNoAnswer"));
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  // The order that was open here is paid for, so the next one can start.
  const isHere = payment !== null && payment.cartId === order.id;
  const done = payment?.state === "paid" && isHere;
  useEffect(() => {
    if (done) start();
  }, [done, start]);

  const due = useDueOf(payment);
  if (!payment) {
    return (
      <PayPage onBack={() => void navigate({ to: "/staff/cashier" })} due={<NoDue />}>
        {query.data === null ? (
          <p className="m-auto text-center text-muted-foreground">{t("paymentGone")}</p>
        ) : (
          <LoadNote load={load} failed={t("paymentFailedLoad")} className="m-auto" />
        )}
      </PayPage>
    );
  }
  const { state, method } = payment;
  const panel = due ? (
    <DuePanel
      due={due.due}
      state={state === "paid" ? "paid" : state === "checking" ? "checking" : "open"}
      method={method}
    />
  ) : (
    <NoDue />
  );
  if (state === "paid") {
    return (
      <PayPage due={panel}>
        <Complete
          payment={payment}
          onDone={() =>
            void (due?.stillOpen
              ? navigate({ to: "/staff/cashier/bills", search: { table: due.stillOpen } })
              : navigate({ to: "/staff/cashier" }))
          }
        />
      </PayPage>
    );
  }
  if (isRunning(state)) {
    return (
      <PayPage due={panel}>
        {state === "checking" ? (
          <Checking
            payment={payment}
            lookedAt={query.isFetching ? null : query.dataUpdatedAt}
            onCheck={() => void query.refetch()}
          />
        ) : (
          <Waiting payment={payment} busy={busy} onAct={(action) => void act(action)} />
        )}
      </PayPage>
    );
  }
  return (
    <Over
      payment={payment}
      panel={panel}
      // The items of a takeaway order are only on the tablet where it is open.
      again={payment.cartId === null || isHere ? (next) => onAgain(payment, next) : null}
    />
  );
}

/** What the left side says about it: from the receipt once it is paid, before that from the bills or the order. */
function useDueOf(payment: CounterPayment | null): {
  due: Due;
  /** The table where somebody still has to pay. */
  stillOpen: string | null;
} | null {
  const { t } = useI18n();
  const { order, member, coupon } = useTill();
  const { ofBills, ofCart, ofReceipt } = useDue();
  const leftOver = useLeftOver();
  const tables = useOpenBills().data?.tables;
  if (!payment) return null;
  const { bills: ids, state, takeaway, cartId } = payment;
  const table = tables?.find(({ bills }) => bills.some(({ id }) => ids.includes(id)));
  const paid = state === "paid";
  const others = table ? unpaid(table.bills).filter(({ id }) => !ids.includes(id)) : [];
  const stillOpen = others.length > 0 ? table!.id : null;
  if (paid) {
    const numbers = new Map(
      table?.bills.flatMap(({ no, orders }) => orders.map(({ id }) => [id, no] as const)),
    );
    return { due: ofReceipt(payment, numbers, leftOver(others, true)), stillOpen };
  }
  if (takeaway) {
    const here = cartId === order.id;
    const name = here ? (member?.name ?? (order.name || null)) : null;
    return { due: ofCart(takeaway, name, here ? coupon : null), stillOpen: null };
  }
  const bills = table?.bills.filter(({ id }) => ids.includes(id)) ?? [];
  if (!table || bills.length === 0) {
    const nothing = { parts: [], subtotal: 0, discount: 0, coupon: null, leftOver: null };
    return { due: { title: t("payment"), ...nothing, amount: payment.amount }, stillOpen: null };
  }
  return { due: ofBills(table.tableNo, bills, leftOver(others)), stillOpen };
}

function Waiting({
  payment: { id, method, amount, endsAt, now: serverNow },
  busy,
  onAct,
}: {
  payment: CounterPayment;
  busy: boolean;
  onAct: (action: PaymentAction) => void;
}) {
  const { t, tn } = useI18n();
  // This tablet's clock can be wrong; the server's says how much time was left when it answered.
  const [seen, setSeen] = useState({ serverNow, at: Date.now() });
  if (seen.serverNow !== serverNow) setSeen({ serverNow, at: Date.now() });
  const here = useNow(500);
  const passed = here === null ? 0 : Math.max(0, here - seen.at);
  const left = Math.max(0, Math.ceil(((endsAt ?? serverNow) - serverNow - passed) / 1000));
  const image = useQrImage(method === "duitnow" ? `MOCHI-DEMO|${id}|${rmSen(amount)}` : null);
  return (
    <>
      <MethodTiles method={method} locked />
      {method === "duitnow" ? (
        <div className="flex flex-1 flex-col items-center justify-center py-4 text-center text-[1.05rem] text-muted-foreground">
          <div className="size-[min(12rem,60vw)] rounded-[1.1rem] border border-[oklch(0.83_0.018_48)] bg-white p-3">
            {image && <img src={image} alt={t("duitnow")} className="size-full" />}
          </div>
          <h2 className="mt-3 text-[1.75rem] leading-tight font-extrabold tracking-tight text-foreground">
            {tn("scanToPay", rmSen(amount))}
          </h2>
          <p>{t("scanToPayHint")}</p>
          <Pill icon={Clock}>
            {tn("waitingQr", `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`)}
          </Pill>
        </div>
      ) : (
        <Stage icon={Nfc} title={t("waitingCard")}>
          <p className="max-w-80 text-balance">{t("waitingCardHint")}</p>
          <Pill icon={LoaderCircle}>{tn("sentToTerminal", rmSen(amount))}</Pill>
        </Stage>
      )}
      <DemoAnswers busy={busy} onAnswer={onAct} />
      <button
        type="button"
        disabled={busy}
        onClick={() => onAct("cancel")}
        className={cn(otherButton, "w-full shrink-0")}
      >
        {t("cancelPayment")}
      </button>
    </>
  );
}

function Checking({
  payment: { id, amount, method, startedAt },
  lookedAt,
  onCheck,
}: {
  payment: CounterPayment;
  /** null while it is being looked at. */
  lookedAt: number | null;
  onCheck: () => void;
}) {
  const { t } = useI18n();
  const now = useNow(500);
  const seconds =
    lookedAt === null || now === null
      ? null
      : Math.max(1, Math.ceil((lookedAt + CHECKING_MS - now) / 1000));
  return (
    <Unclear
      note={t("checkingNote")}
      seconds={seconds}
      onCheck={onCheck}
      facts={{ amount, method, startedAt, code: paymentCode(id) }}
    />
  );
}

type Ending = { icon: LucideIcon; title: Key; note: Key | null };
const ENDINGS: Record<
  "declined" | "expired" | "cancelled",
  Record<Exclude<CounterMethod, "cash">, Ending>
> = {
  declined: {
    card: { icon: CreditCard, title: "cardDeclined", note: "cardDeclinedNote" },
    duitnow: { icon: QrCode, title: "qrDeclined", note: "qrDeclinedNote" },
  },
  expired: {
    card: { icon: TimerOff, title: "cardExpired", note: "cardExpiredNote" },
    duitnow: { icon: TimerOff, title: "qrExpired", note: "qrExpiredNote" },
  },
  cancelled: {
    card: { icon: CreditCard, title: "paymentCancelled", note: null },
    duitnow: { icon: QrCode, title: "paymentCancelled", note: null },
  },
};
/** No money was taken, so it can be tried again in any way. */
function Over({
  payment,
  panel,
  again,
}: {
  payment: CounterPayment;
  panel: ReactNode;
  again: ((method: CounterMethod) => void) | null;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const card = payment.method !== "duitnow";
  const state =
    payment.state === "declined" || payment.state === "expired" ? payment.state : "cancelled";
  const { icon, title, note } = ENDINGS[state][card ? "card" : "duitnow"];
  // Whoever cancels it wants to choose again.
  const goOn = state === "cancelled" ? again : null;
  useEffect(() => {
    if (!goOn) return;
    toast(t("paymentCancelled"));
    goOn("cash");
    // Once, for the payment that was cancelled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const back = () => void navigate({ to: "/staff/cashier" });
  return (
    <PayPage onBack={() => (again ? again("cash") : back())} due={panel}>
      <Stage icon={icon} tone="bad" title={t(title)}>
        {note && <p>{t(note)}</p>}
        {note && <p className="font-bold text-foreground">{t("noMoneyTaken")}</p>}
        {!again && <p className="mt-3 max-w-96 text-balance">{t("payElsewhere")}</p>}
      </Stage>
      {again ? (
        <div className="grid shrink-0 grid-cols-2 gap-2.5">
          <button type="button" onClick={() => again("cash")} className={otherButton}>
            <Banknote aria-hidden="true" className="size-5.5 shrink-0" />
            {t("payByCash")}
          </button>
          <button
            type="button"
            onClick={() => again(card ? "duitnow" : "card")}
            className={otherButton}
          >
            {card ? (
              <QrCode aria-hidden="true" className="size-5.5 shrink-0" />
            ) : (
              <CreditCard aria-hidden="true" className="size-5.5 shrink-0" />
            )}
            {t(card ? "payByQr" : "payByCard")}
          </button>
          <button
            type="button"
            onClick={() => again(card ? "card" : "duitnow")}
            className={cn(goButton, "col-span-2 h-15")}
          >
            <RefreshCw aria-hidden="true" className="size-5.5 shrink-0" />
            {t(card ? "tryCardAgain" : "tryQrAgain")}
          </button>
        </div>
      ) : (
        <button type="button" onClick={back} className={cn(goButton, "h-15 w-full shrink-0")}>
          {t("backToCashier")}
        </button>
      )}
    </PayPage>
  );
}

function Complete({ payment, onDone }: { payment: CounterPayment; onDone: () => void }) {
  const { t, tn, fill } = useI18n();
  const navigate = useNavigate();
  const { id, amount, method, received, change, receipt, members } = payment;
  const receiptPage = (way: "print" | "email") =>
    void navigate({
      to: "/staff/cashier/receipt/$paymentId",
      params: { paymentId: id },
      search: { way },
    });
  const earned = (receipt?.bills ?? []).flatMap(({ points, orders }) =>
    points && points.earned > 0 ? [{ ...points, name: members?.[orders[0]?.id ?? ""] }] : [],
  );
  return (
    <>
      <Stage icon={Check} tone="good" title={t("paymentComplete")}>
        {change ? (
          <div className="mt-3 w-full rounded-[1.1rem] bg-warn-soft px-4 pt-4 pb-5 text-warn">
            <p className="text-[1.25rem] font-bold">{t("giveChange")}</p>
            <p
              data-testid="give-change"
              className="text-[clamp(3rem,14vw,4.6rem)] leading-tight font-extrabold tracking-tight text-foreground tabular-nums"
            >
              {rmSen(change)}
            </p>
          </div>
        ) : null}
        <p className="mt-2.5">
          {method === "cash"
            ? fill("receivedCash", { received: rmSen(received ?? amount), amount: rmSen(amount) })
            : `${t(method === "card" ? "paidByCard" : "paidByQr")}: ${rmSen(amount)}`}
        </p>
        {earned.map(({ earned, balance, name }, at) => (
          <p
            key={at}
            data-testid="earned"
            className="mt-3 flex w-full items-center gap-4 rounded-[0.9rem] border border-line px-4 py-3 text-left"
          >
            <span className="min-w-0 flex-1 leading-snug">
              <span className="block font-bold text-foreground">
                {name ? tn("earnedPoints", name) : t("memberEarned")}
              </span>
              {balance !== null && (
                <span className="block text-[0.97rem]">{tn("balanceNow", balance)}</span>
              )}
            </span>
            <strong className="text-[1.5rem] font-extrabold text-good tabular-nums">
              +{earned}
            </strong>
          </p>
        ))}
      </Stage>
      <div className="grid shrink-0 grid-cols-2 gap-2.5">
        <button type="button" onClick={() => receiptPage("print")} className={otherButton}>
          <Printer aria-hidden="true" className="size-5.5 shrink-0" />
          {t("printTheReceipt")}
        </button>
        <button type="button" onClick={() => receiptPage("email")} className={otherButton}>
          <Mail aria-hidden="true" className="size-5.5 shrink-0" />
          {t("emailReceipt")}
        </button>
        <button type="button" onClick={onDone} className={cn(goButton, "col-span-2 h-15")}>
          {t("doneAction")}
        </button>
      </div>
    </>
  );
}
