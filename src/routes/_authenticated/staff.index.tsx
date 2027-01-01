import { createFileRoute } from "@tanstack/react-router";
import { useMemo } from "react";

import { StaleNote } from "@/components/LoadNote";
import { Attention } from "@/components/staff/Attention";
import { HandoverLink } from "@/components/staff/HandoverLink";
import { LimitsButton } from "@/components/staff/LimitsButton";
import { LiveOrders } from "@/components/staff/LiveOrders";
import { NewOrderLink } from "@/components/staff/NewOrderLink";
import { SoundButton } from "@/components/staff/OrderSound";
import { NotYourPage, PageTitle } from "@/components/staff/StaffShell";
import { SummaryCards } from "@/components/staff/SummaryCards";
import { TablePanel } from "@/components/staff/TablePanel";
import { useIsMobile } from "@/hooks/use-mobile";
import { useI18n } from "@/lib/i18n";
import { together, useLoad } from "@/lib/load";
import { MYT } from "@/lib/pickup";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { countTables, readShown, summarise, type Shown } from "@/lib/staff-watch";
import { useHandover } from "@/lib/use-handover";
import { useTables, useWatch } from "@/lib/use-watch";

/** What the page shows stands in the address, so it is still there after an order was opened and closed. */
type Search = Shown & { tables?: "used" | undefined };

export const Route = createFileRoute("/_authenticated/staff/")({
  validateSearch: (search: Record<string, unknown>): Search => ({
    ...readShown(search),
    tables: search["tables"] === "used" ? "used" : undefined,
  }),
  head: staffHead("Staff overview", "How a branch of Mochi's Little Kitchen is doing right now."),
  component: OverviewPage,
});

function OverviewPage() {
  const { t, lang } = useI18n();
  const { can } = useDesk();
  const onPhone = useIsMobile();
  const { show, state, tables: tablesShown } = Route.useSearch();
  const navigate = Route.useNavigate();
  const { query, watched, now } = useWatch();
  const load = useLoad(query);
  const { placed } = useHandover();
  const { query: tablesQuery, tables } = useTables(watched);
  const tablesLoad = useLoad(tablesQuery);
  const withTables = can("tables") && tablesQuery.data !== null;
  const shown = useMemo<Shown>(() => ({ show, state }), [show, state]);
  const summary = useMemo(() => (watched ? summarise(watched) : null), [watched]);
  if (!can("orders", "kitchen") || query.data === null) return <NotYourPage />;

  const usedOnly = tablesShown === "used";
  const change = (next: Shown, onlyUsed = usedOnly) =>
    void navigate({ search: { ...next, tables: onlyUsed ? "used" : undefined }, replace: true });
  return (
    <div className="@container/page flex min-h-full flex-col px-3 pb-3 md:px-4.5 md:pb-3.5">
      <PageTitle
        title={t("overview")}
        {...(now !== null && {
          note: new Date(now).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-MY", {
            timeZone: MYT,
            weekday: "long",
            day: "numeric",
            month: "long",
          }),
        })}
      >
        <div className="flex shrink-0 gap-2.5">
          <LimitsButton small={onPhone} />
          <SoundButton small />
          <HandoverLink />
          <NewOrderLink />
        </div>
      </PageTitle>
      <StaleNote
        load={withTables ? together(load, tablesLoad) : load}
        className="mb-3 shrink-0 text-sm"
      />
      <SummaryCards
        summary={summary}
        tables={withTables ? tables && countTables(tables) : undefined}
        state={state}
        onState={(next) => change({ show, state: next })}
        usedOnly={usedOnly}
        onUsedOnly={(on) => {
          change(shown, on);
          // On a phone the tables are further down.
          if (on) document.getElementById("tables")?.scrollIntoView({ block: "nearest" });
        }}
      />
      <div className="mt-2.5 grid flex-1 gap-2.5 @min-[44rem]/page:mt-3.5 @min-[44rem]/page:gap-3.5 @min-[52rem]/page:grid-cols-[minmax(0,1.812fr)_minmax(0,1fr)]">
        <LiveOrders watched={watched} now={now} load={load} shown={shown} onShow={change} />
        <div className="grid content-start gap-2.5 @min-[38rem]/page:grid-cols-2 @min-[44rem]/page:gap-3.5 @min-[52rem]/page:flex @min-[52rem]/page:flex-col">
          {watched && now !== null && <Attention watched={watched} placed={placed} now={now} />}
          {withTables && (
            <TablePanel
              tables={tables}
              now={now}
              load={tablesLoad}
              usedOnly={usedOnly}
              className="@min-[52rem]/page:flex-1"
            />
          )}
        </div>
      </div>
    </div>
  );
}
