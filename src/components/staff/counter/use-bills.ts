import { useServerFn } from "@tanstack/react-start";
import { Clock, ReceiptText, TriangleAlert, type LucideIcon } from "lucide-react";
import { useCallback, useMemo } from "react";

import { unpaid, type CounterBill, type OpenTable } from "@/lib/counter-pay";
import { getOpenBills } from "@/lib/counter-pay.functions";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { usePaceText, useSpan } from "@/lib/staff-label";
import { needsSomebody } from "@/lib/staff-watch";
import { useTill } from "@/lib/till";
import { useWatch } from "@/lib/use-watch";

/** A payment that nobody finished lets go of its bill without anybody saying so. */
const LOOK_AGAIN_MS = 60_000;

/** The branch's tables with a bill to be paid. */
export function useOpenBills() {
  const { can } = useDesk();
  const { branchId } = useTill();
  const load = useServerFn(getOpenBills);
  return useBranchData("bills", can("payments"), () => load({ data: { branchId } }), {
    everyMs: LOOK_AGAIN_MS,
  });
}

export type TableNote = { text: string; tone: "urgent" | "warn" | "calm"; icon: LucideIcon };
/** How a table is doing: why it needs somebody, that it waits to pay, or for how long it has been there. */
export function useTableNote(): (table: OpenTable) => TableNote {
  const { t, tn } = useI18n();
  const paceText = usePaceText();
  const span = useSpan();
  const { watched, now } = useWatch();
  return useCallback(
    ({ id, bills }) => {
      const open = unpaid(bills);
      const count =
        bills.length > open.length
          ? `, ${tn("billsLeft", open.length)}`
          : open.length > 1
            ? `, ${tn("tableBills", open.length)}`
            : "";
      const rounds = watched?.filter(({ order }) => order.tableId === id);
      const [worst] = rounds ?? [];
      if (worst && now !== null && needsSomebody(worst))
        return { text: paceText(worst, now, true) + count, tone: "urgent", icon: TriangleAlert };
      if (rounds?.length === 0)
        return { text: t("awaitingPayment") + count, tone: "warn", icon: ReceiptText };
      const since = Math.min(...open.map((bill) => bill.since));
      const minutes = Math.floor(((now ?? since) - since) / 60_000);
      return { text: tn("seatedFor", span(minutes)) + count, tone: "calm", icon: Clock };
    },
    [t, tn, paceText, span, watched, now],
  );
}

export type TableRow = { table: OpenTable; note: TableNote };
/** The tables as the cashier needs them: who waits to pay, who needs somebody, then who came first. */
export function useTableRows(tables: readonly OpenTable[] | undefined): TableRow[] | undefined {
  const note = useTableNote();
  return useMemo(() => {
    const order: TableNote["tone"][] = ["warn", "urgent", "calm"];
    const since = ({ bills }: OpenTable) => Math.min(...unpaid(bills).map((bill) => bill.since));
    return tables
      ?.map((table) => ({ table, note: note(table) }))
      .sort(
        (a, b) =>
          order.indexOf(a.note.tone) - order.indexOf(b.note.tone) ||
          since(a.table) - since(b.table) ||
          a.table.tableNo.localeCompare(b.table.tableNo),
      );
  }, [tables, note]);
}

/** Says which bills of a table are not in this payment: "Bill 2, RM 24.00, stays unpaid." Null when none is. */
export function useLeftOver(): (others: readonly CounterBill[], after?: boolean) => string | null {
  const { tn, fill } = useI18n();
  return useCallback(
    (others, after = false) => {
      const [only] = others;
      if (!only) return null;
      const amount = rm(others.reduce((sum, { total }) => sum + total, 0));
      return others.length === 1
        ? fill(after ? "billStill" : "billStays", { bill: tn("billNo", only.no), amount })
        : fill(after ? "billsStill" : "billsStay", { count: String(others.length), amount });
    },
    [tn, fill],
  );
}
