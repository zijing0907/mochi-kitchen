import { useMemo, useState, type ReactNode } from "react";

import { useI18n } from "@/lib/i18n";
import { isToMake, readyAt, ticketsAt } from "@/lib/kitchen";
import { useLoad } from "@/lib/load";
import { useBranchLabel } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { ExitDialog } from "./ExitDialog";
import { KitchenBar, type View } from "./KitchenBar";
import { ReadyList } from "./ReadyList";
import { SCREEN_TEXT, TEXT_SIZES, useScreen } from "./screen";
import { ScreenSettings } from "./ScreenSettings";
import { TicketWall } from "./TicketWall";
import { TotalsView } from "./TotalsView";
import { useKitchen } from "./use-kitchen";
import { useScreenAwake } from "./use-screen-awake";
import { useTicketSound } from "./use-ticket-sound";
import { clock, useKitchenWords } from "./words";

/** The whole screen, with text that grows with it. On a small one it scrolls, and stays as it is meant. */
export function KitchenFrame({ children }: { children?: ReactNode }) {
  return (
    <main
      className={cn(
        "kitchen fixed inset-0 overflow-auto bg-background font-kitchen text-foreground select-none",
        SCREEN_TEXT,
      )}
    >
      <div className="flex h-full min-h-[36em] min-w-[60em] flex-col">{children}</div>
    </main>
  );
}

/** A few words in the middle of the display. */
export function KitchenNote({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[0.4em] px-[2em] text-center">
      <h2 className="text-[2.4em] leading-tight font-extrabold">{title}</h2>
      {hint && <p className="text-[1.4em] font-medium">{hint}</p>}
      {children}
    </div>
  );
}

/** One branch's kitchen: what there is to make, what is ready, and everything together. */
export function KitchenScreen({ branchId }: { branchId: string }) {
  const { t, tn } = useI18n();
  const branch = useBranchLabel()(branchId);
  const words = useKitchenWords();
  const [screen, setScreen] = useScreen();
  const [view, setView] = useState<View>("make");
  const [exiting, setExiting] = useState(false);
  const { query, orders, limits, now, connected, since, taps } = useKitchen(branchId);
  const { state, retry } = useLoad(query);
  const { station, tipSeen } = screen;
  const awake = useTicketSound(orders, station, now, screen.sound);
  useScreenAwake();

  const tickets = useMemo(
    () => (orders && now !== null ? ticketsAt(orders, station, now) : null),
    [orders, station, now],
  );
  const counts = tickets && {
    make: tickets.filter(isToMake).length,
    ready: readyAt(orders!, station).length,
  };
  const shared = { station, size: TEXT_SIZES[screen.text], connected, taps, words };
  return (
    <>
      <KitchenBar
        branch={branch}
        view={view}
        counts={counts}
        onView={setView}
        station={station}
        onStation={(station) => setScreen({ station })}
        now={now}
      >
        <ScreenSettings
          screen={screen}
          onChange={setScreen}
          limits={limits}
          onExit={() => setExiting(true)}
        />
      </KitchenBar>
      {!connected && since !== null && (
        <p
          role="alert"
          className="shrink-0 bg-alert px-[0.75em] py-[0.5em] text-[1.3em] leading-[1.3] font-medium text-card"
        >
          <strong className="font-bold">{tn("kitchenOffline", clock(since))}</strong>{" "}
          {t("kitchenOfflineHint")}
        </p>
      )}
      {!tickets || !orders || !limits || now === null ? (
        state === "loading" ? (
          <p className="sr-only">{t("loading")}</p>
        ) : (
          <KitchenNote title={t("kitchenNotOpen")} hint={t("staffOffline")}>
            <button
              type="button"
              onClick={retry}
              className="mt-[1em] h-[3.4em] touch-manipulation bg-primary px-[2em] text-primary-foreground"
            >
              <span className="text-[1.4em] font-bold">{t("retryLoad")}</span>
            </button>
          </KitchenNote>
        )
      ) : view === "ready" ? (
        <ReadyList orders={orders} now={now} {...shared} />
      ) : tickets.length === 0 ? (
        <KitchenNote title={t("noKitchenOrders")} hint={t("noKitchenOrdersHint")} />
      ) : view === "totals" ? (
        <TotalsView tickets={tickets} {...shared} />
      ) : (
        <TicketWall key={station} tickets={tickets} limits={limits} now={now} {...shared}>
          {!tipSeen ? (
            <div className="ml-auto flex shrink-0 items-stretch">
              <p className="flex items-center px-[1.2em]">
                <span className="text-[1.2em] font-semibold">{t("crossOffTip")}</span>
              </p>
              <button
                type="button"
                onClick={() => setScreen({ tipSeen: true })}
                className="min-w-[6.9em] touch-manipulation bg-warn px-[1em] text-foreground outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring focus-visible:ring-inset active:brightness-95"
              >
                <span className="text-[1.25em] font-bold">{t("dismissNotice")}</span>
              </button>
            </div>
          ) : (
            !awake && (
              <p className="ml-auto flex shrink-0 items-center px-[1.2em]">
                <span className="text-[1.2em] font-medium opacity-85">{t("kitchenSilent")}</span>
              </p>
            )
          )}
        </TicketWall>
      )}
      {exiting && <ExitDialog onClose={() => setExiting(false)} />}
    </>
  );
}
