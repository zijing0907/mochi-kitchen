import * as Dialog from "@radix-ui/react-dialog";
import { Link } from "@tanstack/react-router";
import {
  ArrowLeft,
  Ban,
  Banknote,
  Bike,
  CalendarClock,
  Copy,
  CreditCard,
  Ellipsis,
  MapPin,
  PackageCheck,
  Phone,
  ReceiptText,
  StickyNote,
  Undo2,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { formatAddress } from "@/lib/delivery";
import { isOut } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { useLoad, type Load } from "@/lib/load";
import { useStatusLabel } from "@/lib/order-label";
import { isBilled } from "@/lib/order-types";
import { rm, rmSen } from "@/lib/pickup";
import {
  canCancelItems,
  canRefund,
  hasReceipt,
  isOpen,
  moneyOf,
  type CustomerBill,
  type OpenOrder,
  type OrderDetails,
} from "@/lib/staff";
import { useCustomerBill, useDesk, useOrderDetails } from "@/lib/staff-desk";
import {
  useBranchLabel,
  useClock,
  useModeLabel,
  useMoment,
  useOrderName,
  usePaceText,
} from "@/lib/staff-label";
import type { Watched } from "@/lib/staff-watch";
import { useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

import { CancelItemsDialog } from "./CancelItemsDialog";
import { useTakePayment } from "./counter/use-take-payment";
import { OrderLines, PaceIcon, PaidPill, StaffModeIcon, StatePill, TONES } from "./order-parts";
import { useOpenDetails } from "./OrderLink";
import { StepButton, useSteps } from "./OrderSteps";
import { SquareButton } from "./SquareButton";
import { mainButton, menu, menuItem, outlineButton } from "./styles";

/** How long a finished order stays open, so it can be seen that it worked. */
const FINISHED_MS = 1_200;

/** An order's details, coming in from the right on top of the page. */
export function OrderDrawer() {
  const { branchId, role, can } = useDesk();
  const { id, close } = useOpenDetails();
  const allowed = can("orders", "kitchen");
  const open = id !== undefined && allowed;
  // Another branch or role has other orders, so nothing of this one stays open.
  const place = `${branchId} ${role}`;
  const [openedAt, setOpenedAt] = useState(place);
  const moved = place !== openedAt;
  useEffect(() => {
    if (!moved) return;
    setOpenedAt(place);
    if (id) close();
  }, [moved, place, id, close]);
  // While it slides away it still shows what it did.
  const [shown, setShown] = useState(id);
  if (id && id !== shown) setShown(id);

  const panel = useRef<HTMLDivElement>(null);
  const focusBack = (event: Event) => {
    event.preventDefault();
    const row = document.querySelector<HTMLElement>(`[data-order="${shown}"]`);
    (row ?? document.querySelector("main"))?.focus();
  };
  return (
    <Dialog.Root open={open && !moved} onOpenChange={(next) => !next && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[oklch(0.202_0.039_44/0.525)] data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0 motion-reduce:animate-none print:hidden" />
        <Dialog.Content
          ref={panel}
          aria-describedby={undefined}
          data-testid="order-details"
          // The whole panel first, not the first button in it: that is what is read out.
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            panel.current?.focus();
          }}
          onCloseAutoFocus={focusBack}
          className="staff fixed inset-y-0 right-0 z-50 flex w-[clamp(27rem,40.7vw,36rem)] flex-col bg-card text-foreground shadow-2xl outline-hidden duration-200 data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=open]:animate-in data-[state=open]:slide-in-from-right motion-reduce:animate-none max-sm:w-full print:hidden"
        >
          {shown && <Details key={shown} id={shown} close={close} />}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Details({ id, close }: { id: string; close: () => void }) {
  const { t } = useI18n();
  const { can } = useDesk();
  const { watched, now, look } = useWatch();
  const query = useOrderDetails(id);
  const load = useLoad(query);
  const { doing } = useSteps();
  const [showsBill, setShowsBill] = useState(false);
  const [cancels, setCancels] = useState(false);

  // What the list knows already is there at once; the server's answer brings the rest.
  const details = query.data ?? null;
  const listed = query.data === undefined ? watched?.find(({ order }) => order.id === id) : null;
  const order = details ?? listed?.order;
  const current = order && now !== null ? look(order, now) : null;
  const withBill = order?.mode === "dinein" && can("payments");
  const billOpen = showsBill && withBill;
  const canCancel = order && order.branchId !== null && can("orders") && canCancelItems(order);

  const last = doing.get(id);
  const finished = last?.saved === true && last.step === "done";
  useEffect(() => {
    if (!finished) return;
    const timer = window.setTimeout(close, FINISHED_MS);
    return () => window.clearTimeout(timer);
  }, [finished, close]);

  return (
    <>
      <header className="flex h-[4.4rem] shrink-0 items-center gap-2.5 border-b border-line px-4 sm:px-6">
        {billOpen && (
          <SquareButton
            label={t("backToOrder")}
            icon={ArrowLeft}
            onClick={() => setShowsBill(false)}
          />
        )}
        <Dialog.Title className="min-w-0 flex-1 truncate text-[1.45rem] leading-tight font-extrabold tracking-tight">
          {t(billOpen ? "customerBill" : "orderDetails")}
        </Dialog.Title>
        {order && !billOpen && (
          <MoreMenu order={order} onCancel={canCancel ? () => setCancels(true) : null} />
        )}
        <Dialog.Close asChild>
          <SquareButton label={t("close")} icon={X} />
        </Dialog.Close>
      </header>
      {billOpen ? (
        <Bill orderId={id} branchId={order.branchId} />
      ) : current && now !== null ? (
        <OrderBody
          watched={current}
          now={now}
          details={details}
          load={load}
          onBill={withBill ? () => setShowsBill(true) : null}
        />
      ) : query.data === null ? (
        <p className="px-8 pt-16 text-center text-muted-foreground">{t("orderElsewhere")}</p>
      ) : (
        <LoadNote load={load} failed={t("orderLoadFailed")} />
      )}
      {cancels && order?.branchId && (
        <CancelItemsDialog
          order={order}
          branchId={order.branchId}
          onClose={() => setCancels(false)}
        />
      )}
    </>
  );
}

/** What there is to do about an order's payment, for whoever takes payments. */
function usePaid(order: OpenOrder) {
  const { can } = useDesk();
  const state = moneyOf(order);
  const may = can("payments");
  return {
    unpaid: may && state === "unpaid",
    receipt: may && hasReceipt(state),
    refund: may && canRefund(order),
  };
}
/** Whether it is handed over, or on its way, on the page for pickups and deliveries. */
const isOnline = ({ mode, ...order }: OpenOrder) =>
  (mode === "pickup" || mode === "delivery") && (isOpen(order) || isOut(order));
const PAPERS = {
  receipt: { to: "/staff/orders/$orderId/receipt", label: "receiptTitle", icon: ReceiptText },
  refund: { to: "/staff/orders/$orderId/refund", label: "refundTitle", icon: Undo2 },
} as const;

/** What else can be done with this order. */
function MoreMenu({
  order,
  onCancel,
}: {
  order: OpenOrder;
  /** Takes items off it; null when that cannot be done. */
  onCancel: (() => void) | null;
}) {
  const { t, tn } = useI18n();
  const { can } = useDesk();
  const paid = usePaid(order);
  const phone = order.desk?.customerPhone;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(order.orderNo);
      toast.success(t("copied"));
    } catch {
      toast.error(t("copyFailed"));
    }
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <SquareButton label={t("moreActions")} icon={Ellipsis} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className={cn(menu, "min-w-60")}>
        <DropdownMenuItem className={menuItem} onSelect={() => void copy()}>
          <Copy aria-hidden="true" />
          {t("copyOrderNo")}
        </DropdownMenuItem>
        {phone && (
          <DropdownMenuItem asChild className={menuItem}>
            <a href={`tel:${phone}`}>
              <Phone aria-hidden="true" />
              {tn("callCustomer", phone)}
            </a>
          </DropdownMenuItem>
        )}
        {can("orders") && isOnline(order) && (
          <DropdownMenuItem asChild className={menuItem}>
            <Link to="/staff/orders/handover" search={{ at: order.id }}>
              <PackageCheck aria-hidden="true" />
              {t("handoverPage")}
            </Link>
          </DropdownMenuItem>
        )}
        {onCancel && (
          <DropdownMenuItem className={menuItem} onSelect={onCancel}>
            <Ban aria-hidden="true" />
            {t("cancelItems")}
          </DropdownMenuItem>
        )}
        {/* Once there is nothing left to do for it, they stand below the order. */}
        {isOpen(order) &&
          (["receipt", "refund"] as const)
            .filter((one) => paid[one])
            .map((one) => {
              const { to, label, icon: Icon } = PAPERS[one];
              return (
                <DropdownMenuItem key={one} asChild className={menuItem}>
                  <Link to={to} params={{ orderId: order.id }}>
                    <Icon aria-hidden="true" />
                    {t(label)}
                  </Link>
                </DropdownMenuItem>
              );
            })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const scroller = "min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6";

function OrderBody({
  watched,
  now,
  details,
  load,
  onBill,
}: {
  watched: Watched;
  now: number;
  /** The server's own answer; null until it is there. */
  details: OrderDetails | null;
  load: Load;
  /** Opens the customer's whole bill; null where there is none to open. */
  onBill: (() => void) | null;
}) {
  const { t, tn } = useI18n();
  const { can } = useDesk();
  const orderName = useOrderName();
  const modeLabel = useModeLabel();
  const branchLabel = useBranchLabel();
  const { order, pace } = watched;
  const open = isOpen(order);
  const sort = [modeLabel(order.mode), order.round !== null && tn("round", order.round)]
    .filter(Boolean)
    .join(", ");
  const items = order.lines.reduce((sum, { qty }) => sum + qty, 0);
  const money = details?.money;
  const { doing } = useSteps();
  // The last step says that it worked, also when the order is over with it.
  const working = open || doing.has(order.id);
  const paid = usePaid(order);
  const takePayment = useTakePayment();
  const { billId } = order;
  return (
    <>
      <div className={scroller}>
        <div className="flex min-h-full flex-col pt-5 pb-4">
          <StaleNote load={load} className="mb-4" />
          <div className="flex items-start gap-3.5">
            <StaffModeIcon mode={order.mode} className="mt-1.5 size-7" />
            <div className="min-w-0 flex-1">
              <h3 className="text-[1.75rem] leading-9 font-extrabold tracking-tight break-words">
                {orderName(order)}
              </h3>
              <p className="mt-0.5 leading-snug text-muted-foreground">
                {sort}
                {order.branchId && ` · ${branchLabel(order.branchId)}`}
              </p>
              <p className="leading-snug text-muted-foreground">
                {t("orderNo")} #{order.orderNo}
              </p>
            </div>
            <StatePill
              order={order}
              later={pace.stage === "later"}
              className="mt-1 h-8 px-4 text-[0.95rem]"
            />
          </div>

          <PaceBox watched={watched} details={details} now={now} />
          {order.remarks && (
            <Box icon={StickyNote} className="bg-warn-soft" iconClass="text-warn">
              <p className="text-[0.95rem] font-bold">{t("customerNote")}</p>
              <p className="text-[1.05rem] break-words whitespace-pre-line">{order.remarks}</p>
            </Box>
          )}
          <Customer order={order} details={details} now={now} />

          <h4 className="mt-6 flex items-baseline gap-2 border-b border-line pb-2 text-[1.2rem] font-extrabold">
            {t("itemsTitle")}
            <span className="text-[1.05rem] font-normal text-muted-foreground">{items}</span>
          </h4>
          <OrderLines
            lines={order.lines}
            made={order.made}
            {...(can("orders") && {
              priceOf: (line) => money?.prices[line.key] ?? null,
            })}
          />
          {can("orders") && (
            <div className="mt-auto pt-6">
              {money ? (
                <Money order={order} money={money} />
              ) : load.state === "loading" ? (
                <div className="h-20 animate-pulse rounded-xl bg-muted" />
              ) : (
                <LoadNote load={load} failed={t("orderLoadFailed")} className="py-4" />
              )}
            </div>
          )}
        </div>
      </div>
      <Actions>
        {onBill && (
          <button type="button" onClick={onBill} className={sideAction}>
            {t("viewBill")}
          </button>
        )}
        {working ? (
          <StepButton watched={watched} place="details" className="flex-[1.4]" />
        ) : isOnline(order) ? (
          // Its rider has it, and whatever becomes of it is looked after there.
          can("orders") && (
            <Link to="/staff/orders/handover" search={{ at: order.id }} className={mainAction}>
              <PackageCheck aria-hidden="true" className="size-6" />
              {t("handoverPage")}
            </Link>
          )
        ) : paid.unpaid && billId ? (
          <button
            type="button"
            onClick={() => takePayment({ bills: [billId] }, order.branchId)}
            className={mainAction}
          >
            <Banknote aria-hidden="true" className="size-6" />
            {t("takePayment")}
          </button>
        ) : (
          (["refund", "receipt"] as const)
            .filter((one) => paid[one])
            .map((one) => (
              <Link
                key={one}
                to={PAPERS[one].to}
                params={{ orderId: order.id }}
                className={sideAction}
              >
                {t(PAPERS[one].label)}
              </Link>
            ))
        )}
      </Actions>
    </>
  );
}

const mainAction = cn(mainButton, "h-14 flex-[1.4] px-5 text-[1.15rem]");
const sideAction = cn(
  outlineButton,
  "h-14 flex-1 px-3 text-[1.1rem] text-secondary-foreground active:bg-secondary",
);
/** Always in reach below what scrolls, and gone when there is nothing to do. */
const Actions = ({ children }: { children: ReactNode }) => (
  <footer className="flex shrink-0 gap-3 border-t border-line px-4 pt-3.5 pb-[max(0.9rem,env(safe-area-inset-bottom))] empty:hidden sm:px-6">
    {children}
  </footer>
);

function Box({
  icon: Icon,
  className,
  iconClass,
  children,
}: {
  icon: LucideIcon;
  className?: string;
  iconClass?: string;
  children: ReactNode;
}) {
  return (
    <div className={cn("mt-2.5 flex gap-3 rounded-xl bg-muted px-4 py-3", className)}>
      <Icon aria-hidden="true" className={cn("mt-0.5 size-5.5 shrink-0", iconClass)} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/** How long it has been, or how it ended. */
function PaceBox({
  watched: { order, pace },
  details,
  now,
}: {
  watched: Watched;
  details: OrderDetails | null;
  now: number;
}) {
  const { t, tn } = useI18n();
  const paceText = usePaceText();
  const statusLabel = useStatusLabel();
  const moment = useMoment();
  const open = isOpen(order);
  const ended = details?.completedAt ?? details?.cancelledAt ?? null;
  const { text, soft } = TONES[open ? pace.tone : "calm"];
  return (
    <div
      data-testid="order-pace"
      className={cn(
        "mt-5 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 rounded-xl px-4 py-2.5",
        soft,
      )}
    >
      <PaceIcon tone={open ? pace.tone : "calm"} className={cn("size-5.5", text)} />
      <p className={cn("flex-1 text-[1.05rem] font-bold", text)}>
        {open
          ? paceText({ order, pace }, now)
          : [statusLabel(order), ended !== null && moment(ended, now)].filter(Boolean).join(" ")}
      </p>
      <p className="text-[0.95rem]">{tn("placedAtTime", moment(order.placedAt, now))}</p>
      {open && order.mode === "delivery" && order.status === "ready" && (
        <p className="basis-full pl-8.5 text-[0.95rem]">{t("waitForRider")}</p>
      )}
    </div>
  );
}

/** Who gets it, where and when. The kitchen only needs the time. */
function Customer({
  order,
  details,
  now,
}: {
  order: OpenOrder;
  details: OrderDetails | null;
  now: number;
}) {
  const { t, tn } = useI18n();
  const moment = useMoment();
  const { desk, collectAt } = order;
  const { customerName: name, customerPhone: phone, address, pref } = desk ?? {};
  if (order.mode === "dinein") return null;
  return (
    <>
      {collectAt !== null && (
        <Box icon={CalendarClock}>
          <p className="text-[1.05rem] font-bold">{tn("collectAt", moment(collectAt, now))}</p>
        </Box>
      )}
      {(name ?? phone) && (
        <Box icon={UserRound}>
          <p className="text-[1.05rem] font-bold break-words">{name}</p>
          {phone && <p className="text-muted-foreground">{phone}</p>}
        </Box>
      )}
      {address && (
        <Box icon={MapPin}>
          <p className="break-words">{formatAddress(address)}</p>
          {pref && <p className="font-bold">{t(pref)}</p>}
        </Box>
      )}
      {details?.rider && (
        <Box icon={Bike}>
          <p>
            {t("rider")}: <b>{details.rider.name}</b> · {details.rider.plate}
          </p>
        </Box>
      )}
    </>
  );
}

function Amount({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex justify-between gap-4 text-muted-foreground">
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
function Total({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex items-baseline justify-between gap-4 pt-1 font-extrabold">
      <dt className="text-[1.3rem]">{label}</dt>
      <dd data-testid="order-total" className="text-[1.6rem] leading-tight tracking-tight">
        {rm(amount)}
      </dd>
    </div>
  );
}

/** What a payment is called, and what a pretend one is. */
const MONEY_WORDS = {
  unpaid: ["unpaid", "unpaid"],
  paid: ["paidState", "paidDemo"],
  partly: ["partlyRefunded", "partlyRefunded"],
  refunded: ["refundedStamp", "refundedDemo"],
} as const;

function Money({ order, money }: { order: OpenOrder; money: NonNullable<OrderDetails["money"]> }) {
  const { t } = useI18n();
  const { subtotal, discount, deliveryFee, total, method } = money;
  const delivery = order.mode === "delivery";
  const atTable = order.mode === "dinein";
  const state = moneyOf(order);
  const refunded = order.desk?.refundedSen ?? 0;
  // Cash is really handed over. Every other payment here is a pretend one.
  const demo = method !== null && method !== "cash";
  const cash = method === null ? atTable : method === "cash";
  const Icon = cash ? Banknote : CreditCard;
  return (
    <div className="border-t border-line pt-4">
      <dl className="space-y-1">
        {(discount > 0 || delivery) && <Amount label={t("subtotal")}>{rm(subtotal)}</Amount>}
        {discount > 0 && <Amount label={t("discount")}>−{rm(discount)}</Amount>}
        {delivery && (
          <Amount label={t("deliveryFee")}>
            {deliveryFee > 0 ? rm(deliveryFee) : t("freeDelivery")}
          </Amount>
        )}
        <Total label={t(atTable ? "roundTotal" : "total")} amount={total} />
        {state === "partly" && <Amount label={t("refundedStamp")}>−{rmSen(refunded)}</Amount>}
      </dl>
      <div className="mt-2.5 flex min-h-8 items-center gap-3">
        <Icon aria-hidden="true" className="size-6 shrink-0" />
        <p className="min-w-0 flex-1">
          {method ? t(method) : t(atTable ? "payAtCounter" : "payment")}
        </p>
        {state !== "void" && state !== "unknown" && (
          <PaidPill paid={state === "paid"}>{t(MONEY_WORDS[state][demo ? 1 : 0])}</PaidPill>
        )}
      </div>
    </div>
  );
}

/** Everything one customer ordered in their visit, and what that comes to right now. */
function Bill({ orderId, branchId }: { orderId: string; branchId: string | null }) {
  const { t, tn } = useI18n();
  const takePayment = useTakePayment();
  const query = useCustomerBill(orderId);
  const load = useLoad(query);
  if (query.data === null)
    return <p className="px-8 pt-16 text-center text-muted-foreground">{t("orderElsewhere")}</p>;
  if (!query.data) return <LoadNote load={load} failed={t("billLoadFailed")} />;
  const { id, paid, total } = query.data;
  return (
    <>
      <BillBody bill={query.data} load={load} />
      <Actions>
        {paid ? (
          <Link to={PAPERS.receipt.to} params={{ orderId }} className={sideAction}>
            {t(PAPERS.receipt.label)}
          </Link>
        ) : (
          <button
            type="button"
            onClick={() => takePayment({ bills: [id] }, branchId)}
            className={mainAction}
          >
            <Banknote aria-hidden="true" className="size-6" />
            {tn("chargeOrder", rm(total))}
          </button>
        )}
      </Actions>
    </>
  );
}

function BillBody({ bill, load }: { bill: CustomerBill; load: Load }) {
  const { t, tn } = useI18n();
  const clock = useClock();
  const { rounds, subtotal, discount, total, paid, refundedSen } = bill;
  const left = total * 100 - refundedSen;
  const state = !paid ? "unpaid" : refundedSen === 0 ? "paid" : left > 0 ? "partly" : "refunded";
  return (
    <div className={scroller} data-testid="customer-bill">
      <div className="flex min-h-full flex-col pt-5 pb-6">
        <StaleNote load={load} className="mb-4" />
        <div className="flex items-start gap-3.5">
          <ReceiptText aria-hidden="true" strokeWidth={1.75} className="mt-1.5 size-7 shrink-0" />
          <div className="min-w-0 flex-1">
            <h3 className="text-[1.75rem] leading-9 font-extrabold tracking-tight">
              {tn("table", bill.tableNo)}
            </h3>
            <p className="mt-0.5 leading-snug text-muted-foreground">
              {t(bill.guest ? "guestLabel" : "memberLabel")} · {tn("roundsCount", rounds.length)}
            </p>
          </div>
          <PaidPill paid={state === "paid"}>{t(MONEY_WORDS[state][0])}</PaidPill>
        </div>
        <p className="mt-4 rounded-xl bg-muted px-4 py-3 text-[0.95rem] leading-snug">
          {t("customerBillNote")}
        </p>
        {rounds.map((round, at) => {
          const cancelled = !isBilled(round);
          const prices = new Map(round.lines.map((line) => [line.key, line.unitPrice]));
          return (
            <section key={round.id} data-testid="bill-round" className="mt-6">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-2">
                <h4 className="min-w-0">
                  <span className="block text-[1.1rem] font-extrabold">{tn("round", at + 1)}</span>
                  <span className="block text-sm text-muted-foreground">
                    {clock(round.placedAt)} · #{round.orderNo}
                  </span>
                </h4>
                <StatePill order={round} />
              </div>
              <OrderLines
                lines={round.lines}
                priceOf={(line) => prices.get(line.key) ?? null}
                {...(cancelled && { className: "line-through opacity-60" })}
              />
              <p
                className={cn(
                  "flex justify-between gap-4 border-t border-line pt-2.5 font-bold",
                  cancelled && "line-through opacity-60",
                )}
              >
                <span>{t("roundTotal")}</span>
                <span>{rm(round.total)}</span>
              </p>
            </section>
          );
        })}
        <dl className="mt-auto space-y-1 pt-7">
          {discount > 0 && (
            <>
              <Amount label={t("subtotal")}>{rm(subtotal)}</Amount>
              <Amount label={t("discount")}>−{rm(discount)}</Amount>
            </>
          )}
          <Total label={t("billTotal")} amount={total} />
          {refundedSen > 0 && <Amount label={t("refundedStamp")}>−{rmSen(refundedSen)}</Amount>}
        </dl>
      </div>
    </div>
  );
}
