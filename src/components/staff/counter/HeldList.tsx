import {
  ArrowDownWideNarrow,
  ArrowUpWideNarrow,
  ChevronRight,
  Info,
  TriangleAlert,
  UserRoundCheck,
} from "lucide-react";
import { useCallback, useState } from "react";

import { dishOf, type HeldOrder } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useModeLabel, useSpan } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { SearchBox } from "../ListTools";
import { textButton } from "../styles";

/** What an order on hold is called: "Takeaway H02", or with its table "Table A03, H02". */
export function useHeldName(): (order: HeldOrder) => string {
  const { tn } = useI18n();
  const modeLabel = useModeLabel();
  return useCallback(
    ({ mode, tableNo, number }) =>
      tableNo ? `${tn("table", tableNo)}, ${number}` : `${modeLabel(mode)} ${number}`,
    [tn, modeLabel],
  );
}

/** Whose it is and how much: "Jia Hui, 4 items". */
export function useHeldContents(): (order: HeldOrder) => string {
  const { tn } = useI18n();
  return useCallback(
    ({ name, lines }) =>
      [
        name,
        tn(
          "itemsCount",
          lines.reduce((sum, { qty }) => sum + qty, 0),
        ),
      ]
        .filter(Boolean)
        .join(", "),
    [tn],
  );
}

/** What is different since it was held, in a few words; null when nothing is. */
function useHeldTrouble(): (order: HeldOrder) => string | null {
  const { t, tn, pick } = useI18n();
  return useCallback(
    ({ tableNo, onBill, check: { soldOut, repriced, trouble, placeGone } }) => {
      if (placeGone) return tn(onBill ? "billOver" : "placeTaken", tableNo ?? "");
      const gone = [...new Set(soldOut.map((key) => dishOf(key).dish))];
      if (gone.length > 1) return tn("dishesSoldOut", gone.length);
      if (gone.length === 1) return tn("dishSoldOut", gone[0] ? pick(gone[0].name) : "?");
      if (repriced.length > 0) return t("priceChanged");
      return trouble ? t("couponNotNow") : null;
    },
    [t, tn, pick],
  );
}

export function HeldList({
  orders,
  selected,
  now,
  onPick,
}: {
  /** The oldest first. */
  orders: readonly HeldOrder[];
  selected: string | null;
  now: number;
  onPick: (id: string) => void;
}) {
  const { t, tn, fill } = useI18n();
  const name = useHeldName();
  const contents = useHeldContents();
  const trouble = useHeldTrouble();
  const span = useSpan();
  const [typed, setTyped] = useState("");
  const [newest, setNewest] = useState(false);
  const words = typed.trim().toLowerCase();
  const found = orders.filter((order) =>
    [name(order), order.name ?? "", order.number].some((text) =>
      text.toLowerCase().includes(words),
    ),
  );
  if (newest) found.reverse();
  const SortIcon = newest ? ArrowUpWideNarrow : ArrowDownWideNarrow;
  return (
    <>
      <div className="flex shrink-0">
        <SearchBox label={t("searchHeld")} value={typed} onChange={setTyped} />
      </div>
      <button
        type="button"
        aria-label={`${t("sortBy")}: ${t(newest ? "sortNewest" : "sortOldest")}`}
        onClick={() => setNewest(!newest)}
        className={cn(textButton, "self-start")}
      >
        <SortIcon aria-hidden="true" className="size-5" />
        {t(newest ? "sortNewest" : "sortOldest")}
      </button>
      <ul className="-mx-1 min-h-0 flex-1 space-y-2.5 px-1 pb-3 panels:overflow-y-auto">
        {found.map((order) => {
          const { ended } = order;
          const amiss = ended ? null : trouble(order);
          const minutes = Math.floor((now - order.heldAt) / 60_000);
          return (
            <li key={order.id} className="@container">
              <button
                type="button"
                data-testid="held-order"
                aria-current={order.id === selected || undefined}
                onClick={() => onPick(order.id)}
                className={cn(
                  "w-full rounded-[0.9rem] border border-[oklch(0.83_0.018_48)] px-3.5 py-3 text-left outline-hidden hover:bg-secondary/25 focus-visible:ring-2 focus-visible:ring-ring aria-current:border-primary aria-current:bg-secondary/45 aria-current:shadow-[inset_0_0_0_1px_var(--primary)]",
                  ended &&
                    "border-line bg-muted text-muted-foreground aria-current:border-line aria-current:bg-muted aria-current:shadow-none",
                )}
              >
                {/* In a narrow list the amount is beside the name, and the rest has the whole width. */}
                <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 @min-[19rem]:grid-cols-[minmax(0,1fr)_auto_auto]">
                  <span className="contents leading-snug @min-[19rem]:block @min-[19rem]:min-w-0">
                    <span className="block text-[1.05rem] font-extrabold @min-[19rem]:text-[1.15rem]">
                      {name(order)}
                    </span>
                    <span className="col-span-2 block text-[0.95rem] text-muted-foreground">
                      {contents(order)}
                    </span>
                    <span className="col-span-2 block text-[0.95rem] text-muted-foreground">
                      {minutes < 1
                        ? tn("heldNow", order.heldBy)
                        : fill("heldAgo", { ago: span(minutes), name: order.heldBy })}
                    </span>
                  </span>
                  <span className="col-start-2 row-start-1 text-[1.05rem] font-extrabold @min-[19rem]:text-[1.15rem] whitespace-nowrap tabular-nums">
                    {rm(order.total)}
                  </span>
                  <ChevronRight aria-hidden="true" className="hidden size-5 @min-[19rem]:block" />
                </span>
                {amiss && (
                  <span className="mt-2.5 flex items-center gap-2 rounded-[0.65rem] bg-warn-soft px-3 py-2 text-[0.95rem] leading-tight font-bold text-warn">
                    <TriangleAlert aria-hidden="true" className="size-4.5 shrink-0" />
                    {amiss}
                  </span>
                )}
                {ended && (
                  <span className="mt-2.5 flex items-center gap-2 rounded-[0.65rem] bg-busy-soft px-3 py-2 text-[0.95rem] leading-tight font-bold text-busy">
                    <UserRoundCheck aria-hidden="true" className="size-4.5 shrink-0" />
                    {tn(ended.state === "resumed" ? "resumedBy" : "deletedBy", ended.by)}
                  </span>
                )}
              </button>
            </li>
          );
        })}
        {found.length === 0 && (
          <li className="px-4 pt-10 text-center text-muted-foreground">
            {t(orders.length === 0 ? "noHeldOrders" : "noSuchOrders")}
          </li>
        )}
      </ul>
      <p className="flex shrink-0 items-center gap-2.5 rounded-[0.7rem] bg-muted px-3.5 py-3 text-[0.95rem] leading-tight font-semibold text-muted-foreground">
        <Info aria-hidden="true" className="size-5 shrink-0" />
        {t("heldNotSent")}
      </p>
    </>
  );
}
