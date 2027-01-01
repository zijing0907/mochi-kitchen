import { LoaderCircle, RefreshCw, WifiOff } from "lucide-react";
import { useState } from "react";

import type { CounterMethod } from "@/lib/counter";
import { useI18n } from "@/lib/i18n";
import { rmSen } from "@/lib/pickup";
import { useClock } from "@/lib/staff-label";

import { CounterDialog, goButton, otherButton } from "./dialog";
import { METHODS, Pill, Stage } from "./PayParts";
import { Rows } from "./Rows";

/** Nobody knows whether the money was taken. Nothing can be charged before that is clear. */
export function Unclear({
  note,
  seconds,
  onCheck,
  facts,
}: {
  note: string;
  /** Until it is looked at again; null while that is happening. */
  seconds: number | null;
  onCheck: () => void;
  facts: { amount: number; method: CounterMethod; startedAt: number | null; code: string | null };
}) {
  const { t, tn } = useI18n();
  const clock = useClock();
  const [asking, setAsking] = useState(false);
  const { amount, method, startedAt, code } = facts;
  return (
    <>
      <Stage icon={WifiOff} tone="quiet" title={t("checkingPayment")}>
        <p>{note}</p>
        <p className="font-bold text-alert">{t("dontChargeAgain")}</p>
        <Pill icon={LoaderCircle}>
          {seconds === null ? t("checkingNow") : tn("checkingAgainIn", seconds)}
        </Pill>
      </Stage>
      <div className="grid shrink-0 grid-cols-2 gap-2.5">
        <button type="button" onClick={() => setAsking(true)} className={otherButton}>
          {t("askManager")}
        </button>
        <button type="button" disabled={seconds === null} onClick={onCheck} className={goButton}>
          <RefreshCw aria-hidden="true" className="size-5.5 shrink-0" />
          {t("checkNow")}
        </button>
      </div>
      {asking && (
        <CounterDialog
          title={t("askManager")}
          note={t("askManagerNote")}
          onClose={() => setAsking(false)}
        >
          <Rows
            boxed
            className="mt-4"
            rows={[
              { label: t(METHODS[method].label), value: rmSen(amount), tone: "total" },
              ...(startedAt === null
                ? []
                : [{ label: t("paymentStarted"), value: clock(startedAt) }]),
              ...(code === null ? [] : [{ label: t("paymentCode"), value: code }]),
            ]}
          />
          <button
            type="button"
            onClick={() => setAsking(false)}
            className={`${goButton} mt-5 w-full max-sm:mt-auto`}
          >
            {t("close")}
          </button>
        </CounterDialog>
      )}
    </>
  );
}
