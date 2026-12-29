import { useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { useLineText } from "@/components/OrderParts";
import { cartCount } from "@/lib/cart";
import { useQuoter } from "@/lib/delivery-quote";
import { useI18n } from "@/lib/i18n";
import { allDishes, choiceNames, ONLINE_MODES, type Mode, type OnlineMode } from "@/lib/menu";
import { checkReorder, reorderLines } from "@/lib/order-history";
import { useOrderStart } from "@/lib/order-mode";
import { rm } from "@/lib/pickup";
import type { OrderLine } from "@/lib/pricing";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

/**
 * Order Again: checks an earlier order against today's menu and the store that would make it,
 * shows what changed, and only then touches the cart. Nothing is swapped or dropped without the
 * customer seeing it; coupons, payment details and old table visits are never carried over.
 */
export function ReorderSheet({
  lines,
  from,
  onClose,
}: {
  /** The lines to order again; null keeps the sheet closed. */
  lines: readonly OrderLine[] | null;
  /** How the earlier order was placed: the starting choice for the new one. */
  from: Mode;
  onClose: () => void;
}) {
  const { t } = useI18n();
  return (
    <BottomSheet open={lines !== null} onClose={onClose} title={t("orderAgain")}>
      {lines && <Reorder lines={lines} from={from} onClose={onClose} />}
    </BottomSheet>
  );
}

function Reorder({
  lines,
  from,
  onClose,
}: {
  lines: readonly OrderLine[];
  from: Mode;
  onClose: () => void;
}) {
  const { t, tn, pick } = useI18n();
  const navigate = useNavigate();
  const { startOrder } = useOrderStart();
  const lineText = useLineText();
  const quote = useQuoter();
  const { cart, dining, branch, deliveryTo, refillCart } = useStore();
  const [mode, setMode] = useState<OnlineMode>(from === "delivery" ? "delivery" : "pickup");
  const [replace, setReplace] = useState(false);
  const [accepted, setAccepted] = useState<string[]>([]);

  // At a table the new order is for that table; otherwise for the store that would make it.
  const deliveryQuote = quote(deliveryTo);
  const store = dining
    ? null
    : mode === "pickup"
      ? branch
      : deliveryQuote?.ok
        ? deliveryQuote.branch
        : null;
  const check = useMemo(
    () => checkReorder(lines, allDishes, store?.unavailable ?? []),
    [lines, store],
  );
  const adding = reorderLines(check, accepted);
  const count = adding.reduce((sum, line) => sum + line.qty, 0);
  const cartFilled = cartCount(cart) > 0;
  const blocked = [...check.optionGone, ...check.soldOut, ...check.dishGone].length > 0;

  const confirm = () => {
    if (count === 0) return;
    refillCart(adding, cartFilled && replace);
    toast.success(t("addedAgain"));
    onClose();
    if (dining) void navigate({ to: "/menu" });
    else startOrder(mode);
  };

  const choice = (active: boolean) =>
    cn(
      "rounded-full border px-3 py-1.5 text-xs",
      active ? "border-primary bg-secondary font-bold text-ink" : "border-border",
    );

  return (
    <div className="no-scrollbar min-h-0 flex-1 overflow-y-auto px-4 pb-5 text-sm">
      <p className="rounded-xl bg-blush-soft px-3 py-2 text-xs leading-5 text-ink">
        {t("reorderNote")}
      </p>

      <div className="mt-3">
        <p className="text-xs font-bold">{t("reorderHow")}</p>
        {dining ? (
          <p className="mt-1 text-xs text-muted-foreground" data-testid="reorder-table">
            {t("reorderAtTable")} · {tn("table", dining.table)}
          </p>
        ) : (
          <>
            <div role="radiogroup" aria-label={t("reorderHow")} className="mt-2 flex gap-2">
              {ONLINE_MODES.map((m) => (
                <button
                  key={m}
                  type="button"
                  role="radio"
                  aria-checked={mode === m}
                  onClick={() => setMode(m)}
                  className={choice(mode === m)}
                >
                  {t(m)}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground" data-testid="reorder-store">
              {store ? tn("reorderStoreNote", pick(store.name)) : t("reorderNoStore")}
            </p>
          </>
        )}
      </div>

      {check.ready.length > 0 && (
        <section className="mt-4" data-testid="reorder-ready">
          <h3 className="text-xs font-bold">{t("reorderReady")}</h3>
          <ul className="mt-2 space-y-2">
            {check.ready.map(({ line, priceNow }) => {
              const text = lineText(line);
              return (
                <li
                  key={line.key}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold">
                      {text.name} × {line.qty}
                    </span>
                    {text.options && (
                      <span className="block truncate text-[11px] text-muted-foreground">
                        {text.options}
                      </span>
                    )}
                  </span>
                  <span className="text-right text-xs">
                    <span className="block font-bold">{rm(priceNow)}</span>
                    {priceNow !== line.unitPrice && (
                      <span className="block text-primary" data-testid="reorder-price-change">
                        {tn("reorderPriceWas", rm(line.unitPrice))}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {blocked && (
        <section className="mt-4" data-testid="reorder-blocked">
          <h3 className="text-xs font-bold">{t("reorderCantAdd")}</h3>
          <ul className="mt-2 space-y-3">
            {check.optionGone.map(({ line, priceNow, standardKey, standardChoices }) => {
              const text = lineText(line);
              const dish = allDishes.find((d) => standardKey.startsWith(d.id));
              const standard = dish
                ? choiceNames(dish, standardChoices).map(pick).join(" · ")
                : "";
              const on = accepted.includes(line.key);
              return (
                <li key={line.key} data-testid="reorder-option-gone">
                  <span className="block truncate font-semibold">
                    {text.name} × {line.qty}
                  </span>
                  <span className="block text-[11px] text-destructive">
                    {t("reorderOptionGone")}
                    {text.options ? ` (${text.options})` : ""}
                  </span>
                  <label className="mt-1 grid grid-cols-[auto_minmax(0,1fr)] items-start gap-2 text-xs">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        setAccepted((prev) =>
                          on ? prev.filter((k) => k !== line.key) : [...prev, line.key],
                        )
                      }
                      className="mt-0.5 h-4 w-4 accent-primary"
                    />
                    <span className="min-w-0">
                      {tn("reorderUseStandard", standard || t("reorderStandard"))} ·{" "}
                      {tn("reorderPriceNow", rm(priceNow))}
                    </span>
                  </label>
                </li>
              );
            })}
            {check.soldOut.map((line) => (
              <li key={line.key} data-testid="reorder-sold-out">
                <span className="block truncate font-semibold">
                  {lineText(line).name} × {line.qty}
                </span>
                <span className="block text-[11px] text-destructive">{t("notAtBranch")}</span>
              </li>
            ))}
            {check.dishGone.map((line) => (
              <li key={line.key} data-testid="reorder-gone">
                <span className="block truncate font-semibold">
                  {lineText(line).name} × {line.qty}
                </span>
                <span className="block text-[11px] text-destructive">{t("reorderGone")}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {cartFilled && count > 0 && (
        <div className="mt-4">
          <p className="text-xs font-bold">{t("reorderCartHas")}</p>
          <div role="radiogroup" aria-label={t("reorderCartHas")} className="mt-2 flex gap-2">
            <button
              type="button"
              role="radio"
              aria-checked={!replace}
              onClick={() => setReplace(false)}
              className={choice(!replace)}
            >
              {t("reorderAdd")}
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={replace}
              onClick={() => setReplace(true)}
              className={choice(replace)}
            >
              {t("reorderReplace")}
            </button>
          </div>
        </div>
      )}

      {count === 0 && (
        <p role="alert" className="mt-4 text-xs text-destructive">
          {t("reorderNothing")}
        </p>
      )}
      <button
        type="button"
        disabled={count === 0}
        onClick={confirm}
        className="mt-4 w-full rounded-full bg-primary px-6 py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50"
      >
        {tn("reorderConfirm", count)}
      </button>
    </div>
  );
}
