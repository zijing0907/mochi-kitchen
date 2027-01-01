import { useServerFn } from "@tanstack/react-start";
import { LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";

import { useNow } from "@/hooks/use-now";
import type { CounterMethod, CounterOrder } from "@/lib/counter";
import type { CounterPayment, StartResult } from "@/lib/counter-pay";
import { startCounterPayment } from "@/lib/counter-pay.functions";
import { useI18n } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { useTill } from "@/lib/till";

import { CashPad } from "./CashPad";
import { DuePanel, type Due } from "./DuePanel";
import { MethodTiles, PayPage, Stage } from "./PayParts";
import { Unclear } from "./Unclear";
import { useRequestId } from "./use-request-id";

type Try = { method: CounterMethod; received: number | null };
/** How often a request that got no answer is sent again. The server does it once, however often it arrives. */
const AGAIN_MS = 8_000;

/** Chooses how to pay, and starts the payment. The server checks the amount again before it takes anything. */
export function Charge({
  due,
  what,
  first,
  onBack,
  onAsking,
  onStarted,
  onRefused,
}: {
  due: Due;
  what: { bills: string[] } | { order: CounterOrder };
  /** What was tapped to get here: anything but cash starts at once. */
  first: CounterMethod;
  onBack: () => void;
  /** From when the server is asked until it says no, nothing that happens around it matters. */
  onAsking: (asking: boolean) => void;
  onStarted: (payment: CounterPayment) => void;
  onRefused: (answer: Exclude<StartResult, { result: "started" }>) => void;
}) {
  const { t } = useI18n();
  const { branchId } = useTill();
  const start = useServerFn(startCounterPayment);
  const requestId = useRequestId();
  const [trying, setTrying] = useState<Try | null>(null);
  /** When a request got lost, so nobody knows whether it arrived. */
  const [lostAt, setLostAt] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const { amount } = due;

  const run = async (next: Try) => {
    if (sending) return;
    setTrying(next);
    setSending(true);
    onAsking(true);
    try {
      const request = { branchId, ...next, expected: amount, what };
      const answer = await inTime(start({ data: { ...request, requestId: requestId(request) } }));
      setLostAt(null);
      setTrying(null);
      if (answer.result === "started") onStarted(answer.payment);
      else {
        onAsking(false);
        onRefused(answer);
      }
    } catch {
      setLostAt(Date.now());
    } finally {
      setSending(false);
    }
  };
  const latest = useRef(run);
  useEffect(() => {
    latest.current = run;
  });
  const started = useRef(false);
  useEffect(() => {
    if (first === "cash" || started.current) return;
    started.current = true;
    void latest.current({ method: first, received: null });
  }, [first]);

  const again = useCallback(() => {
    if (trying) void latest.current(trying);
  }, [trying]);
  const now = useNow(1_000);
  const next = lostAt === null ? null : lostAt + AGAIN_MS;
  const isTime = next !== null && now !== null && now >= next;
  useEffect(() => {
    if (isTime && !sending) again();
  }, [isTime, sending, again]);

  if (lostAt !== null && trying) {
    return (
      <PayPage due={<DuePanel due={due} state="checking" />}>
        <Unclear
          note={t("lostNote")}
          seconds={sending || now === null ? null : Math.max(1, Math.ceil((next! - now) / 1000))}
          onCheck={again}
          facts={{ amount, method: trying.method, startedAt: null, code: null }}
        />
      </PayPage>
    );
  }
  const method = trying?.method ?? "cash";
  return (
    <PayPage onBack={sending ? undefined : onBack} due={<DuePanel due={due} state="open" />}>
      <MethodTiles
        method={method}
        locked={sending}
        noCharge={amount === 0}
        onPick={(picked) => picked !== "cash" && void run({ method: picked, received: null })}
      />
      {method === "cash" ? (
        <CashPad
          amount={amount}
          busy={sending}
          onConfirm={(received) => void run({ method: "cash", received })}
        />
      ) : (
        <Stage icon={LoaderCircle} tone="quiet" title={t("startingPayment")} />
      )}
    </PayPage>
  );
}
