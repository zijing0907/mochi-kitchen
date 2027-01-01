import { Banknote, CreditCard, QrCode, ShieldCheck } from "lucide-react";
import { useId, useState } from "react";

import { useLineText } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import {
  MAX_REFUND_NOTE,
  REFUND_REASONS,
  refundQuote,
  stillThere,
  type Refundable,
  type RefundItems,
  type RefundOrder,
  type RefundReason,
} from "@/lib/refund";
import { cn } from "@/lib/utils";

import { SelectField } from "../fields";
import { field, fieldLabel } from "../styles";
import { goButton, pick } from "./dialog";
import { RefundCard } from "./RefundCard";
import { Rows } from "./Rows";
import { Stepper } from "./Stepper";
import type { RefundDesk } from "./use-refund";
import { REFUND_WORDS, reasonKey, useRefundWords } from "./use-refund-words";

/** An order number starts with its day, so of the other one only the end is left to type. */
const startOf = (orderNo: string) => orderNo.slice(0, orderNo.lastIndexOf("-") + 1);

/** What was chosen so far. It stays when a request is cancelled, so it can be put right. */
export type Draft = {
  full: boolean;
  chosen: RefundItems;
  reason: RefundReason | "";
  /** Null while nobody touched it. */
  other: string | null;
  note: string;
};
export const NEW_DRAFT: Draft = { full: true, chosen: {}, reason: "", other: null, note: "" };

/** What is given back, and why. Nothing happens before a manager approves it. */
export function RefundForm({
  order,
  base,
  draft,
  onDraft,
  busy,
  onAsk,
}: {
  order: RefundOrder;
  base: Refundable;
  draft: Draft;
  onDraft: (draft: Draft) => void;
  busy: boolean;
  onAsk: RefundDesk["ask"];
}) {
  const { t, tn } = useI18n();
  const id = useId();
  const { sums, effects } = useRefundWords();
  const { full, chosen, reason, note } = draft;
  const other = draft.other ?? startOf(order.orderNo);
  const [noOther, setNoOther] = useState(false);
  const change = (next: Partial<Draft>) => onDraft({ ...draft, ...next });
  const quote = refundQuote(order, base, full ? null : chosen);
  const { label, icon } = {
    ...REFUND_WORDS[base.method],
    icon: base.method === "cash" ? Banknote : base.method === "card" ? CreditCard : QrCode,
  };
  const isTwice = reason === "duplicate";
  const missing = !quote
    ? "chooseItems"
    : reason === ""
      ? "chooseReason"
      : isTwice && (other.trim() === "" || other.trim().endsWith("-"))
        ? "enterOtherOrder"
        : null;
  const reasons = REFUND_REASONS.filter(
    (one) => one !== "not_delivered" || order.mode === "delivery",
  );
  return (
    <RefundCard
      amount={quote?.amount ?? 0}
      actions={
        <button
          type="button"
          disabled={missing !== null || busy}
          onClick={() => {
            if (!quote || reason === "") return;
            void onAsk({
              // What is really still there of it, which is what the amount is for.
              items: full
                ? null
                : Object.fromEntries(quote.items.map(({ line, qty }) => [line.key, qty])),
              reason,
              otherOrderNo: isTwice ? other.trim() : "",
              note: note.trim(),
              expected: quote.amount,
            }).then((result) => setNoOther(result === "no_other"));
          }}
          className={cn(goButton, "h-15 w-full")}
        >
          {!missing && <ShieldCheck aria-hidden="true" className="size-6 shrink-0" />}
          {t(missing ?? "requestApproval")}
        </button>
      }
    >
      <div
        role="radiogroup"
        aria-label={t("refundDetails")}
        className="mt-3 grid grid-cols-2 gap-2.5"
      >
        {([true, false] as const).map((all) => (
          <button
            key={String(all)}
            type="button"
            role="radio"
            aria-checked={full === all}
            onClick={() => change({ full: all })}
            className={cn(pick, "h-14 px-2 text-[1.05rem] leading-tight font-bold")}
          >
            {t(all ? "fullRefund" : "partialRefund")}
          </button>
        ))}
      </div>
      {!full && (
        <Items
          order={order}
          base={base}
          chosen={chosen}
          onChange={(next) => change({ chosen: next })}
        />
      )}
      <div className={cn("mt-3 grid gap-x-3 gap-y-3", isTwice && "sm:grid-cols-2")}>
        <SelectField
          label={t("refundReason")}
          value={reason}
          placeholder={t("chooseReason")}
          options={reasons.map((one) => ({ value: one, label: t(reasonKey(one)) }))}
          onChange={(next) => change({ reason: next as RefundReason })}
        />
        {isTwice && (
          <div className="min-w-0">
            <label htmlFor={`${id}-other`} className={fieldLabel}>
              {t("otherOrder")}
            </label>
            <input
              id={`${id}-other`}
              value={other}
              maxLength={20}
              autoComplete="off"
              aria-invalid={noOther}
              aria-describedby={noOther ? `${id}-none` : undefined}
              onChange={(event) => {
                change({ other: event.target.value });
                setNoOther(false);
              }}
              className={cn(field, "mt-1.5 bg-card px-4 tabular-nums")}
            />
          </div>
        )}
      </div>
      {isTwice && noOther && (
        <p id={`${id}-none`} role="alert" className="mt-2 font-bold text-alert">
          {t("noOtherOrder")}
        </p>
      )}
      {reason === "other" && (
        <div className="mt-3">
          <label htmlFor={`${id}-note`} className={fieldLabel}>
            {t("refundNote")}
          </label>
          <input
            id={`${id}-note`}
            value={note}
            maxLength={MAX_REFUND_NOTE}
            autoComplete="off"
            onChange={(event) => change({ note: event.target.value })}
            className={cn(field, "mt-1.5 bg-card px-4")}
          />
        </div>
      )}
      {quote && (
        <Rows
          className={full ? "mt-4" : "mt-2.5 *:py-0.5"}
          lined={full}
          rows={
            full
              ? [
                  {
                    icon,
                    label: t("refundMethod"),
                    value: tn("sameAsPayment", t(label)),
                  },
                  ...effects(order, quote, true),
                ]
              : [...sums(quote), ...effects(order, quote)]
          }
        />
      )}
    </RefundCard>
  );
}

function Items({
  order,
  base,
  chosen,
  onChange,
}: {
  order: RefundOrder;
  base: Refundable;
  chosen: RefundItems;
  onChange: (chosen: RefundItems) => void;
}) {
  const { t, fill } = useI18n();
  const lineText = useLineText();
  return (
    <ul
      aria-label={t("chooseItems")}
      className="mt-3 divide-y divide-line overflow-hidden rounded-[0.9rem] border border-line"
    >
      {order.lines.map((line) => {
        const { name, options } = lineText(line);
        const there = stillThere(line, base);
        const qty = Math.min(chosen[line.key] ?? 0, there);
        const set = (next: number) => onChange({ ...chosen, [line.key]: next });
        const counted = qty > 0 && there > 1;
        const right = (
          <>
            {!counted && (
              <span className="shrink-0 text-[0.95rem] font-semibold text-muted-foreground tabular-nums">
                {fill("itemsOf", { qty, all: there })}
              </span>
            )}
            <span className="w-20 shrink-0 text-right whitespace-nowrap tabular-nums">
              {rm((qty || there) * line.unitPrice)}
            </span>
          </>
        );
        return (
          <li
            key={line.key}
            data-testid="refund-item"
            className={cn("flex items-center gap-3 pr-4 font-bold", qty > 0 && "bg-secondary/50")}
          >
            <label
              className={cn(
                "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-1.5 pl-4",
                there === 0 && "text-muted-foreground",
              )}
            >
              <input
                type="checkbox"
                checked={qty > 0}
                disabled={there === 0}
                onChange={() => set(qty > 0 ? 0 : 1)}
                className="size-6 shrink-0 accent-primary"
              />
              <span className="min-w-0 flex-1 leading-tight">
                {name}
                {options && (
                  <span className="block text-[0.9rem] font-medium text-muted-foreground">
                    {options}
                  </span>
                )}
              </span>
              {!counted && right}
            </label>
            {counted && (
              <>
                <Stepper
                  name={name}
                  qty={qty}
                  stuck={qty >= there}
                  onChange={set}
                  className="w-32 shrink-0"
                />
                {right}
              </>
            )}
          </li>
        );
      })}
    </ul>
  );
}
