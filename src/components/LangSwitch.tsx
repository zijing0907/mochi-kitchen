import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Capsule in the top-right corner, where a mini-program keeps its own capsule. */
export function LangSwitch() {
  const { lang, setLang, t } = useI18n();
  return (
    <button
      type="button"
      onClick={() => setLang(lang === "en" ? "zh" : "en")}
      aria-label={t("switchLanguage")}
      className="absolute top-3 right-3 z-[60] flex print:hidden h-8 items-center rounded-full border border-border bg-card/90 px-1 text-xs font-bold shadow-xs backdrop-blur-sm"
    >
      <span
        className={cn(
          "rounded-full px-2 py-1",
          lang === "en" ? "bg-secondary text-ink" : "text-muted-foreground",
        )}
      >
        EN
      </span>
      <span className="h-3.5 w-px bg-border" />
      <span
        className={cn(
          "rounded-full px-2 py-1",
          lang === "zh" ? "bg-secondary text-ink" : "text-muted-foreground",
        )}
      >
        中
      </span>
    </button>
  );
}
