import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Row = {
  label: ReactNode;
  /** More about it, below. */
  note?: ReactNode;
  value: ReactNode;
  /** "good" is money off, "quiet" is what does not count any more, "total" is what it comes to. */
  tone?: "good" | "quiet" | "total" | undefined;
  icon?: LucideIcon;
};

/**
 * What something comes to, one line for each part. `lined` draws a line between them, `boxed` a frame as well.
 */
export function Rows({
  rows,
  boxed = false,
  lined = boxed,
  className,
}: {
  rows: readonly Row[];
  boxed?: boolean;
  lined?: boolean;
  className?: string;
}) {
  return (
    <dl
      className={cn(
        "text-[1.03rem] font-semibold",
        lined && "divide-y divide-line",
        boxed ? "rounded-[0.9rem] border border-line px-4 py-0.5" : lined && "border-t border-line",
        className,
      )}
    >
      {rows.map(({ label, note, value, tone, icon: Icon }, at) => (
        <div
          key={at}
          className={cn(
            "flex items-center justify-between gap-4 px-0.5",
            lined ? "py-2.5" : "py-1",
            tone === "total" && "text-[1.2rem] font-extrabold",
          )}
        >
          <dt className="flex min-w-0 items-center gap-2">
            {Icon && <Icon aria-hidden="true" className="size-5 shrink-0" />}
            <span className="min-w-0">
              {label}
              {note && (
                <span className="block text-[0.92rem] font-medium text-muted-foreground">
                  {note}
                </span>
              )}
            </span>
          </dt>
          <dd
            className={cn(
              "shrink-0 text-right font-bold tabular-nums",
              tone === "good" && "font-extrabold text-good",
              tone === "quiet" && "font-semibold text-muted-foreground",
              tone === "total" && "text-[1.7rem] leading-tight font-extrabold tracking-tight",
            )}
          >
            {value}
          </dd>
        </div>
      ))}
    </dl>
  );
}
