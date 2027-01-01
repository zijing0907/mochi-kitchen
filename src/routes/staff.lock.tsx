import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  Clock,
  LoaderCircle,
  Lock,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Store,
  Tablet,
} from "lucide-react";
import { useCallback, useEffect, useState } from "react";

import { IdentityForm } from "@/components/staff/lock/IdentityForm";
import { DeviceBar, LockClock, LockFrame, LockPanel } from "@/components/staff/lock/LockFrame";
import { Offline } from "@/components/staff/lock/Offline";
import {
  LockButton,
  LockFoot,
  LockHint,
  lockLink,
  lockMain,
  LockPill,
  LockRows,
  LockTick,
  LockTitle,
} from "@/components/staff/lock/parts";
import { PinPad } from "@/components/staff/lock/PinPad";
import { identitySays, MODEL_NAME } from "@/components/staff/lock/says";
import { useAuth } from "@/lib/auth";
import { modelOf, type DeviceState, type SharedDevice } from "@/lib/device";
import { unlockWithPassword, unlockWithPin } from "@/lib/device.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { KITCHEN_PAGE } from "@/lib/kitchen-mode";
import { roleAt, roleCan } from "@/lib/staff";
import { leave, withPassword } from "@/lib/staff-auth";
import {
  approvedBy,
  deviceHere,
  showApprover,
  useDevice,
  useLockedSound,
  useUnlock,
} from "@/lib/staff-device";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

/** Where a browser belongs that has nothing to unlock; null for a locked tablet, or one that was taken back. */
function wayOut(
  device: DeviceState | undefined,
): "/staff/login" | "/staff" | typeof KITCHEN_PAGE | null {
  if (device?.status === "none") return "/staff/login";
  if (device?.status !== "active" || !device.desk) return null;
  // A tablet that hangs in the kitchen is its display, for whoever works there.
  const role = roleAt(device.desk.me, device.branchId);
  return device.kind === "kitchen" && roleCan(role, "kitchen") ? KITCHEN_PAGE : "/staff";
}

export const Route = createFileRoute("/staff/lock")({
  // Only the browser can ask what it is to the café.
  ssr: false,
  beforeLoad: async ({ context: { queryClient } }) => {
    const to = wayOut(await deviceHere(queryClient));
    if (to) throw redirect({ to, replace: true });
  },
  head: staffHead("Screen locked", "A shared device of Mochi's Little Kitchen."),
  pendingComponent: Waiting,
  component: LockPage,
});

/** A shared tablet nobody is signed in at. It says nothing about who works here. */
function LockPage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { device, reachable, asking, askAgain } = useDevice();
  const to = wayOut(device);
  useEffect(() => {
    if (to) void navigate({ to, replace: true });
  }, [to, navigate]);

  const shared = device?.status === "active" ? device : null;
  // Somebody's own sign-in has no place on a tablet that belongs to all of them.
  const left = shared && user;
  useEffect(() => {
    if (left) void leave();
  }, [left]);
  useLockedSound(shared && !shared.desk ? shared.news : null);

  const [fresh, setFresh] = useState(approvedBy);
  const start = () => {
    showApprover(null);
    setFresh(null);
  };

  if (to || (!device && reachable)) return <Waiting />;
  const name = device && "name" in device ? device.name : undefined;
  const bar = <DeviceBar name={name} online={reachable} />;
  if (device && device.status !== "active" && device.status !== "none") {
    return (
      <LockFrame picture="search" bar={bar}>
        <TakenBack name={device.name} unused={device.status === "expired"} />
      </LockFrame>
    );
  }
  if (shared && fresh !== null) {
    return (
      <LockFrame picture="tablet" bar={bar}>
        <Ready device={shared} by={fresh} onStart={start} />
      </LockFrame>
    );
  }
  return (
    <LockFrame picture="padlock" bar={bar} over={<LockClock />}>
      {!shared || !reachable ? (
        <Offline asking={asking} onRetry={askAgain} />
      ) : shared.paused ? (
        <Paused device={shared} />
      ) : (
        <EnterPin />
      )}
    </LockFrame>
  );
}

function Waiting() {
  return (
    <LockFrame picture="padlock">
      <LockPanel className="justify-center">
        <LoaderCircle
          aria-hidden="true"
          className="size-9 animate-spin text-primary motion-reduce:animate-none"
        />
      </LockPanel>
    </LockFrame>
  );
}

function EnterPin() {
  const { t, tn } = useI18n();
  const unlock = useUnlock();
  const enter = useServerFn(unlockWithPin);
  const [left, setLeft] = useState<number | null>(null);
  const [problem, setProblem] = useState<Key | null>(null);
  const onTyping = useCallback(() => {
    setLeft(null);
    setProblem(null);
  }, []);
  const onFull = useCallback(
    async (pin: string) => {
      const answer = await unlock(() => enter({ data: { pin } }));
      setLeft(answer.result === "wrong" ? answer.left : null);
      setProblem(
        answer.result === "offline"
          ? "staffOffline"
          : answer.result === "failed"
            ? "staffFailed"
            : null,
      );
    },
    [unlock, enter],
  );
  const wrong = left !== null || problem !== null;
  return (
    <LockPanel>
      <LockPill icon={Lock}>{t("screenLocked")}</LockPill>
      <LockTitle>{t("enterPin")}</LockTitle>
      <LockHint problem={wrong}>
        {left !== null ? tn("wrongPin", left) : t(problem ?? "enterPinHint")}
      </LockHint>
      <PinPad onFull={onFull} onTyping={onTyping} wrong={left !== null} />
      <div className="mt-auto flex w-full max-w-[34rem] flex-wrap justify-between gap-x-4 pt-[clamp(0.4rem,2cqh,1.2rem)]">
        <Link to="/staff/pin" className={lockLink}>
          {t("pinFirstTime")}
        </Link>
        <Link to="/staff/pin" search={{ forgot: true }} className={lockLink}>
          {t("forgotPin")}
        </Link>
      </div>
    </LockPanel>
  );
}

/** After too many wrong PINs, only a password opens it: anybody's who works at this branch. */
function Paused({ device }: { device: SharedDevice }) {
  const { t, tn } = useI18n();
  const branch = useBranchLabel()(device.branchId);
  const unlock = useUnlock();
  const enter = useServerFn(unlockWithPassword);
  const [problem, setProblem] = useState<Key | null>(null);
  const send = async (email: string, password: string) => {
    const { result } = await unlock(() =>
      withPassword(email, password, (token) => enter({ data: { token } })),
    );
    if (result !== "open" && result !== "gone") setProblem(identitySays(result));
  };
  return (
    <LockPanel>
      <LockPill icon={ShieldAlert} look="bad">
        {t("pinPaused")}
      </LockPill>
      <LockTitle>{t("verifyToSignIn")}</LockTitle>
      <LockHint problem={problem !== null}>{tn(problem ?? "pinPausedHint", branch)}</LockHint>
      <div className="mt-[clamp(0.7rem,2.6cqh,1.5rem)] mb-5 flex w-full justify-center">
        <IdentityForm
          action={t("verifyAndSignIn")}
          icon={ShieldCheck}
          send={send}
          onProblem={setProblem}
        />
      </div>
      <LockFoot>{t("askForPassword")}</LockFoot>
    </LockPanel>
  );
}

/** Just approved: what was set, before the team starts with it. */
function Ready({
  device: { branchId, name, lockMinutes },
  by,
  onStart,
}: {
  device: SharedDevice;
  by: string;
  onStart: () => void;
}) {
  const { t, tn } = useI18n();
  const branchLabel = useBranchLabel();
  const what = t(MODEL_NAME[modelOf(navigator)]);
  return (
    <LockPanel>
      <LockTick />
      <LockTitle>{tn("deviceReady", what)}</LockTitle>
      <LockHint>{t("deviceReadyHint")}</LockHint>
      <LockRows
        rows={[
          { icon: Store, label: t("branchLabel"), value: branchLabel(branchId) },
          { icon: Tablet, label: t("deviceName"), value: name },
          {
            icon: Clock,
            label: t("autoLock"),
            value: lockMinutes === null ? t("autoLockOff") : tn("autoLockAfter", lockMinutes),
          },
          { icon: ShieldCheck, label: t("authorisedBy"), value: by },
        ]}
      />
      <LockButton icon={Lock} onClick={onStart} className="my-[clamp(0.9rem,3cqh,1.7rem)]">
        {t("goToLockScreen")}
      </LockButton>
      <LockFoot>{tn("managerSignedOut", what)}</LockFoot>
    </LockPanel>
  );
}

/** A tablet of the café until somebody took it back, or nobody used it for a long time. */
function TakenBack({ name, unused }: { name: string; unused: boolean }) {
  const { t, tn } = useI18n();
  return (
    <LockPanel>
      <LockPill icon={ShieldX} look="bad">
        {t("accessEnded")}
      </LockPill>
      <span className="my-[clamp(0.8rem,3.4cqh,1.7rem)] flex size-[clamp(5rem,18cqh,9.4rem)] shrink-0 items-center justify-center rounded-full bg-alert-soft text-destructive">
        <ShieldX aria-hidden="true" strokeWidth={1.75} className="size-[46%]" />
      </span>
      <LockTitle>{t(unused ? "deviceExpired" : "deviceRevoked")}</LockTitle>
      <LockHint>{tn(unused ? "deviceExpiredHint" : "deviceRevokedHint", name)}</LockHint>
      <Link
        to="/staff/login"
        search={{ next: "device" }}
        className={cn(lockMain, "my-[clamp(1rem,3.6cqh,2rem)] w-full max-w-[34rem]")}
      >
        <ShieldCheck aria-hidden="true" className="size-5.5" />
        {t("managerSignIn")}
      </Link>
      <LockFoot>{t("managerSignInHint")}</LockFoot>
    </LockPanel>
  );
}
