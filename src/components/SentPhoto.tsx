import { useQuery } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote } from "@/components/LoadNote";
import { useI18n } from "@/lib/i18n";
import { useLoad, type LoadState } from "@/lib/load";
import type { TicketMessage } from "@/lib/support";
import { useSupport } from "@/lib/use-support";

type Photo = TicketMessage["photos"][number];

/**
 * The private link to a sent photo; null when the photo is not this customer's, or is gone. A link
 * only works for minutes. When it has run out the server makes a new one, after checking again whose
 * photo it is, and none is kept once the photo is off the screen.
 */
function usePhotoLink(id: string, size: "small" | "full", first: string | null = null) {
  const { owner, photo } = useSupport();
  const link = useQuery({
    queryKey: ["support-photo", owner, id, size],
    queryFn: () => photo(id),
    ...(first ? { initialData: first } : {}),
    enabled: owner !== null,
    staleTime: Infinity,
    gcTime: 0,
  });
  const { state, retry } = useLoad(link);
  // A link can be there and still not show the photo: it ran out, or the connection was lost.
  const [brokenAt, setBrokenAt] = useState<number | null>(null);
  const broken = state === "ready" && brokenAt === link.dataUpdatedAt;
  const shown: LoadState = !broken ? state : link.isFetching ? "loading" : "failed";
  return {
    url: link.data ?? null,
    load: { state: shown, stale: false, retry },
    onError: () => setBrokenAt(link.dataUpdatedAt),
  };
}

/** The photo at the full width of the phone. Its link is always made for this one look at it. */
function FullPhoto({ photo }: { photo: Photo }) {
  const { t } = useI18n();
  const link = usePhotoLink(photo.id, "full");
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-6">
      <LoadNote load={link.load} failed={t("supPhotoOpenFailed")} className="py-16" />
      {link.load.state === "ready" &&
        (link.url ? (
          <img
            src={link.url}
            alt={t("supPhotoAlt")}
            width={photo.width}
            height={photo.height}
            onError={link.onError}
            className="h-auto w-full rounded-xl bg-muted"
          />
        ) : (
          <p role="alert" className="py-16 text-center text-sm text-muted-foreground">
            {t("supPhotoGone")}
          </p>
        ))}
    </div>
  );
}

const box =
  "flex h-24 w-24 items-center justify-center rounded-xl bg-muted p-2 text-center text-[10px] text-muted-foreground";

/** A photo in a conversation: small, and tapped to see it whole. */
export function SentPhoto({ photo }: { photo: Photo }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const link = usePhotoLink(photo.id, "small", photo.url);
  const renewed = useRef(false);
  const { state, retry } = link.load;
  return (
    <>
      {state === "loading" ? (
        <span role="status" className={box}>
          {t("loading")}
        </span>
      ) : state !== "ready" ? (
        <button type="button" onClick={retry} className={`${box} font-bold`}>
          {t("supPhotoReload")}
        </button>
      ) : link.url ? (
        <button type="button" onClick={() => setOpen(true)} className="block">
          <img
            src={link.url}
            alt={t("supPhotoAlt")}
            loading="lazy"
            width={photo.width}
            height={photo.height}
            className="h-24 w-24 rounded-xl bg-muted object-cover"
            onError={() => {
              link.onError();
              // Most likely the link ran out: a new one is asked for once, before bothering the customer.
              if (renewed.current) return;
              renewed.current = true;
              retry();
            }}
          />
        </button>
      ) : (
        <span className={box}>{t("supPhotoGone")}</span>
      )}
      <BottomSheet open={open} onClose={() => setOpen(false)} title={t("supPhotoAlt")}>
        <FullPhoto photo={photo} />
      </BottomSheet>
    </>
  );
}
