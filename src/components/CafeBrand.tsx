import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** The café's bear and name. The text size decides how large both are. */
export function CafeBrand({ className }: { className?: string }) {
  const { t } = useI18n();
  return (
    <p className={cn("flex items-center gap-[0.35em] font-extrabold text-foreground", className)}>
      <MochiBear className="h-[2.6em]" />
      <span>{t("cafeName")}</span>
    </p>
  );
}

/** The bear in his chef's hat. On a dark background his outline disappears, and he is simply white. */
export function MochiBear({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 106 110"
      aria-hidden="true"
      className={cn("w-auto shrink-0 fill-card stroke-foreground", className)}
      strokeWidth="5"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <circle cx="22" cy="49.5" r="12.5" />
      <circle cx="84.5" cy="47.5" r="12.5" />
      <g className="fill-blush" stroke="none">
        <circle cx="22.5" cy="50.5" r="5.5" />
        <circle cx="84" cy="48.5" r="5.5" />
      </g>
      <path
        className="fill-blush"
        d="M38 47 36.5 35.5C28 35 26 28 28.5 22.5 31 17 37 15.5 42 18 45 11 50 9 54.5 9 60 9 65 12 67 17.5 73 14.5 79.5 18.5 79.5 25.5 79 31.5 74.5 34.5 70 34.5L69.5 45Z"
      />
      <path d="M15 75C15 56 31 43.5 54 43.5 78 43.5 94 56 94 75 94 92 76 100.5 54.5 100.5 33 100.5 15 92 15 75Z" />
      <g className="fill-blush" stroke="none">
        <circle cx="29.5" cy="79.5" r="6" />
        <circle cx="81" cy="76.5" r="6" />
      </g>
      <g className="fill-foreground" stroke="none">
        <circle cx="40.5" cy="69.5" r="3.7" />
        <circle cx="70" cy="67.5" r="3.7" />
        <ellipse cx="55.5" cy="71" rx="4.8" ry="3.4" />
      </g>
      <path fill="none" strokeWidth="2.2" d="M49.5 77.5c1.5 2.5 5 2.2 6-.5 1 2.7 4.5 2.8 6.2.2" />
    </svg>
  );
}
