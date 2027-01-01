import { useEffect, useRef, useState } from "react";

type JsQr = (data: Uint8ClampedArray, width: number, height: number) => { data: string } | null;

/** "blocked": nobody allowed it. "missing": there is none, or something else is using it. */
export type CameraState = "starting" | "scanning" | "blocked" | "missing";

/** What the camera that is on can tell about itself, and which others there are. */
type Camera = { id: string | null; mirrored: boolean; all: readonly string[] };
const NONE: Camera = { id: null, mirrored: false, all: [] };

async function look(media: MediaStream): Promise<Camera> {
  const is = media.getVideoTracks?.()[0]?.getSettings?.();
  // Only after somebody allowed it, the others are told apart.
  const found = (await navigator.mediaDevices.enumerateDevices?.().catch(() => [])) ?? [];
  return {
    id: is?.deviceId ?? null,
    mirrored: is?.facingMode === "user",
    all: found
      .filter(({ kind, deviceId }) => kind === "videoinput" && deviceId)
      .map(({ deviceId }) => deviceId),
  };
}

/** What kind of trouble it was. Not every browser's camera trouble is an `Error`. */
const nameOf = (reason: unknown): string =>
  typeof reason === "object" && reason !== null && "name" in reason ? String(reason.name) : "";
const ask = (video: MediaTrackConstraints) =>
  navigator.mediaDevices.getUserMedia({ video, audio: false });
/** Turns on that camera, or the one that looks away from whoever holds the device: also when that camera is gone. */
async function turnOn(cameraId: string | null): Promise<MediaStream> {
  if (cameraId) {
    try {
      return await ask({ deviceId: { exact: cameraId } });
    } catch (reason) {
      const name = nameOf(reason);
      if (name !== "OverconstrainedError" && name !== "NotFoundError") throw reason;
    }
  }
  return ask({ facingMode: "environment" });
}

/**
 * Shows what a camera sees in `video`, and says what is in every QR code that it finds: many times a second. The
 * camera is let go as soon as whoever uses it is gone, or `on` is false. Without a `cameraId` it is the one that
 * looks away from whoever holds the device.
 */
export function useQrCamera(
  onCode: (text: string) => void,
  { on = true, cameraId = null }: { on?: boolean; cameraId?: string | null } = {},
) {
  const video = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<CameraState>("starting");
  const [camera, setCamera] = useState<Camera>(NONE);

  useEffect(() => {
    if (!on) return;
    let stopped = false;
    let stream: MediaStream | null = null;
    let frame = 0;
    const stop = () => {
      stopped = true;
      window.cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };

    const start = async () => {
      setState("starting");
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no camera");
      const [module, media] = await Promise.all([
        import("jsqr"),
        turnOn(cameraId).then((given) => {
          stream = given;
          // Whoever wanted to see it can be gone by now, or have nothing to read it with.
          if (stopped) stop();
          return given;
        }),
      ]);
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
      if (stopped) return;
      setState("scanning");
      void look(media).then((now) => !stopped && setCamera(now));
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

    start().catch((reason: unknown) => {
      if (stopped) return;
      stop();
      const name = nameOf(reason);
      setState(name === "NotAllowedError" || name === "SecurityError" ? "blocked" : "missing");
    });
    return stop;
  }, [onCode, on, cameraId]);

  return { video, state, camera };
}
