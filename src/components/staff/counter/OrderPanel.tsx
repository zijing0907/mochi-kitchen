import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  ChevronRight,
  CirclePause,
  Pause,
  Pencil,
  Soup,
  StickyNote,
  UserRound,
  UserRoundPlus,
  X,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { useLineText } from "@/components/OrderParts";
import { cartCount } from "@/lib/cart";
import { COUNTER_MODES, changeLine, dishOf } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import type { OrderLine } from "@/lib/pricing";
import { useModeLabel } from "@/lib/staff-label";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

import { CafeTable, MODE_ICONS } from "../icons";
import { goButton, otherButton } from "./dialog";
import { Stepper } from "./Stepper";
import { useCouponName } from "./use-coupon-name";

/** What the cashier wants to do next with the order; the page asks for whatever that still needs. */
export type Wish = "table" | "member" | "coupon" | "note" | "hold" | "send" | "charge";

const row =
  "flex min-h-11.5 w-full items-center gap-2.5 rounded-[0.7rem] bg-muted px-3.5 text-left font-bold outline-hidden";
const live = "hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring";
const link =
  "-mr-1.5 inline-flex min-h-9 items-center gap-1 rounded-lg px-1.5 font-bold text-secondary-foreground outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** The order that is open at this counter. Its parts scroll; what it comes to is always in sight. */
export function OrderPanel({
  busy,
  onWish,
  onChange,
  className,
}: {
  /** It is on its way to the kitchen. */
  busy: boolean;
  onWish: (wish: Wish) => void;
  /** Somebody wants a line made differently. */
  onChange: (key: string) => void;
  className?: string;
}) {
  const { t, tn } = useI18n();
  const till = useTill();
  const modeLabel = useModeLabel();
  const { order, totals, info, soldOut, change } = till;
  const count = cartCount(order.lines);
  const empty = count === 0;
  const atTable = order.mode === "dinein";
  return (
    <section
      aria-label={t("currentOrder")}
      data-testid="open-order"
      className={cn("flex min-h-0 min-w-0 flex-col @container/order", className)}
    >
      <div className="shrink-0">
        <div className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1">
          <h2 className="text-[1.34rem] leading-tight font-extrabold tracking-tight">
            {t("currentOrder")}
          </h2>
          {!empty && (
            <span className="rounded-full bg-busy-soft px-2.5 py-0.5 text-[0.9rem] font-bold">
              {tn("itemsCount", count)}
            </span>
          )}
          <Link
            to="/staff/cashier/held"
            className="ml-auto flex h-11 items-center gap-2 rounded-[0.7rem] border border-[oklch(0.83_0.018_48)] px-2.5 font-bold outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <CirclePause aria-hidden="true" className="size-5" />
            <span className="@max-[22rem]/order:sr-only">{t("heldOrders")}</span>
            {info && info.held > 0 && (
              <span className="min-w-6 rounded-full bg-busy-soft px-2 text-center text-[0.9rem] leading-6 tabular-nums">
                {info.held}
              </span>
            )}
          </Link>
        </div>
        <div
          role="radiogroup"
          aria-label={t("orderType")}
          className="mt-2.5 grid h-12.5 grid-cols-2 rounded-xl border border-[oklch(0.83_0.018_48)] bg-card p-1"
        >
          {COUNTER_MODES.map((mode) => {
            const Icon = MODE_ICONS[mode];
            return (
              <button
                key={mode}
                type="button"
                role="radio"
                aria-checked={order.mode === mode}
                onClick={() => {
                  if (mode === "takeaway") change({ mode, table: null, bill: null });
                  else change({ mode });
                  if (mode === "dinein" && !order.table && !order.bill) onWish("table");
                }}
                className="flex items-center justify-center gap-2 rounded-[0.55rem] text-[1.03rem] font-bold outline-hidden focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-secondary aria-checked:text-secondary-foreground"
              >
                <Icon aria-hidden="true" strokeWidth={1.9} className="size-5" />
                {modeLabel(mode)}
              </button>
            );
          })}
        </div>
        <div className="mt-2 space-y-2">
          {atTable && (
            <button type="button" onClick={() => onWish("table")} className={cn(row, live)}>
              <CafeTable aria-hidden="true" className="size-5.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">
                {order.bill || order.table
                  ? tn("table", (order.bill ?? order.table)!.tableNo)
                  : t("chooseTable")}
              </span>
              <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
            </button>
          )}
          <WhoseOrder onAdd={() => onWish("member")} />
        </div>
      </div>

      <div className="min-h-0 flex-1 till:overflow-y-auto">
        {empty ? (
          <p className="flex h-full min-h-28 items-center justify-center px-6 text-center text-muted-foreground">
            {t("orderEmpty")}
          </p>
        ) : (
          <>
            <ul>
              {totals.lines.map((line) => (
                <Line
                  key={line.key}
                  line={line}
                  soldOut={soldOut.includes(line.key)}
                  onQty={(qty) => change({ lines: changeLine(order.lines, line.key, qty) })}
                  onEdit={() => onChange(line.key)}
                />
              ))}
            </ul>
            <button
              type="button"
              onClick={() => onWish("note")}
              className="flex min-h-11.5 w-full items-center gap-2.5 rounded-lg text-left font-bold text-secondary-foreground outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              <StickyNote aria-hidden="true" className="size-5 shrink-0" />
              <span className="min-w-0 wrap-anywhere">
                {order.note ? (
                  <>
                    <span className="sr-only">{t("editNote")}: </span>
                    {order.note}
                  </>
                ) : (
                  t("addNote")
                )}
              </span>
            </button>
          </>
        )}
      </div>

      <Totals onCoupon={() => onWish("coupon")} />
      {soldOut.length > 0 && (
        <p role="status" className="shrink-0 pb-2 text-center font-bold text-warn">
          {t("takeOutSoldOut")}
        </p>
      )}
      {till.paying ? (
        <div className="shrink-0">
          <p role="status" className="pb-2.5 text-center font-bold text-warn">
            {t(till.paying.state === "paid" ? "orderIsPaid" : "orderBeingPaid")}
          </p>
          <Link
            to="/staff/cashier/pay"
            search={{ payment: till.paying.id }}
            className={cn(goButton, "w-full")}
          >
            {t("seePayment")}
            <ArrowRight aria-hidden="true" className="size-5.5 shrink-0" />
          </Link>
        </div>
      ) : (
        <div className="grid shrink-0 grid-cols-[auto_minmax(0,1fr)] gap-2.5">
          {atTable && (
            <button
              type="button"
              disabled={empty || busy || till.waiting || soldOut.length > 0}
              onClick={() => onWish("send")}
              className={cn(
                otherButton,
                "col-span-2 h-12.5 border-primary text-secondary-foreground",
              )}
            >
              <Soup aria-hidden="true" className="size-5.5" />
              {t(busy ? "sendingRound" : "sendToKitchen")}
            </button>
          )}
          <button
            type="button"
            disabled={empty || busy}
            onClick={() => onWish("hold")}
            className={cn(otherButton, "min-w-28")}
          >
            <Pause aria-hidden="true" className="size-5.5" />
            {t("holdOrder")}
          </button>
          <button
            type="button"
            disabled={empty || busy || till.waiting || soldOut.length > 0}
            onClick={() => onWish("charge")}
            className={goButton}
          >
            {tn("chargeOrder", rm(totals.total))}
            <ArrowRight aria-hidden="true" className="size-5.5 shrink-0" />
          </button>
        </div>
      )}
    </section>
  );
}

/** The member the order is for. At somebody's own bill that is them, whoever stands at the counter. */
function WhoseOrder({ onAdd }: { onAdd: () => void }) {
  const { t, tn, pick } = useI18n();
  const { order, member, setMember } = useTill();
  if (order.memberId) {
    const name = member?.name ?? t("memberLabel");
    return (
      <div className={cn(row, "bg-secondary/55 pr-1")}>
        <UserRound aria-hidden="true" className="size-5.5 shrink-0" />
        <p className="min-w-0 flex-1 truncate">
          {member ? name : t("loading")}
          {member && (
            <span className="ml-2 text-[0.92rem] font-semibold text-muted-foreground">
              {pick(member.tier.name)}, {tn("pointsCount", member.points)}
            </span>
          )}
        </p>
        {!order.bill && (
          <IconButton icon={X} label={tn("leaveOut", name)} onClick={() => setMember(null)} />
        )}
      </div>
    );
  }
  if (order.bill) {
    return (
      <p className={row}>
        <UserRound aria-hidden="true" className="size-5.5 shrink-0" />
        {t("guestBill")}
      </p>
    );
  }
  return (
    <button type="button" onClick={onAdd} className={cn(row, live)}>
      <UserRoundPlus aria-hidden="true" className="size-5.5 shrink-0" />
      <span className="flex-1">{t("addMember")}</span>
      <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );
}

function IconButton({
  icon: Icon,
  label,
  onClick,
  className,
}: {
  icon: LucideIcon;
  label: string;
  onClick: () => void;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className={cn(
        "flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/60 focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
    </button>
  );
}

function Line({
  line,
  soldOut,
  onQty,
  onEdit,
}: {
  line: OrderLine;
  soldOut: boolean;
  onQty: (qty: number) => void;
  onEdit: () => void;
}) {
  const { t, tn } = useI18n();
  const { name, options } = useLineText()(line);
  const words = (
    <>
      <span className="block leading-tight font-extrabold tracking-tight text-pretty">{name}</span>
      {soldOut ? (
        <span className="mt-0.5 block text-[0.9rem] font-bold text-warn">{t("soldOut")}</span>
      ) : (
        options && (
          <span className="mt-0.5 flex items-center gap-1.5 text-[0.9rem] leading-tight text-muted-foreground">
            <span className="min-w-0">{options}</span>
            <Pencil aria-hidden="true" className="size-4 shrink-0" />
          </span>
        )
      )}
    </>
  );
  return (
    <li
      data-testid="counter-line"
      className="grid min-h-17 grid-cols-[minmax(0,1fr)_7.9rem_4.75rem] items-center gap-2.5 border-b border-line py-2"
    >
      {dishOf(line.key).dish?.options ? (
        <button
          type="button"
          aria-label={`${tn("changeOptions", name)}: ${options}`}
          onClick={onEdit}
          className="min-h-11 min-w-0 rounded-lg text-left outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {words}
        </button>
      ) : (
        <div className="min-w-0">{words}</div>
      )}
      <Stepper name={name} qty={line.qty} onChange={onQty} least={0} stuck={soldOut} />
      <span className="text-right font-extrabold whitespace-nowrap tabular-nums">
        {rm(line.unitPrice * line.qty)}
      </span>
    </li>
  );
}

function Totals({ onCoupon }: { onCoupon: () => void }) {
  const { t, tn } = useI18n();
  const { order, totals, coupon, trouble, change } = useTill();
  const couponName = useCouponName();
  const chosen = order.couponId !== null;
  return (
    <div className="mt-2 shrink-0 border-t border-line pt-2 text-[1.03rem] font-semibold">
      <Sum label={t("subtotal")}>{rm(totals.subtotal)}</Sum>
      <div className="flex min-h-9 items-center justify-between gap-3">
        {chosen ? (
          <>
            <span className="flex min-w-0 items-center">
              <button
                type="button"
                onClick={onCoupon}
                className="min-h-9 min-w-0 truncate rounded-lg text-left outline-hidden hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                {tn("couponLine", coupon ? couponName(coupon) : t("thisCoupon"))}
              </button>
              <IconButton
                icon={X}
                label={t("removeCoupon")}
                onClick={() => change({ couponId: null })}
                className="-my-1"
              />
            </span>
            {trouble ? (
              <span className="font-bold text-warn">{t("couponWaits")}</span>
            ) : (
              <span className="font-extrabold whitespace-nowrap text-good tabular-nums">
                −{rm(totals.discount)}
              </span>
            )}
          </>
        ) : (
          <>
            <span>{t("coupon")}</span>
            {order.bill?.hasCoupon ? (
              <span className="text-muted-foreground">{t("billHasCoupon")}</span>
            ) : order.bill?.guest ? (
              <span className="text-muted-foreground">—</span>
            ) : (
              <button type="button" onClick={onCoupon} className={link}>
                {t("addCoupon")}
                <ChevronRight aria-hidden="true" className="size-5" />
              </button>
            )}
          </>
        )}
      </div>
      <p className="mt-0.5 mb-2.5 flex items-center justify-between text-[1.32rem] font-extrabold">
        {t("total")}
        <strong
          data-testid="counter-total"
          className="text-[1.9rem] leading-tight tracking-tight tabular-nums"
        >
          {rm(totals.total)}
        </strong>
      </p>
    </div>
  );
}

const Sum = ({ label, children }: { label: string; children: ReactNode }) => (
  <p className="flex min-h-8 items-center justify-between">
    {label}
    <span className="font-extrabold tabular-nums">{children}</span>
  </p>
);
