import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useState } from "react";

import { KitchenFrame, KitchenNote, KitchenScreen } from "@/components/staff/kitchen/KitchenScreen";
import { NotYourPage } from "@/components/staff/StaffShell";
import { useI18n } from "@/lib/i18n";
import { enterKitchenMode } from "@/lib/kitchen.functions";
import { comeToKitchen, keepKitchen, useIsLeavingKitchen } from "@/lib/kitchen-mode";
import { inTime } from "@/lib/load";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel } from "@/lib/staff-label";

export const Route = createFileRoute("/_authenticated/staff/kitchen")({
  head: staffHead("Kitchen display", "What the kitchen has to make at Mochi's Little Kitchen."),
  beforeLoad: comeToKitchen,
  component: KitchenPage,
});

/** The kitchen's display. It has the whole screen, and keeps it until somebody enters their PIN. */
function KitchenPage() {
  const { t } = useI18n();
  const { can, branchId, device, recheck } = useDesk();
  const allowed = can("kitchen");
  const enter = useServerFn(enterKitchenMode);
  // The server keeps a shared tablet to the kitchen; nobody's own browser needs that.
  const begun = device ? device.desk?.kitchen === true : true;
  const [tries, setTries] = useState(0);
  const [failed, setFailed] = useState(false);
  const isMine = !useIsLeavingKitchen() && allowed && branchId !== null;
  useEffect(() => {
    // Whoever may not be here any more is not kept here either.
    if (!allowed) keepKitchen(false);
  }, [allowed]);
  useEffect(() => {
    if (!isMine) return;
    if (begun) return keepKitchen(true);
    setFailed(false);
    let gone = false;
    void inTime(enter())
      .catch((reason: unknown) => {
        console.error("The kitchen display could not begin", reason);
        return false;
      })
      .then((worked) => {
        if (worked) recheck();
        else if (!gone) setFailed(true);
      });
    return () => {
      gone = true;
    };
  }, [isMine, begun, enter, recheck, tries]);

  if (!allowed) return <NotYourPage />;
  return (
    <KitchenFrame>
      {branchId === null ? (
        <ChooseKitchen />
      ) : begun && isMine ? (
        <KitchenScreen key={branchId} branchId={branchId} />
      ) : (
        failed && (
          <KitchenNote title={t("kitchenNotOpen")} hint={t("staffOffline")}>
            <button
              type="button"
              onClick={() => setTries(tries + 1)}
              className="mt-[1em] h-[3.4em] touch-manipulation bg-primary px-[2em] text-primary-foreground"
            >
              <span className="text-[1.4em] font-bold">{t("retryLoad")}</span>
            </button>
          </KitchenNote>
        )
      )}
    </KitchenFrame>
  );
}

/** An admin may be looking at the whole café, but a display is in one kitchen. */
function ChooseKitchen() {
  const { t } = useI18n();
  const { places, chooseBranch } = useDesk();
  const branchLabel = useBranchLabel();
  return (
    <KitchenNote title={t("whichKitchen")} hint={t("whichKitchenHint")}>
      <ul className="mt-[1.4em] grid w-[34em] grid-cols-2 gap-[0.6em]">
        {places.map(
          (place) =>
            place && (
              <li key={place}>
                <button
                  type="button"
                  onClick={() => chooseBranch(place)}
                  className="h-[3.8em] w-full touch-manipulation bg-card outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring active:bg-muted"
                >
                  <span className="text-[1.5em] font-bold">{branchLabel(place)}</span>
                </button>
              </li>
            ),
        )}
      </ul>
      <Link
        to="/staff"
        className="mt-[1em] p-[0.6em] underline underline-offset-4 outline-hidden focus-visible:ring-[0.2em] focus-visible:ring-ring"
      >
        <span className="text-[1.3em] font-semibold">{t("back")}</span>
      </Link>
    </KitchenNote>
  );
}
