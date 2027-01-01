import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";

import { FailedPage } from "@/components/staff/handover/FailedPage";
import { NotYourPage } from "@/components/staff/StaffShell";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";

export const Route = createFileRoute("/_authenticated/staff/orders_/$orderId/failed")({
  head: staffHead(
    "Failed delivery",
    "What becomes of an order that did not arrive, for the managers of Mochi's Little Kitchen.",
  ),
  component: FailedDelivery,
});

/** Only for whoever decides about refunds. At the cashier's, a manager decides with their PIN instead. */
function FailedDelivery() {
  const { orderId } = Route.useParams();
  const { can } = useDesk();
  const navigate = useNavigate();
  const { history } = useRouter();
  if (!can("refunds")) return <NotYourPage />;
  return (
    <FailedPage
      key={orderId}
      orderId={orderId}
      onBack={() => {
        if (history.canGoBack()) history.back();
        else void navigate({ to: "/staff/orders/handover", search: { at: orderId } });
      }}
    />
  );
}
