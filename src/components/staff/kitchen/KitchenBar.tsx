import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

import { MochiBear } from "@/components/CafeBrand";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useI18n, type Key } from "@/lib/i18n";
import { STATIONS, type AtStation } from "@/lib/kitchen";
import { STATION_NAMES } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { SCREEN_TEXT } from "./screen";
import { clock } from "./words";

export const VIEWS = ["make", "ready", "totals"] as const;
export type View = (typeof VIEWS)[number];
const VIEW_NAMES: Record<View, Key> = {
  make: "toMakeTab",
  ready: "readyState",
  totals: "totalsTab",
};

const onBar =
  "touch-manipulation outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-sidebar-ring focus-visible:ring-inset";
/** What stands on the light part of the bar is what the display shows. */
const shown = "bg-background text-foreground";

/** The bar on top: whose kitchen it is, what is shown, for which station, and the time. */
export function KitchenBar({
  branch,
  view,
  counts,
  onView,
  station,
  onStation,
  now,
  children,
}: {
  branch: string;
  view: View;
  /** How many orders there are to make and to pick up; null until that is known. */
  counts: { make: number; ready: number } | null;
  onView: (view: View) => void;
  station: AtStation;
  onStation: (station: AtStation) => void;
  now: number | null;
  /** The settings, at the end of the bar. */
  children?: ReactNode;
}) {
  const { t, tn } = useI18n();
  const nameOf = (which: AtStation) => t(which ? STATION_NAMES[which] : "allStations");
  return (
    <header className="flex h-[3.47em] shrink-0 items-stretch bg-sidebar text-sidebar-foreground">
      <h1 className="flex min-w-0 items-center gap-[0.55em] pr-[1.45em] pl-[0.6em]">
        <MochiBear className="h-[3.1em]" />
        <span className="truncate text-[1.3em] font-bold">{tn("kitchenAt", branch)}</span>
      </h1>
      <nav aria-label={t("kindKitchen")} className="flex shrink-0">
        {VIEWS.map((which) => (
          <button
            key={which}
            type="button"
            aria-current={which === view ? "page" : undefined}
            onClick={() => onView(which)}
            className={cn(onBar, "px-[1.05em]", which === view ? shown : "opacity-85")}
          >
            <span className="flex gap-[0.45em] text-[1.3em] font-bold whitespace-nowrap">
              {t(VIEW_NAMES[which])}
              {which !== "totals" && counts && (
                <span className="tabular-nums">{counts[which]}</span>
              )}
            </span>
          </button>
        ))}
      </nav>
      <div className="ml-auto flex shrink-0 items-stretch">
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`${t("stationLabel")}: ${nameOf(station)}`}
            className={cn(
              onBar,
              "flex items-center gap-[0.7em] px-[1em]",
              station ? shown : "opacity-85 data-[state=open]:opacity-100",
            )}
          >
            <span className="text-[1.3em] font-semibold whitespace-nowrap">{nameOf(station)}</span>
            <ChevronDown aria-hidden="true" className="size-[1.1em]" strokeWidth={2.4} />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            sideOffset={0}
            className={cn(
              "kitchen min-w-[12em] rounded-none border-0 bg-card p-0 font-kitchen text-foreground shadow-lg",
              SCREEN_TEXT,
            )}
          >
            <DropdownMenuRadioGroup
              value={station ?? ""}
              onValueChange={(next) => onStation(STATIONS.find((known) => known === next) ?? null)}
            >
              {([null, ...STATIONS] as const).map((which) => (
                <DropdownMenuRadioItem
                  key={which}
                  value={which ?? ""}
                  className="h-[3.5em] rounded-none border-b border-line pl-[2.4em] text-[length:inherit] last:border-0 data-[state=checked]:font-bold"
                >
                  <span className="text-[1.3em] font-semibold in-data-[state=checked]:font-bold">
                    {nameOf(which)}
                  </span>
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <p className="flex min-w-[4.6em] items-center justify-center px-[0.8em]">
          <time className="text-[1.42em] font-bold tabular-nums">{now !== null && clock(now)}</time>
        </p>
        {children}
      </div>
    </header>
  );
}
