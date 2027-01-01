import { CameraOff, Sun, SwitchCamera, TriangleAlert, WifiOff, X } from "lucide-react";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { useQrCamera } from "@/hooks/use-qr-camera";
import { PICKUP_DIGITS } from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

import { otherButton } from "../counter/dialog";
import { Keypad } from "../counter/Keypad";
import { sidePanel } from "../DetailsCard";
import { Banner } from "./parts";
import { useWords } from "./use-words";

/** Where the orders' details are otherwise: a way to find the one that somebody came for. */
function FindPanel({
  title,
  note,
  onClose,
  className,
  children,
}: {
  title: string;
  note: string | null;
  onClose: () => void;
  className?: string | undefined;
  children: ReactNode;
}) {
  const { t } = useI18n();
  return (
    <section
      aria-label={title}
      data-testid="find-panel"
      className={cn(
        sidePanel,
        "gap-3.5 px-4 pt-4 pb-4 md:min-h-[32rem] md:px-6 md:pt-5.5 md:pb-6 short:gap-3 short:md:pt-4 short:md:pb-4",
        className,
      )}
    >
      <div className="flex shrink-0 items-start justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[1.8rem] leading-tight font-extrabold tracking-tight">{title}</h2>
          {note && <p className="text-[1.1rem] leading-snug text-muted-foreground">{note}</p>}
        </div>
        <button
          type="button"
          aria-label={t("close")}
          onClick={onClose}
          className="-mt-1 -mr-2.5 flex size-11 shrink-0 items-center justify-center rounded-xl outline-hidden hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X aria-hidden="true" strokeWidth={2.25} className="size-7" />
        </button>
      </div>
      {children}
    </section>
  );
}

function OfflineBanner({ since }: { since: number }) {
  const words = useWords();
  return (
    <Banner tone="urgent" icon={WifiOff} alert>
      {words.say("handoverOffline", { n: words.clock(since) })}
    </Banner>
  );
}

// ----- By number -----

/** What became of a number: "none" has it today. null: the order is open, or a window tells about it. */
export type Found = "none" | "unknown" | null;

/** The three digits after the P. It looks for the order as soon as there are three, so there is no button for that. */
export function NumberPanel({
  busy,
  lostSince,
  onFind,
  onClose,
  className,
}: {
  busy: boolean;
  lostSince: number | null;
  onFind: (digits: string) => Promise<Found>;
  onClose: () => void;
  className?: string | undefined;
}) {
  const { t, tn } = useI18n();
  const [digits, setDigits] = useState("");
  const [trouble, setTrouble] = useState<Exclude<Found, null> | null>(null);
  // Quick fingers type the next digit before the page has drawn the last one.
  const typed = useRef("");
  const waiting = useRef(false);
  const blocked = lostSince !== null;
  const isBlocked = useRef(blocked);
  isBlocked.current = blocked;
  const find = useRef(onFind);
  useEffect(() => {
    find.current = onFind;
  });

  const change = useCallback((next: string) => {
    typed.current = next;
    setDigits(next);
    setTrouble(null);
  }, []);
  const look = useCallback(async () => {
    waiting.current = true;
    const found = await find.current(typed.current);
    waiting.current = false;
    setTrouble(found);
    if (found === null) {
      typed.current = "";
      setDigits("");
    }
  }, []);
  const add = useCallback(
    (digit: string) => {
      if (waiting.current || isBlocked.current) return;
      // After one that there is not, another digit begins the next number.
      const before = typed.current.length >= PICKUP_DIGITS ? "" : typed.current;
      change(before + digit);
      if (typed.current.length === PICKUP_DIGITS) void look();
    },
    [change, look],
  );
  const remove = useCallback(
    (all: boolean) => {
      if (!waiting.current && !isBlocked.current) change(all ? "" : typed.current.slice(0, -1));
    },
    [change],
  );
  useEffect(() => {
    const press = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      // Somebody types into the search, or answers a window.
      if (
        event.target instanceof Element &&
        event.target.closest("input, textarea, [role$=dialog]")
      )
        return;
      if (/^\d$/.test(event.key)) add(event.key);
      else if (event.key === "Backspace") remove(false);
      else if (event.key === "Delete") remove(true);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [add, remove]);

  const message =
    trouble === "none"
      ? tn("noPickupToday", `P${digits}`)
      : trouble === "unknown"
        ? t("counterNoAnswer")
        : null;
  return (
    <FindPanel
      title={t("enterPickupNo")}
      note={t("enterPickupNoHint")}
      onClose={onClose}
      className={className}
    >
      {lostSince !== null && <OfflineBanner since={lostSince} />}
      <div className="shrink-0">
        <div
          role="status"
          aria-label={`P${digits}`}
          data-testid="pickup-number"
          data-trouble={message !== null || undefined}
          className={cn(
            "flex h-22.5 items-stretch overflow-hidden rounded-[0.9rem] border-2 border-primary bg-card font-extrabold data-trouble:border-alert short:h-17",
            busy && "motion-safe:animate-pulse",
          )}
        >
          <span
            aria-hidden="true"
            className="flex w-21 shrink-0 items-center justify-center bg-[oklch(0.945_0.011_50)] text-[2.3rem]"
          >
            P
          </span>
          <span
            aria-hidden="true"
            className="flex items-center pl-5 text-[3.1rem] leading-none tracking-wide tabular-nums"
          >
            {digits}
            {digits.length < PICKUP_DIGITS && (
              <>
                <span className="mx-1 h-13 w-[3px] rounded-full bg-primary motion-safe:animate-[pulse_1.2s_ease-in-out_infinite]" />
                <span className="text-[oklch(0.78_0.015_50)]">
                  {"_".repeat(PICKUP_DIGITS - digits.length)}
                </span>
              </>
            )}
          </span>
        </div>
        {message && (
          <p role="alert" className="pt-2 text-[1.08rem] leading-snug font-bold text-alert">
            {message}
          </p>
        )}
      </div>
      <Keypad
        label={t("enterPickupNo")}
        disabled={blocked}
        onDigits={add}
        onDelete={() => remove(false)}
        left={{ label: t("clearPin"), run: () => remove(true), plain: true }}
        className="min-h-60 flex-1 text-[2rem] max-md:max-h-[26rem] [&>button]:border-[oklch(0.78_0.018_48)] [&>button]:text-[2rem] [&>button:nth-child(10)]:text-[1.45rem]"
      />
    </FindPanel>
  );
}

// ----- By QR code -----

/** How long nothing is found until somebody is told what helps. */
const SLOW_MS = 8_000;
const CAMERA_KEY = "mochi-scan-camera";

const followVisible = (changed: () => void) => {
  document.addEventListener("visibilitychange", changed);
  return () => document.removeEventListener("visibilitychange", changed);
};
/** Whether anybody can see the page. The camera is not left on while nobody does. */
const useVisible = () =>
  useSyncExternalStore(
    followVisible,
    () => document.visibilityState !== "hidden",
    () => true,
  );

/** Reads the QR code on a customer's phone. What it says is asked of the server by whoever uses this. */
export function ScanPanel({
  busy,
  held,
  trouble,
  lostSince,
  onCode,
  onNumber,
  onClose,
  className,
}: {
  busy: boolean;
  /** A window in front of it tells about the last code. */
  held: boolean;
  /** What was wrong with the code that it saw last. */
  trouble: string | null;
  lostSince: number | null;
  onCode: (text: string) => void;
  onNumber: () => void;
  onClose: () => void;
  className?: string | undefined;
}) {
  const { t } = useI18n();
  /** The one that was used here last; undefined until that is known. */
  const [cameraId, setCameraId] = useState<string | null>();
  useEffect(() => setCameraId(window.localStorage.getItem(CAMERA_KEY)), []);
  const on = useVisible() && cameraId !== undefined;
  const { video, state, camera } = useQrCamera(onCode, { on, cameraId: cameraId ?? null });
  const scanning = state === "scanning" && !busy && !held && lostSince === null;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!scanning) return setSlow(false);
    const timer = window.setTimeout(() => setSlow(true), SLOW_MS);
    return () => window.clearTimeout(timer);
  }, [scanning, cameraId]);
  const change = () => {
    const at = camera.id === null ? -1 : camera.all.indexOf(camera.id);
    const next = camera.all[(at + 1) % camera.all.length];
    if (!next) return;
    window.localStorage.setItem(CAMERA_KEY, next);
    setCameraId(next);
  };

  const off = state === "blocked" || state === "missing";
  return (
    <FindPanel
      title={t("scanPickup")}
      note={off ? null : t("scanPickupHint")}
      onClose={onClose}
      className={className}
    >
      {lostSince !== null && <OfflineBanner since={lostSince} />}
      {off ? (
        <div
          role="alert"
          data-testid="camera-off"
          className="flex min-h-72 flex-1 flex-col items-center justify-center rounded-[0.8rem] bg-[oklch(0.937_0.008_61)] px-6 text-center"
        >
          <CameraOff aria-hidden="true" strokeWidth={1.75} className="size-13" />
          <h3 className="mt-3 text-[1.5rem] leading-tight font-extrabold tracking-tight">
            {t(state === "blocked" ? "cameraOff" : "noCamera")}
          </h3>
          <p className="mt-2 max-w-[26rem] text-[1.1rem] leading-snug text-muted-foreground">
            {t(state === "blocked" ? "cameraOffHint" : "noCameraHint")}
          </p>
        </div>
      ) : (
        <div className="relative min-h-72 flex-1 overflow-hidden rounded-[0.8rem] bg-foreground">
          <video
            ref={video}
            muted
            playsInline
            data-testid="pickup-video"
            className={cn(
              "absolute inset-0 size-full object-cover",
              camera.mirrored && "-scale-x-100",
              held ? "opacity-70 blur-md" : (slow || lostSince !== null) && "opacity-55",
            )}
          />
          {lostSince === null && !held && (
            <p
              role="status"
              data-testid="scan-state"
              className="absolute top-3 left-3 flex h-12 items-center rounded-[0.7rem] bg-foreground px-4 text-[1.1rem] font-bold text-card"
            >
              {t(
                state === "starting"
                  ? "scanStarting"
                  : busy
                    ? "lookingForOrder"
                    : slow
                      ? "stillScanning"
                      : "scanningNow",
              )}
            </p>
          )}
          {camera.all.length > 1 && (
            <button
              type="button"
              onClick={change}
              className="absolute right-3 bottom-3 flex h-12 items-center gap-2.5 rounded-[0.7rem] bg-card px-4 text-[1.1rem] font-bold outline-hidden focus-visible:ring-3 focus-visible:ring-ring"
            >
              <SwitchCamera aria-hidden="true" className="size-6" />
              {t("switchCamera")}
            </button>
          )}
        </div>
      )}
      {!off &&
        lostSince === null &&
        (trouble !== null ? (
          <Banner tone="warn" icon={TriangleAlert} alert>
            {trouble}
          </Banner>
        ) : (
          slow && (
            <Banner tone="warn" icon={Sun} alert>
              {t("scanTrouble")}
            </Banner>
          )
        ))}
      <button
        type="button"
        onClick={onNumber}
        className={cn(otherButton, "h-15 w-full shrink-0 text-[1.15rem]")}
      >
        {t("enterPickupNo")}
      </button>
    </FindPanel>
  );
}
