import { useEffect, useRef, useState } from "react";

import { useI18n } from "@/lib/i18n";

type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

/** Shows what the camera sees, and says what is in every QR code that it finds: many times a second. */
export function QrCamera({ onCode, hint }: { onCode: (text: string) => void; hint: string }) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<"starting" | "scanning" | "blocked">("starting");

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let frame = 0;
    const stop = () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
      const [module, media] = await Promise.all([
        import("jsqr"),
        navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }),
      ]);
      stream = media;
      const el = video.current;
      if (stopped || !el) {
        stop();
        return;
      }
      const loaded: unknown = module.default;
      const read = (
        typeof loaded === "function" ? loaded : (loaded as { default: unknown }).default
      ) as JsQr;
      el.srcObject = media;
      await el.play();
      setState("scanning");
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const tick = () => {
        if (stopped) return;
        if (ctx && el.readyState >= 2 && el.videoWidth > 0) {
          // A small frame is enough to read a code and keeps the phone cool.
          const scale = Math.min(1, 480 / el.videoWidth);
          canvas.width = Math.round(el.videoWidth * scale);
          canvas.height = Math.round(el.videoHeight * scale);
          ctx.drawImage(el, 0, 0, canvas.width, canvas.height);
          const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const hit = read(pixels.data, canvas.width, canvas.height);
          if (hit?.data) onCode(hit.data);
        }
        frame = window.requestAnimationFrame(tick);
      };
      tick();
    };

    start().catch(() => {
      if (!stopped) setState("blocked");
    });
    return stop;
  }, [onCode]);

  if (state === "blocked") {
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
