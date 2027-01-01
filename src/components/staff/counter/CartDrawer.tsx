import * as Dialog from "@radix-ui/react-dialog";
import { ChevronUp, X } from "lucide-react";
import type { ReactNode } from "react";

import { cartCount } from "@/lib/cart";
import { useI18n } from "@/lib/i18n";
import { rm } from "@/lib/pickup";
import { useTill } from "@/lib/till";

import { overlay } from "../dialogs";

/** Where the open order has no room next to the menu: what it comes to, and the way to it. */
export function CartBar({ onOpen }: { onOpen: () => void }) {
  const { t, tn } = useI18n();
  const { order, totals } = useTill();
  return (
    <div className="sticky bottom-0 z-10 -mx-3 border-t border-line bg-card px-3 pt-2.5 pb-[calc(env(safe-area-inset-bottom)+0.625rem)] till:hidden md:-mx-4.5 md:px-4.5">
      <button
        type="button"
        onClick={onOpen}
        className="flex h-14 w-full items-center gap-3 rounded-[0.8rem] bg-primary px-4.5 text-[1.1rem] font-bold text-primary-foreground outline-hidden hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
      >
        <ChevronUp aria-hidden="true" className="size-5.5" />
        {t("viewOrder")}
        <span className="ml-auto font-semibold">{tn("itemsCount", cartCount(order.lines))}</span>
        <span className="text-[1.2rem] font-extrabold tabular-nums">{rm(totals.total)}</span>
      </button>
    </div>
  );
}

/** The open order, coming in from the right. On a phone it takes the whole screen. */
export function CartDrawer({
  open,
  onClose,
  children,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className={overlay} />
        <Dialog.Content
          aria-describedby={undefined}
          data-testid="order-drawer"
          className="staff fixed inset-y-0 right-0 z-50 flex w-full max-w-[29rem] flex-col bg-card px-4 pt-2 pb-[calc(env(safe-area-inset-bottom)+1rem)] text-foreground shadow-2xl outline-hidden data-[state=open]:animate-in data-[state=open]:slide-in-from-right motion-reduce:animate-none max-sm:max-w-none sm:px-5"
        >
          <Dialog.Title className="sr-only">{t("currentOrder")}</Dialog.Title>
          <Dialog.Close
            aria-label={t("close")}
            className="-mr-2 flex size-11 shrink-0 items-center justify-center self-end rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-6" />
          </Dialog.Close>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
