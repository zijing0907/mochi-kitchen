import { createFileRoute } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { BookOpen } from "lucide-react";
import { useMemo, useState } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { deviceTab, toDevices } from "@/components/staff/devices/device-entries";
import { DeviceDetails } from "@/components/staff/devices/DeviceDetails";
import { DeviceList } from "@/components/staff/devices/DeviceList";
import { SetupGuide } from "@/components/staff/devices/SetupGuide";
import { NotYourPage, PageTitle } from "@/components/staff/StaffShell";
import { card, outlineButton } from "@/components/staff/styles";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNow } from "@/hooks/use-now";
import { BEAT_MS } from "@/lib/device";
import { getDevices } from "@/lib/device.functions";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { cn } from "@/lib/utils";

/**
 * `id` is the one whose details are open, so a phone's back button closes them. `tab` is the list, which
 * stays open when they leave it.
 */
type Search = { tab?: "revoked" | undefined; id?: string | undefined };

export const Route = createFileRoute("/_authenticated/staff/devices")({
  validateSearch: ({ tab, id }: Record<string, unknown>): Search => ({
    tab: tab === "revoked" ? tab : undefined,
    id: typeof id === "string" ? id : undefined,
  }),
  head: staffHead("Device management", "The shared devices of Mochi's Little Kitchen."),
  component: DevicesPage,
});

function DevicesPage() {
  const { t } = useI18n();
  const { can, device } = useDesk();
  const search = Route.useSearch();
  const phone = useIsMobile();
  const loadDevices = useServerFn(getDevices);
  const query = useBranchData(
    "devices",
    can("team"),
    (branch) => loadDevices({ data: { branchId: branch } }),
    // Nobody says when a tablet falls silent.
    { everyMs: BEAT_MS },
  );
  const load = useLoad(query);
  const list = query.data;
  // The server's clock decides who is online, and goes on from its last answer.
  const here = useNow(5_000);
  const now = list && here !== null ? list.at + Math.max(0, here - query.dataUpdatedAt) : null;
  const devices = useMemo(() => (list && now !== null ? toDevices(list, now) : []), [list, now]);
  const [guide, setGuide] = useState(false);
  if (!can("team") || list === null) return <NotYourPage />;

  const chosen = devices.find((one) => one.id === search.id);
  const tab = chosen ? deviceTab(chosen) : (search.tab ?? "authorised");
  // Where there is room for both, one is always open.
  const open = chosen ?? (phone ? undefined : devices.find((one) => deviceTab(one) === tab));
  // A phone shows one or the other.
  const beside = cn(chosen && "max-md:invisible");
  const details = cn(!chosen && "max-md:hidden");

  return (
    <div className="flex flex-col px-3 pb-4 md:px-4 lg:pb-3.5 panels:h-full">
      <div className={beside}>
        <PageTitle title={t("deviceManagement")}>
          <button
            type="button"
            onClick={() => setGuide(true)}
            className={cn(outlineButton, "gap-2.5 max-md:px-4")}
          >
            <BookOpen aria-hidden="true" className="size-5" />
            {t("setupGuide")}
          </button>
        </PageTitle>
      </div>
      <LoadNote load={load} failed={t("devicesFailed")} />
      <StaleNote load={load} className="mb-3 shrink-0" />
      {list && now !== null && (
        <div className="grid gap-3.5 md:grid-cols-[minmax(17rem,33fr)_minmax(0,67fr)] panels:min-h-0 panels:flex-1 panels:grid-rows-[minmax(0,1fr)] upright:grid-cols-[minmax(0,1fr)] upright:grid-rows-[fit-content(38%)_minmax(0,1fr)]">
          <DeviceList devices={devices} tab={tab} selected={open?.id ?? null} className={beside} />
          {open ? (
            <DeviceDetails key={open.id} device={open} now={now} className={details} />
          ) : (
            <p
              className={cn(
                card,
                "flex items-center justify-center p-8 text-center text-muted-foreground max-md:hidden",
              )}
            >
              {t(tab === "revoked" ? "noRevokedDevices" : "noDevices")}
            </p>
          )}
        </div>
      )}
      {guide && <SetupGuide canApprove={device === null} onClose={() => setGuide(false)} />}
    </div>
  );
}
