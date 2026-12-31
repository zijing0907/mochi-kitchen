import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ArrowLeft, ShieldCheck, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";

import { IdentityForm } from "@/components/staff/lock/IdentityForm";
import { DeviceBar, LockFrame, LockPanel } from "@/components/staff/lock/LockFrame";
import { Offline } from "@/components/staff/lock/Offline";
import {
  LockFoot,
  LockHint,
  lockLink,
  lockMain,
  LockSteps,
  LockTick,
  LockTitle,
} from "@/components/staff/lock/parts";
import { PinPad } from "@/components/staff/lock/PinPad";
import { identitySays } from "@/components/staff/lock/says";
import { useIdle } from "@/hooks/use-idle";
import type { ChoosePinResult, PinTicket } from "@/lib/device";
import { chooseMyPin, startMyPin } from "@/lib/device.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { withPassword } from "@/lib/staff-auth";
import { deviceHere, useDevice } from "@/lib/staff-device";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/staff/pin")({
  ssr: false,
  validateSearch: ({ forgot }: Record<string, unknown>): { forgot?: true } =>
    forgot === true ? { forgot } : {},
  beforeLoad: async ({ context: { queryClient } }) => {
    const device = await deviceHere(queryClient);
    // PINs are chosen at the tablets they are for, while those are locked.
    if (device?.status !== "active" || device.desk) {
      throw redirect({ to: "/staff/lock", replace: true });
    }
  },
  head: staffHead("Your PIN", "Choosing a PIN for the shared devices of Mochi's Little Kitchen."),
  component: PinPage,
});

/** Somebody who has proven who they are, and walked away. Nobody else gets to choose their PIN. */
const LEFT_MS = 90_000;

type Step =
  | { at: "verify" }
  | ({ at: "create" } & PinTicket)
  | ({ at: "confirm"; pin: string } & PinTicket)
  | { at: "done"; hadPin: boolean };
const STEPS = { verify: 0, create: 1, confirm: 2, done: 3 };

/** First time or forgotten: verify, choose a PIN, type it again. Then it counts, and the old one does not. */
function PinPage() {
  const { t, tn, lang } = useI18n();
  const { forgot = false } = Route.useSearch();
  const navigate = useNavigate();
  const { device, reachable, asking, askAgain } = useDevice();
  const branchLabel = useBranchLabel();
  const roleLabel = useRoleLabel();
  const [step, setStep] = useState<Step>({ at: "verify" });
  const [problem, setProblem] = useState<Key | null>(null);
  const back = useCallback(() => void navigate({ to: "/staff/lock", replace: true }), [navigate]);
  useIdle(LEFT_MS, back);

  const shared = device?.status === "active" ? device : null;
  // The tablet was taken back, or somebody unlocked it in another window.
  const over = device !== undefined && (!shared || shared.desk !== null);
  useEffect(() => {
    if (over) back();
  }, [over, back]);

  const start = useServerFn(startMyPin);
  const verify = async (email: string, password: string) => {
    const answer = await withPassword(email, password, (token) => start({ data: { token } }));
    if (answer.result === "gone") return back();
    if (answer.result !== "ready") return setProblem(identitySays(answer.result));
    const { ticket, name, role, hasPin } = answer;
    setProblem(null);
    setStep({ at: "create", ticket, name, role, hasPin });
  };

  const choose = useServerFn(chooseMyPin);
  const stop = useCallback((why: Key) => {
    setStep({ at: "verify" });
    setProblem(why);
  }, []);
  const ask = useCallback(
    (ticket: string, pin: string, again: string | null): Promise<ChoosePinResult | "offline"> =>
      inTime(choose({ data: { ticket, pin, again } })).catch((reason: unknown) => {
        console.error("Choosing a PIN failed", reason);
        return "offline";
      }),
    [choose],
  );
  const onFull = useCallback(
    async (typed: string) => {
      if (step.at === "create") {
        const answer = await ask(step.ticket, typed, null);
        if (answer === "free") {
          setProblem(null);
          setStep({ ...step, at: "confirm", pin: typed });
        } else if (answer === "expired") stop("pinTimeUp");
        else if (answer === "refused") setProblem("pinRefused");
        else setProblem(answer === "offline" ? "staffOffline" : "teamFailed");
      }
      if (step.at === "confirm") {
        const { pin, ...before } = step;
        const answer = await ask(step.ticket, pin, typed);
        if (answer === "saved") setStep({ at: "done", hadPin: step.hasPin });
        else if (answer === "expired") stop("pinTimeUp");
        else if (answer === "refused") {
          // A colleague was quicker with the same one.
          setProblem("pinRefused");
          setStep({ ...before, at: "create" });
        } else if (answer === "mismatch") setProblem("pinMismatch");
        else setProblem(answer === "offline" ? "staffOffline" : "teamFailed");
      }
    },
    [step, ask, stop],
  );
  const onTyping = useCallback(() => setProblem(null), []);

  const steps = (
    <LockSteps
      now={STEPS[step.at]}
      steps={
        forgot
          ? ["stepVerify", "stepNewPin", "stepConfirm"]
          : ["stepVerify", "stepCreatePin", "stepConfirmPin"]
      }
    />
  );
  const keepPrivate = (
    <p className="mt-auto flex min-h-11 items-center gap-2 pt-1 text-muted-foreground">
      <ShieldCheck aria-hidden="true" strokeWidth={1.75} className="size-5.5" />
      {t("keepPinPrivate")}
    </p>
  );
  const pad = (title: Key, hint: Key, foot: ReactNode) => (
    <LockPanel>
      {steps}
      <LockTitle>{t(title)}</LockTitle>
      <LockHint problem={problem !== null}>{t(problem ?? hint)}</LockHint>
      <PinPad
        key={step.at}
        onFull={onFull}
        onTyping={onTyping}
        wrong={problem === "pinRefused" || problem === "pinMismatch"}
      />
      {foot}
    </LockPanel>
  );

  const known = step.at === "create" || step.at === "confirm" ? step : null;
  const done = step.at === "done";
  if (!reachable && !done) {
    // What they have done so far stays, for when it is back.
    return (
      <LockFrame picture="padlock" bar={<DeviceBar name={shared?.name} online={false} />}>
        <Offline asking={asking} onRetry={askAgain} />
      </LockFrame>
    );
  }
  return (
    <LockFrame
      picture={step.at === "verify" ? "search" : done ? "done" : "key"}
      bar={<DeviceBar name={shared?.name} {...(done && { online: reachable })} />}
      way={
        !done && (
          <Link
            to="/staff/lock"
            replace
            className="flex min-h-11 items-center gap-2 rounded-md font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X aria-hidden="true" className="size-5.5" />
            <span className="max-sm:sr-only">{t("cancel")}</span>
          </Link>
        )
      }
      over={
        known && (
          <>
            <p className="text-[length:clamp(1.4rem,3cqw,2.35rem)] leading-tight font-extrabold tracking-tight text-balance wrap-anywhere">
              {tn("welcomeStaff", known.name)}
            </p>
            <p className="mt-0.5 text-[length:clamp(1rem,1.6cqw,1.2rem)] font-semibold text-[oklch(0.4_0.045_38)]">
              {roleLabel(known.role)}
              {lang === "zh" ? "，" : ", "}
              {branchLabel(shared?.branchId ?? null)}
            </p>
          </>
        )
      }
    >
      {step.at === "verify" && (
        <LockPanel>
          {steps}
          <div className="mt-[clamp(0.3rem,2.4cqh,1.4rem)]">
            <LockTitle>{t(forgot ? "forgotPinTitle" : "setUpPin")}</LockTitle>
          </div>
          <LockHint problem={problem !== null}>
            {tn(
              problem ?? (forgot ? "forgotPinHint" : "setUpPinHint"),
              branchLabel(shared?.branchId ?? null),
            )}
          </LockHint>
          <div className="mt-[clamp(0.8rem,3.4cqh,2rem)] mb-5 flex w-full justify-center">
            <IdentityForm
              action={t("verifyIdentity")}
              icon={ShieldCheck}
              send={verify}
              onProblem={setProblem}
            />
          </div>
          <LockFoot>{t("askForPassword")}</LockFoot>
        </LockPanel>
      )}
      {step.at === "create" &&
        pad(
          forgot || step.hasPin ? "createNewPin" : "createPin",
          step.hasPin && !forgot ? "replacesPin" : "createPinHint",
          keepPrivate,
        )}
      {step.at === "confirm" &&
        pad(
          "confirmPin",
          "confirmPinHint",
          <button
            type="button"
            onClick={() => {
              setProblem(null);
              setStep(({ ...step }) => ({ ...step, at: "create" }) as Step);
            }}
            className={cn(lockLink, "mt-auto pt-1")}
          >
            {t("chooseOtherPin")}
          </button>,
        )}
      {step.at === "done" && (
        <LockPanel>
          {steps}
          <div className="pt-[clamp(0rem,3cqh,2rem)]">
            <LockTick />
          </div>
          <LockTitle>{t(step.hadPin ? "pinUpdated" : "pinReady")}</LockTitle>
          <LockHint>{t(step.hadPin ? "pinUpdatedHint" : "pinReadyHint")}</LockHint>
          <Link
            to="/staff/lock"
            replace
            className={cn(lockMain, "my-[clamp(1rem,3.6cqh,2rem)] w-full max-w-[34rem]")}
          >
            <ArrowLeft aria-hidden="true" className="size-5.5" />
            {t("backToLock")}
          </Link>
          <LockFoot>{t("pinSecret")}</LockFoot>
        </LockPanel>
      )}
    </LockFrame>
  );
}
