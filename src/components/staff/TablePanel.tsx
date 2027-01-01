import { Banknote } from "lucide-react";
import type { ReactNode } from "react";

import { LoadNote } from "@/components/LoadNote";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n, type Key } from "@/lib/i18n";
import type { Load } from "@/lib/load";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, usePaceText, useSpan } from "@/lib/staff-label";
import type { TableState, Watched, WatchedTable } from "@/lib/staff-watch";
import { cn } from "@/lib/utils";

import { useTakePayment } from "./counter/use-take-payment";
import { CafeTable } from "./icons";
import { OrderLink } from "./OrderLink";
import { card, menu, menuItem, panelTitle } from "./styles";

const LOOKS: Record<TableState, { label: Key; tile: string; icon: string; solid: boolean }> = {
  free: { label: "tableFree", tile: "border-free/55 bg-card", icon: "text-free", solid: false },
  inUse: {
    label: "tableUsed",
    tile: "border-transparent bg-busy-soft",
    icon: "text-busy",
    solid: true,
  },
  attention: {
    label: "needsAttention",
    tile: "border-alert/80 bg-alert-soft",
    icon: "text-alert",
    solid: true,
  },
  off: {
    label: "tableOff",
    tile: "border-dashed border-line bg-transparent text-muted-foreground",
    icon: "text-muted-foreground/60",
    solid: false,
  },
};

function TableIcon({ state, className }: { state: TableState; className?: string }) {
  const { icon, solid } = LOOKS[state];
  return (
    <CafeTable
      aria-hidden="true"
      fill={solid ? "currentColor" : "none"}
      className={cn("shrink-0", icon, className)}
    />
  );
}

/** The branch's tables, each once, however many customers sit there. */
export function TablePanel({
  tables,
  now,
  load,
  usedOnly,
  className,
}: {
  tables: readonly WatchedTable[] | null;
  now: number | null;
  load: Load;
  usedOnly: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const branchLabel = useBranchLabel();
  const { branchId: here } = useDesk();
  const used = (table: WatchedTable) => table.state === "inUse" || table.state === "attention";
  const shown = tables?.filter((table) => !usedOnly || used(table)) ?? [];
  // Each branch may have an A01, so in the whole café they are kept apart.
  const branches = here === null ? [...new Set(shown.map(({ table }) => table.branchId))] : [here];
  const states = (["free", "inUse", "attention", "off"] as const).filter(
    (state) => state !== "off" || tables?.some((table) => table.state === "off"),
  );
  return (
    <section
      id="tables"
      aria-label={t("tableStatus")}
      data-testid="tables"
      className={cn(card, "flex min-w-0 flex-col px-4 pt-3 pb-3.5", className)}
    >
      <h2 className={cn(panelTitle, "flex min-h-10 shrink-0 items-center")}>{t("tableStatus")}</h2>
      {!tables || now === null ? (
        <LoadNote load={load} failed={t("tablesFailed")} className="px-4 py-8" />
      ) : shown.length === 0 ? (
        <p className="border-t border-line py-4 text-muted-foreground">
          {t(tables.length === 0 ? "noTables" : "noTableUsed")}
        </p>
      ) : (
        <>
          {branches.map((branch) => (
            <div key={branch} className="flex flex-auto flex-col not-first:mt-3">
              {here === null && (
                <h3 className="mb-1.5 text-sm font-bold text-muted-foreground">
                  {branch ? branchLabel(branch) : "—"}
                </h3>
              )}
              <ul
                className={cn(
                  "grid flex-1 auto-rows-fr gap-1.5 min-[1100px]:gap-2",
                  shown.some(({ table }) => table.no.length > 4)
                    ? "grid-cols-[repeat(auto-fill,minmax(5.4rem,1fr))]"
                    : "grid-cols-[repeat(auto-fill,minmax(max(2.9rem,min(4.5rem,(100%_-_2rem)/5)),1fr))]",
                )}
              >
                {shown
                  .filter(({ table }) => here !== null || table.branchId === branch)
                  .map((table) => (
                    <Tile key={table.table.id} table={table} now={now} />
                  ))}
              </ul>
            </div>
          ))}
          <ul
            aria-hidden="true"
            className="mt-3 flex shrink-0 flex-wrap justify-between gap-x-4 gap-y-1"
          >
            {states.map((state) => (
              <li key={state} className="flex items-center gap-1.5 text-[0.85rem]">
                <TableIcon state={state} className="size-5" />
                {t(LOOKS[state].label)}
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}

/** Whom staff can look at from a table: every open bill, and rounds that were paid before they were served. */
function guestsAt({ table, rounds }: WatchedTable) {
  const bills = table.bills.map(({ id, guest, orders }) => {
    const open = rounds.find(({ order }) => orders.includes(order.id));
    return { id, guest, count: orders.length, open, orderId: open?.order.id ?? orders.at(-1)! };
  });
  const billed = new Set(table.bills.flatMap(({ orders }) => orders));
  const paid = rounds
    .filter(({ order }) => !billed.has(order.id))
    .map((open) => ({
      id: open.order.id,
      // The kitchen, which is not told, has nothing to do with the tables.
      guest: open.order.desk?.guest ?? true,
      count: 1,
      open,
      orderId: open.order.id,
    }));
  return [...bills, ...paid];
}

function Tile({ table, now }: { table: WatchedTable; now: number }) {
  const { t, tn } = useI18n();
  const span = useSpan();
  const paceText = usePaceText();
  const { can } = useDesk();
  const takePayment = useTakePayment();
  const { state } = table;
  const { label, tile } = LOOKS[state];
  const guests = guestsAt(table);
  const [worst] = table.rounds;
  const note =
    state === "attention" && worst
      ? worst.pace.stage === "overdue"
        ? t("tableLate")
        : span(worst.pace.minutes)
      : guests.length > 1
        ? tn("tableBills", guests.length)
        : null;
  const look = cn(
    "flex h-full min-h-15 w-full flex-col items-center justify-center rounded-[0.65rem] border px-0.5 py-1 text-center",
    tile,
  );
  const inside = (
    <>
      <TableIcon state={state} className="size-7" />
      <span className="max-w-full text-[0.95rem] leading-tight font-bold break-words">
        {table.table.no}
      </span>
      {note && (
        <span
          className={cn(
            "text-[0.8rem] leading-tight font-bold",
            state === "attention" ? "text-alert" : "text-busy",
          )}
        >
          {note}
        </span>
      )}
      <span className="sr-only">
        {t(label)}
        {state === "attention" && worst && `, ${paceText(worst, now, true)}`}
      </span>
    </>
  );
  const live =
    "outline-hidden hover:brightness-97 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1";
  const [only] = guests;
  return (
    <li data-testid="table" data-state={state} className="min-w-0">
      {!only ? (
        <div className={look}>{inside}</div>
      ) : guests.length === 1 ? (
        <OrderLink id={only.orderId} className={cn(look, live)}>
          {inside}
        </OrderLink>
      ) : (
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(look, live)}>{inside}</DropdownMenuTrigger>
          <DropdownMenuContent align="end" className={cn(menu, "min-w-64")}>
            {guests.map(({ id, guest, count, open, orderId }) => (
              <DropdownMenuItem key={id} asChild className={cn(menuItem, "justify-between gap-6")}>
                <OrderLink id={orderId}>
                  <span className="font-semibold">
                    {t(guest ? "guestLabel" : "memberLabel")} · {tn("roundsCount", count)}
                  </span>
                  <Doing open={open}>{open && paceText(open, now)}</Doing>
                </OrderLink>
              </DropdownMenuItem>
            ))}
            {can("payments") && table.table.bills.length > 0 && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className={menuItem}
                  onSelect={() => takePayment({ table: table.table.id }, table.table.branchId)}
                >
                  <Banknote aria-hidden="true" />
                  {t("takePayment")}
                </DropdownMenuItem>
              </>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

const Doing = ({ open, children }: { open: Watched | undefined; children: ReactNode }) => (
  <span
    className={cn(
      "text-sm",
      open?.pace.tone === "urgent" ? "font-bold text-alert" : "text-muted-foreground",
    )}
  >
    {children}
  </span>
);
