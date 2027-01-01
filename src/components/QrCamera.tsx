import { useQrCamera } from "@/hooks/use-qr-camera";
import { useI18n } from "@/lib/i18n";

/** Shows what the camera sees, and says what is in every QR code that it finds: many times a second. */
export function QrCamera({ onCode, hint }: { onCode: (text: string) => void; hint: string }) {
  const { t } = useI18n();
  const { video, state } = useQrCamera(onCode);

  if (state === "blocked" || state === "missing") {
    return (
      <p
        data-testid="scan-blocked"
        className="rounded-xl bg-blush-soft px-4 py-5 text-sm leading-6 text-ink"
      >
        {t("scanBlocked")}
      </p>
    );
  }
  return (
    <>
      <div className="relative mx-auto aspect-square w-[78%] overflow-hidden rounded-3xl border-4 border-dashed border-sky-soft bg-muted">
        <video
          ref={video}
          muted
          playsInline
          data-testid="scan-video"
          className="h-full w-full object-cover"
        />
      </div>
      <p className="mt-3 text-xs text-muted-foreground">
        {state === "starting" ? t("scanStarting") : hint}
      </p>
    </>
  );
}
