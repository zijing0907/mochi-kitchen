import { useRouter } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { useEffect, useState } from "react";

import deliveryIcon from "@/assets/i-delivery.webp";
import pickupIcon from "@/assets/i-pickup.webp";
import scanIcon from "@/assets/i-scan.webp";
import { BottomSheet } from "@/components/BottomSheet";
import { ScanSheet } from "@/components/ScanSheet";
import { useI18n } from "@/lib/i18n";
import { useOrderStart } from "@/lib/order-mode";
import { useStore } from "@/lib/store";
import { cn } from "@/lib/utils";

const ways = [
  {
    way: "pickup",
    name: "modePickup",
    hint: "modePickupHint",
    icon: pickupIcon,
    tint: "bg-secondary",
  },
  {
    way: "delivery",
    name: "delivery",
    hint: "modeDeliveryHint",
    icon: deliveryIcon,
    tint: "bg-blush-soft",
  },
  {
    way: "scan",
    name: "modeScan",
    hint: "modeScanHint",
    icon: scanIcon,
    tint: "bg-sky-soft/30",
  },
] as const;

/**
 * Asks how to order when the menu is opened before anything was picked. It is mounted once, above
 * every page, so there is never a second one, and the scanner takes its place instead of covering it.
 */
export function OrderModeSheet() {
  const { t, other } = useI18n();
  const { askingMode, setAskingMode } = useStore();
  const { startOrder } = useOrderStart();
  const router = useRouter();
  const [scanning, setScanning] = useState(false);

  // Going to another page puts it away, as it does the sheets that belong to a page.
  useEffect(
    () =>
      router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
        if (!pathChanged) return;
        setAskingMode(false);
        setScanning(false);
      }),
    [router, setAskingMode],
  );

  const choose = (way: (typeof ways)[number]["way"]) => {
    setAskingMode(false);
    if (way === "scan") setScanning(true);
    else startOrder(way);
  };

  return (
    <>
      <BottomSheet open={askingMode} onClose={() => setAskingMode(false)} title={t("modeTitle")}>
        <ul className="min-h-0 space-y-2.5 overflow-y-auto px-4 pt-1 pb-6">
          {ways.map((w) => (
            <li key={w.way}>
              <button
                type="button"
                data-testid={`mode-${w.way}`}
                onClick={() => choose(w.way)}
                className={cn(
                  "grid w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-transform active:scale-95",
                  w.tint,
                )}
              >
                <img src={w.icon} alt="" className="h-16 w-20 object-contain" />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="font-hand text-xl tracking-[0.1em] text-ink">{t(w.name)}</span>
                    <span className="text-[10px] tracking-[0.12em] text-ink/80 uppercase">
                      {t(w.name, other)}
                    </span>
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-foreground/80">
                    {t(w.hint)}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-ink/60" />
              </button>
            </li>
          ))}
        </ul>
      </BottomSheet>
      <ScanSheet open={scanning} onClose={() => setScanning(false)} />
    </>
  );
}
