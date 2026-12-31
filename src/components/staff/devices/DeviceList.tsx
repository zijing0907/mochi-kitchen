import { Link, useNavigate } from "@tanstack/react-router";
import { ChevronRight, Wifi, WifiOff } from "lucide-react";
import { useState } from "react";

import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/hooks/use-mobile";
import { DEVICE_KINDS, type DeviceKind } from "@/lib/device";
import { useI18n, type Key } from "@/lib/i18n";
import { useDesk } from "@/lib/staff-desk";
import { useBranchLabel, useDate } from "@/lib/staff-label";
import { cn } from "@/lib/utils";

import { FilterChoice, FilterMenu, SearchBox } from "../ListTools";
import { KIND_NAME } from "../lock/says";
import { card, textButton } from "../styles";
import { TabButton } from "../TabButton";
import {
  deviceTab,
  matchesDevice,
  NO_DEVICE_FILTER,
  type DeviceEntry,
  type DeviceFilter,
  type DeviceStatus,
  type DeviceTab,
} from "./device-entries";
import { DevicePicture, OnlineNote } from "./device-looks";

const TABS: Record<DeviceTab, Key> = { authorised: "tabAuthorised", revoked: "tabRevoked" };

/** The branch's shared tablets. What was searched for stays while they are opened. */
export function DeviceList({
  devices,
  tab,
  selected,
  className,
}: {
  devices: readonly DeviceEntry[];
  tab: DeviceTab;
  /** Whose details are open. */
  selected: string | null;
  className?: string | undefined;
}) {
  const { t, tn } = useI18n();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<DeviceFilter>(NO_DEVICE_FILTER);
  const inTab = (list: readonly DeviceEntry[], one: DeviceTab) =>
    list.filter((device) => deviceTab(device) === one);
  const found = devices.filter((device) => matchesDevice(device, filter));
  const shown = inTab(found, tab);
  const works = inTab(devices, "authorised");
  const online = works.filter((device) => device.online).length;
  const none = inTab(devices, tab).length === 0;
  return (
    <section
      aria-label={t("devices")}
      className={cn(card, "@container flex min-w-0 flex-col panels:min-h-0", className)}
    >
      <div className="shrink-0 px-3.5">
        <div
          role="group"
          aria-label={t("devices")}
          className="no-scrollbar flex overflow-x-auto border-b border-line"
        >
          {(["authorised", "revoked"] as const).map((one) => (
            <TabButton
              key={one}
              open={one === tab}
              count={inTab(found, one).length}
              onClick={() =>
                void navigate({
                  to: "/staff/devices",
                  search: one === "revoked" ? { tab: one } : {},
                  replace: true,
                })
              }
              className="h-13.5 grow justify-center px-2 @min-[20rem]:grow-0 @min-[20rem]:px-4"
            >
              {t(TABS[one])}
            </TabButton>
          ))}
        </div>
        <div className="mt-3.5 flex gap-2.5">
          <SearchBox
            label={t("searchDevices")}
            value={filter.text}
            onChange={(text) => setFilter({ ...filter, text })}
          />
          <FilterMenu
            label={t("filterDevices")}
            on={filter.kind !== null || (tab === "authorised" && filter.status !== null)}
          >
            <FilterChoice<DeviceKind>
              title={t("deviceUse")}
              any={t("allKinds")}
              value={filter.kind}
              options={DEVICE_KINDS.map((kind) => ({ value: kind, label: t(KIND_NAME[kind]) }))}
              onChange={(kind) => setFilter({ ...filter, kind })}
            />
            {tab === "authorised" && (
              <>
                <DropdownMenuSeparator className="mx-1 bg-line" />
                <FilterChoice<DeviceStatus>
                  title={t("accountStatus")}
                  any={t("anyStatus")}
                  value={filter.status}
                  options={[
                    { value: "online", label: t("deviceOnline") },
                    { value: "offline", label: t("deviceOffline") },
                  ]}
                  onChange={(status) => setFilter({ ...filter, status })}
                />
              </>
            )}
          </FilterMenu>
        </div>
      </div>
      {shown.length === 0 ? (
        <div className="px-4 pt-8 pb-10 text-center text-muted-foreground">
          <p>{t(!none ? "noDeviceMatch" : tab === "revoked" ? "noRevokedDevices" : "noDevices")}</p>
          {!none && (
            <button
              type="button"
              onClick={() => setFilter(NO_DEVICE_FILTER)}
              className={cn(textButton, "mt-2 text-secondary-foreground")}
            >
              {t("clearFilters")}
            </button>
          )}
        </div>
      ) : (
        <ul
          key={tab}
          className="mt-3 px-3.5 pb-3.5 panels:min-h-0 panels:overflow-y-auto upright:grid upright:grid-cols-2 upright:gap-x-3"
        >
          {shown.map((device) => (
            <Row key={device.id} device={device} selected={device.id === selected} />
          ))}
        </ul>
      )}
      {tab === "authorised" && works.length > 0 && (
        <p className="mx-3.5 mt-auto flex shrink-0 flex-wrap gap-x-5 gap-y-1 border-t border-line px-1 py-3.5 font-semibold">
          <span className="flex items-center gap-2 text-good">
            <Wifi aria-hidden="true" className="size-5" />
            {tn("onlineCount", online)}
          </span>
          <span className="flex items-center gap-2 text-muted-foreground">
            <WifiOff aria-hidden="true" className="size-5" />
            {tn("offlineCount", works.length - online)}
          </span>
        </p>
      )}
    </section>
  );
}

function Row({ device, selected }: { device: DeviceEntry; selected: boolean }) {
  const { t } = useI18n();
  const { branchId } = useDesk();
  const branchLabel = useBranchLabel();
  const date = useDate();
  // On a phone the details are a page of their own, which "back" closes.
  const phone = useIsMobile();
  const { id, name, kind, endedAt, here } = device;
  return (
    // A line between two rows, but none along the one that is picked, and none where two stand side by side.
    <li className="border-t border-line first:border-transparent md:has-data-selected:border-transparent upright:border-transparent md:[&:has([data-selected])+li]:border-transparent">
      <Link
        to="/staff/devices"
        search={{ ...(endedAt !== null && { tab: "revoked" }), id }}
        replace={!phone}
        data-testid="device-entry"
        data-selected={selected || undefined}
        aria-current={selected || undefined}
        className="flex items-center gap-3.5 rounded-2xl px-3 py-[clamp(0.6rem,1.75dvh,1rem)] outline-hidden hover:bg-secondary/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset md:data-selected:bg-secondary"
      >
        <DevicePicture
          kind={kind}
          className={cn("h-13 w-14", endedAt !== null && "opacity-60 grayscale")}
        />
        <span className="min-w-0 flex-1 leading-snug text-muted-foreground">
          <span className="block text-[1.1rem] font-bold wrap-anywhere text-foreground">
            {name}
          </span>
          {/* Under all branches, only its name would say where it is. */}
          {branchId === null && <span className="block">{branchLabel(device.branchId)}</span>}
          <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            {endedAt === null ? (
              <OnlineNote device={device} />
            ) : (
              <span>
                {t("tabRevoked")} · {date(endedAt)}
              </span>
            )}
            {here && (
              <span className="rounded-full bg-busy-soft px-2.5 py-px text-sm font-bold text-foreground">
                {t("thisDevice")}
              </span>
            )}
          </span>
        </span>
        <ChevronRight aria-hidden="true" className="size-5 shrink-0" />
      </Link>
    </li>
  );
}
