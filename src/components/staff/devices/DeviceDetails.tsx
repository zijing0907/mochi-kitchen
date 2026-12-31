import { useMutation } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ChevronRight,
  LoaderCircle,
  Pencil,
  ShieldCheck,
  ShieldX,
  Wifi,
  WifiOff,
} from "lucide-react";
import { useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import {
  BEAT_MS,
  MAX_DEVICE_NAME,
  type DeviceEvent,
  type RenameResult,
  type RevokeResult,
} from "@/lib/device";
import { getDeviceHistory, renameSharedDevice, revokeSharedDevice } from "@/lib/device.functions";
import { useI18n, type Key } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useDate, useMoment } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { backLink, DetailsCard } from "../DetailsCard";
import { StaffDialog } from "../dialogs";
import { MODEL_NAME } from "../lock/says";
import {
  field,
  fieldLabel,
  mainButton,
  outlineButton,
  panelTitle,
  plainButton,
  textButton,
} from "../styles";
import { useSend } from "../use-send";
import { Activity } from "./activity";
import { deviceTab, type DeviceEntry } from "./device-entries";
import { DevicePicture } from "./device-looks";
import { RevokeDialog } from "./RevokeDialog";

const REVOKE_SAYS: Record<Exclude<RevokeResult, "revoked">, Key> = {
  already: "revokedBefore",
  forbidden: "notAllowed",
  not_found: "deviceGone",
  failed: "teamFailed",
};
const RENAME_SAYS: Record<Exclude<RenameResult, "saved">, Key> = {
  name_taken: "deviceNameTaken",
  forbidden: "notAllowed",
  not_found: "deviceGone",
  failed: "teamFailed",
};

const RECENT = 3;
const ALL = 200;

/** One of the shared tablets: how it is doing, what happened there, and the way to take it back. */
export function DeviceDetails({
  device,
  now,
  className,
}: {
  device: DeviceEntry;
  /** The time at the server. */
  now: number;
  className?: string | undefined;
}) {
  const { t, tn, lang } = useI18n();
  const { refresh, recheck } = useDesk();
  const branchLabel = useBranchLabel();
  const date = useDate(true);
  const moment = useMoment();
  const [open, setOpen] = useState<"rename" | "revoke" | "activity" | null>(null);
  const { id, name, online, lastSeenAt, endedAt, lockMinutes } = device;
  const works = deviceTab(device) === "authorised";
  const close = () => setOpen(null);

  const revoke = useServerFn(revokeSharedDevice);
  const revoking = useMutation({
    mutationFn: () => inTime(revoke({ data: { deviceId: id } })),
    onSuccess: async (result) => {
      if (result === "revoked") toast.success(tn("revokedNow", name));
      else {
        toast.error(t(REVOKE_SAYS[result]));
        // What they may do themselves may have changed.
        if (result === "forbidden") recheck();
      }
      // It may be the one they are using, which finds out by asking what it is.
      if (device.here) recheck();
      await refresh();
    },
    onError: () => {
      toast.error(t(navigator.onLine ? "teamFailed" : "staffOffline"));
      // Without an answer it may have worked all the same.
      void refresh();
    },
  });
  const send = useSend(revoking.mutateAsync);

  const facts: readonly (readonly [Key, string])[] = [
    ["deviceId", device.code],
    ["autoLock", lockMinutes === null ? t("autoLockOff") : tn("autoLockAfter", lockMinutes)],
    ["authorisedBy", device.authorisedBy ?? t("someoneGone")],
    ["authorisedOn", date(device.authorisedAt)],
    ...(endedAt !== null
      ? ([
          [
            "revokedBy",
            device.unused ? t("unusedTooLong") : (device.revokedBy ?? t("someoneGone")),
          ],
          ["revokedOn", date(endedAt)],
        ] as const)
      : []),
  ];

  return (
    <DetailsCard
      label={name}
      className={className}
      back={
        <Link
          to="/staff/devices"
          search={works ? {} : { tab: "revoked" }}
          replace
          className={backLink}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
          {t("back")}
        </Link>
      }
      actions={
        works && (
          <>
            <p className="mr-auto min-w-0 flex-1 basis-64 leading-snug text-muted-foreground">
              {t("revokeHint")}
            </p>
            <button
              type="button"
              disabled={revoking.isPending}
              aria-busy={revoking.isPending}
              onClick={() => setOpen("revoke")}
              className={cn(
                outlineButton,
                "border-destructive text-destructive hover:bg-alert-soft @max-md:w-full",
              )}
            >
              {revoking.isPending ? (
                <LoaderCircle
                  aria-hidden="true"
                  className="size-5 animate-spin motion-reduce:hidden"
                />
              ) : (
                <ShieldX aria-hidden="true" className="size-5.5" />
              )}
              {t("revokeAccess")}
            </button>
          </>
        )
      }
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-2.5 @lg:grid-cols-[auto_minmax(0,1fr)_auto]">
        <DevicePicture
          kind={device.kind}
          large
          className={cn(
            "h-20 w-21 rounded-2xl bg-secondary @lg:h-25 @lg:w-26 short:h-16 short:w-17",
            !works && "opacity-60 grayscale",
          )}
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h2 className="min-w-0 text-[1.55rem] leading-tight font-extrabold tracking-tight wrap-anywhere @lg:text-[1.75rem]">
              {name}
            </h2>
            {works && (
              <button
                type="button"
                aria-label={t("renameDevice")}
                onClick={() => setOpen("rename")}
                className="-my-1.5 flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Pencil aria-hidden="true" className="size-5.5" />
              </button>
            )}
          </div>
          <p className="leading-snug text-muted-foreground">
            {/* "Computer", but "iPad". */}
            <span
              className={cn("inline-block", device.model !== "ipad" && "first-letter:uppercase")}
            >
              {t(MODEL_NAME[device.model])}
            </span>
            {lang === "zh" ? "，" : ", "}
            {branchLabel(device.branchId)}
          </p>
        </div>
        <p
          className={cn(
            "flex h-9 items-center gap-2 justify-self-start rounded-full px-4 font-bold whitespace-nowrap @max-lg:col-span-2",
            works ? "bg-good-soft text-good" : "bg-muted text-muted-foreground",
          )}
        >
          {works ? (
            <ShieldCheck aria-hidden="true" className="size-5" />
          ) : (
            <ShieldX aria-hidden="true" className="size-5" />
          )}
          {t(works ? "tabAuthorised" : "tabRevoked")}
        </p>
      </div>

      {works ? (
        <p
          role="status"
          className={cn(
            "mt-3.5 flex min-h-12 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl px-4 py-2",
            online ? "bg-good-soft" : "bg-busy-soft",
          )}
        >
          <span
            className={cn("flex items-center gap-3 text-[1.1rem] font-bold", online && "text-good")}
          >
            {online ? (
              <Wifi aria-hidden="true" className="size-6" />
            ) : (
              <WifiOff aria-hidden="true" className="size-6" />
            )}
            {t(online ? "deviceOnline" : "deviceOffline")}
          </span>
          <span className="ml-auto">
            {device.here
              ? t("thisDevice")
              : online
                ? null
                : lastSeenAt === null
                  ? t("notUsedYet")
                  : tn("lastSeen", moment(lastSeenAt, now))}
          </span>
        </p>
      ) : (
        <p className="mt-3.5 rounded-xl bg-muted px-4 py-3 leading-snug">
          {tn("deviceRevokedHint", name)}
        </p>
      )}

      <h3 className={cn(panelTitle, "mt-4")}>{t("deviceDetails")}</h3>
      <dl className="mt-1.5 grid @min-[24rem]:grid-cols-2 @min-[24rem]:[&>div:nth-child(2n)]:border-l @min-[24rem]:[&>div:nth-child(2n)]:pl-7">
        {facts.map(([label, value]) => (
          <div key={label} className="border-b border-line px-3 py-2 leading-snug">
            <dt className="text-muted-foreground">{t(label)}</dt>
            <dd className="text-[1.1rem] font-bold wrap-anywhere">{value}</dd>
          </div>
        ))}
      </dl>

      <History
        device={device}
        now={now}
        limit={RECENT}
        head={(more) => (
          <div className="mt-2.5 flex min-h-11 items-center justify-between gap-3">
            <h3 className={panelTitle}>{t("recentActivity")}</h3>
            {more && (
              <button
                type="button"
                onClick={() => setOpen("activity")}
                className={cn(textButton, "-mr-2")}
              >
                {t("viewAllActivity")}
                <ChevronRight aria-hidden="true" className="size-5" />
              </button>
            )}
          </div>
        )}
      />

      {open === "activity" && (
        <StaffDialog title={t("allActivity")} onClose={close}>
          <p className="mt-0.5 text-muted-foreground">{name}</p>
          <History device={device} now={now} limit={ALL} />
        </StaffDialog>
      )}
      {open === "rename" && <Rename device={device} onClose={close} />}
      {open === "revoke" && (
        <RevokeDialog device={device} now={now} onStay={close} onRevoke={() => send()} />
      )}
    </DetailsCard>
  );
}

/** What happened there. While it is offline, that is the latest: it can only say so itself later. */
function History({
  device,
  now,
  limit,
  head,
}: {
  device: DeviceEntry;
  now: number;
  limit: number;
  head?: (more: boolean) => ReactNode;
}) {
  const { t } = useI18n();
  const load = useServerFn(getDeviceHistory);
  const query = useBranchData(
    `device ${device.id} ${limit}`,
    true,
    // One more than there is room for shows whether there are more.
    () => load({ data: { deviceId: device.id, limit: Math.min(limit + 1, ALL) } }),
    { everyMs: BEAT_MS },
  );
  const state = useLoad(query);
  const known = query.data ?? [];
  const silent: DeviceEvent[] =
    device.endedAt === null && !device.online && device.lastSeenAt !== null
      ? [
          {
            id: 0,
            at: device.lastSeenAt,
            action: "device_offline",
            name: null,
            before: null,
            after: null,
            password: false,
          },
        ]
      : [];
  const events = [...silent, ...known];
  return (
    <>
      {head?.(events.length > limit)}
      <LoadNote load={state} failed={t("activityFailed")} className="px-4 py-6" />
      <StaleNote load={state} className="mb-2" />
      {query.data &&
        (events.length === 0 ? (
          <p className="py-4 text-muted-foreground">{t("noActivity")}</p>
        ) : (
          <Activity events={events.slice(0, limit)} now={now} />
        ))}
    </>
  );
}

function Rename({ device, onClose }: { device: DeviceEntry; onClose: () => void }) {
  const { t } = useI18n();
  const { refresh, recheck } = useDesk();
  const rename = useServerFn(renameSharedDevice);
  const [name, setName] = useState(device.name);
  const [problem, setProblem] = useState<Key | null>(null);
  const saving = useMutation({
    mutationFn: (next: string) => inTime(rename({ data: { deviceId: device.id, name: next } })),
    onSuccess: async (result) => {
      if (result !== "saved") {
        if (result === "forbidden") recheck();
        return setProblem(RENAME_SAYS[result]);
      }
      toast.success(t("saved"));
      onClose();
      await refresh();
    },
    onError: () => {
      setProblem(navigator.onLine ? "teamFailed" : "staffOffline");
      void refresh();
    },
  });
  const send = useSend(saving.mutateAsync);
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const next = name.trim();
    if (!next) return setProblem("deviceNameMissing");
    setProblem(null);
    send(next);
  };
  return (
    <StaffDialog title={t("renameDevice")} onClose={onClose}>
      <form onSubmit={submit} noValidate className="mt-4">
        <label className="block">
          <span className={fieldLabel}>{t("deviceName")}</span>
          <input
            value={name}
            maxLength={MAX_DEVICE_NAME}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="done"
            aria-invalid={problem !== null}
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
            className={cn(field, "mt-1.5 bg-card px-4")}
          />
        </label>
        {problem && (
          <p role="alert" className="mt-2 font-bold text-destructive">
            {t(problem)}
          </p>
        )}
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className={cn(plainButton, "max-sm:flex-1")}>
            {t("cancel")}
          </button>
          <button
            type="submit"
            disabled={saving.isPending}
            aria-busy={saving.isPending}
            className={cn(mainButton, "max-sm:flex-1")}
          >
            {t("saveName")}
          </button>
        </div>
      </form>
    </StaffDialog>
  );
}
