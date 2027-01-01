import { Link } from "@tanstack/react-router";
import { useState } from "react";

import { LoadNote } from "@/components/LoadNote";
import { useI18n } from "@/lib/i18n";
import { together, useLoad } from "@/lib/load";
import { countTables } from "@/lib/staff-watch";
import { useTill } from "@/lib/till";
import { useTables, useWatch } from "@/lib/use-watch";
import { cn } from "@/lib/utils";

import { CounterDialog, goButton, pick } from "./dialog";

/** Where somebody sits who orders at the counter. Only a free table starts a new bill. */
export function TableDialog({ onClose }: { onClose: () => void }) {
  const { t, tn, fill } = useI18n();
  const { order, change } = useTill();
  const orders = useWatch();
  const { query, tables } = useTables(orders.watched);
  const load = together(useLoad(orders.query), useLoad(query));
  const [picked, setPicked] = useState(order.table?.id ?? null);
  // Somebody can sit down there while this is open.
  const chosen = tables?.find(({ table, state }) => table.id === picked && state === "free")?.table;
  const shown = tables?.filter(({ state }) => state !== "off") ?? [];
  return (
    <CounterDialog
      wide
      title={t("chooseTable")}
      note={tables && fill("tablesFree", countTables(tables))}
      onClose={onClose}
    >
      {!tables ? (
        <LoadNote load={load} failed={t("tablesFailed")} className="py-12" />
      ) : shown.length === 0 ? (
        <p className="py-12 text-center text-muted-foreground">{t("noTables")}</p>
      ) : (
        <div
          role="radiogroup"
          aria-label={t("chooseTable")}
          className="mt-4 grid grid-cols-[repeat(auto-fill,minmax(5.6rem,1fr))] gap-2.5 sm:grid-cols-5"
        >
          {shown.map(({ table, state }) => {
            const free = state === "free";
            return (
              <button
                key={table.id}
                type="button"
                role="radio"
                aria-checked={table.id === chosen?.id}
                disabled={!free}
                onClick={() => setPicked(table.id)}
                className={cn(
                  pick,
                  "flex min-h-22 flex-col items-center justify-center px-1 text-center text-[0.95rem] font-semibold",
                  free && table.id !== chosen?.id && "border-free/80 text-muted-foreground",
                )}
              >
                <span
                  className={cn(
                    "text-[1.4rem] leading-tight font-extrabold wrap-anywhere",
                    free && "text-foreground",
                  )}
                >
                  {table.no}
                </span>
                {t(free ? "tableFree" : "tableUsed")}
              </button>
            );
          })}
        </div>
      )}
      <div className="mt-4 mb-3 flex flex-wrap items-center justify-between gap-x-4 font-semibold text-muted-foreground max-sm:mt-auto max-sm:pt-4">
        {t("addToUsed")}
        <Link
          to="/staff/cashier/bills"
          search={{ add: true }}
          className="flex min-h-11 items-center rounded-lg font-bold text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
        >
          {t("findItsBill")}
        </Link>
      </div>
      <button
        type="button"
        disabled={!chosen}
        onClick={() => {
          if (!chosen) return;
          change({
            mode: "dinein",
            table: { id: chosen.id, tableNo: chosen.no },
            bill: null,
            // Whose bill it was has nothing to do with the new table.
            ...(order.bill && { memberId: null, couponId: null }),
          });
          onClose();
        }}
        className={cn(goButton, "w-full shrink-0")}
      >
        {chosen ? tn("useTable", chosen.no) : t("chooseTable")}
      </button>
    </CounterDialog>
  );
}
