import { createFileRoute, Navigate, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { toast } from "sonner";

import { LoadNote } from "@/components/LoadNote";
import { BillsChangedDialog } from "@/components/staff/counter/BillsChangedDialog";
import { Charge } from "@/components/staff/counter/Charge";
import { useDue } from "@/components/staff/counter/DuePanel";
import { PaymentView } from "@/components/staff/counter/PaymentView";
import { NoDue, PayPage } from "@/components/staff/counter/PayParts";
import { useLeftOver, useOpenBills } from "@/components/staff/counter/use-bills";
import { useRefusal } from "@/components/staff/counter/use-order-actions";
import { cartCount } from "@/lib/cart";
import type { CounterMethod } from "@/lib/counter";
import {
  billChanges,
  unpaid,
  type CounterBill,
  type CounterPayment,
  type StartResult,
} from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useDesk } from "@/lib/staff-desk";
import { useTill } from "@/lib/till";

/** `bills` are to be paid now; without them it is the open takeaway order. `payment` is one that has started. */
export const Route = createFileRoute("/_authenticated/staff/cashier/pay")({
  validateSearch: ({
    bills,
    payment,
  }: Record<string, unknown>): { bills?: string[]; payment?: string } => ({
    ...(Array.isArray(bills) && { bills: bills.filter((id) => typeof id === "string") }),
    ...(typeof payment === "string" && { payment }),
  }),
  component: Pay,
});

type Refused = Exclude<StartResult, { result: "started" }>;
/** What both kinds of payment have in common: how it starts, and what happens then. */
type Flow = {
  first: CounterMethod;
  onStarted: (payment: CounterPayment) => void;
  /** Somebody is taking the money already, or has: that payment is shown instead. */
  onBusy: (paymentId: string) => void;
};

function Pay() {
  const { bills, payment } = Route.useSearch();
  const navigate = useNavigate();
  const { refresh } = useDesk();
  // Known here before the address says so.
  const [started, setStarted] = useState<CounterPayment | null>(null);
  const [first, setFirst] = useState<CounterMethod>("cash");
  const [ended, setEnded] = useState<string | null>(null);
  const show = (id: string) =>
    void navigate({ to: "/staff/cashier/pay", search: { payment: id }, replace: true });

  const id = payment ?? started?.id;
  if (id) {
    return (
      <PaymentView
        key={id}
        id={id}
        started={started}
        onAgain={(over, method) => {
          // First everything that it kept has to be free again: its bills, and the coupon.
          void refresh().then(() => {
            setStarted(null);
            setEnded(over.id);
            setFirst(method);
            void navigate({
              to: "/staff/cashier/pay",
              search: over.cartId ? {} : { bills: over.bills },
              replace: true,
            });
          });
        }}
      />
    );
  }
  const flow: Flow = {
    first,
    onStarted: (next) => {
      setStarted(next);
      void refresh();
      show(next.id);
    },
    onBusy: show,
  };
  return bills?.length ? <PayBills ids={bills} {...flow} /> : <PayOrder ended={ended} {...flow} />;
}

function PayBills({ ids, first, onStarted, onBusy }: Flow & { ids: string[] }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { ofBills } = useDue();
  const leftOver = useLeftOver();
  const refuse = useRefusal();
  const query = useOpenBills();
  const load = useLoad(query);
  const { refetch } = query;
  // What the page knew before says nothing about now: a round may have been added a moment ago.
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    void refetch().then(({ isSuccess }) => setChecked(isSuccess));
  }, [refetch]);
  const table = query.data?.tables.find(({ bills }) => bills.some(({ id }) => ids.includes(id)));
  const now = table?.bills.filter(({ id }) => ids.includes(id)) ?? [];
  /** The bills as the cashier agreed to charge them. */
  const [agreed, setAgreed] = useState<CounterBill[] | null>(null);
  const [starting, setStarting] = useState(false);
  const back = () =>
    void navigate({ to: "/staff/cashier/bills", search: table ? { table: table.id } : {} });

  const over = checked && !starting && (now.length < ids.length || now.some((b) => b.paidAt));
  const paying = now.find(({ payment }) => payment !== null)?.payment;
  useEffect(() => {
    if (!checked || starting) return;
    if (over) {
      toast.error(t("billNotOpen"));
      back();
    } else if (paying) onBusy(paying.id);
    // Only when one of these turns out differently.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked, starting, over, paying?.id]);

  if (!checked || !table || over || paying) {
    return (
      <PayPage onBack={back} due={<NoDue />}>
        <LoadNote load={load} failed={t("billsFailed")} className="m-auto" />
      </PayPage>
    );
  }
  if (!agreed) setAgreed(now);
  const seen = agreed ?? now;
  const changed = !starting && billChanges(seen, now) !== null;
  const others = unpaid(table.bills).filter(({ id }) => !ids.includes(id));
  return (
    <>
      <Charge
        // Another amount is another payment, so everything that was typed starts over.
        key={seen.map(({ id, total }) => `${id} ${total}`).join()}
        due={ofBills(table.tableNo, seen, leftOver(others))}
        what={{ bills: ids }}
        first={first}
        onBack={back}
        onAsking={setStarting}
        onStarted={onStarted}
        onRefused={(answer) => {
          if (answer.result === "busy") onBusy(answer.paymentId);
          else if (["changed", "gone", "paid"].includes(answer.result)) void refetch();
          else refuseCharge(refuse, answer);
        }}
      />
      {changed && (
        <BillsChangedDialog
          tableNo={table.tableNo}
          before={seen}
          now={now}
          onGo={() => setAgreed(now)}
          onClose={back}
        />
      )}
    </>
  );
}

/** The words for it are the same as when a round is sent. */
function refuseCharge(
  refuse: ReturnType<typeof useRefusal>,
  answer: Exclude<Refused, { result: "busy" }>,
) {
  if (answer.result === "unsold" || answer.result === "changed") return refuse(answer);
  const { result } = answer;
  return refuse({ result: result === "sent" || result === "short" ? "failed" : result });
}

/** The takeaway order that is open at this counter. It goes to the kitchen when it is paid. */
function PayOrder({
  ended,
  first,
  onStarted,
  onBusy,
}: Flow & {
  /** A payment that is over, whatever this page still thinks. */
  ended: string | null;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { ofCart } = useDue();
  const refuse = useRefusal();
  const { order, totals, member, coupon, trouble, soldOut, waiting, paying } = useTill();
  const [asking, setAsking] = useState(false);
  const back = () => void navigate({ to: "/staff/cashier" });
  if (paying && paying.id !== ended)
    return <Navigate to="/staff/cashier/pay" search={{ payment: paying.id }} replace />;
  if (waiting) {
    return (
      <PayPage onBack={back} due={<NoDue />}>
        <p role="status" className="m-auto text-center text-muted-foreground">
          {t("loading")}
        </p>
      </PayPage>
    );
  }
  const ready =
    order.mode === "takeaway" &&
    cartCount(order.lines) > 0 &&
    trouble === null &&
    soldOut.length === 0;
  // The cashier's page says what is in the way.
  if (!ready && !asking) return <Navigate to="/staff/cashier" replace />;
  return (
    <Charge
      due={ofCart(totals, member?.name ?? (order.name || null), coupon)}
      what={{ order }}
      first={first}
      onBack={back}
      onAsking={setAsking}
      onStarted={onStarted}
      onRefused={(answer) => {
        if (answer.result === "busy") return onBusy(answer.paymentId);
        refuseCharge(refuse, answer);
        back();
      }}
    />
  );
}
