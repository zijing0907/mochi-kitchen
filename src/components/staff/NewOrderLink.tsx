import { Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { cn } from "@/lib/utils";

import { mainButton } from "./styles";

/** The way to the counter, for whoever sells there. Where there is little room it is only its sign. */
export function NewOrderLink({ className }: { className?: string }) {
  const { t } = useI18n();
  const { can } = useDesk();
  if (!can("payments")) return null;
  return (
    <Link
      to="/staff/cashier"
      aria-label={t("newCounterOrder")}
      className={cn(
        mainButton,
        "h-11.5 px-4.5 @max-[54rem]/page:w-11.5 @max-[54rem]/page:px-0",
        className,
      )}
    >
      <Plus aria-hidden="true" strokeWidth={2.6} className="size-5.5" />
      <span className="@max-[54rem]/page:hidden">{t("newCounterOrder")}</span>
    </Link>
  );
}
