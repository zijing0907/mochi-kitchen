import { useEffect } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";

/** Tells the customer once when their time at the table has run out on this device. */
export function DiningNotice() {
  const { t } = useI18n();
  const { diningEnded, ackDiningEnded } = useStore();

  useEffect(() => {
    if (!diningEnded) return;
    toast(t("sessionEnded"), { duration: 8000 });
    ackDiningEnded();
  }, [diningEnded, ackDiningEnded, t]);

  return null;
}
