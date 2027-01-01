import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { card, textButton } from "./styles";

/** The way back to the list, which only a phone needs. */
export const backLink = cn(textButton, "-ml-2 md:hidden");

/**
 * What a card next to a list looks like, and how it scrolls. On a phone it is a page of its own. It lies over the
 * list, which stays where it was scrolled to.
 */
export const sidePanel = cn(
  card,
  "flex min-w-0 flex-col max-md:fixed max-md:inset-x-0 max-md:top-15 max-md:bottom-0 max-md:z-10 max-md:overflow-y-auto max-md:overscroll-contain max-md:rounded-none max-md:border-0 md:sticky md:top-3 md:self-start panels:static panels:min-h-0 panels:self-stretch panels:overflow-y-auto",
);

/** The card about one thing from the list next to it, with what can be done at the bottom, always in reach. */
export function DetailsCard({
  label,
  back,
  children,
  actions,
  plain = false,
  className,
}: {
  label: string;
  back: ReactNode;
  children: ReactNode;
  actions: ReactNode;
  /** More room around, stronger words, and no line above what can be done. */
  plain?: boolean;
  className?: string | undefined;
}) {
  return (
    <section
      aria-label={label}
      data-testid="staff-details"
      className={cn(sidePanel, plain && "font-semibold", className)}
    >
      <div
        className={cn(
          "@container flex-1 px-4",
          plain ? "pb-4 md:px-6 md:pt-5 short:md:pt-4" : "pb-2.5 md:px-5 md:pt-4 short:pb-2",
        )}
      >
        {back}
        {children}
      </div>
      {actions && (
        // The shadow covers the hair's breadth that a sticky bar can leave open below itself.
        <footer
          className={cn(
            "@container shrink-0 rounded-b-2xl bg-card shadow-[0_4px_0_var(--card)] max-md:sticky max-md:bottom-0 max-md:rounded-none max-md:pb-[env(safe-area-inset-bottom)] panels:sticky panels:bottom-0 [@media(max-height:26rem)]:static",
            !plain && "border-t border-line",
          )}
        >
          <div
            className={cn(
              "flex flex-wrap items-center justify-end gap-3 px-4",
              plain ? "pt-2 pb-4 md:px-6 md:pb-5 short:pb-4" : "py-3.5 md:px-5 short:py-2.5",
            )}
          >
            {actions}
          </div>
        </footer>
      )}
    </section>
  );
}
