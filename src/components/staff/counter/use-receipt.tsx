import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import type { ReceiptCopy, ReceiptOf, ReceiptWay } from "@/lib/receipt";
import { copyReceiptNow, getReceipt } from "@/lib/receipt.functions";
import { useBranchData, useDesk } from "@/lib/staff-desk";

import { Paper } from "./Paper";
import { useRequestId } from "./use-request-id";

type PerWay<T> = Record<ReceiptWay, T>;

/**
 * One receipt with its copies. Printing and sending are two things that fail and are tried again each by itself,
 * and neither can change what was paid. `later` is for one from the order history: its copies are never the first.
 */
export function useReceipt(of: ReceiptOf, later: boolean) {
  const { t } = useI18n();
  const { can } = useDesk();
  const load = useServerFn(getReceipt);
  const copyNow = useServerFn(copyReceiptNow);
  const [id] = Object.values(of);
  const query = useBranchData(`receipt ${id}`, can("payments"), () => load({ data: { what: of } }));
  const info = query.data ?? null;
  const requestId = useRequestId();
  /** How many answers there were: the next try after one is another copy. */
  const answers = useRef<PerWay<number>>({ print: 0, email: 0 });
  const [busy, setBusy] = useState<ReceiptWay | null>(null);
  const [last, setLast] = useState<PerWay<ReceiptCopy | null>>({ print: null, email: null });
  /** What the demo's printer and email do. */
  const [fails, setFails] = useState<PerWay<boolean>>({ print: false, email: false });
  /** The last one that was printed. Its number makes the browser print again. */
  const [sheet, setSheet] = useState<{ no: number; reprintAt: number | null } | null>(null);
  const [openedAt] = useState(() => Date.now());

  const hand = async (way: ReceiptWay, to: string | null = null) => {
    setBusy(way);
    try {
      const copy = await inTime(
        copyNow({
          data: {
            what: of,
            requestId: requestId([way, to, answers.current]),
            way,
            to,
            later,
            fails: fails[way],
          },
        }),
      );
      if (!copy) {
        toast.error(t("noReceipt"));
        return;
      }
      answers.current = { ...answers.current, [way]: answers.current[way] + 1 };
      setLast((now) => ({ ...now, [way]: copy }));
      if (way === "print" && copy.worked)
        setSheet({ no: answers.current.print, reprintAt: copy.reprint ? copy.at : null });
    } catch {
      toast.error(t("counterNoAnswer"));
    } finally {
      setBusy(null);
    }
  };

  const copies = [last.print, last.email].filter((copy) => !!copy?.worked && copy.reprint);
  const reprintAt =
    copies.sort((a, b) => b!.at - a!.at)[0]?.at ?? (later && info ? openedAt : null);
  return {
    info,
    load: useLoad(query),
    gone: query.data === null,
    busy,
    last,
    /** Whether the next copy is not the first one. */
    isCopy: (way: ReceiptWay) => later || !!info?.copied[way] || !!last[way]?.worked,
    fails,
    setFails,
    hand,
    reprintAt,
    /** What the browser prints: only this, and only once it says everything that it has to. */
    sheet: sheet && info && (
      <PrintSheet key={sheet.no}>
        <Paper paper={info.paper} reprintAt={sheet.reprintAt} />
      </PrintSheet>
    ),
  };
}
export type ReceiptCopies = ReturnType<typeof useReceipt>;

/** Stands next to the page, unseen, and is all that is printed (`data-print-sheet` in styles.css). */
function PrintSheet({ children }: { children: ReactNode }) {
  useEffect(() => {
    // Once, and only when the browser has drawn it.
    const timer = window.setTimeout(() => window.print());
    return () => window.clearTimeout(timer);
  }, []);
  return createPortal(<div data-print-sheet="">{children}</div>, document.body);
}
