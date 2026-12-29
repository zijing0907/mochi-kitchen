import { Link } from "@tanstack/react-router";
import { LifeBuoy } from "lucide-react";

import { useI18n } from "@/lib/i18n";

/**
 * Opens a new enquiry already tied to this order. For a dine-in round the enquiry also carries the
 * customer's personal dining visit, which the database takes from the order itself.
 */
export function GetHelpLink({ orderId, className = "" }: { orderId: string | null; className?: string }) {
  const { t } = useI18n();
  return (
    <Link
      to="/support/new"
      search={orderId ? { order: orderId } : {}}
      data-testid="get-help"
      className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-4 py-2 text-xs font-bold text-ink print:hidden ${className}`}
    >
      <LifeBuoy className="h-4 w-4 text-primary" aria-hidden="true" />
      {t(orderId ? "getHelpOrder" : "getHelp")}
    </Link>
  );
}
