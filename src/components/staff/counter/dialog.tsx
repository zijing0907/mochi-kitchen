import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { box, overlay, useFocusBack } from "../dialogs";

const big =
  "inline-flex h-14 min-w-0 items-center justify-center gap-2.5 rounded-[0.8rem] px-4 text-[1.1rem] leading-tight font-bold outline-hidden transition-[filter,background-color] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:border-transparent disabled:bg-busy-soft disabled:text-muted-foreground";
/** The counter's own buttons: larger than elsewhere, because they are tapped all day. */
export const goButton = `${big} bg-primary text-primary-foreground hover:brightness-95 active:brightness-90`;
export const otherButton = `${big} border border-[oklch(0.75_0.025_45)] bg-card hover:bg-secondary/40`;
export const stopButton = `${big} bg-destructive text-destructive-foreground hover:brightness-95 active:brightness-90`;
/** Something that is chosen, or could be. */
export const pick =
  "rounded-[0.8rem] border border-[oklch(0.83_0.018_48)] bg-card outline-hidden hover:bg-secondary/25 focus-visible:ring-2 focus-visible:ring-ring aria-checked:border-primary aria-checked:bg-secondary/60 aria-checked:text-secondary-foreground aria-checked:shadow-[inset_0_0_0_1px_var(--primary)] disabled:border-transparent disabled:bg-busy-soft/70 disabled:text-muted-foreground";

/** A window of the counter: in the middle where there is room, the whole screen on a phone. */
export function CounterDialog({
  title,
  picture,
  note,
  onClose,
  wide = false,
  className,
  children,
}: {
  title: string;
  picture?: ReactNode;
  /** Right below the title. */
  note?: ReactNode;
  onClose: () => void;
  wide?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const focusBack = useFocusBack();
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlay} />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={focusBack}
          className={cn(
            box,
            "top-1/2 -translate-y-1/2 rounded-[1.4rem] sm:p-7 max-sm:top-0 max-sm:h-dvh max-sm:max-h-none max-sm:w-full max-sm:translate-y-0 max-sm:rounded-none max-sm:border-0 max-sm:pb-[calc(env(safe-area-inset-bottom)+1.25rem)]",
            wide ? "max-w-[41rem]" : "max-w-[37rem]",
            className,
          )}
        >
          <div className="flex shrink-0 items-start gap-4">
            {picture}
            <div className={cn("min-w-0 flex-1", picture && "self-center")}>
              <Dialog.Title className="text-[1.65rem] leading-tight font-extrabold tracking-tight">
                {title}
              </Dialog.Title>
              {note && <div className="mt-0.5 text-[1.05rem] text-muted-foreground">{note}</div>}
            </div>
            <Dialog.Close
              aria-label={t("close")}
              className="-mt-1 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X aria-hidden="true" className="size-6" />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
