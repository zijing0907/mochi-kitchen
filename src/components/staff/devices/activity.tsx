import {
  Ban,
  Clock,
  KeyRound,
  Lock,
  Pencil,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  UserCheck,
  UserX,
  Wifi,
  WifiOff,
  type LucideIcon,
} from "lucide-react";

import type { DeviceAction, DeviceEvent } from "@/lib/device";
import { useI18n, type Key } from "@/lib/i18n";
import { useMoment } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

const LOOKS: Record<DeviceAction, { icon: LucideIcon; says: Key }> = {
  device_authorised: { icon: ShieldCheck, says: "actAuthorised" },
  device_renamed: { icon: Pencil, says: "actRenamed" },
  device_revoked: { icon: ShieldX, says: "actRevoked" },
  device_offline: { icon: WifiOff, says: "actOffline" },
  device_online: { icon: Wifi, says: "actOnline" },
  pin_created: { icon: KeyRound, says: "actPinCreated" },
  pin_reset: { icon: KeyRound, says: "actPinReset" },
  pin_refused: { icon: Ban, says: "actPinRefused" },
  pin_wrong: { icon: Ban, says: "actPinWrong" },
  pin_paused: { icon: ShieldAlert, says: "actPinPaused" },
  signed_in: { icon: UserCheck, says: "actSignedIn" },
  staff_switched: { icon: UserCheck, says: "actSwitched" },
  screen_locked: { icon: Lock, says: "actLocked" },
  auto_locked: { icon: Clock, says: "actAutoLocked" },
  access_ended: { icon: UserX, says: "actAccessEnded" },
};

/** What happened at a tablet, newest first. */
export function Activity({ events, now }: { events: readonly DeviceEvent[]; now: number }) {
  const { t, tn } = useI18n();
  const moment = useMoment();
  const words = ({ action, name, after, password }: DeviceEvent): string => {
    if (action === "device_renamed") return tn("actRenamed", after ?? "");
    const says = action === "signed_in" && password ? "actPassword" : LOOKS[action].says;
    return tn(says, name ?? t("someoneGone"));
  };
  return (
    <ul>
      {events.map((event) => {
        const { icon: Icon } = LOOKS[event.action];
        const bad = event.action === "pin_paused" || event.action === "device_revoked";
        return (
          <li
            key={event.id}
            className="flex min-h-12 items-center gap-4 border-b border-line px-2 py-2 last:border-b-0"
          >
            <Icon
              aria-hidden="true"
              strokeWidth={1.75}
              className={cn("size-6 shrink-0", bad && "text-destructive")}
            />
            <span className="min-w-0 flex-1 text-[1.05rem] leading-snug">{words(event)}</span>
            <time
              dateTime={new Date(event.at).toISOString()}
              className="shrink-0 text-muted-foreground tabular-nums"
            >
              {moment(event.at, now)}
            </time>
          </li>
        );
      })}
    </ul>
  );
}
