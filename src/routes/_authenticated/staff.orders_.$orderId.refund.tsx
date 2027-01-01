import { createFileRoute } from "@tanstack/react-router";

import { RefundPage } from "@/components/staff/counter/RefundPage";
import { useBackToOrder } from "@/components/staff/OrderLink";
import { NotYourPage } from "@/components/staff/StaffShell";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";

export const Route = createFileRoute("/_authenticated/staff/orders_/$orderId/refund")({
  head: staffHead("Refund", "Refunds for the staff of Mochi's Little Kitchen."),
  component: RefundOrder,
});

function RefundOrder() {
  const { orderId } = Route.useParams();
  const { can } = useDesk();
  const back = useBackToOrder(orderId);
  if (!can("payments")) return <NotYourPage />;
  return <RefundPage key={orderId} orderId={orderId} onBack={back} />;
}
