import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { History, LogOut, ShieldX, Tablet, Wifi, WifiOff, type LucideIcon } from "lucide-react";

import { useI18n, type Key } from "@/lib/i18n";
import { useMoment } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { box, overlay, useFocusBack } from "../dialogs";
import { dangerButton, plainButton } from "../styles";
import type { DeviceEntry } from "./device-entries";
import { DevicePicture } from "./device-looks";

/** Asks before a tablet is taken back, and says what that means for it. */
export function RevokeDialog({
  device,
  now,
  onStay,
  onRevoke,
}: {
  device: DeviceEntry;
  now: number;
  onStay: () => void;
  onRevoke: () => void;
}) {
  const { t, tn } = useI18n();
  const moment = useMoment();
  const focusBack = useFocusBack();
  const { name, kind, online, lastSeenAt, here } = device;
  const notes: readonly { icon: LucideIcon; title: Key; says: Key }[] = [
    { icon: ShieldX, title: "revokeStaff", says: "revokeStaffNote" },
    here
      ? { icon: Tablet, title: "revokeOwn", says: "revokeOwnNote" }
      : online
        ? { icon: LogOut, title: "revokeOnline", says: "revokeOnlineNote" }
        : { icon: WifiOff, title: "revokeOffline", says: "revokeOfflineNote" },
    { icon: History, title: "revokeKept", says: "revokeKeptNote" },
  ];
  const Signal = online ? Wifi : WifiOff;
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onStay()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content
          onCloseAutoFocus={focusBack}
          className={cn(box, "top-1/2 max-w-[35rem] -translate-y-1/2 rounded-3xl sm:p-7.5")}
        >
          <AlertDialog.Title className="text-[1.7rem] leading-tight font-extrabold tracking-tight">
            {t("revokeAsk")}
          </AlertDialog.Title>
          <div className="mt-4 flex items-center gap-4 rounded-2xl bg-muted p-3">
            <DevicePicture kind={kind} large className="h-17 w-18 bg-secondary" />
            <div className="min-w-0 leading-snug">
              <p className="text-[1.2rem] font-bold wrap-anywhere">{name}</p>
              <p className="flex items-center gap-2 text-muted-foreground">
                <Signal aria-hidden="true" className="size-5 shrink-0" />
                {t(online ? "deviceOnline" : "deviceOffline")}
                {!online && lastSeenAt !== null && ` · ${tn("lastSeen", moment(lastSeenAt, now))}`}
              </p>
            </div>
          </div>
          <AlertDialog.Description asChild>
            <ul className="mt-5 space-y-4">
              {notes.map(({ icon: Icon, title, says }) => (
                <li key={title} className="flex gap-4">
                  <Icon aria-hidden="true" strokeWidth={1.75} className="mt-0.5 size-6 shrink-0" />
                  <p className="text-[1.05rem] leading-snug text-muted-foreground">
                    <span className="block font-bold text-foreground">{t(title)}</span>
                    {t(says)}
                  </p>
                </li>
              ))}
            </ul>
          </AlertDialog.Description>
          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            <AlertDialog.Cancel className={cn(plainButton, "h-13 border-border")}>
              {t("cancel")}
            </AlertDialog.Cancel>
            <AlertDialog.Action onClick={onRevoke} className={cn(dangerButton, "h-13")}>
              {t("revokeAccess")}
            </AlertDialog.Action>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
