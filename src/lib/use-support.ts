import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useEffect, useMemo, useRef } from "react";

import { useVisible } from "@/hooks/use-visible";

import { useAuth } from "./auth";
import { FALLBACK_POLL_MS } from "./live-orders";
import { inTime } from "./load";
import type { TooManyRequests } from "./order-types";
import { useStore } from "./store";
import {
  SUPPORT_KEY,
  SUPPORT_REQUEST_KEY as REQUEST_KEY,
  type Category,
  type CloseResult,
  type FeedbackTopic,
  type ItemPick,
  type MessageResult,
  type Resolution,
  type SubmitResult,
  type TicketCursor,
  type TicketDetail,
  type TicketFilter,
  type TicketList,
  type UploadResult,
} from "./support";
import {
  closeGuestTicket,
  closeMyTicket,
  getGuestTicket,
  getGuestTicketPhoto,
  getGuestTickets,
  getTicket,
  getTicketPhoto,
  getTickets,
  readGuestTicket,
  readTicket,
  removeGuestTicketPhoto,
  removeTicketPhoto,
  sendFeedback,
  sendGuestFeedback,
  sendGuestTicket,
  sendGuestTicketMessage,
  sendTicket,
  sendTicketMessage,
  uploadGuestTicketPhoto,
  uploadTicketPhoto,
} from "./support.functions";
import { refreshUnread, useNotifications } from "./use-notifications";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The id sent with a submission. The same content gets the same id until it has gone through, so
 * a double tap, a retry or a reload after a lost reply meets the first result on the server.
 */
export function supportRequestId(signature: string): string {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(REQUEST_KEY) ?? "null");
    if (typeof saved === "object" && saved !== null) {
      const { id, signature: was } = saved as Record<string, unknown>;
      if (typeof id === "string" && UUID.test(id) && was === signature) return id;
    }
  } catch {
    // A damaged entry is replaced below.
  }
  const id = window.crypto.randomUUID();
  window.localStorage.setItem(REQUEST_KEY, JSON.stringify({ id, signature }));
  return id;
}
/** Once a submission is saved, the same words may be sent again as something new. */
export const clearSupportRequest = () => window.localStorage.removeItem(REQUEST_KEY);

export type TicketInput = {
  requestId: string;
  category: Category;
  subject: string;
  body: string;
  orderId: string | null;
  items: ItemPick[];
  resolution: Resolution | null;
  attachments: string[];
  parent: string | null;
  force: boolean;
};
export type MessageInput = { ticketId: string; requestId: string; body: string; attachments: string[]; reopen: boolean };

/** Everything the support pages ask the server, as the signed-in member or as this browser's guest. */
export function useSupport() {
  const { user, ready } = useAuth();
  const { notificationGuestToken: guestToken } = useStore();
  const { live, online } = useNotifications();
  const qc = useQueryClient();
  const memberId = user?.id ?? null;
  const fns = {
    list: useServerFn(getTickets),
    guestList: useServerFn(getGuestTickets),
    detail: useServerFn(getTicket),
    guestDetail: useServerFn(getGuestTicket),
    submit: useServerFn(sendTicket),
    guestSubmit: useServerFn(sendGuestTicket),
    message: useServerFn(sendTicketMessage),
    guestMessage: useServerFn(sendGuestTicketMessage),
    close: useServerFn(closeMyTicket),
    guestClose: useServerFn(closeGuestTicket),
    read: useServerFn(readTicket),
    guestRead: useServerFn(readGuestTicket),
    upload: useServerFn(uploadTicketPhoto),
    guestUpload: useServerFn(uploadGuestTicketPhoto),
    remove: useServerFn(removeTicketPhoto),
    guestRemove: useServerFn(removeGuestTicketPhoto),
    photo: useServerFn(getTicketPhoto),
    guestPhoto: useServerFn(getGuestTicketPhoto),
    feedback: useServerFn(sendFeedback),
    guestFeedback: useServerFn(sendGuestFeedback),
  };
  const f = fns;
  // Server-function handles are stable; listing them would only add noise.
  return useMemo(() => {
    const g = { guestToken: guestToken ?? "" };
    const owner = !ready ? null : memberId ? `member:${memberId}` : guestToken ? `guest:${guestToken}` : null;
    return {
      /** Whose enquiries these are; null until known. Part of every query key. */
      owner,
      member: memberId !== null,
      live,
      online,
      list: (filter: TicketFilter, cursor: TicketCursor | null, limit: number): Promise<TicketList> =>
        inTime(
          memberId
            ? f.list({ data: { filter, cursor, limit } })
            : f.guestList({ data: { filter, cursor, limit, ...g } }),
        ),
      detail: async (
        ticketId: string,
        cursor: TicketCursor | null,
        limit: number,
      ): Promise<TicketDetail | null> => {
        // A damaged link is not a server failure: there is no such enquiry.
        if (!UUID.test(ticketId)) return null;
        return inTime(
          memberId
            ? f.detail({ data: { ticketId, cursor, limit } })
            : f.guestDetail({ data: { ticketId, cursor, limit, ...g } }),
        );
      },
      // Sending waits no longer than loading does: a second try carries the same request id.
      submit: (data: TicketInput): Promise<SubmitResult> =>
        inTime(memberId ? f.submit({ data }) : f.guestSubmit({ data: { ...data, ...g } })),
      message: (data: MessageInput): Promise<MessageResult> =>
        inTime(memberId ? f.message({ data }) : f.guestMessage({ data: { ...data, ...g } })),
      close: (ticketId: string, action: "withdraw" | "confirm"): Promise<CloseResult> =>
        inTime(
          memberId
            ? f.close({ data: { ticketId, action } })
            : f.guestClose({ data: { ticketId, action, ...g } }),
        ),
      /** The customer has seen the conversation up to this message, and the notices about it up to `through`. */
      read: (data: { ticketId: string; messageId: string; through: string }): Promise<boolean> =>
        inTime(memberId ? f.read({ data }) : f.guestRead({ data: { ...data, ...g } })),
      upload: (photo: Blob): Promise<UploadResult> => {
        const form = new FormData();
        form.set("file", new File([photo], "photo.jpg", { type: photo.type || "image/jpeg" }));
        if (memberId) return f.upload({ data: form });
        form.set("guestToken", g.guestToken);
        return f.guestUpload({ data: form });
      },
      removeUpload: (id: string): Promise<boolean> =>
        memberId ? f.remove({ data: { id } }) : f.guestRemove({ data: { id, ...g } }),
      /** A new short-lived link to a sent photo; null when it is not this customer's. */
      photo: (id: string): Promise<string | null> =>
        inTime(memberId ? f.photo({ data: { id } }) : f.guestPhoto({ data: { id, ...g } })),
      feedback: (data: {
        requestId: string;
        topic: FeedbackTopic;
        body: string;
      }): Promise<boolean | TooManyRequests> =>
        inTime(memberId ? f.feedback({ data }) : f.guestFeedback({ data: { ...data, ...g } })),
      /** Reloads the enquiries, and with them the bell and the notices about them. */
      refresh: () => refreshUnread(qc),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, guestToken, ready, live, online, qc]);
}

/** How many of this customer's enquiries have a reply they have not opened yet. */
export function useSupportUnread(): number {
  const s = useSupport();
  const summary = useQuery({
    queryKey: [SUPPORT_KEY, s.owner, "summary"],
    queryFn: () => s.list("all", null, 0),
    enabled: s.owner !== null,
    refetchInterval: s.live ? false : FALLBACK_POLL_MS,
  });
  return summary.data?.unreadTickets ?? 0;
}

/** How long to wait before telling the server again, when it could not be told that a reply was read. */
const READ_RETRY_MS = [2_000, 5_000, 15_000, 60_000] as const;

/**
 * Marks an enquiry, and the notices about it, as read while it is on screen. Nothing counts as read
 * while the app is in the background, and a request that does not get through is sent again until it
 * does: after a while, or as soon as the customer or the connection comes back.
 */
export function useReadOnScreen(ticketId: string, shown: TicketDetail | null | undefined): void {
  const { read, refresh } = useSupport();
  const { counts, online } = useNotifications();
  const visible = useVisible();
  const messageId = shown?.messages[0]?.id;
  // A new status has a notice of its own, but not always a message.
  const state = `${messageId}:${shown?.events.at(-1)?.id}`;
  const unread = (shown?.ticket.unread ?? 0) > 0 || counts.support > 0;
  const through = shown?.now;
  const latest = useRef(through);
  useEffect(() => {
    latest.current = through;
  }, [through]);

  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!messageId || !unread || !visible || !online || done.current === state) return;
    let timer: number | undefined;
    let stopped = false;
    const tell = async (attempt: number) => {
      const saved = await read({ ticketId, messageId, through: latest.current ?? "" }).catch(
        () => false,
      );
      if (saved) {
        done.current = state;
        void refresh();
      } else if (!stopped) {
        const wait = READ_RETRY_MS[Math.min(attempt, READ_RETRY_MS.length - 1)];
        timer = window.setTimeout(() => void tell(attempt + 1), wait);
      }
    };
    void tell(0);
    return () => {
      stopped = true;
      window.clearTimeout(timer);
    };
  }, [ticketId, messageId, state, unread, visible, online, read, refresh]);
}
