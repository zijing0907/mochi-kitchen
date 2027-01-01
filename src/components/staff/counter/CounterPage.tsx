import { ChevronLeft } from "lucide-react";
import type { ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** What a page of the counter is called, and the way back. `children` stand next to it. */
export function CounterHead({
  title,
  onBack,
  className,
  children,
}: {
  title: string;
  onBack?: (() => void) | undefined;
  className?: string | false;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <header className={cn("flex min-h-14 shrink-0 items-center gap-2 md:min-h-15.5", className)}>
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          aria-label={t("back")}
          className="-ml-2 flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronLeft aria-hidden="true" strokeWidth={2.25} className="size-6.5" />
        </button>
      )}
      <h1 className="text-[1.6rem] leading-tight font-extrabold tracking-tight md:text-[1.95rem]">
        {title}
      </h1>
      {children}
    </header>
  );
}

/**
 * A page that is opened from the cashier's: a list on the left and what was chosen from it on the right, each
 * scrolling by itself. On a phone the second one is a page of its own.
 */
export function CounterPage({
  title,
  count,
  onBack,
  open,
  list,
  details,
}: {
  title: string;
  count?: number | undefined;
  onBack: () => void;
  /** Something was chosen, so that is what a phone shows. */
  open: boolean;
  list: ReactNode;
  details: ReactNode;
}) {
  const beside = open && "max-md:invisible";
  return (
    <div className="flex min-h-full flex-col px-3 pb-3 md:px-4.5 md:pb-4 panels:h-full">
      <CounterHead title={title} onBack={onBack} className={beside}>
        {count !== undefined && (
          <span className="ml-1.5 min-w-7.5 rounded-full bg-busy-soft px-2.5 py-0.5 text-center font-bold tabular-nums">
            {count}
          </span>
        )}
      </CounterHead>
      <div className="grid flex-1 gap-3.5 md:grid-cols-[clamp(17rem,40.5%,27rem)_minmax(0,1fr)] panels:min-h-0 panels:grid-rows-[minmax(0,1fr)]">
        <div
          className={cn(
            "flex min-w-0 flex-col rounded-2xl border border-line bg-card p-3 md:p-4 panels:min-h-0",
            beside,
          )}
        >
          {list}
        </div>
        {details}
      </div>
    </div>
  );
}
