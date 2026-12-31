import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { card, textButton } from "./styles";

/** The way back to the list, which only a phone needs. */
export const backLink = cn(textButton, "-ml-2 md:hidden");

/**
 * The card about one thing from the list next to it, with what can be done at the bottom, always in reach.
 * On a phone it is a page of its own. It lies over the list, which stays where it was scrolled to.
 */
export function DetailsCard({
  label,
  back,
  children,
  actions,
  className,
}: {
  label: string;
  back: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  className?: string | undefined;
}) {
  return (
    <section
      aria-label={label}
      data-testid="staff-details"
      className={cn(
        card,
        "flex min-w-0 flex-col max-md:fixed max-md:inset-x-0 max-md:top-15 max-md:bottom-0 max-md:z-10 max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-none max-md:border-0 md:sticky md:top-3 md:self-start panels:static panels:min-h-0 panels:self-stretch panels:overflow-y-auto",
        className,
      )}
    >
      <div className="@container flex-1 px-4 pb-2.5 md:px-5 md:pt-4 short:pb-2">
        {back}
        {children}
      </div>
      {actions && (
        // The shadow covers the hair's breadth that a sticky bar can leave open below itself.
        <footer className="@container shrink-0 rounded-b-2xl border-t border-line bg-card shadow-[0_4px_0_var(--card)] max-md:sticky max-md:bottom-0 max-md:rounded-none max-md:pb-[env(safe-area-inset-bottom)] panels:sticky panels:bottom-0 [@media(max-height:26rem)]:static">
          <div className="flex flex-wrap items-center justify-end gap-3 px-4 py-3.5 md:px-5 short:py-2.5">
            {actions}
          </div>
        </footer>
      )}
    </section>
  );
}
