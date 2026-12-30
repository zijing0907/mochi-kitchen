import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Capsule in the top-right corner, where a mini-program keeps its own capsule. */
export function LangSwitch() {
  return (
    <LangCapsule
      className="absolute top-3 right-3 z-[60] h-8 border-border bg-card/90 px-1 text-xs shadow-xs backdrop-blur-sm"
      side="px-2 py-1"
    />
  );
}

/** The capsule itself, for a page with its own place for it. `side` is how each language looks, `line` what is between them. */
export function LangCapsule({
  className,
  side,
  line = "h-3.5 w-px bg-border",
}: {
  className: string;
  side: string;
  line?: string;
}) {
  const { lang, setLang, t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "zh" : "en")}
      aria-label={t("switchLanguage")}
      className={cn("flex items-center rounded-full border font-bold print:hidden", className)}
    >
      <span
        className={cn(
          "rounded-full",
          side,
          lang === "en" ? "bg-secondary text-ink" : "text-muted-foreground",
        )}
      >
        EN
      </span>
      <span className={line} />
      <span
        className={cn(
          "rounded-full",
          side,
          lang === "zh" ? "bg-secondary text-ink" : "text-muted-foreground",
        )}
      >
        中
      </span>
    </button>
  );
}
