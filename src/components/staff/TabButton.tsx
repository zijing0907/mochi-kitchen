import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

/** Opens one of the lists that share a page, and says how much is in it. */
export function TabButton({
  open,
  count,
  children,
  className,
  ...props
}: {
  open: boolean;
  count: number | undefined;
  children: ReactNode;
} & Omit<ComponentProps<"button">, "type">) {
  return (
    <button
      type="button"
      aria-pressed={open}
      {...props}
      className={cn(
        "relative flex h-12.5 shrink-0 items-center gap-2 px-2.5 text-[1.03rem] whitespace-nowrap text-muted-foreground outline-hidden after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset aria-pressed:font-extrabold aria-pressed:text-foreground aria-pressed:after:bg-primary",
        className,
      )}
    >
      {children}
      {count !== undefined && (
        <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-busy-soft px-1.5 text-[0.95rem] font-bold text-foreground tabular-nums">
          {count}
        </span>
      )}
    </button>
  );
}
