import { useI18n } from "@/lib/i18n";
import type { Load } from "@/lib/load";
import { cn } from "@/lib/utils";

/**
 * Stands in for something that is not there yet: still loading, waiting for a connection, or it did
 * not work, with a way to try again. Shows nothing once it is ready, so an empty list stays the
 * page's own to explain.
 */
export function LoadNote({
  load,
  failed,
  loading,
  className = "px-8 pt-16",
}: {
  load: Load;
  /** What could not be loaded, in words that do not sound like "there is none". */
  failed: string;
  loading?: string;
  className?: string;
}) {
  const { t } = useI18n();
  if (load.state === "ready") return null;
  if (load.state === "loading") {
    return (
      <p role="status" className={cn("text-center text-sm text-muted-foreground", className)}>
        {loading ?? t("loading")}
      </p>
    );
  }
  return (
    <div
      role="alert"
      data-testid="load-problem"
      className={cn("flex flex-col items-center text-center", className)}
    >
      <p className="text-sm text-muted-foreground">
        {load.state === "offline" ? t("loadOffline") : failed}
      </p>
      {load.state === "failed" && (
        <button
          type="button"
          onClick={load.retry}
          className="mt-4 rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground in-[.staff]:min-h-11"
        >
          {t("tryAgain")}
        </button>
      )}
    </div>
  );
}

/** Says that what is on the page could not be refreshed, for things that matter when they change. */
export function StaleNote({ load, className }: { load: Load; className?: string }) {
  const { t } = useI18n();
  if (load.state !== "ready" || !load.stale) return null;
  return (
    <p
      role="status"
      data-testid="load-stale"
      className={cn("rounded-xl bg-secondary p-3 text-xs leading-5 text-ink", className)}
    >
      {t("loadStale")}{" "}
      <button
        type="button"
        onClick={load.retry}
        className="font-bold text-primary in-[.staff]:min-h-11 in-[.staff]:px-2"
      >
        {t("tryAgain")}
      </button>
    </p>
  );
}
