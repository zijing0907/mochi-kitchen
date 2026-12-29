import { ImagePlus, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { useI18n, type Key } from "@/lib/i18n";
import { MAX_PHOTOS, type UploadResult } from "@/lib/support";
import { compressImage } from "@/lib/support-image";
import { tooMany } from "@/lib/too-many";
import { useSupport } from "@/lib/use-support";

type Photo = { key: string; preview: string; blob: Blob; state: "uploading" | "ready" | "failed"; id: string | null };
const ERRORS: Record<
  Exclude<Extract<UploadResult, { ok: false }>["error"], "too_many_requests">,
  Key
> = {
  too_large: "supPhotoTooLarge",
  unsupported: "supPhotoUnsupported",
  too_many: "supPhotoTooMany",
  failed: "supPhotoFailed",
};

/** The photos chosen for one message: resized on the device, sent for checking, kept until the message goes. */
export function usePhotos() {
  const { t, tn } = useI18n();
  const { upload, removeUpload } = useSupport();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const current = useRef(photos);
  current.current = photos;
  useEffect(() => () => current.current.forEach((p) => URL.revokeObjectURL(p.preview)), []);

  const send = useCallback(
    async (key: string, blob: Blob) => {
      let result: UploadResult;
      try {
        result = await upload(blob);
      } catch {
        result = { ok: false, error: "failed" };
      }
      if (!result.ok) {
        toast.error(
          result.error === "too_many_requests"
            ? tooMany(tn, result.minutes)
            : t(ERRORS[result.error]),
        );
      }
      // A photo removed while it was uploading is cleaned up instead of kept.
      if (result.ok && !current.current.some((p) => p.key === key)) {
        void removeUpload(result.id);
        return;
      }
      setPhotos((all) =>
        all.map((p) => (p.key === key ? { ...p, state: result.ok ? "ready" : "failed", id: result.ok ? result.id : null } : p)),
      );
    },
    [upload, removeUpload, t, tn],
  );

  const add = useCallback(
    async (files: readonly File[]) => {
      const room = MAX_PHOTOS - current.current.length;
      for (const file of files.slice(0, Math.max(0, room))) {
        const blob = await compressImage(file);
        if (!blob) {
          toast.error(t("supPhotoUnsupported"));
          continue;
        }
        const key = window.crypto.randomUUID();
        setPhotos((all) => [...all, { key, preview: URL.createObjectURL(blob), blob, state: "uploading", id: null }]);
        void send(key, blob);
      }
    },
    [send, t],
  );
  const retry = useCallback(
    (key: string) => {
      const photo = current.current.find((p) => p.key === key);
      if (!photo) return;
      setPhotos((all) => all.map((p) => (p.key === key ? { ...p, state: "uploading" } : p)));
      void send(key, photo.blob);
    },
    [send],
  );
  const remove = useCallback(
    (key: string) => {
      const photo = current.current.find((p) => p.key === key);
      if (!photo) return;
      URL.revokeObjectURL(photo.preview);
      if (photo.id) void removeUpload(photo.id);
      setPhotos((all) => all.filter((p) => p.key !== key));
    },
    [removeUpload],
  );
  /** After the message is saved the photos belong to it; only the previews are let go. */
  const reset = useCallback(() => {
    current.current.forEach((p) => URL.revokeObjectURL(p.preview));
    setPhotos([]);
  }, []);

  return {
    photos,
    add,
    retry,
    remove,
    reset,
    ids: photos.flatMap((p) => (p.id ? [p.id] : [])),
    /** True while a photo is still uploading or has failed: the message waits for the customer to settle it. */
    pending: photos.some((p) => p.state !== "ready"),
  };
}

export function PhotoPicker({ ctl, disabled }: { ctl: ReturnType<typeof usePhotos>; disabled?: boolean }) {
  const { t } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div>
      <ul className="flex flex-wrap gap-3">
        {ctl.photos.map((p) => (
          <li key={p.key} className="relative h-20 w-20" data-testid="support-photo" data-state={p.state}>
            <img src={p.preview} alt="" className="h-20 w-20 rounded-xl object-cover" />
            {p.state !== "ready" && (
              <span className="absolute inset-0 flex flex-col items-center justify-center gap-1 rounded-xl bg-ink/55 px-1 text-center text-[10px] font-bold text-card">
                {t(p.state === "uploading" ? "supPhotoUploading" : "supPhotoFailed")}
                {p.state === "failed" && (
                  <button
                    type="button"
                    onClick={() => ctl.retry(p.key)}
                    className="flex items-center gap-1 rounded-full bg-card px-2 py-0.5 text-ink"
                  >
                    <RotateCw className="h-3 w-3" />
                    {t("supPhotoRetry")}
                  </button>
                )}
              </span>
            )}
            <button
              type="button"
              aria-label={t("supPhotoRemove")}
              onClick={() => ctl.remove(p.key)}
              className="absolute -top-2 -right-2 flex h-6 w-6 items-center justify-center rounded-full bg-ink text-card"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </li>
        ))}
        {ctl.photos.length < MAX_PHOTOS && (
          <li>
            <button
              type="button"
              disabled={disabled}
              onClick={() => input.current?.click()}
              className="flex h-20 w-20 flex-col items-center justify-center gap-1 rounded-xl border border-dashed border-border bg-card text-[11px] text-muted-foreground disabled:opacity-50"
            >
              <ImagePlus className="h-5 w-5" />
              {t("supAddPhoto")}
            </button>
          </li>
        )}
      </ul>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        data-testid="support-photo-input"
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          void ctl.add(files);
        }}
      />
    </div>
  );
}
