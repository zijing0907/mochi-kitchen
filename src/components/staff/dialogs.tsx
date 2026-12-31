import * as AlertDialog from "@radix-ui/react-alert-dialog";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { dangerButton, mainButton, plainButton } from "./styles";

// Dialogs open outside the staff pages, so they bring the staff colours along.
export const overlay =
  "fixed inset-0 z-50 bg-[oklch(0.268_0.047_36/0.5)] data-[state=open]:animate-in data-[state=open]:fade-in-0";
export const box =
  "staff fixed left-1/2 z-50 flex max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] -translate-x-1/2 flex-col overflow-y-auto rounded-2xl border border-line bg-card p-5 text-foreground shadow-xl outline-hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 sm:p-6";

/** These open without a button of their own, so what had the focus before has to be given it back. */
export function useFocusBack() {
  const [before] = useState(() => {
    const focused = document.activeElement;
    // What a menu offers goes away with it, but the button that opened it stays.
    const button = focused?.closest('[role="menu"]')?.getAttribute("aria-labelledby");
    return button ? document.getElementById(button) : focused;
  });
  return (event: Event) => {
    event.preventDefault();
    if (before instanceof HTMLElement) before.focus();
  };
}

type Action = { label: string; run: () => void; danger?: boolean };

/** Asks before something that matters is done. */
export function Ask({
  title,
  children,
  stay,
  onStay,
  actions,
}: {
  title: string;
  children: ReactNode;
  /** The way back, when it is not simply "Cancel". */
  stay?: string;
  onStay: () => void;
  actions: readonly Action[];
}) {
  const { t } = useI18n();
  const focusBack = useFocusBack();
  return (
    <AlertDialog.Root open onOpenChange={(open) => !open && onStay()}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className={overlay} />
        <AlertDialog.Content
          onCloseAutoFocus={focusBack}
          className={cn(
            box,
            "top-1/2 -translate-y-1/2",
            actions.length > 1 ? "max-w-[35rem]" : "max-w-md",
          )}
        >
          <AlertDialog.Title className="text-xl font-extrabold">{title}</AlertDialog.Title>
          <AlertDialog.Description asChild>
            <div className="mt-2 space-y-2 leading-relaxed text-muted-foreground">{children}</div>
          </AlertDialog.Description>
          <div className="mt-6 flex flex-wrap justify-end gap-3">
            <AlertDialog.Cancel className={cn(plainButton, "max-sm:flex-1")}>
              {stay ?? t("cancel")}
            </AlertDialog.Cancel>
            {actions.map(({ label, run, danger }) => (
              <AlertDialog.Action
                key={label}
                onClick={run}
                className={cn(danger ? dangerButton : mainButton, "max-sm:flex-1")}
              >
                {label}
              </AlertDialog.Action>
            ))}
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}

/** A window over the page. It stays near the top, so a tablet's keyboard does not cover its fields. */
export function StaffDialog({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlay} />
        <Dialog.Content
          aria-describedby={undefined}
          // A tap next to it is easily made by accident, and would lose what was typed.
          onInteractOutside={(event) => event.preventDefault()}
          className={cn(box, "top-4 max-w-lg sm:top-[8dvh] sm:max-h-[84dvh]")}
        >
          <div className="flex items-start justify-between gap-4">
            <Dialog.Title className="text-[1.6rem] leading-tight font-extrabold">
              {title}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t("close")}
              className="-mt-1.5 -mr-2 flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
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
