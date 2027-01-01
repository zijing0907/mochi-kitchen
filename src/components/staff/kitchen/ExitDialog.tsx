import { useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useState } from "react";

import { unlockWithPin } from "@/lib/device.functions";
import { useI18n } from "@/lib/i18n";
import { leaveKitchenMode } from "@/lib/kitchen.functions";
import { leaveKitchen } from "@/lib/kitchen-mode";
import { inTime } from "@/lib/load";
import type { ExitResult } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { useLock, useUnlock } from "@/lib/staff-device";

import { CounterDialog, otherButton } from "../counter/dialog";
import { PinPad } from "../lock/PinPad";

type Trouble = Exclude<ExitResult, { result: "open" }> | { result: "offline" };

/**
 * The way out of the kitchen display. On a shared tablet a PIN opens it for whoever that is; in somebody's
 * own browser it has to be their own.
 */
export function ExitDialog({ onClose }: { onClose: () => void }) {
  const { t, tn } = useI18n();
  const { device, signOut } = useDesk();
  const navigate = useNavigate();
  const unlock = useUnlock();
  const lock = useLock();
  const openTablet = useServerFn(unlockWithPin);
  const checkOwn = useServerFn(leaveKitchenMode);
  const [trouble, setTrouble] = useState<Trouble | null>(
    device?.paused ? { result: "paused" } : null,
  );

  /** Null when it was right, and the pages are open now. */
  const check = async (pin: string): Promise<Trouble | null> => {
    if (!device) {
      const answer = await inTime(checkOwn({ data: { pin } })).catch((reason: unknown) => {
        console.error("The PIN could not be checked", reason);
        return { result: "offline" } as const;
      });
      if (answer.result !== "open") return answer;
      leaveKitchen();
      return null;
    }
    const answer = await unlock(async () => {
      const answer = await openTablet({ data: { pin } });
      if (answer.result === "open") leaveKitchen();
      return answer;
    });
    if (answer.result === "open") return null;
    if (answer.result === "wrong") return answer;
    return answer.result === "paused" || answer.result === "offline"
      ? { result: answer.result }
      : { result: "failed" };
  };
  const onFull = async (pin: string) => {
    const trouble = await check(pin);
    if (trouble) setTrouble(trouble);
    // A shared tablet goes there by itself, for whoever has it now.
    else if (!device) await navigate({ to: "/staff", replace: true, ignoreBlocker: true });
  };

  const result = trouble?.result;
  const closed = result === "paused" || result === "none";
  const says =
    trouble?.result === "wrong"
      ? tn("wrongPin", trouble.left)
      : result === "paused"
        ? t("exitPaused")
        : result === "none"
          ? t("exitNoPin")
          : result === "offline"
            ? t("staffOffline")
            : result === "failed"
              ? t("staffFailed")
              : t("exitKitchenHint");
  return (
    <CounterDialog
      title={t("exitKitchenTitle")}
      note={
        <span
          role={trouble ? "alert" : undefined}
          className={trouble ? "font-bold text-alert" : ""}
        >
          {says}
        </span>
      }
      onClose={onClose}
      className="max-w-[30rem]"
    >
      {!closed && (
        <div className="flex flex-col items-center">
          <PinPad onFull={onFull} onTyping={() => setTrouble(null)} wrong={result === "wrong"} />
        </div>
      )}
      {(closed || !device) && (
        <button
          type="button"
          onClick={() => (device ? lock() : void signOut())}
          className={`${otherButton} mt-5 w-full`}
        >
          {t(device ? "exitWithPassword" : closed ? "signOut" : "exitSignOut")}
        </button>
      )}
    </CounterDialog>
  );
}
