import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";

import { useLineText } from "@/components/OrderParts";
import { parseLineKey } from "@/lib/cart";
import type { HeldOrder } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useTill } from "@/lib/till";

import { CounterDialog, goButton, otherButton, stopButton } from "./dialog";
import { useHeldContents } from "./HeldList";
import { Rows, type Row } from "./Rows";
import { useCouponName } from "./use-coupon-name";

const Buttons = ({ children }: { children: ReactNode }) => (
  <div className="mt-auto grid grid-cols-[minmax(0,2fr)_minmax(0,3.6fr)] gap-2.5 pt-5">
    {children}
  </div>
);

/** Not everything is as it was when the order was held: the customer hears about it before it goes on. */
export function HeldChangedDialog({
  order,
  busy,
  onResume,
  onClose,
}: {
  order: HeldOrder;
  busy: boolean;
  onResume: () => void;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const lineText = useLineText();
  const couponName = useCouponName();
  const { check, lines, total, number, name, tableNo, onBill } = order;
  const signed = (amount: number) => (amount < 0 ? `−${rm(-amount)}` : `+${rm(amount)}`);
  const dish = (key: string) => {
    const { dishId, choices } = parseLineKey(key);
    return lineText({ key, dishId, choices, qty: 1 }).name;
  };
  const qtyOf = (key: string) => lines.find((line) => line.key === key)?.qty ?? 0;
  const before = lines.reduce((sum, { qty, price }) => sum + qty * price, 0) - total;
  const lost = before - check.discount;
  const rows: Row[] = [
    { label: t("totalBefore"), value: rm(total), tone: "quiet" },
    ...lines
      .filter(({ key }) => check.soldOut.includes(key))
      .map(({ key, qty, price }) => ({
        label: dish(key),
        note: t("soldOutRemoved"),
        value: signed(-qty * price),
      })),
    ...check.repriced.map(({ key, was, now }) => ({
      label: dish(key),
      note: t("newPrice"),
      value: signed((now - was) * qtyOf(key)),
    })),
    ...(lost !== 0 || check.trouble
      ? [
          {
            label: check.coupon ? couponName(check.coupon) : t("coupon"),
            note:
              check.trouble?.why === "min" && check.coupon
                ? tn("belowMinSpend", check.coupon.minSpend)
                : check.trouble && t("couponNotNow"),
            value: signed(lost),
          },
        ]
      : []),
    { label: t("newTotal"), value: rm(check.total), tone: "total" },
  ];
  const nothing = Object.keys(check.cart).length === 0;
  return (
    <CounterDialog
      title={tn("heldChanged", number)}
      note={name ? tn("heldChangedWith", name) : t("heldChangedNote")}
      onClose={onClose}
    >
      {check.placeGone && (
        <p className="mt-4 flex gap-3 rounded-[0.8rem] bg-warn-soft p-3.5 leading-snug font-semibold text-warn">
          <TriangleAlert aria-hidden="true" className="size-5.5 shrink-0" />
          <span>
            {tn(onBill ? "billOver" : "placeTaken", tableNo ?? "")}. {t("chooseTableAgain")}
          </span>
        </p>
      )}
      <Rows boxed rows={rows} className="mt-4" />
      {nothing && <p className="mt-3 font-semibold">{t("nothingLeft")}</p>}
      <Buttons>
        <button type="button" onClick={onClose} className={otherButton}>
          {t("goBackAction")}
        </button>
        <button type="button" disabled={nothing || busy} onClick={onResume} className={goButton}>
          {tn("resumeWith", rm(check.total))}
        </button>
      </Buttons>
    </CounterDialog>
  );
}

/** There is an order open here already, which would be lost. */
export function HoldCurrentDialog({
  number,
  busy,
  onResume,
  onClose,
}: {
  number: string;
  busy: boolean;
  onResume: () => void;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const { totals } = useTill();
  const lineText = useLineText();
  return (
    <CounterDialog
      title={t("holdCurrentAsk")}
      note={tn("holdCurrentNote", number)}
      onClose={onClose}
    >
      <Rows
        boxed
        className="mt-4"
        rows={[
          ...totals.lines.map((line) => ({
            label: `${line.qty}× ${lineText(line).name}`,
            value: rm(line.qty * line.unitPrice),
          })),
          ...(totals.discount > 0
            ? [{ label: t("coupon"), value: `−${rm(totals.discount)}`, tone: "good" as const }]
            : []),
          { label: t("currentOrder"), value: rm(totals.total), tone: "total" },
        ]}
      />
      <Buttons>
        <button type="button" onClick={onClose} className={otherButton}>
          {t("goBackAction")}
        </button>
        <button type="button" disabled={busy} onClick={onResume} className={goButton}>
          {tn("holdAndResume", number)}
        </button>
      </Buttons>
    </CounterDialog>
  );
}

export function DeleteHeldDialog({
  order,
  busy,
  onDelete,
  onClose,
}: {
  order: HeldOrder;
  busy: boolean;
  onDelete: () => void;
  onClose: () => void;
}) {
  const { t, tn } = useI18n();
  const contents = useHeldContents();
  return (
    <CounterDialog
      title={tn("deleteHeldAsk", order.number)}
      note={
        order.check.coupon && order.name ? tn("deleteHeldCoupon", order.name) : t("deleteHeldNote")
      }
      onClose={onClose}
    >
      <Rows
        boxed
        className="mt-4"
        rows={[{ label: contents(order), value: rm(order.total), tone: "total" }]}
      />
      <div className="mt-auto grid grid-cols-2 gap-2.5 pt-5">
        <button type="button" onClick={onClose} className={otherButton}>
          {t("keepOrder")}
        </button>
        <button type="button" disabled={busy} onClick={onDelete} className={stopButton}>
          {t("deleteOrder")}
        </button>
      </div>
    </CounterDialog>
  );
}
