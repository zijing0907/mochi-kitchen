import { useEffect, useState } from "react";

import splashArt from "@/assets/splash.webp";
import { useI18n } from "@/lib/i18n";

/** Launch screen: closes itself after three seconds, or at once on Skip. */
export function Splash({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const [left, setLeft] = useState(3);

  useEffect(() => {
    if (left <= 0) {
      onDone();
      return;
    }
    const id = window.setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => window.clearTimeout(id);
  }, [left, onDone]);

  return (
    <div className="bg-dots absolute inset-0 z-50 flex items-center justify-center bg-background">
      <div className="relative w-[78%] -translate-y-6">
        <img src={splashArt} alt="" fetchPriority="high" className="w-full" />
        <div className="absolute top-[17%] right-[-6%] w-[58%] -rotate-3">
          <svg viewBox="0 0 220 110" className="w-full" aria-hidden="true">
            <path
              d="M24 18 C60 4 150 2 196 14 C218 22 216 62 198 74 C170 88 110 88 74 84 C66 92 52 102 38 104 C46 96 50 88 48 80 C22 76 6 62 8 42 C9 30 14 22 24 18 Z"
              className="fill-card stroke-ink"
              strokeWidth="3"
              strokeLinejoin="round"
            />
          </svg>
          <p className="absolute inset-x-0 top-[12%] text-center font-hand leading-none text-sky">
            <span className="block text-[clamp(13px,4vw,17px)]">{t("welcomeTo")}</span>
            <span className="block text-[clamp(22px,7vw,30px)] tracking-wider">{t("brand")}</span>
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onDone}
        className="absolute right-5 bottom-8 rounded-full bg-ink/70 px-4 py-2 text-sm text-primary-foreground"
      >
        {t("skip")} {left}
      </button>
    </div>
  );
}
