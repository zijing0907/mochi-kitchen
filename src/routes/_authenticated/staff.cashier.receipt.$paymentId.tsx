import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { ReceiptDesk } from "@/components/staff/counter/ReceiptDesk";
import { useOpenBills } from "@/components/staff/counter/use-bills";
import { unpaid } from "@/lib/counter-pay";
import { RECEIPT_WAYS, type ReceiptWay } from "@/lib/receipt";

/** The receipt of a payment that was just taken. `way` is what the cashier tapped to come here. */
export const Route = createFileRoute("/_authenticated/staff/cashier/receipt/$paymentId")({
  validateSearch: ({ way }: Record<string, unknown>): { way?: ReceiptWay } => {
    const known = RECEIPT_WAYS.find((one) => one === way);
    return known ? { way: known } : {};
  },
  component: PaymentReceipt,
});

function PaymentReceipt() {
  const { paymentId } = Route.useParams();
  const { way } = Route.useSearch();
  const navigate = useNavigate();
  // Whoever sat with them may still have to pay.
  const table = useOpenBills().data?.tables.find(
    ({ bills }) =>
      bills.some(({ payment }) => payment?.id === paymentId) && unpaid(bills).length > 0,
  );
  return (
    <ReceiptDesk
      key={paymentId}
      of={{ paymentId }}
      way={way}
      onBack={() => void navigate({ to: "/staff/cashier/pay", search: { payment: paymentId } })}
      onDone={() =>
        void (table
          ? navigate({ to: "/staff/cashier/bills", search: { table: table.id } })
          : navigate({ to: "/staff/cashier" }))
      }
    />
  );
}
