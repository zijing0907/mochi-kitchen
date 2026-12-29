import { useInfiniteQuery, useMutation } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { ChevronLeft } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { BottomSheet } from "@/components/BottomSheet";
import { LoadNote, StaleNote } from "@/components/LoadNote";
import { PageHeader } from "@/components/PageHeader";
import { SentPhoto } from "@/components/SentPhoto";
import { PhotoPicker, usePhotos } from "@/components/SupportPhotos";
import { useI18n, type Key } from "@/lib/i18n";
import { FALLBACK_POLL_MS } from "@/lib/live-orders";
import { useLoad } from "@/lib/load";
import {
  CATEGORY_KEYS,
  MAX_MESSAGE,
  MESSAGE_PAGE,
  STATUS_KEYS,
  SUPPORT_KEY,
  fill,
  reopenDaysLeft,
  supportTime,
  ticketActions,
  type TicketCursor,
  type TicketDetail,
  type TicketStatus,
} from "@/lib/support";
import { tooMany } from "@/lib/too-many";
import {
  clearSupportRequest,
  supportRequestId,
  useReadOnScreen,
  useSupport,
} from "@/lib/use-support";

export const Route = createFileRoute("/support/$ticketId")({
  head: () => ({
    meta: [
      { title: "Enquiry — Mochi's Little Kitchen" },
      { name: "description", content: "One of your private support enquiries at Mochi's Little Kitchen." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Enquiry — Mochi's Little Kitchen" },
      { property: "og:description", content: "One of your private support enquiries at Mochi's Little Kitchen." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: EnquiryPage,
});

const box = "rounded-xl bg-card p-4 shadow-xs";
const resolutionKeys = { explain: "supResExplain", replace: "supResReplace", refund_review: "supResRefund" } as const;
const isStatus = (s: string): s is TicketStatus => s in STATUS_KEYS;

function EnquiryPage() {
  const { ticketId } = Route.useParams();
  const { t, lang, pick, tn } = useI18n();
  const support = useSupport();
  const photos = usePhotos();
  const pages = useInfiniteQuery({
    queryKey: [SUPPORT_KEY, support.owner, "detail", ticketId],
    queryFn: ({ pageParam }) => support.detail(ticketId, pageParam, MESSAGE_PAGE + 1),
    initialPageParam: null as TicketCursor | null,
    getNextPageParam: (last) => {
      const edge = last?.messages[MESSAGE_PAGE - 1];
      return last && last.messages.length > MESSAGE_PAGE && edge ? { at: edge.at, id: edge.id } : undefined;
    },
    enabled: support.owner !== null,
    refetchInterval: support.live ? false : FALLBACK_POLL_MS,
  });
  const load = useLoad(pages);
  const head: TicketDetail | null | undefined = pages.data?.pages[0];
  const messages = [
    ...new Map(
      (pages.data?.pages.flatMap((p) => p?.messages.slice(0, MESSAGE_PAGE) ?? []) ?? []).map((m) => [m.id, m]),
    ).values(),
  ].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));

  useReadOnScreen(ticketId, head);

  const [body, setBody] = useState("");
  const [reopening, setReopening] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const send = useMutation({
    mutationFn: (reopen: boolean) => {
      const text = body.trim();
      return support.message({
        ticketId,
        requestId: supportRequestId(JSON.stringify([support.owner, ticketId, text, photos.ids, reopen])),
        body: text,
        attachments: photos.ids,
        reopen,
      });
    },
    onSuccess: async (r) => {
      if (r.ok) {
        clearSupportRequest();
        setBody("");
        setReopening(false);
        photos.reset();
        if (r.reopened) toast.success(t("supReopened"));
      } else if (r.error === "too_many_requests") toast.error(tooMany(tn, r.minutes));
      else toast.error(t(r.error === "too_late" ? "supTooLate" : "supMessageFailed"));
      await support.refresh();
    },
    onError: () => toast.error(t("supMessageFailed")),
  });
  const close = useMutation({
    mutationFn: (action: "withdraw" | "confirm") => support.close(ticketId, action),
    onSuccess: async (r, action) => {
      setWithdrawing(false);
      if (r.ok) toast.success(t(action === "withdraw" ? "supWithdrawn" : "supConfirmed"));
      else toast.error(t("supActionFailed"));
      await support.refresh();
    },
    onError: () => toast.error(t("supActionFailed")),
  });

  const back = (
    <Link to="/support" className="mx-4 mt-2 flex items-center gap-1 text-xs text-primary">
      <ChevronLeft className="h-4 w-4" />
      {t("supBack")}
    </Link>
  );
  if (!head) {
    return (
      <div className="min-h-full bg-dots pb-6">
        <PageHeader title={t("supDetailTitle")} />
        {back}
        <LoadNote load={load} loading={t("supOpenLoading")} failed={t("supOpenError")} />
        {load.state === "ready" && (
          <p className="px-8 pt-16 text-center text-sm" role="alert">
            {t("supNotFound")}
          </p>
        )}
      </div>
    );
  }

  const ticket = head.ticket;
  const now = Date.parse(head.now);
  const can = ticketActions(ticket, now);
  const eventLabel = (e: TicketDetail["events"][number]) => {
    const keys: Record<string, Key> = {
      submitted: "supEvSubmitted",
      reopened: "supEvReopened",
      withdrawn: "supEvWithdrawn",
      confirmed: "supEvConfirmed",
      resolved: "supEvResolved",
      closed: e.actor === "staff" ? "supEvClosedStaff" : "supEvClosedAuto",
    };
    const key = keys[e.event];
    return key ? t(key) : fill(t("supEvStatus"), { status: isStatus(e.to) ? t(STATUS_KEYS[e.to]) : e.to });
  };
  const composing = can.reply || (can.reopen && reopening);
  const submit = (reopen: boolean) => {
    if (send.isPending) return;
    if (body.trim().length === 0) toast.error(t("supReplyPlaceholder"));
    else if (photos.pending) toast.error(t("supPhotoWait"));
    else send.mutate(reopen);
  };

  return (
    <div className="min-h-full bg-dots pb-6">
      <PageHeader title={t("supDetailTitle")} />
      {back}
      <div className="space-y-3 px-4 pt-3">
        <StaleNote load={load} />
        <section className={box}>
          <p className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-bold" data-testid="ticket-reference">{ticket.reference}</span>
            <span data-testid="ticket-status" className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold text-ink">
              {t(STATUS_KEYS[ticket.status])}
            </span>
          </p>
          <h2 className="mt-1 text-sm font-bold">{t(CATEGORY_KEYS[ticket.category])}</h2>
          <p className="mt-1 text-[11px] text-muted-foreground">{supportTime(ticket.createdAt, lang)}</p>
          {ticket.parent && (
            <Link to="/support/$ticketId" params={{ ticketId: ticket.parent.id }} className="mt-1 block text-xs text-primary underline">
              {fill(t("supFollowOf"), { reference: ticket.parent.reference })}
            </Link>
          )}
          {head.order && (
            <p className="mt-2 text-xs">
              {fill(t("supOrderNo"), { number: head.order.pickupNo ?? head.order.orderNo })}{" "}
              <Link to="/order/$orderId" params={{ orderId: head.order.id }} className="font-bold text-primary underline">
                {t("supViewOrder")}
              </Link>
            </p>
          )}
          {ticket.preferred && (
            <p className="mt-1 text-xs text-muted-foreground">
              {t("supPreferred")}: {t(resolutionKeys[ticket.preferred])}
            </p>
          )}
          {head.items.length > 0 && (
            <div className="mt-3 border-t border-border pt-3 text-xs">
              <p className="font-bold">{t("supAffected")}</p>
              <ul className="mt-1 space-y-1">
                {head.items.map((item, i) => (
                  <li key={i}>
                    {item.qty} × {item.line.name ? pick(item.line.name) : t("itemArchived")}
                    {item.line.options && item.line.options.length > 0 ? ` (${item.line.options.map(pick).join(" · ")})` : ""}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>

        {ticket.resolution && (ticket.status === "resolved" || ticket.status === "closed") && (
          <section className={`${box} text-sm`} data-testid="ticket-resolution">
            <h2 className="text-xs font-bold text-muted-foreground">{t("supResolutionTitle")}</h2>
            <p className="mt-1 leading-6 whitespace-pre-wrap">{ticket.resolution}</p>
          </section>
        )}

        <section aria-label={t("supDetailTitle")} className="space-y-2">
          {pages.hasNextPage && (
            <button type="button" disabled={pages.isFetchingNextPage} onClick={() => void pages.fetchNextPage()} className="w-full rounded-full bg-secondary py-2 text-xs font-bold">
              {t("supEarlier")}
            </button>
          )}
          {pages.isFetchNextPageError && (
            <p role="alert" className="text-center text-xs text-muted-foreground">
              {t("moreFailed")}
            </p>
          )}
          {messages.map((m) => (
            <div
              key={m.id}
              data-testid={`message-${m.author}`}
              className={`max-w-[88%] rounded-2xl p-3 text-sm ${m.author === "customer" ? "ml-auto bg-blush-soft" : "bg-card shadow-xs"}`}
            >
              <p className="text-[10px] font-bold text-muted-foreground">
                {t(m.author === "staff" ? "supTeam" : "supYou")} · {supportTime(m.at, lang)}
              </p>
              <p className="mt-1 leading-6 break-words whitespace-pre-wrap">{m.body}</p>
              {m.photos.length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {m.photos.map((p) => (
                    <li key={p.id}>
                      <SentPhoto photo={p} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ))}
        </section>

        <p className="rounded-xl bg-secondary p-3 text-xs leading-5" role="status" data-testid="ticket-note">
          {ticket.status === "closed"
            ? t("supClosedNote")
            : ticket.status === "resolved"
              ? can.reopen
                ? tn("supResolvedNote", reopenDaysLeft(ticket.reopenUntil, now))
                : t("supTooLate")
              : t(ticket.status === "awaiting_customer" ? "supAwaitingNote" : "supWaiting")}
        </p>

        {composing && (
          <form
            className={box}
            onSubmit={(e) => {
              e.preventDefault();
              submit(!can.reply);
            }}
          >
            {!can.reply && <p className="mb-2 text-xs text-muted-foreground">{t("supReopenHint")}</p>}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              maxLength={MAX_MESSAGE}
              rows={3}
              aria-label={t("supReplyPlaceholder")}
              placeholder={t("supReplyPlaceholder")}
              className="w-full rounded-xl border border-border bg-background p-3 text-sm outline-hidden focus:border-primary"
            />
            <div className="mt-3">
              <PhotoPicker ctl={photos} disabled={send.isPending} />
            </div>
            <div className="mt-3 flex gap-3">
              {!can.reply && (
                <button type="button" onClick={() => setReopening(false)} className="flex-1 rounded-full border border-border py-2.5 text-sm">
                  {t("supCancelReopen")}
                </button>
              )}
              <button type="submit" disabled={send.isPending} className="flex-1 rounded-full bg-primary py-2.5 text-sm font-bold text-primary-foreground disabled:opacity-50">
                {t(send.isPending ? "supSending" : can.reply ? "supSend" : "supReopen")}
              </button>
            </div>
          </form>
        )}

        <div className="flex flex-col items-center gap-3 pt-1">
          {can.confirm && !reopening && (
            <button type="button" disabled={close.isPending} onClick={() => close.mutate("confirm")} className="rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground">
              {t("supConfirm")}
            </button>
          )}
          {can.reopen && !reopening && (
            <button type="button" onClick={() => setReopening(true)} className="rounded-full border border-primary px-6 py-2 text-sm font-bold text-primary">
              {t("supReopen")}
            </button>
          )}
          {can.followUp && (
            <Link to="/support/new" search={{ follow: ticket.id }} className="rounded-full bg-primary px-6 py-2 text-sm font-bold text-primary-foreground">
              {t("supFollowUp")}
            </Link>
          )}
          {can.withdraw && (
            <button type="button" onClick={() => setWithdrawing(true)} className="text-xs text-muted-foreground underline">
              {t("supWithdraw")}
            </button>
          )}
        </div>

        {ticket.followUps.length > 0 && (
          <section className={`${box} text-xs`}>
            <h2 className="font-bold">{t("supFollowUps")}</h2>
            <ul className="mt-1 space-y-1">
              {ticket.followUps.map((f) => (
                <li key={f.id}>
                  <Link to="/support/$ticketId" params={{ ticketId: f.id }} className="text-primary underline">
                    {f.reference}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <details className={`${box} text-xs`}>
          <summary className="font-bold">{t("supHistory")}</summary>
          <ul className="mt-2 space-y-1">
            {head.events.map((e) => (
              <li key={e.id} className="flex justify-between gap-3">
                <span>{eventLabel(e)}</span>
                <span className="shrink-0 text-muted-foreground">{supportTime(e.at, lang)}</span>
              </li>
            ))}
          </ul>
        </details>
      </div>

      <BottomSheet open={withdrawing} onClose={() => setWithdrawing(false)} title={t("supWithdraw")}>
        <div className="px-4 pb-6 text-sm leading-6">
          <p>{t("supWithdrawBody")}</p>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => setWithdrawing(false)} className="rounded-full bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground">
              {t("supKeep")}
            </button>
            <button type="button" disabled={close.isPending} onClick={() => close.mutate("withdraw")} className="rounded-full border border-border px-4 py-2.5 text-sm">
              {t("supWithdrawYes")}
            </button>
          </div>
        </div>
      </BottomSheet>
    </div>
  );
}
