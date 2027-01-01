import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { toast } from "sonner";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { BillList } from "@/components/staff/counter/BillList";
import { BillsChangedDialog } from "@/components/staff/counter/BillsChangedDialog";
import { CounterPage } from "@/components/staff/counter/CounterPage";
import { TableBills } from "@/components/staff/counter/TableBills";
import { useOpenBills, useTableRows } from "@/components/staff/counter/use-bills";
import { card } from "@/components/staff/styles";
import { useIsMobile } from "@/hooks/use-mobile";
import { billChanges, type CounterBill, type OpenTable } from "@/lib/counter-pay";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

/** `table` is the one that was chosen. With `add`, a bill is looked for to add the open order to. */
export const Route = createFileRoute("/_authenticated/staff/cashier/bills")({
  validateSearch: ({ table, add }: Record<string, unknown>): { table?: string; add?: boolean } => ({
    ...(typeof table === "string" && { table }),
    ...((add === true || add === "true") && { add: true }),
  }),
  component: BillsPage,
});

function BillsPage() {
  const { t } = useI18n();
  const { table: chosenId, add = false } = Route.useSearch();
  const navigate = useNavigate();
  const phone = useIsMobile();
  const query = useOpenBills();
  const load = useLoad(query);
  const tables = query.data?.tables;
  const rows = useTableRows(tables);
  const chosen = tables?.find(({ id }) => id === chosenId);
  // Beside the list there is always a table: the first one, also after the list changed its order.
  const [firstId, setFirstId] = useState<string>();
  const first = tables?.find(({ id }) => id === firstId);
  if (rows && !first && rows[0]?.table.id !== firstId) setFirstId(rows[0]?.table.id);
  const shown = chosen ?? (phone ? undefined : first);
  const choose = (table?: string) =>
    void navigate({
      to: "/staff/cashier/bills",
      search: { ...(table && { table }), ...(add && { add }) },
      replace: true,
    });
  return (
    <CounterPage
      title={t(add ? "addToBillTitle" : "findBill")}
      onBack={() => void navigate({ to: "/staff/cashier" })}
      open={chosen !== undefined}
      list={
        rows ? (
          <>
            <StaleNote load={load} className="mb-3 text-sm" />
            <BillList rows={rows} selected={shown?.id ?? null} onPick={choose} />
          </>
        ) : (
          <LoadNote load={load} failed={t("billsFailed")} className="px-4 py-12" />
        )
      }
      details={
        shown ? (
          <OneTable
            key={shown.id}
            table={shown}
            add={add}
            onBack={() => choose()}
            look={async () => (await query.refetch({ throwOnError: true })).data?.tables}
            className={cn(!chosen && "max-md:hidden")}
          />
        ) : (
          <p
            className={cn(
              card,
              "flex items-center justify-center p-8 text-center text-muted-foreground max-md:hidden",
            )}
          >
            {tables && t(tables.length === 0 ? "noOpenBills" : "chooseOpenTable")}
          </p>
        )
      }
    />
  );
}

/** Keeps the bills that were chosen as they were then, to tell when they are not the same any more. */
function OneTable({
  table,
  add,
  onBack,
  look,
  className,
}: {
  table: OpenTable;
  add: boolean;
  onBack: () => void;
  look: () => Promise<OpenTable[] | undefined>;
  className?: string;
}) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const { change } = useTill();
  // Where there is only one there is nothing to choose.
  const [seen, setSeen] = useState<CounterBill[]>(() =>
    table.bills.length === 1 && !table.bills[0]!.payment ? table.bills : [],
  );
  const [changed, setChanged] = useState<CounterBill[] | null>(null);
  const [busy, setBusy] = useState(false);
  const pay = (bills: readonly CounterBill[]) =>
    void navigate({ to: "/staff/cashier/pay", search: { bills: bills.map(({ id }) => id) } });

  const onGo = async () => {
    setBusy(true);
    try {
      const bills = (await look())?.find(({ id }) => id === table.id)?.bills ?? [];
      const now = seen.flatMap(({ id }) => bills.find((bill) => bill.id === id) ?? []);
      if (now.length < seen.length || now.some(({ paidAt }) => paidAt !== null)) {
        toast.error(t("billNotOpen"));
        setSeen(now.filter(({ paidAt }) => paidAt === null));
      } else if (now.some(({ payment }) => payment !== null)) {
        toast.error(t("billBusyNow"));
        setSeen(now.filter(({ payment }) => payment === null));
      } else if (add) {
        const { id, member, hasCoupon } = now[0]!;
        change({
          mode: "dinein",
          table: null,
          bill: { id, tableNo: table.tableNo, guest: member === null, hasCoupon },
          // The round goes on that customer's bill, so it is theirs.
          memberId: member?.id ?? null,
          couponId: null,
        });
        void navigate({ to: "/staff/cashier" });
      } else if (billChanges(seen, now)) setChanged(now);
      else pay(now);
    } catch {
      toast.error(t("billsFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <TableBills
        table={table}
        picked={seen.map(({ id }) => id)}
        add={add}
        busy={busy}
        onPick={(ids) =>
          setSeen(
            ids.flatMap(
              (id) =>
                seen.find((bill) => bill.id === id) ??
                table.bills.find((bill) => bill.id === id) ??
                [],
            ),
          )
        }
        onGo={() => void onGo()}
        onBack={onBack}
        className={className}
      />
      {changed && (
        <BillsChangedDialog
          tableNo={table.tableNo}
          before={seen}
          now={changed}
          onGo={() => pay(changed)}
          onClose={() => {
            setSeen(changed);
            setChanged(null);
          }}
        />
      )}
    </>
  );
}
