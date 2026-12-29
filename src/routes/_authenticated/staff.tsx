import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";

import { PageHeader } from "@/components/PageHeader";
import { useI18n } from "@/lib/i18n";
import {
  FALLBACK_POLL_MS,
  STAFF_TOPIC,
  STALE_ON_JOIN_MS,
  useLiveOrders,
  type RingReason,
} from "@/lib/live-orders";
import { allDishes, choiceNames, toTable } from "@/lib/menu";
import { useNow } from "@/hooks/use-now";
import { useCollectLabel, useOrderPlace, useStatusLabel } from "@/lib/order-label";
import type { Role, StaffOrder, Status, TeamInvite, TeamMember } from "@/lib/order-types";
import {
  addTeamMember,
  cancelTeamInvite,
  getStaffBoard,
  removeTeamMember,
  updateOrderStatus,
} from "@/lib/staff.functions";
import { formatAddress } from "@/lib/delivery";
import { MYT, rm } from "@/lib/pickup";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/staff")({
  head: () => ({
    meta: [
      { title: "Staff desk — Mochi's Little Kitchen" },
      { name: "description", content: "Staff and admin desk for Mochi's Little Kitchen orders." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Staff desk — Mochi's Little Kitchen" },
      {
        property: "og:description",
        content: "Staff and admin desk for Mochi's Little Kitchen orders.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: StaffPage,
});

const boardKey = ["staff-board"] as const;
type StaffStep = "preparing" | "ready" | "done";
// The next step staff can move an order to; unpaid, completed and cancelled orders have none.
const NEXT: Record<Status, StaffStep | null> = {
  awaiting_payment: null,
  scheduled: "preparing",
  confirmed: "preparing",
  preparing: "ready",
  ready: "done",
  // Rider steps are not moved from this desk yet.
  rider_assigned: null,
  picked_up: null,
  on_the_way: null,
  arrived: null,
  done: null,
  cancelled: null,
  delivery_failed: null,
};
const NEXT_LABEL = { preparing: "startPreparing", ready: "markReady", done: "markDone" } as const;
const pill =
  "rounded-full bg-primary px-4 py-1.5 text-xs font-bold text-primary-foreground disabled:opacity-60";
const inputClass =
  "h-10 w-full min-w-0 rounded-full border border-input bg-card px-4 text-sm outline-hidden focus-visible:ring-2 focus-visible:ring-ring";

function StaffPage() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const loadBoard = useServerFn(getStaffBoard);
  const [allowed, setAllowed] = useState(false);
  // New orders and status changes appear live; only staff and admins may listen.
  const onRing = useCallback(
    (reason: RingReason) => {
      if (reason === "joined") {
        const state = queryClient.getQueryState(boardKey);
        if (!state || state.fetchStatus !== "idle") return;
        if (Date.now() - state.dataUpdatedAt < STALE_ON_JOIN_MS) return;
      }
      void queryClient.invalidateQueries({ queryKey: boardKey });
    },
    [queryClient],
  );
  const live = useLiveOrders(allowed ? STAFF_TOPIC : null, onRing);
  // While the live connection is unavailable, checked again every 20 seconds instead.
  const { data: board, isError } = useQuery({
    queryKey: boardKey,
    queryFn: () => loadBoard(),
    refetchInterval: live ? false : FALLBACK_POLL_MS,
  });
  const boardAllowed = board?.allowed === true;
  useEffect(() => setAllowed(boardAllowed), [boardAllowed]);

  return (
    <div className="bg-dots min-h-full pb-6">
      <PageHeader title={t("staffDesk")} />
      {isError ? (
        <p className="px-8 pt-16 text-center text-sm text-muted-foreground">{t("orderFailed")}</p>
      ) : !board ? (
        <p className="px-8 pt-16 text-center text-sm text-muted-foreground">{t("loading")}</p>
      ) : !board.allowed ? (
        <div className="px-8 pt-16 text-center">
          <p className="font-hand text-2xl tracking-widest text-sky">{t("staffOnly")}</p>
          <p className="mt-1 text-sm text-muted-foreground">{t("staffOnlyHint")}</p>
          <Link
            to="/me"
            className="mt-6 inline-block rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground"
          >
            {t("tabMe")}
          </Link>
        </div>
      ) : (
        <>
          <Orders orders={board.orders} />
          {board.isAdmin && (
            <>
              <Team team={board.team} invites={board.invites} />
              <TableQr />
            </>
          )}
        </>
      )}
    </div>
  );
}

function Orders({ orders }: { orders: StaffOrder[] }) {
  const { t, pick, lang } = useI18n();
  const orderPlace = useOrderPlace();
  const statusLabel = useStatusLabel();
  const collectLabel = useCollectLabel();
  const now = useNow();
  const queryClient = useQueryClient();
  const update = useServerFn(updateOrderStatus);
  const move = useMutation({
    mutationFn: (input: { id: string; status: StaffStep }) => update({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) toast.error(t("orderFailed"));
      // The staff member's own orders list shows the new status too.
      void queryClient.invalidateQueries({ queryKey: ["account"] });
      return queryClient.invalidateQueries({ queryKey: boardKey });
    },
    onError: () => toast.error(t("orderFailed")),
  });

  if (orders.length === 0) {
    return <p className="px-8 pt-12 text-center text-sm text-muted-foreground">{t("noOrders")}</p>;
  }
  return (
    <ul className="space-y-3 p-4">
      {orders.map((o) => {
        // A delivery order leaves the kitchen at "ready"; the rider steps follow from there.
        const next = o.delivery && o.status === "ready" ? null : NEXT[o.status];
        return (
          <li
            key={o.id}
            data-testid="staff-order"
            className={cn("rounded-xl bg-card p-4 shadow-xs", !next && "opacity-60")}
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 text-xs">
              <span className="min-w-0 truncate text-muted-foreground">
                #{o.orderNo} ·{" "}
                <span data-testid="staff-place">{orderPlace(o.mode, o.tableNo, o.branchId)}</span> ·{" "}
                {t(o.guest ? "guestLabel" : "memberLabel")}
              </span>
              <span className="rounded-full bg-secondary px-2 py-0.5 font-bold text-ink">
                {statusLabel(o)}
              </span>
            </div>
            {o.mode === "pickup" && o.branchId && (
              <p className="mt-1 truncate text-xs text-ink" data-testid="staff-pickup">
                {o.pickupNo && <b className="mr-2">{o.pickupNo}</b>}
                {o.collectAt !== null && collectLabel(o.collectAt, now ?? o.placedAt)}
                {o.customerName && ` · ${o.customerName} ${o.customerPhone ?? ""}`}
                {o.remarks && ` · ${o.remarks}`}
              </p>
            )}
            {o.delivery && (
              <p className="mt-1 text-xs leading-4 text-ink" data-testid="staff-delivery">
                {formatAddress(o.delivery.address)}
                {o.customerName && ` · ${o.customerName} ${o.customerPhone ?? ""}`}
                {` · ${t(o.delivery.pref)}`}
                {o.remarks && ` · ${o.remarks}`}
              </p>
            )}
            <ul className="mt-2 space-y-1 text-sm">
              {o.lines.map((line) => {
                const dish = allDishes.find((d) => d.id === line.dishId);
                if (!dish) return null;
                const options = choiceNames(dish, line.choices).map(pick).join(" · ");
                return (
                  <li key={line.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-2">
                    <span className="min-w-0">
                      <span className="font-semibold">{pick(dish.name)}</span>
                      {options && (
                        <span className="ml-1 text-[11px] text-muted-foreground">{options}</span>
                      )}
                    </span>
                    <span className="text-muted-foreground">× {line.qty}</span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
              <span className="min-w-0 truncate">
                {new Date(o.placedAt).toLocaleTimeString(lang === "zh" ? "zh-CN" : "en-GB", {
                  timeZone: MYT,
                  hour: "2-digit",
                  minute: "2-digit",
                })}
                {" · "}
                {o.mode === "dinein"
                  ? t("payAtCounter")
                  : o.payment === "paid"
                    ? t("paidDemo")
                    : o.payment === "refunded"
                      ? t("refundedDemo")
                      : t(o.when)}{" "}
                · {rm(o.total)}
              </span>
              {next && (
                <button
                  type="button"
                  disabled={move.isPending}
                  onClick={() => move.mutate({ id: o.id, status: next })}
                  className={pill}
                >
                  {t(NEXT_LABEL[next])}
                </button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

const INVITE_SAYS = {
  granted: "roleGranted",
  already: "roleAlready",
  invited: "inviteSaved",
} as const;

function Team({ team, invites }: { team: TeamMember[]; invites: TeamInvite[] }) {
  const { t, tn, lang } = useI18n();
  const now = useNow(60_000);
  const queryClient = useQueryClient();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("staff");
  const addFn = useServerFn(addTeamMember);
  const removeFn = useServerFn(removeTeamMember);
  const cancelFn = useServerFn(cancelTeamInvite);
  const refresh = () => queryClient.invalidateQueries({ queryKey: boardKey });

  const add = useMutation({
    mutationFn: (who: { email: string; role: Role }) => addFn({ data: who }),
    onSuccess: (result) => {
      if (result === "forbidden" || result === "failed") {
        toast.error(t(result === "forbidden" ? "adminOnly" : "teamFailed"));
      } else {
        setEmail("");
        toast.success(t(INVITE_SAYS[result]));
      }
      return refresh();
    },
    onError: () => toast.error(t("teamFailed")),
  });
  const cancel = useMutation({
    mutationFn: (who: { email: string; role: Role }) => cancelFn({ data: who }),
    onSuccess: (result) => {
      if (!result.ok) toast.error(t("teamFailed"));
      return refresh();
    },
    onError: () => toast.error(t("teamFailed")),
  });
  const until = (at: number) =>
    new Date(at).toLocaleDateString(lang === "zh" ? "zh-CN" : "en-MY", {
      timeZone: MYT,
      day: "numeric",
      month: "short",
    });
  const remove = useMutation({
    mutationFn: (input: { userId: string; role: Role }) => removeFn({ data: input }),
    onSuccess: (result) => {
      if (!result.ok) toast.error(t("cannotRemove"));
      return refresh();
    },
    onError: () => toast.error(t("orderFailed")),
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    add.mutate({ email, role });
  };

  return (
    <section className="mx-4 mt-2 rounded-xl bg-card p-4 shadow-xs">
      <h2 className="text-sm font-bold">{t("team")}</h2>
      <ul className="mt-2 divide-y divide-border text-sm">
        {team.map((m) => (
          <li
            key={`${m.userId}-${m.role}`}
            data-testid="team-member"
            className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-2"
          >
            <span className="min-w-0 truncate">{m.email}</span>
            <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-ink">
              {t(m.role === "admin" ? "roleAdmin" : "roleStaff")}
            </span>
            <button
              type="button"
              onClick={() => remove.mutate({ userId: m.userId, role: m.role })}
              className="text-xs text-primary underline"
            >
              {t("removeMember")}
            </button>
          </li>
        ))}
        {invites.map((i) => {
          const who = { email: i.email, role: i.role };
          const expired = now !== null && i.expiresAt <= now;
          return (
            <li key={`${i.email}-${i.role}`} data-testid="team-invite" className="space-y-1 py-2">
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <span className="min-w-0 truncate text-muted-foreground">{i.email}</span>
                <span className="rounded-full bg-secondary px-2 py-0.5 text-[11px] font-bold text-ink">
                  {t(i.role === "admin" ? "roleAdmin" : "roleStaff")}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className={expired ? "text-destructive" : "text-muted-foreground"}>
                  {expired ? t("inviteExpired") : tn("invitedUntil", until(i.expiresAt))}
                </span>
                <span className="flex gap-3 text-primary">
                  {expired && (
                    <button
                      type="button"
                      disabled={add.isPending}
                      onClick={() => add.mutate(who)}
                      className="underline"
                    >
                      {t("inviteAgain")}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate(who)}
                    className="underline"
                  >
                    {t("cancelInvite")}
                  </button>
                </span>
              </div>
            </li>
          );
        })}
      </ul>
      <form onSubmit={submit} className="mt-3 space-y-2">
        <label className="block text-xs font-bold">
          {t("addTeamMember")}
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="name@example.com"
            className={cn(inputClass, "mt-1 font-normal")}
          />
        </label>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
          <div role="radiogroup" aria-label={t("role")} className="flex gap-2">
            {(["staff", "admin"] as const).map((r) => (
              <button
                key={r}
                type="button"
                role="radio"
                aria-checked={role === r}
                onClick={() => setRole(r)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs",
                  role === r
                    ? "border-primary bg-secondary font-bold text-ink"
                    : "border-border text-foreground/80",
                )}
              >
                {t(r === "admin" ? "roleAdmin" : "roleStaff")}
              </button>
            ))}
          </div>
          <button type="submit" disabled={add.isPending} className={pill}>
            {t("addAction")}
          </button>
        </div>
        <p className="text-[11px] text-muted-foreground">{t("teamHint")}</p>
      </form>
    </section>
  );
}

/** A printable QR code that opens the menu for one table. */
function TableQr() {
  const { t, tn } = useI18n();
  const [input, setInput] = useState("A01");
  const table = toTable(input);
  const [image, setImage] = useState<{ table: string; src: string; url: string } | null>(null);

  useEffect(() => {
    if (!table) return;
    let cancelled = false;
    const url = `${window.location.origin}/menu?table=${encodeURIComponent(table)}`;
    void import("qrcode")
      .then((m) =>
        ("default" in m ? (m.default as typeof m) : m).toDataURL(url, { margin: 1, width: 320 }),
      )
      .then((src) => {
        if (!cancelled) setImage({ table, src, url });
      });
    return () => {
      cancelled = true;
    };
  }, [table]);

  return (
    <section className="mx-4 mt-3 rounded-xl bg-card p-4 shadow-xs">
      <h2 className="text-sm font-bold">{t("tableQr")}</h2>
      <label className="mt-2 block text-xs font-bold">
        {t("tableNumber")}
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={8}
          className={cn(inputClass, "mt-1 font-normal")}
        />
      </label>
      {table && image?.table === table ? (
        <div className="mt-3 flex flex-col items-center text-center">
          <img
            src={image.src}
            alt={tn("table", table)}
            data-testid="table-qr"
            className="w-40 rounded-md border border-border"
          />
          <p className="mt-2 font-hand text-xl text-sky">{tn("table", table)}</p>
          <p className="mt-1 text-[11px] break-all text-muted-foreground">{image.url}</p>
        </div>
      ) : (
        !table && <p className="mt-2 text-[11px] text-muted-foreground">{t("tableInvalid")}</p>
      )}
      <p className="mt-2 text-[11px] text-muted-foreground">{t("tableQrHint")}</p>
    </section>
  );
}
