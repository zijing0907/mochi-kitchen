import { Wifi, WifiOff } from "lucide-react";

import counter from "@/assets/device-counter.webp";
import counterLarge from "@/assets/device-counter-large.webp";
import kitchen from "@/assets/device-kitchen.webp";
import tablet from "@/assets/device-tablet.webp";
import type { DeviceKind } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { useSpan } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import type { DeviceEntry } from "./device-entries";

const PICTURES: Record<DeviceKind, string> = { counter, kitchen, tablet };

export function DevicePicture({
  kind,
  large = false,
  className,
}: {
  kind: DeviceKind;
  large?: boolean;
  className?: string;
}) {
  return (
    <img
      src={large && kind === "counter" ? counterLarge : PICTURES[kind]}
      alt=""
      className={cn("shrink-0 rounded-xl object-cover", className)}
    />
  );
}

/** Whether it is there right now, and otherwise for how long it has not been. */
export function OnlineNote({ device, className }: { device: DeviceEntry; className?: string }) {
  const { t, tn } = useI18n();
  const span = useSpan();
  const { online, silentFor } = device;
  const Icon = online ? Wifi : WifiOff;
  return (
    <span className={cn("flex items-center gap-2", online && "text-good", className)}>
      <Icon aria-hidden="true" className="size-5 shrink-0" />
      {online
        ? t("deviceOnline")
        : silentFor === null
          ? t("notUsedYet")
          : tn("offlineFor", span(Math.floor(silentFor)))}
    </span>
  );
}
