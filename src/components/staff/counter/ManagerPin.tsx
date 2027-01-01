import { ShieldCheck } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { PIN_LENGTH } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import type { PinTrouble } from "@/lib/refund";
import { useDesk } from "@/lib/staff-desk";
import { cn } from "@/lib/utils";

import { usePin } from "../lock/use-pin";
import { goButton } from "./dialog";
import { Keypad } from "./Keypad";

/** Where a manager approves one thing with their PIN. Whoever asked for it stays signed in. */
export function ManagerPin({
  own = false,
  note,
  approve,
  missing = null,
  busy,
  onPin,
}: {
  /** It is the manager who is signed in, and nobody else's PIN counts. */
  own?: boolean;
  /** What the PIN is good for. */
  note: string;
  /** What the button says once the PIN is complete. */
  approve: string;
  /** What has to be done first. */
  missing?: string | null;
  busy: boolean;
  /** Says what was wrong with the PIN, or null. */
  onPin: (pin: string) => Promise<PinTrouble | null>;
}) {
  const { t, tn } = useI18n();
  const { device } = useDesk();
  const [trouble, setTrouble] = useState<PinTrouble | null>(
    device?.paused ? { result: "paused" } : null,
  );
  const paused = trouble?.result === "paused";
  const { pin, add, remove, forget } = usePin({
    disabled: busy || paused,
    onTyping: () => setTrouble(null),
  });
  const isFull = pin.length === PIN_LENGTH;
  const title = t(own ? "yourPin" : "managerPin");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isFull) button.current?.focus();
  }, [isFull]);
  const goes = isFull && missing === null;
  return (
    <div className="flex min-w-0 flex-col">
      <h3 className="text-center text-[1.2rem] leading-tight font-extrabold">{title}</h3>
      <p
        role="status"
        aria-label={tn("digitsEntered", pin.length)}
        data-testid="pin-dots"
        className={cn("mt-3 flex justify-center gap-4.5", busy && "motion-safe:animate-pulse")}
      >
        {Array.from({ length: PIN_LENGTH }, (_, at) => (
          <span
            key={at}
            className={cn(
              "size-5 rounded-full border-[2.3px]",
              trouble && pin === "" ? "border-destructive" : "border-[oklch(0.55_0.03_45)]",
              at < pin.length && "border-primary bg-primary",
            )}
          />
        ))}
      </p>
      <p
        role={trouble ? "alert" : undefined}
        data-testid="pin-message"
        className={cn(
          "mt-2.5 text-center leading-snug text-balance",
          trouble ? "font-bold text-alert" : "text-muted-foreground",
        )}
      >
        {!trouble
          ? note
          : trouble.result === "wrong"
            ? tn("wrongPin", trouble.left)
            : trouble.result === "own"
              ? t("approvalOwn")
              : trouble.result === "none"
                ? t("noPinSetYet")
                : t(device ? "approvalPaused" : "approvalPausedOwn")}
      </p>
      <Keypad
        label={title}
        disabled={busy || paused}
        onDigits={add}
        onDelete={() => remove(false)}
        left={{ label: t("clearPin"), run: () => remove(true), quiet: true }}
        className="my-3 grid-rows-[repeat(4,3.6rem)] max-md:grid-rows-[repeat(4,3.1rem)] max-md:gap-2"
      />
      <button
        ref={button}
        type="button"
        disabled={!goes || busy || paused}
        onClick={() =>
          void onPin(pin).then((next) => {
            forget();
            setTrouble(next);
          })
        }
        className={cn(goButton, "mt-auto w-full")}
      >
        {goes && <ShieldCheck aria-hidden="true" className="size-6 shrink-0" />}
        {missing ?? (isFull ? approve : t(own ? "enterYourPin" : "enterManagerPin"))}
      </button>
    </div>
  );
}
