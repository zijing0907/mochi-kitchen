import { createFileRoute, useNavigate, useRouter } from "@tanstack/react-router";
import { ScanLine } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { ChooseBranch } from "@/components/staff/ChooseBranch";
import { CounterPage } from "@/components/staff/counter/CounterPage";
import { AlreadyDialog, HandoverDialogs, NotHereDialog } from "@/components/staff/handover/dialogs";
import { NumberPanel, ScanPanel } from "@/components/staff/handover/FindPanels";
import { HandoverDetails } from "@/components/staff/handover/HandoverDetails";
import { HandoverList } from "@/components/staff/handover/HandoverList";
import { useHandoverActions } from "@/components/staff/handover/use-actions";
import { useFinder } from "@/components/staff/handover/use-finder";
import { numberOf } from "@/components/staff/handover/use-words";
import { SearchBox } from "@/components/staff/ListTools";
import { NotYourPage } from "@/components/staff/StaffShell";
import { card, plainButton } from "@/components/staff/styles";
import { useTyped } from "@/components/staff/use-typed";
import { useIsMobile } from "@/hooks/use-mobile";
import {
  listHandover,
  readHandoverSearch,
  type HandoverOrder,
  type HandoverSearch,
} from "@/lib/handover";
import { useI18n } from "@/lib/i18n";
import { useLoad } from "@/lib/load";
import { useDesk } from "@/lib/staff-desk";
import { staffHead } from "@/lib/staff-head";
import { useBranchLabel } from "@/lib/staff-label";
import { toNumber } from "@/lib/staff-list";
import { useHandover, useHandoverOrder, useLostSince } from "@/lib/use-handover";
import { cn } from "@/lib/utils";

/** `at` is the order that is open next to the list. */
export const Route = createFileRoute("/_authenticated/staff/orders_/handover")({
  validateSearch: readHandoverSearch,
  head: staffHead(
    "Pickup & delivery",
    "Handing pickups to their customers and deliveries to their riders, for the staff of Mochi's Little Kitchen.",
  ),
  component: HandoverPage,
});

function HandoverPage() {
  const { can, branchId } = useDesk();
  if (!can("orders")) return <NotYourPage />;
  // Whoever comes for an order comes to one branch.
  if (branchId === null) return <WhichBranch />;
  return <HandoverDesk key={branchId} branchId={branchId} />;
}

/** An admin who looks at the whole café says where they are, and hears where the order is that they came for. */
function WhichBranch() {
  const { t, fill } = useI18n();
  const branchLabel = useBranchLabel();
  const { at } = Route.useSearch();
  const order = useHandoverOrder(at ?? null).board?.orders.find(({ id }) => id === at);
  return (
    <ChooseBranch
      title={t("handoverBranch")}
      hint={
        order
          ? fill("handoverIsAt", { order: numberOf(order), branch: branchLabel(order.branchId) })
          : t("handoverBranchHint")
      }
    />
  );
}

/** Everything that is handed over at one branch: the list, and one of it with what can be done about it. */
function HandoverDesk({ branchId }: { branchId: string }) {
  const { t } = useI18n();
  const branchLabel = useBranchLabel();
  const { show, q, at } = Route.useSearch();
  const navigate = useNavigate();
  const stay = Route.useNavigate();
  const { history } = useRouter();
  const phone = useIsMobile();
  const { can } = useDesk();
  const { query, board, now } = useHandover();
  const load = useLoad(query);
  const lostSince = useLostSince(query);
  const actions = useHandoverActions();
  const change = useCallback(
    (next: HandoverSearch) =>
      void stay({ search: (before) => ({ ...before, ...next }), replace: true }),
    [stay],
  );
  const [typed, setTyped] = useTyped(q ?? "", (next) => change({ q: next || undefined }));
  const list = useMemo(
    () =>
      board && now !== null
        ? listHandover(board.orders, { show, q: typed }, board.limits, now)
        : null,
    [board, show, typed, now],
  );

  // ----- The order that is open -----
  const listed = board?.orders.find(({ id }) => id === at);
  // One that left the list is asked for by itself, so that what became of it stays on the page.
  const alone = useHandoverOrder(board && at && !listed ? at : null);
  const left = alone.board?.orders.find((one) => one.id === at && one.branchId === branchId);
  const seen = useRef<HandoverOrder | undefined>(undefined);
  const found = listed ?? left;
  useEffect(() => {
    if (found) seen.current = found;
  }, [found]);
  const order = found ?? (seen.current?.id === at ? seen.current : undefined);
  const nothingOpen = board !== null && !order && (!at || alone.query.isFetched);
  const first = list?.groups[0]?.rows[0]?.order.id;
  useEffect(() => {
    // On a tablet something is always open, and stays open when others come in before it.
    if (nothingOpen && (at || (!phone && first))) change({ at: phone ? undefined : first });
  }, [nothingOpen, at, phone, first, change]);

  // ----- Finding the one that somebody came for -----
  /** Whose QR code was read last, and the request that proves it. */
  const [scanned, setScanned] = useState<{ orderId: string; scan: string } | null>(null);
  const finder = useFinder({
    branchId,
    ready: lostSince === null,
    onFound: (orderId, scan) => {
      setScanned(scan === null ? null : { orderId, scan });
      const mode = board?.orders.find(({ id }) => id === orderId)?.mode;
      // The list shows it, whatever it was narrowed down to.
      change({ at: orderId, q: undefined, show: show === mode ? show : undefined });
    },
  });
  const pick = (orderId: string | undefined) => {
    finder.open(null);
    setScanned(null);
    change({ at: orderId });
  };
  const { told, again } = finder;
  const stop = () => finder.open(null);

  if (query.data === null) return <NotYourPage />;
  const searching = toNumber(typed) !== null;
  return (
    <>
      <CounterPage
        title={t("handoverPage")}
        columns="md:grid-cols-[minmax(0,45.2fr)_minmax(0,59.2fr)]"
        onBack={() => {
          if (history.canGoBack()) history.back();
          else void navigate({ to: "/staff/orders" });
        }}
        open={finder.way !== null || at !== undefined}
        tools={
          <>
            <div className="@container flex min-w-0 max-w-[24.4rem] flex-1">
              <SearchBox label={t("findHandover")} value={typed} onChange={setTyped} />
            </div>
            <button
              type="button"
              aria-pressed={finder.way === "scan"}
              onClick={() => finder.open("scan")}
              className={cn(plainButton, "h-11.5 border-border px-4.5 aria-pressed:bg-secondary")}
            >
              <ScanLine aria-hidden="true" className="size-5.5" />
              {t("scanQr")}
            </button>
          </>
        }
        list={
          list && now !== null ? (
            <>
              <StaleNote load={load} className="mb-3 shrink-0 text-sm" />
              <HandoverList
                list={list}
                show={show}
                searching={searching}
                selected={finder.way === null ? (order?.id ?? null) : null}
                now={now}
                onShow={(next) => change({ show: next })}
                onPick={pick}
                onAll={() => setTyped("")}
              />
            </>
          ) : (
            <LoadNote load={load} failed={t("handoverFailed")} className="px-4 py-12" />
          )
        }
        details={
          finder.way === "scan" ? (
            <ScanPanel
              busy={finder.busy}
              held={told !== null}
              trouble={finder.trouble}
              lostSince={lostSince}
              onCode={finder.onCode}
              onNumber={() => finder.open("number")}
              onClose={stop}
            />
          ) : finder.way === "number" ? (
            <NumberPanel
              busy={finder.busy}
              lostSince={lostSince}
              onFind={finder.onNumber}
              onClose={stop}
            />
          ) : order && board && now !== null ? (
            <HandoverDetails
              key={order.id}
              order={order}
              board={board}
              now={now}
              matched={scanned?.orderId === order.id}
              lostSince={lostSince}
              actions={actions}
              onCollect={() =>
                void actions.collect(order, scanned?.orderId === order.id ? scanned.scan : null)
              }
              onDecide={
                can("refunds")
                  ? () =>
                      void navigate({
                        to: "/staff/orders/$orderId/failed",
                        params: { orderId: order.id },
                      })
                  : null
              }
              onBack={() => pick(undefined)}
            />
          ) : (
            <p
              className={cn(
                card,
                "flex items-center justify-center p-8 text-center text-muted-foreground max-md:hidden",
              )}
            >
              {nothingOpen && !first && t(searching ? "chooseFromList" : "noHandover")}
            </p>
          )
        }
      />
      <HandoverDialogs
        actions={actions}
        orders={board?.orders ?? []}
        holdMinutes={board?.holdMinutes ?? 0}
      />
      {told?.what === "collected" && (
        <AlreadyDialog
          number={told.number}
          before={told.before}
          again={{ label: t(finder.way === "number" ? "enterAgain" : "scanAgain"), run: again }}
          onClose={stop}
        />
      )}
      {told && told.what !== "collected" && (
        <NotHereDialog
          number={told.number}
          branch={told.what === "elsewhere" ? branchLabel(told.branchId) : null}
          again={{ label: t(finder.way === "number" ? "enterAgain" : "scanAgain"), run: again }}
          onClose={stop}
        />
      )}
    </>
  );
}
