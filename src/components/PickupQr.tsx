import { useEffect, useState } from "react";

import { useI18n } from "@/lib/i18n";
import { pickupCode } from "@/lib/pickup";

/** A QR code naming an order that is collected at the branch. Staff scan it at the counter, see `find_pickup`. */
export function PickupQr({
  orderId,
  number,
}: {
  orderId: string;
  /** What the order is called at the counter. */
  number: string | null;
}) {
  const { t } = useI18n();
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void import("qrcode")
      .then((m) =>
        ("default" in m ? (m.default as typeof m) : m).toDataURL(pickupCode(orderId), {
          margin: 1,
          width: 240,
        }),
      )
      .then((image) => {
        if (!cancelled) setSrc(image);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId]);

  return (
    <section className="mx-4 mt-3 flex flex-col items-center rounded-xl bg-card p-4 text-center shadow-xs">
      <h2 className="text-xs font-bold">{t("pickupQr")}</h2>
      <div className="mt-2 h-32 w-32">
        {src && (
          <img
            src={src}
            alt={`${t("pickupQr")} ${number ?? ""}`}
            data-testid="pickup-qr"
            className="h-32 w-32 rounded-md border border-border"
          />
        )}
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">{t("pickupQrHint")}</p>
    </section>
  );
}
