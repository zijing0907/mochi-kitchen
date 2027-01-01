import { useI18n } from "@/lib/i18n";
import { readyAt, type AtStation, type KitchenOrder, type ReadyOrder } from "@/lib/kitchen";
import { calledNo } from "@/lib/order-types";
import { READY_LIMITS } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import type { Kitchen } from "./use-kitchen";
import type { KitchenWords } from "./words";

const MINUTE = 60_000;
const cell = "px-[0.7em] py-[0.62em] text-left align-middle";

/** Whether it waits longer than it should, by the same limits as the staff's overview. */
function isSlow({ order: { mode, collectAt }, since }: ReadyOrder, now: number): boolean {
  if (mode === "dinein") return now - since >= READY_LIMITS.unserved * MINUTE;
  if (mode === "delivery") return now - since >= READY_LIMITS.undispatched * MINUTE;
  return now - Math.max(since, collectAt ?? 0) >= READY_LIMITS.uncollected * MINUTE;
}

/** What is ready and still in the café, the one that waits longest first. */
export function ReadyList({
  orders,
  station,
  size,
  now,
  connected,
  taps,
  words,
}: {
  orders: readonly KitchenOrder[];
  station: AtStation;
  size: number;
  now: number;
  connected: boolean;
  taps: Kitchen["taps"];
  words: KitchenWords;
}) {
  const { t, tn } = useI18n();
  const ready = readyAt(orders, station);
  if (ready.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[0.4em] px-[2em] text-center">
        <h2 className="text-[2.4em] leading-tight font-extrabold">{t("nothingReady")}</h2>
        <p className="text-[1.4em] font-medium">{t("nothingReadyHint")}</p>
      </div>
    );
  }
  return (
    <div className="min-h-0 flex-1 overflow-y-auto p-[0.5em]" style={{ fontSize: `${size}em` }}>
      <table className="w-full table-fixed border-collapse bg-card">
        <thead>
          <tr className="border-b-2 border-foreground text-muted-foreground *:font-semibold">
            <th className={cn(cell, "w-[13%]")}>
              <span className="text-[1.1em]">{t("order")}</span>
            </th>
            <th className={cn(cell, "w-[20%]")}>
              <span className="text-[1.1em]">{t("typeColumn")}</span>
            </th>
            <th className={cell}>
              <span className="text-[1.1em]">{t("itemsTitle")}</span>
            </th>
            <th className={cn(cell, "w-[10.5%]")}>
              <span className="text-[1.1em]">{t("waitingColumn")}</span>
            </th>
            <th className="w-[11.5%]">
              <span className="sr-only">{t("putBack")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {ready.map((one) => {
            const { order, lines, since, presses } = one;
            const minutes = Math.max(0, Math.floor((now - since) / MINUTE));
            const no = calledNo(order);
            return (
              <tr key={order.id} data-testid="ready-row" className="h-[4.2em] border-b border-line">
                <th scope="row" className={cell}>
                  <span className="text-[1.8em] leading-none font-extrabold">{no}</span>
                </th>
                <td className={cell}>
                  <span className="text-[1.3em] font-semibold">{words.kind(order, true)}</span>
                </td>
                <td className={cell}>
                  <span className="block text-[1.3em] leading-[1.25] font-semibold">
                    {words.items(lines)}
                  </span>
                </td>
                <td
                  data-slow={isSlow(one, now) || undefined}
                  className={cn(
                    cell,
                    "font-semibold whitespace-nowrap data-slow:bg-warn data-slow:font-extrabold",
                  )}
                >
                  <span className="text-[1.3em]">
                    {minutes < 1 ? t("underMinute") : tn("spanMinutes", minutes)}
                  </span>
                </td>
                <td className="h-px p-0">
                  <button
                    type="button"
                    disabled={!connected}
                    aria-label={`${t("putBack")}: ${no}`}
                    onClick={() =>
                      presses.length > 0 ? taps.undo(order, presses) : taps.putBack(order, station)
                    }
                    className="h-full min-h-[4.2em] w-full touch-manipulation bg-secondary outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring focus-visible:ring-inset active:brightness-95 disabled:text-muted-foreground"
                  >
                    <span className="text-[1.3em] font-bold">{t("putBack")}</span>
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
