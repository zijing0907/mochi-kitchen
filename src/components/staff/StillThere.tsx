import * as AlertDialog from "@radix-ui/react-alert-dialog";
import { Lock } from "lucide-react";

import { useI18n } from "@/lib/i18n";
import { WARNING_MS } from "@/lib/staff-device";
import { cn } from "@/lib/utils";

import { overlay, useFocusBack } from "./dialogs";
import { lockMain, lockPlain } from "./lock/parts";

const ROUND = 2 * Math.PI * 46;

/** Nobody has used the tablet for a while. Only an answer keeps it open now, not just any touch. */
export function StillThere({
  seconds,
  onStay,
  onLock,
}: {
  seconds: number;
  onStay: () => void;
  onLock: () => void;
}) {
  const { t, tn } = useI18n();
  const focusBack = useFocusBack();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onStay()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content
          data-testid="still-there"
          onCloseAutoFocus={focusBack}
          className="staff fixed top-1/2 left-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-2rem)] max-w-[31.25rem] -translate-1/2 flex-col items-center overflow-y-auto rounded-3xl bg-card px-5 py-7 text-center text-foreground shadow-xl outline-hidden sm:px-8.5 sm:pt-9 sm:pb-7.5"
        >
          <div aria-hidden="true" className="relative size-32 shrink-0">
            <svg viewBox="0 0 100 100" fill="none" strokeWidth="7" className="size-full -rotate-90">
              <circle cx="50" cy="50" r="46" className="stroke-[oklch(0.93_0.012_50)]" />
              <circle
                cx="50"
                cy="50"
                r="46"
                strokeLinecap="round"
                strokeDasharray={ROUND}
                strokeDashoffset={ROUND * (1 - Math.min(1, (seconds * 1000) / WARNING_MS))}
                className="stroke-primary"
              />
            </svg>
            <span className="absolute inset-0 flex items-center justify-center text-[3.1rem] font-extrabold tabular-nums">
              {seconds}
            </span>
          </div>
          <AlertDialog.Title className="mt-5 text-[2.1rem] leading-tight font-extrabold tracking-tight">
            {t("stillThere")}
          </AlertDialog.Title>
          <AlertDialog.Description className="mt-1.5 text-[1.12rem] text-muted-foreground">
            {tn("lockingIn", seconds)}
          </AlertDialog.Description>
          <div className="mt-7 grid w-full gap-3 sm:grid-cols-2">
            <AlertDialog.Action onClick={onLock} className={cn(lockPlain, "max-sm:order-1")}>
              <Lock aria-hidden="true" className="size-5.5" />
              {t("lockNow")}
            </AlertDialog.Action>
            {/* This one has the focus, and Escape means the same. */}
            <AlertDialog.Cancel className={lockMain}>{t("staySignedIn")}</AlertDialog.Cancel>
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
