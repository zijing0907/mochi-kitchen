import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { LoadNote, StaleNote } from "@/components/LoadNote";
import { CounterPage } from "@/components/staff/counter/CounterPage";
import { HeldDetails } from "@/components/staff/counter/HeldDetails";
import {
  DeleteHeldDialog,
  HeldChangedDialog,
  HoldCurrentDialog,
} from "@/components/staff/counter/HeldDialogs";
import { HeldList } from "@/components/staff/counter/HeldList";
import { useRequestId } from "@/components/staff/counter/use-request-id";
import { card } from "@/components/staff/styles";
import { useIsMobile } from "@/hooks/use-mobile";
import { useNow } from "@/hooks/use-now";
import { cartCount } from "@/lib/cart";
import { hasChanged, type HeldOrder } from "@/lib/counter";
import { deleteHeldOrder, getHeldOrders, resumeHeldOrder } from "@/lib/counter.functions";
import { useI18n } from "@/lib/i18n";
import { inTime, useLoad } from "@/lib/load";
import { useBranchData, useDesk } from "@/lib/staff-desk";
import { useTill } from "@/lib/till";
import { cn } from "@/lib/utils";

/** `held` is the order that was chosen from the list. */
export const Route = createFileRoute("/_authenticated/staff/cashier/held")({
  validateSearch: ({ held }: Record<string, unknown>): { held?: string } =>
    typeof held === "string" ? { held } : {},
  component: HeldPage,
});

/** Tables get free and coupons run out without anybody saying so. */
const LOOK_AGAIN_MS = 60_000;

/** What is being asked about an order: it has changed, another one is open here, or it is to be deleted. */
type Asking = { what: "changed" | "current" | "delete"; order: HeldOrder };

function HeldPage() {
  const { t, tn } = useI18n();
  const { held: chosenId } = Route.useSearch();
  const navigate = useNavigate();
  const phone = useIsMobile();
  const { can, recheck, refresh } = useDesk();
  const { branchId, order: current, start, setMember } = useTill();
  const loadHeld = useServerFn(getHeldOrders);
  const query = useBranchData("held", can("orders"), () => loadHeld({ data: { branchId } }), {
    everyMs: LOOK_AGAIN_MS,
  });
  const load = useLoad(query);
  const here = useNow(10_000);
  const data = query.data;
  const now = data && here !== null ? data.at + Math.max(0, here - query.dataUpdatedAt) : null;

  // What somebody else took off hold stays for as long as it was seen here, and says who did.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    for (const { id } of data?.held ?? []) seen.current.add(id);
  }, [data]);
  const orders = data
    ? [...data.held, ...data.ended.filter(({ id }) => seen.current.has(id))].sort(
        (a, b) => a.heldAt - b.heldAt,
      )
    : [];
  const chosen = orders.find(({ id }) => id === chosenId);
  const shown = chosen ?? (phone ? undefined : orders[0]);

  const [asking, setAsking] = useState<Asking | null>(null);
  const [busy, setBusy] = useState(false);
  const resume = useServerFn(resumeHeldOrder);
  const remove = useServerFn(deleteHeldOrder);
  const requestId = useRequestId();
  const choose = (held?: string) =>
    void navigate({ to: "/staff/cashier/held", search: held ? { held } : {}, replace: true });

  const goOn = async (order: HeldOrder) => {
    const open = cartCount(current.lines) > 0 ? current : null;
    setBusy(true);
    try {
      const answer = await inTime(
        resume({
          data: {
            branchId,
            id: order.id,
            requestId: requestId([order.id, order.check.total, open]),
            seen: order.check.total,
            hold: open && { requestId: open.id, order: open },
          },
        }),
      );
      switch (answer.result) {
        case "done":
          start(answer.order);
          toast.success(tn("resumedNow", answer.number));
          void navigate({ to: "/staff/cashier" });
          return;
        case "changed":
          setAsking({ what: "changed", order: answer.held });
          return;
        case "forbidden":
          toast.error(t("notAllowedNow"));
          recheck();
          break;
        case "member":
          setMember(null);
          toast.error(t("memberGoneNow"));
          break;
        case "resumed":
        case "deleted":
          toast.error(tn(answer.result === "resumed" ? "resumedBy" : "deletedBy", answer.by));
          break;
        case "not_held":
          toast.error(t("resumeNotHeld"));
          break;
        default:
          toast.error(t("counterNoAnswer"));
      }
      setAsking(null);
    } catch {
      toast.error(t("counterNoAnswer"));
    } finally {
      setBusy(false);
      void refresh();
    }
  };
  /** Asks what there is to ask, one after the other, and then goes on with it. */
  const onResume = (order: HeldOrder, told: boolean) => {
    if (!told && hasChanged(order.check)) return setAsking({ what: "changed", order });
    if (cartCount(current.lines) > 0) return setAsking({ what: "current", order });
    void goOn(order);
  };
  const onDelete = async (order: HeldOrder) => {
    setBusy(true);
    try {
      const answer = await inTime(
        remove({ data: { branchId, id: order.id, requestId: requestId(["delete", order.id]) } }),
      );
      setAsking(null);
      if (answer.result === "done") {
        // Whoever deleted it knows.
        seen.current.delete(order.id);
        toast.success(tn("heldDeleted", order.number));
        choose();
      } else if (answer.result === "forbidden") {
        toast.error(t("notAllowedNow"));
        recheck();
      } else if (answer.result === "resumed" || answer.result === "deleted") {
        toast.error(tn(answer.result === "resumed" ? "resumedBy" : "deletedBy", answer.by));
      } else toast.error(t("counterNoAnswer"));
    } catch {
      toast.error(t("counterNoAnswer"));
    } finally {
      setBusy(false);
      void refresh();
    }
  };

  return (
    <>
      <CounterPage
        title={t("heldOrders")}
        count={data?.held.length}
        onBack={() => void navigate({ to: "/staff/cashier" })}
        open={chosen !== undefined}
        list={
          data && now !== null ? (
            <>
              <StaleNote load={load} className="mb-3 text-sm" />
              <HeldList orders={orders} selected={shown?.id ?? null} now={now} onPick={choose} />
            </>
          ) : (
            <LoadNote load={load} failed={t("heldFailed")} className="px-4 py-12" />
          )
        }
        details={
          shown ? (
            <HeldDetails
              key={shown.id}
              order={shown}
              busy={busy}
              onBack={() => choose()}
              onResume={() => onResume(shown, false)}
              onDelete={() => setAsking({ what: "delete", order: shown })}
              className={cn(!chosen && "max-md:hidden")}
            />
          ) : (
            <p
              className={cn(
                card,
                "flex items-center justify-center p-8 text-center text-muted-foreground max-md:hidden",
              )}
            >
              {data && t(orders.length === 0 ? "noHeldOrders" : "chooseHeld")}
            </p>
          )
        }
      />
      {asking?.what === "changed" && (
        <HeldChangedDialog
          order={asking.order}
          busy={busy}
          onResume={() => onResume(asking.order, true)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.what === "current" && (
        <HoldCurrentDialog
          number={asking.order.number}
          busy={busy}
          onResume={() => void goOn(asking.order)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking?.what === "delete" && (
        <DeleteHeldDialog
          order={asking.order}
          busy={busy}
          onDelete={() => void onDelete(asking.order)}
          onClose={() => setAsking(null)}
        />
      )}
    </>
  );
}
