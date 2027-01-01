import { useEffect, useState } from "react";

/** A QR code as a picture, for a page to show; null until it is drawn. */
export function useQrImage(text: string | null): string | null {
  const [image, setImage] = useState<{ text: string; src: string } | null>(null);
  useEffect(() => {
    if (!text) return;
    let over = false;
    void import("qrcode")
      .then((module) =>
        ("default" in module ? (module.default as typeof module) : module).toDataURL(text, {
          margin: 1,
          width: 480,
        }),
      )
      .then((src) => {
        if (!over) setImage({ text, src });
      });
    return () => {
      over = true;
    };
  }, [text]);
  return image?.text === text ? image.src : null;
}
