import { Link } from "@tanstack/react-router";
import { PackageCheck } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { useHandover } from "@/lib/use-handover";
import { cn } from "@/lib/utils";

import { plainButton } from "./styles";

/**
 * The way to the page for pickups and deliveries, with how many of them need somebody, or else how many there are.
 * Where there is little room it is only its sign.
 */
export function HandoverLink({ className }: { className?: string }) {
  const { t, tn } = useI18n();
  const { can } = useDesk();
  const { placed } = useHandover();
  if (!can("orders")) return null;
  const urgent = placed?.filter(({ group, tone }) => group === "attention" || tone !== "calm");
  const needs = urgent?.length ?? 0;
  const count = needs || (placed?.length ?? 0);
  const says = count > 0 && tn(needs ? "handoverNeeds" : "foundOrders", count);
  return (
    <Link
      to="/staff/orders/handover"
      search={{}}
      aria-label={[t("handoverPage"), says].filter(Boolean).join(": ")}
      className={cn(
        plainButton,
        "relative h-11.5 px-4 @max-[62rem]/page:w-11.5 @max-[62rem]/page:px-0",
        className,
      )}
    >
      <PackageCheck aria-hidden="true" strokeWidth={1.9} className="size-5.5" />
      <span className="@max-[62rem]/page:hidden">{t("handoverPage")}</span>
      {count > 0 && (
        <span
          aria-hidden="true"
          data-testid="handover-badge"
          className={cn(
            "flex h-5.5 min-w-5.5 items-center justify-center rounded-full px-1.5 text-xs font-extrabold tabular-nums @max-[62rem]/page:absolute @max-[62rem]/page:-top-1.5 @max-[62rem]/page:-right-1.5",
            needs ? "bg-alert text-card" : "bg-secondary text-secondary-foreground",
          )}
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
