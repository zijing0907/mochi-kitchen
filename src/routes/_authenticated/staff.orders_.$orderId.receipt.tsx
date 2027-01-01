import { createFileRoute } from "@tanstack/react-router";

import { ReceiptDesk } from "@/components/staff/counter/ReceiptDesk";
import { useBackToOrder } from "@/components/staff/OrderLink";
import { NotYourPage } from "@/components/staff/StaffShell";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";

/** A receipt that is opened again later: every copy of it says so. `refund` is for that of a refund. */
export const Route = createFileRoute("/_authenticated/staff/orders_/$orderId/receipt")({
  validateSearch: ({ refund }: Record<string, unknown>): { refund?: string } =>
    typeof refund === "string" ? { refund } : {},
  head: staffHead("Receipt", "Another copy of a receipt, for the staff of Mochi's Little Kitchen."),
  component: LaterReceipt,
});

function LaterReceipt() {
  const { orderId } = Route.useParams();
  const { refund } = Route.useSearch();
  const { can } = useDesk();
  const back = useBackToOrder(orderId);
  if (!can("payments")) return <NotYourPage />;
  return (
    <ReceiptDesk
      key={refund ?? orderId}
      of={refund ? { refundId: refund } : { orderId }}
      later
      onBack={back}
      onDone={back}
    />
  );
}
