import { useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link, Navigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ChevronDown,
  Clock,
  Lock,
  LogOut,
  MonitorSmartphone,
  Pencil,
  ShieldCheck,
  Store,
  Tablet,
} from "lucide-react";
import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { BarLine, LockFrame, LockPanel } from "@/components/staff/lock/LockFrame";
import {
  LockButton,
  LockHint,
  LockPill,
  lockBox,
  lockIcon,
  lockInput,
  lockLabel,
  lockPlain,
  LockTitle,
} from "@/components/staff/lock/parts";
import { KIND_NAME, MODEL_NAME } from "@/components/staff/lock/says";
import { StaffAvatar } from "@/components/staff/StaffAvatar";
import {
  DEVICE_KINDS,
  freeName,
  MAX_DEVICE_NAME,
  modelOf,
  type AuthoriseResult,
  type DeviceKind,
} from "@/lib/device";
import { authoriseThisDevice, getDevices } from "@/lib/device.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { inTime } from "@/lib/load";
import { roleAt } from "@/lib/staff";
import { useDesk } from "@/lib/staff-desk";
import { DEVICE_KEY, showApprover } from "@/lib/staff-device";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel, useRoleLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff/device")({
  head: staffHead(
    "Authorise this device",
    "Makes this a shared device of a branch of Mochi's Little Kitchen.",
  ),
  component: ApprovePage,
});

const SAYS: Record<Exclude<AuthoriseResult["result"], "authorised">, Key> = {
  forbidden: "notAllowed",
  name_taken: "deviceNameTaken",
  already: "authorisedAlready",
  failed: "teamFailed",
};

/** A manager or admin makes the browser in front of them one of a branch's shared tablets. */
function ApprovePage() {
  const { t } = useI18n();
  const { user, me, role, device, signOut } = useDesk();
  const roleLabel = useRoleLabel();
  const [leaving, setLeaving] = useState(false);
  // What lets them do this, which may be their role at another branch than the pages are about.
  const manages = me.places.some((place) => place.role === "manager");
  const shown = !me.admin && manages ? "manager" : role;
  // It is one already.
  if (device) return <Navigate to="/staff/devices" replace />;
  return (
    <LockFrame
      picture="tablet"
      way={
        <>
          <div className="flex min-w-0 items-center gap-3">
            <StaffAvatar id={user.id} name={me.name} className="size-11" />
            <p className="min-w-0 leading-tight max-sm:sr-only">
              <span className="block truncate text-[1.05rem] font-bold">{me.name}</span>
              {shown && (
                <span className="block truncate text-sm text-muted-foreground">
                  {roleLabel(shown)}
                </span>
              )}
            </p>
          </div>
          <BarLine />
          <button
            type="button"
            disabled={leaving}
            onClick={() => {
              setLeaving(true);
              void signOut().finally(() => setLeaving(false));
            }}
            className="flex min-h-11 shrink-0 items-center gap-2 rounded-md font-semibold outline-hidden focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
          >
            <LogOut aria-hidden="true" className="size-5.5" />
            <span className="max-sm:sr-only">{t("signOut")}</span>
          </button>
        </>
      }
    >
      <ApproveForm />
    </LockFrame>
  );
}

function ApproveForm() {
  const { t, tn } = useI18n();
  const { user, me, places, branchId: scope, can } = useDesk();
  const queryClient = useQueryClient();
  const branchLabel = useBranchLabel();
  const id = useId();
  const [model] = useState(() => modelOf(navigator));
  const what = t(MODEL_NAME[model]);

  // Where they look after the team, they look after the tablets.
  const branches = places.filter(
    (place): place is string => place !== null && ["manager", "admin"].includes(roleAt(me, place)!),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const only = branches.length === 1 ? branches[0]! : null;
  const branchId = picked ?? only ?? (scope && branches.includes(scope) ? scope : null);
  const [kind, setKind] = useState<DeviceKind>("counter");
  /** null until they type one of their own. */
  const [typed, setTyped] = useState<string | null>(null);
  const [problem, setProblem] = useState<Key | null>(null);
  const [busy, setBusy] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  /** The same try again is the same tablet, should only the answer have got lost. */
  const attempt = useRef<{ for: string; id: string }>(null);

  const load = useServerFn(getDevices);
  // As the devices page loads them, see `useBranchData`.
  const { data: known } = useQuery({
    queryKey: ["staff", user.id, "desk", branchId, roleAt(me, branchId), "devices"],
    queryFn: () => inTime(load({ data: { branchId } })),
    enabled: branchId !== null,
  });
  const taken = known?.devices.filter((one) => one.endedAt === null).map((one) => one.name);
  const suggested =
    branchId && taken ? freeName(`${branchLabel(branchId)} ${t(KIND_NAME[kind])}`, taken) : "";
  const name = typed ?? suggested;

  const approve = useServerFn(authoriseThisDevice);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy || !branchId) return;
    const wanted = { branchId, name: name.trim(), kind, model };
    if (!wanted.name) {
      setProblem("deviceNameMissing");
      nameField.current?.focus();
      return;
    }
    const about = JSON.stringify(wanted);
    if (attempt.current?.for !== about) attempt.current = { for: about, id: crypto.randomUUID() };
    setBusy(true);
    setProblem(null);
    try {
      const requestId = attempt.current.id;
      const answer = await inTime(approve({ data: { ...wanted, requestId } }));
      if (answer.result === "authorised" || answer.result === "already") {
        if (answer.result === "authorised") showApprover(me.name);
        // The staff pages see that this is a shared tablet now, and lock it. That signs them out too.
        await queryClient.invalidateQueries({ queryKey: DEVICE_KEY });
        return;
      }
      setProblem(SAYS[answer.result]);
      attempt.current = null;
      if (answer.result === "name_taken") nameField.current?.focus();
    } catch (reason) {
      console.error("Approving this device failed", reason);
      setProblem("staffOffline");
    } finally {
      setBusy(false);
    }
  };

  const back = can("team") ? "/staff/devices" : "/staff";
  if (branches.length === 0) {
    return (
      <LockPanel>
        <LockPill icon={Tablet}>{t("deviceSetup")}</LockPill>
        <LockTitle>{tn("authoriseThis", what)}</LockTitle>
        <LockHint problem>{t("noBranchToAuthorise")}</LockHint>
        <Link to={back} className={cn(lockPlain, "mt-6 w-full max-w-[34rem]")}>
          {t("back")}
        </Link>
      </LockPanel>
    );
  }
  return (
    <LockPanel>
      <LockPill icon={Tablet}>{t("deviceSetup")}</LockPill>
      <LockTitle>{tn("authoriseThis", what)}</LockTitle>
      <LockHint problem={problem !== null}>{t(problem ?? "authoriseHint")}</LockHint>
      <form
        onSubmit={(event) => void submit(event)}
        noValidate
        className="mt-[clamp(0.7rem,2.8cqh,1.6rem)] flex w-full max-w-[36rem] flex-1 flex-col text-left"
      >
        <div className="@container">
          <div className="grid gap-x-4 gap-y-[clamp(0.6rem,2.2cqh,1.1rem)] @min-[26rem]:grid-cols-2">
            {only ? (
              <div className="min-w-0">
                <label htmlFor={`${id}-branch`} className={lockLabel}>
                  {t("branchLabel")}
                </label>
                <div className={cn(lockBox, "bg-muted text-muted-foreground")}>
                  <Store aria-hidden="true" strokeWidth={1.75} className={lockIcon} />
                  <input
                    id={`${id}-branch`}
                    readOnly
                    value={branchLabel(only)}
                    className={cn(lockInput, "truncate")}
                  />
                  <Lock aria-hidden="true" strokeWidth={1.75} className="mr-4 size-5 self-center" />
                </div>
              </div>
            ) : (
              <Pick
                label={t("branchLabel")}
                icon={<Store aria-hidden="true" strokeWidth={1.75} className={lockIcon} />}
                value={branchId ?? ""}
                placeholder={t("chooseBranchHere")}
                options={branches.map((one) => ({ value: one, label: branchLabel(one) }))}
                onChange={setPicked}
              />
            )}
            <Pick
              label={t("deviceUse")}
              icon={
                <MonitorSmartphone aria-hidden="true" strokeWidth={1.75} className={lockIcon} />
              }
              value={kind}
              options={DEVICE_KINDS.map((one) => ({ value: one, label: t(KIND_NAME[one]) }))}
              onChange={(next) => setKind(next as DeviceKind)}
            />
          </div>
        </div>
        <label htmlFor={`${id}-name`} className={cn(lockLabel, "mt-[clamp(0.6rem,2.2cqh,1.1rem)]")}>
          {t("deviceName")}
        </label>
        <div className={lockBox}>
          <Tablet aria-hidden="true" strokeWidth={1.75} className={lockIcon} />
          <input
            ref={nameField}
            id={`${id}-name`}
            value={name}
            maxLength={MAX_DEVICE_NAME}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={problem === "deviceNameMissing" || problem === "deviceNameTaken"}
            onChange={(event) => {
              setTyped(event.target.value);
              setProblem(null);
            }}
            className={lockInput}
          />
          <Pencil aria-hidden="true" strokeWidth={1.75} className="mr-4 size-5.5 self-center" />
        </div>
        <ul className="mt-[clamp(0.6rem,2.4cqh,1.25rem)] mb-5 space-y-2.5 text-[1.05rem] text-muted-foreground">
          {(kind === "kitchen" || known) && (
            <li className="flex gap-3.5">
              <Clock aria-hidden="true" strokeWidth={1.75} className="size-6 shrink-0" />
              {kind === "kitchen" ? t("locksNever") : tn("locksAfter", known?.lockMinutes ?? 0)}
            </li>
          )}
          <li className="flex gap-3.5">
            <ShieldCheck aria-hidden="true" strokeWidth={1.75} className="size-6 shrink-0" />
            {t("onlyCafeDevices")}
          </li>
        </ul>
        <div className="mt-auto grid grid-cols-[auto_minmax(0,1fr)] gap-3 sm:grid-cols-[minmax(0,10.6rem)_minmax(0,1fr)] sm:gap-3.5">
          <Link to={back} className={lockPlain}>
            {t("cancel")}
          </Link>
          <LockButton
            type="submit"
            icon={ShieldCheck}
            busy={busy}
            disabled={busy || !branchId}
            className="px-2"
          >
            {t("authoriseAction")}
          </LockButton>
        </div>
      </form>
    </LockPanel>
  );
}

/** A list to pick one from. Tablets and phones open their own, large one. */
function Pick({
  label,
  icon,
  value,
  placeholder,
  options,
  onChange,
}: {
  label: string;
  icon: ReactNode;
  value: string;
  placeholder?: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={lockLabel}>
        {label}
      </label>
      <div className={cn(lockBox, "relative")}>
        {icon}
        <select
          id={id}
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={cn(
            lockInput,
            "cursor-pointer appearance-none truncate pr-11",
            !value && "text-muted-foreground",
          )}
        >
          {placeholder && (
            <option value="" disabled hidden>
              {placeholder}
            </option>
          )}
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <ChevronDown
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 right-4 size-5.5 -translate-y-1/2"
        />
      </div>
    </div>
  );
}
