import { Check, CircleAlert, LoaderCircle, type LucideIcon } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";

import { useI18n, type Key } from "@/lib/i18n";
import { cn } from "@/lib/utils";

// What the pages of a shared tablet are made of. All of it is large: it is used standing up, in a hurry.

const PILL = {
  plain: "bg-secondary text-secondary-foreground",
  bad: "bg-alert-soft text-destructive",
  quiet: "bg-busy-soft text-foreground",
  good: "bg-good-soft text-good",
};
export function LockPill({
  icon: Icon,
  look = "plain",
  children,
}: {
  icon: LucideIcon;
  look?: keyof typeof PILL;
  children: ReactNode;
}) {
  return (
    <p
      className={cn(
        "flex shrink-0 items-center gap-2 rounded-full px-4.5 py-[clamp(0.3rem,1cqh,0.5rem)] font-bold",
        PILL[look],
      )}
    >
      <Icon aria-hidden="true" className="size-5" />
      {children}
    </p>
  );
}

export const LockTitle = ({ children }: { children: ReactNode }) => (
  <h1 className="mt-[clamp(0.4rem,1.5cqh,0.8rem)] text-[length:clamp(1.7rem,min(6.4cqw,5.4cqh),2.8rem)] leading-[1.12] font-extrabold tracking-[-0.015em] text-balance">
    {children}
  </h1>
);

/** What to do here, or in its place what went wrong. */
export function LockHint({
  problem = false,
  children,
}: {
  problem?: boolean;
  children: ReactNode;
}) {
  return (
    <p
      role={problem ? "alert" : undefined}
      className={cn(
        "mt-1 max-w-[31rem] text-[length:clamp(0.98rem,2.3cqh,1.15rem)] leading-snug text-balance",
        problem ? "font-bold text-destructive" : "text-muted-foreground",
      )}
    >
      {problem && (
        <CircleAlert aria-hidden="true" className="mr-1.5 inline size-5 align-[-0.25em]" />
      )}
      {children}
    </p>
  );
}

const lockButton =
  "flex h-[clamp(2.9rem,7.6cqh,4rem)] shrink-0 items-center justify-center gap-2.5 rounded-[0.9rem] px-5 text-[1.15rem] font-extrabold outline-hidden transition-[filter] focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70";
export const lockMain = cn(
  lockButton,
  "bg-primary text-primary-foreground hover:brightness-95 active:brightness-90",
);
export const lockPlain = cn(lockButton, "border border-border bg-card hover:bg-secondary/40");
export const lockLink =
  "flex min-h-11 items-center rounded-md font-bold text-secondary-foreground underline underline-offset-4 outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60";

export const lockLabel = "block text-[1.05rem] font-extrabold";
/** Around a field with its icon, and what else belongs to it. */
export const lockBox =
  "mt-1.5 flex h-[clamp(2.9rem,7cqh,3.65rem)] items-stretch overflow-hidden rounded-[0.85rem] border border-[oklch(0.72_0.03_48)] bg-card focus-within:ring-2 focus-within:ring-ring has-aria-invalid:border-destructive has-aria-invalid:ring-1 has-aria-invalid:ring-destructive";
export const lockIcon = "ml-4 size-6 shrink-0 self-center";
export const lockInput =
  "w-0 min-w-0 flex-1 bg-transparent px-3.5 text-[1.12rem] outline-hidden placeholder:text-muted-foreground/80";

/** The one thing to do here. While it is being done, it cannot be done again. */
export function LockButton({
  icon: Icon,
  busy = false,
  className,
  children,
  ...props
}: { icon?: LucideIcon; busy?: boolean } & ComponentProps<"button">) {
  return (
    <button
      type="button"
      disabled={busy}
      aria-busy={busy}
      {...props}
      className={cn(lockMain, "w-full", className)}
    >
      {busy ? (
        <LoaderCircle
          aria-hidden="true"
          className="size-5.5 shrink-0 animate-spin motion-reduce:hidden"
        />
      ) : (
        Icon && <Icon aria-hidden="true" className="size-5.5 shrink-0" />
      )}
      {children}
    </button>
  );
}

/** The last line of a card. */
export const LockFoot = ({ children }: { children: ReactNode }) => (
  <p className="mt-auto w-full border-t border-line pt-3.5 text-muted-foreground">{children}</p>
);

/** What was set, one below the other. */
export function LockRows({
  rows,
}: {
  rows: readonly { icon: LucideIcon; label: string; value: string }[];
}) {
  return (
    <dl className="mt-[clamp(0.8rem,3cqh,1.6rem)] w-full text-left text-[1.08rem]">
      {rows.map(({ icon: Icon, label, value }) => (
        <div
          key={label}
          className="flex min-h-[clamp(2.8rem,7cqh,3.7rem)] items-center gap-3.5 border-b border-line px-1.5 py-2 first:border-t"
        >
          <Icon aria-hidden="true" strokeWidth={1.75} className="size-6 shrink-0" />
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="ml-auto min-w-0 text-right font-bold wrap-anywhere">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A large tick for something that worked. */
export const LockTick = () => (
  <span className="mt-[clamp(0.4rem,1.6cqh,1.2rem)] mb-[clamp(0.3rem,1.2cqh,0.9rem)] flex size-[clamp(4rem,13cqh,7rem)] shrink-0 items-center justify-center rounded-full bg-good-soft text-good">
    <Check aria-hidden="true" strokeWidth={2.5} className="size-[55%]" />
  </span>
);

/** Where somebody is in what takes a few steps. */
export function LockSteps({ steps, now }: { steps: readonly Key[]; now: number }) {
  const { t } = useI18n();
  return (
    <ol className="flex w-full max-w-[34rem] shrink-0 items-center gap-3 text-[1.02rem] font-bold sm:gap-4">
      {steps.map((step, i) => (
        <li
          key={step}
          aria-current={i === now ? "step" : undefined}
          className={cn(
            "flex items-center gap-2.5",
            i < now
              ? "text-good"
              : i === now
                ? "text-secondary-foreground"
                : "text-muted-foreground",
            // The line that leads there.
            i > 0 &&
              cn(
                "flex-1 before:mr-0.5 before:h-0.5 before:min-w-3 before:flex-1 sm:before:mr-1.5",
                i < now ? "before:bg-good/45" : "before:bg-line",
              ),
          )}
        >
          <span
            className={cn(
              "flex size-8 shrink-0 items-center justify-center rounded-full border-2 font-extrabold",
              i < now
                ? "border-good bg-good text-card"
                : i === now
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-[oklch(0.55_0.03_45)]",
            )}
          >
            {i < now ? <Check aria-hidden="true" strokeWidth={3} className="size-4.5" /> : i + 1}
          </span>
          <span className={cn("whitespace-nowrap", i !== now && "max-sm:sr-only")}>{t(step)}</span>
        </li>
      ))}
    </ol>
  );
}
