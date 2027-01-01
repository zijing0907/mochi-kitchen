import { useLineText } from "@/components/OrderParts";
import { useI18n } from "@/lib/i18n";
import type { OrderLine } from "@/lib/pricing";
import { cn } from "@/lib/utils";

import { Stepper } from "./Stepper";

type Line = Omit<OrderLine, "unitPrice">;

/** Which of an order's items, and how many of each, by their keys. */
export function ItemChoice<Of extends Line>({
  lines,
  there,
  none,
  priceOf,
  chosen,
  onChange,
}: {
  lines: readonly Of[];
  /** How many of a line can be chosen. */
  there: (line: Of) => number;
  /** What is said of a line that nothing can be chosen of. */
  none?: string;
  /** What that many of a line cost. Leave it out where that does not matter. */
  priceOf?: (line: Of, qty: number) => string;
  chosen: Readonly<Record<string, number>>;
  onChange: (chosen: Record<string, number>) => void;
}) {
  const { t, fill } = useI18n();
  const lineText = useLineText();
  return (
    <ul
      aria-label={t("chooseItems")}
      className="mt-3 divide-y divide-line overflow-hidden rounded-[0.9rem] border border-line"
    >
      {lines.map((line) => {
        const { name, options } = lineText(line);
        const all = there(line);
        const qty = Math.min(chosen[line.key] ?? 0, all);
        const set = (next: number) => onChange({ ...chosen, [line.key]: next });
        const counted = qty > 0 && all > 1;
        const right = (
          <>
            {!counted && (
              <span className="shrink-0 text-[0.95rem] font-semibold text-muted-foreground tabular-nums">
                {(all === 0 && none) || fill("itemsOf", { qty, all })}
              </span>
            )}
            {priceOf && (
              <span className="w-20 shrink-0 text-right whitespace-nowrap tabular-nums">
                {priceOf(line, qty || all)}
              </span>
            )}
          </>
        );
        return (
          <li
            key={line.key}
            data-testid="item-choice"
            className={cn("flex items-center gap-3 pr-4 font-bold", qty > 0 && "bg-secondary/50")}
          >
            <label
              className={cn(
                "flex min-h-14 min-w-0 flex-1 items-center gap-3 py-1.5 pl-4",
                all === 0 && "text-muted-foreground",
              )}
            >
              <input
                type="checkbox"
                checked={qty > 0}
                disabled={all === 0}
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
                  stuck={qty >= all}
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
