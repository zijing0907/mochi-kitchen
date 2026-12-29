import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import scanIcon from "@/assets/i-scan.webp";
import { BottomSheet } from "@/components/BottomSheet";
import { useI18n } from "@/lib/i18n";
import { tableFromScan } from "@/lib/menu";
import { useStore } from "@/lib/store";

type Problem = "scanNotTable" | "tableUnavailable" | "tableCheckFailed";

/** Reads a table's QR code with the camera and starts dining in at that table. There is no typing a table in. */
export function ScanSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, tn } = useI18n();
  const { enterTable } = useStore();
  const navigate = useNavigate();
  const [problem, setProblem] = useState<Problem | null>(null);
  const busy = useRef(false);
  const refused = useRef<string | null>(null);

  useEffect(() => {
    if (open) return;
    setProblem(null);
    refused.current = null;
  }, [open]);

  const onCode = useCallback(
    (text: string) => {
      // The camera reports the same code many times a second; each code is tried once.
      if (busy.current || refused.current === text) return;
      const table = tableFromScan(text);
      if (!table) {
        refused.current = text;
        setProblem("scanNotTable");
        return;
      }
      busy.current = true;
      void enterTable(table)
        .then((result) => {
          if (result === "ok") {
            toast.success(tn("tableJoined", table.toUpperCase()));
            onClose();
            void navigate({ to: "/menu" });
          } else {
            refused.current = text;
            setProblem(result === "unavailable" ? "tableUnavailable" : "tableCheckFailed");
          }
        })
        .finally(() => {
          busy.current = false;
        });
    },
    [enterTable, navigate, onClose, tn],
  );

  return (
    <BottomSheet open={open} onClose={onClose} title={t("scanTitle")}>
      <div className="px-4 pb-6 text-center">
        {open && <QrCamera onCode={onCode} />}
        {problem && (
          <p role="alert" className="mt-3 text-sm font-bold text-primary">
            {t(problem)}
          </p>
        )}
        <img src={scanIcon} alt="" className="mx-auto mt-3 h-12 object-contain" />
      </div>
    </BottomSheet>
  );
}

type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

function QrCamera({ onCode }: { onCode: (text: string) => void }) {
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
        {t(state === "starting" ? "scanStarting" : "scanHint")}
      </p>
    </>
  );
}
