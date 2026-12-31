import { Store, Wifi, WifiOff } from "lucide-react";
import { useRef, type ReactNode } from "react";

import bear from "@/assets/lock-bear.webp";
import key from "@/assets/lock-key.webp";
import done from "@/assets/lock-done.webp";
import padlock from "@/assets/lock-padlock.webp";
import search from "@/assets/lock-search.webp";
import tablet from "@/assets/lock-tablet.webp";
import { LangCapsule } from "@/components/LangSwitch";
import { useNow } from "@/hooks/use-now";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { useI18n } from "@/lib/i18n";
import { MYT } from "@/lib/pickup";
import { cn } from "@/lib/utils";

const PICTURES = { padlock, tablet, key, search, done };
export type Picture = keyof typeof PICTURES;

/** Between two things in the bar. */
export const BarLine = () => <span className="h-8 w-px shrink-0 bg-line max-sm:hidden" />;

/**
 * The frame of every page of a shared tablet that is not open: the café's name on top, and one card with
 * the bear next to what there is to do. `over` stands in the picture. Without room, it is left out.
 */
export function LockFrame({
  picture,
  over,
  bar,
  way,
  children,
}: {
  picture: Picture;
  over?: ReactNode;
  /** What the bar says about the tablet, and the way out at its end. */
  bar?: ReactNode;
  way?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const page = useRef<HTMLDivElement>(null);
  useVisibleArea(page, page);
  return (
    <div ref={page} data-testid="lock-frame" className="staff fixed inset-0 bg-background">
      <div className="absolute inset-x-0 top-[var(--visible-top,0px)] flex h-[var(--visible-height,100dvh)] flex-col text-foreground [container:page/size]">
        <header className="flex h-15 shrink-0 items-center gap-2.5 border-b border-line bg-card px-3 sm:gap-5 sm:px-8 lg:h-18">
          <p className="flex shrink-0 items-center gap-4 text-[1.45rem] font-extrabold tracking-tight lg:text-[1.8rem]">
            <img src={bear} alt="" className="h-10 w-auto shrink-0 lg:h-13.5" />
            <span className="max-sm:sr-only">{t("cafeShort")}</span>
          </p>
          <BarLine />
          <p className="truncate text-[1.1rem] max-sm:hidden">{t("staffPortal")}</p>
          <div className="ml-auto flex min-w-0 shrink items-center gap-2.5 sm:gap-5">
            {bar}
            <LangCapsule
              className="h-11 shrink-0 rounded-xl border-line bg-card p-1"
              side="flex h-full w-9.5 items-center justify-center rounded-lg sm:w-11"
              line="hidden"
            />
            {way && (
              <>
                <BarLine />
                {way}
              </>
            )}
          </div>
        </header>
        <main className="no-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-[clamp(0.9rem,4.5cqh,2.4rem)]">
          <div className="m-auto flex min-h-full w-full max-w-[72rem] shrink-0 flex-col overflow-hidden rounded-3xl border border-line bg-card above:max-h-[62rem] beside:h-full beside:max-h-[46rem] beside:min-h-[33rem] beside:flex-row">
            <aside
              data-testid="lock-picture"
              className="relative hidden shrink-0 overflow-hidden bg-[oklch(0.918_0.05_62)] above:block above:h-[clamp(9rem,calc(100cqh-50.5rem),30cqh)] beside:block beside:h-auto beside:w-[41.8%]"
            >
              <img
                src={PICTURES[picture]}
                alt=""
                className="absolute right-0 h-full w-[60%] mask-l-from-75% object-cover object-[50%_62%] beside:w-full beside:mask-none beside:object-bottom"
              />
              {over && (
                <div className="relative flex h-full w-[52%] flex-col items-center justify-center px-4 text-center beside:h-auto beside:w-full beside:pt-[clamp(0.9rem,3cqh,1.6rem)]">
                  {over}
                </div>
              )}
            </aside>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}

/** The side of the card where something is done. Its parts are in the middle, its links at the bottom. */
export function LockPanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section
      className={cn(
        "no-scrollbar flex min-w-0 flex-1 flex-col items-center px-4 beside:overflow-y-auto pt-[clamp(0.9rem,3.2cqh,1.9rem)] pb-[clamp(0.8rem,2.6cqh,1.4rem)] text-center sm:px-[clamp(1.5rem,5cqw,3.75rem)]",
        className,
      )}
    >
      {children}
    </section>
  );
}

/** What this tablet is called, and whether it can ask the café's server right now. */
export function DeviceBar({
  name,
  online,
}: {
  name?: string | undefined;
  /** Left out where it goes without saying. */
  online?: boolean;
}) {
  const { t } = useI18n();
  const Icon = online ? Wifi : WifiOff;
  return (
    <>
      {name && (
        <>
          <p className="flex min-w-0 items-center gap-2 font-semibold" data-testid="device-name">
            <Store aria-hidden="true" className="size-5.5 shrink-0 max-sm:hidden" />
            <span className="truncate">{name}</span>
          </p>
          <BarLine />
        </>
      )}
      {online !== undefined && (
        <>
          <p
            role="status"
            className={cn(
              "flex shrink-0 items-center gap-2 font-semibold",
              online ? "text-good" : "text-destructive",
            )}
          >
            <Icon aria-hidden="true" className="size-5.5" />
            <span className="max-sm:sr-only">{t(online ? "deviceOnline" : "deviceOffline")}</span>
          </p>
          <BarLine />
        </>
      )}
    </>
  );
}

/** The time and date in Malaysia, large enough for the whole counter. */
export function LockClock({ className }: { className?: string }) {
  const { lang, t } = useI18n();
  const now = useNow(1_000);
  if (now === null) return null;
  const locale = lang === "zh" ? "zh-CN" : "en-MY";
  const parts = new Intl.DateTimeFormat(lang === "zh" ? "zh-CN" : "en-US", {
    timeZone: MYT,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(now);
  const half = parts.find(({ type }) => type === "dayPeriod")?.value;
  const digits = parts
    .filter(({ type }) => type !== "dayPeriod")
    .map(({ value }) => value)
    .join("")
    .trim();
  return (
    <time
      dateTime={new Date(now).toISOString()}
      title={t("malaysiaTime")}
      data-testid="lock-clock"
      className={className}
    >
      <span
        className={cn(
          "flex items-baseline justify-center gap-[0.18em] text-[length:clamp(2.4rem,min(5.2cqw,8cqh),3.9rem)] leading-[1.05] font-extrabold tracking-tight tabular-nums",
          lang === "zh" && "flex-row-reverse",
        )}
      >
        {digits}
        <span className="text-[0.45em] tracking-normal">{half}</span>
      </span>
      <span className="mt-1 block text-[length:clamp(1rem,1.7cqw,1.25rem)] font-semibold text-[oklch(0.4_0.045_38)]">
        {new Date(now).toLocaleDateString(locale, {
          timeZone: MYT,
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
      </span>
    </time>
  );
}
