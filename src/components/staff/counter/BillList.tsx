import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { sumOf, unpaid } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { cn } from "@/lib/utils";

import { SearchBox } from "../ListTools";
import type { TableRow } from "./use-bills";

/** The tables with a bill to be paid. */
export function BillList({
  rows,
  selected,
  onPick,
}: {
  rows: readonly TableRow[];
  selected: string | null;
  onPick: (id: string) => void;
}) {
  const { t, tn } = useI18n();
  const [typed, setTyped] = useState("");
  const words = typed.trim().toLowerCase().replace(/^#/, "");
  const found = rows.filter(
    ({ table: { tableNo, bills } }) =>
      tn("table", tableNo).toLowerCase().includes(words) ||
      bills.some(({ orders }) => orders.some(({ orderNo }) => orderNo.includes(words))),
  );
  return (
    <>
      <div className="flex shrink-0 items-center gap-2.5 px-1">
        <h2 className="text-[1.5rem] leading-tight font-extrabold tracking-tight">
          {t("openTables")}
        </h2>
        <span className="min-w-7.5 rounded-full bg-busy-soft px-2.5 py-0.5 text-center font-bold tabular-nums">
          {rows.length}
        </span>
      </div>
      <div className="mt-3 mb-2.5 flex shrink-0">
        <SearchBox label={t("searchBills")} value={typed} onChange={setTyped} />
      </div>
      <ul className="-mx-1 min-h-0 flex-1 px-1 pb-1 panels:overflow-y-auto">
        {found.map(({ table, note: { text, tone, icon: Icon } }) => (
          <li
            key={table.id}
            className="@container border-b border-line has-aria-current:border-transparent has-[+li_[aria-current]]:border-transparent"
          >
            <button
              type="button"
              data-testid="open-table"
              aria-current={table.id === selected || undefined}
              onClick={() => onPick(table.id)}
              className="grid min-h-22 w-full grid-cols-[minmax(0,1fr)_auto] content-center items-center gap-x-3 rounded-[0.8rem] border border-transparent px-3.5 py-2 text-left outline-hidden hover:bg-secondary/25 focus-visible:ring-2 focus-visible:ring-ring aria-current:border-primary aria-current:bg-secondary/45 aria-current:shadow-[inset_0_0_0_1px_var(--primary)] @min-[19rem]:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              {/* In a narrow list the amount is beside the table, and the rest has the whole width. */}
              <span className="contents @min-[19rem]:block @min-[19rem]:min-w-0">
                <span className="block text-[1.15rem] leading-tight font-extrabold wrap-anywhere">
                  {tn("table", table.tableNo)}
                </span>
                <span
                  className={cn(
                    "col-span-2 mt-1 flex items-start gap-1.5 text-[0.95rem] leading-tight font-semibold text-muted-foreground",
                    tone === "warn" && "text-warn",
                    tone === "urgent" && "font-bold text-alert",
                  )}
                >
                  <Icon aria-hidden="true" className="size-4.5 shrink-0" />
                  {text}
                </span>
              </span>
              <span className="col-start-2 row-start-1 text-[1.18rem] font-extrabold whitespace-nowrap tabular-nums">
                {rm(sumOf(unpaid(table.bills)))}
              </span>
              <ChevronRight aria-hidden="true" className="hidden size-5 @min-[19rem]:block" />
            </button>
          </li>
        ))}
        {found.length === 0 && (
          <li className="px-4 pt-10 text-center text-muted-foreground">
            {t(rows.length === 0 ? "noOpenBills" : "noSuchTable")}
          </li>
        )}
      </ul>
    </>
  );
}
