import { Lock, RefreshCw, WifiOff } from "lucide-react";

import { useI18n } from "@/lib/i18n";

import { LockPanel } from "./LockFrame";
import { LockButton, LockFoot, LockHint, LockPill, LockTitle } from "./parts";

/** Nobody can sign in while the server cannot be asked. The page goes on by itself once it answers. */
export function Offline({ asking, onRetry }: { asking: boolean; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <LockPanel>
      <LockPill icon={Lock} look="quiet">
        {t("screenLocked")}
      </LockPill>
      <span className="my-[clamp(0.8rem,3.4cqh,1.7rem)] flex size-[clamp(5rem,18cqh,9.4rem)] shrink-0 items-center justify-center rounded-full bg-busy-soft">
        <WifiOff aria-hidden="true" strokeWidth={1.75} className="size-[46%]" />
      </span>
      <LockTitle>{t("offlineTitle")}</LockTitle>
      <LockHint>{t("offlineLockHint")}</LockHint>
      <LockButton
        icon={RefreshCw}
        busy={asking}
        onClick={onRetry}
        className="my-[clamp(1rem,3.6cqh,2rem)] max-w-[34rem]"
      >
        {t("retryAction")}
      </LockButton>
      <LockFoot>{t("offlineHelp")}</LockFoot>
    </LockPanel>
  );
}
