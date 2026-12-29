import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { Cursor, NotificationTab } from "./notifications";
import { notificationFeed, readNotifications } from "./notifications.server";
import type { Owner } from "./order-history.server";
import type { TicketCursor } from "./support";
import { listTickets, markRead } from "./support.server";

// To a customer a reply and the notice about it are one thing, but they are stored apart: an enquiry
// knows up to where it was read, a notice is read or not. Both are marked here, so that My Enquiries,
// the Help Centre and the bell always agree. The writes themselves are the existing SQL functions,
// which check the owner again.

/** The most either list returns at once. */
const PAGE = 50;

/** The newest message the customer could have known about at `through`. */
async function newestMessage(ticketId: string, through: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin
    .from("support_messages")
    .select("id")
    .eq("ticket_id", ticketId)
    .lte("created_at", through)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(1);
  if (error) throw new Error("Could not read the enquiry");
  return data[0]?.id ?? null;
}

/** Marks every enquiry as read up to `through`. The list holds only the caller's own. */
async function readTickets(owner: Owner, through: string): Promise<void> {
  let cursor: TicketCursor | null = null;
  let left: number | null = null;
  do {
    const page = await listTickets(owner, "all", cursor, PAGE);
    left ??= page.unreadTickets;
    for (const ticket of page.items) {
      if (ticket.unread === 0) continue;
      left -= 1;
      const message = await newestMessage(ticket.id, through);
      if (message && !(await markRead(owner, ticket.id, message))) {
        throw new Error("Could not mark the enquiry as read");
      }
    }
    const last = page.items.at(-1);
    cursor = left > 0 && last && page.items.length === PAGE ? { at: last.at, id: last.id } : null;
  } while (cursor);
}

/** Marks one enquiry's notices as read up to `through`. The feed holds only the caller's own. */
async function readTicketNotices(owner: Owner, ticketId: string, through: string): Promise<void> {
  let cursor: Cursor | null = null;
  let left: number | null = null;
  do {
    const page = await notificationFeed(owner, "support", cursor, PAGE, false);
    left ??= page.counts.support;
    for (const notice of page.items) {
      if (notice.read_at !== null) continue;
      left -= 1;
      if (notice.payload["ticketId"] !== ticketId) continue;
      if (Date.parse(notice.at) > Date.parse(through)) continue;
      await readNotifications(owner, "support", notice.id, through);
    }
    const last = page.items.at(-1);
    cursor = left > 0 && last && page.items.length === PAGE ? { at: last.at, id: last.id } : null;
  } while (cursor);
}

/**
 * The customer has an enquiry on screen, up to one message and as it was at `through`. False when
 * any of it could not be saved; asking again is safe.
 */
export async function markTicketRead(
  owner: Owner,
  ticketId: string,
  messageId: string,
  through: string,
): Promise<boolean> {
  if (!(await markRead(owner, ticketId, messageId))) return false;
  try {
    await readTicketNotices(owner, ticketId, through);
    return true;
  } catch {
    return false;
  }
}

/** The customer opened one notice, or marked a whole tab as read up to `through`. */
export async function markNoticesRead(
  owner: Owner,
  tab: NotificationTab,
  id: string | null,
  through: string,
): Promise<void> {
  // Enquiries go first: if they fail, the notices are still unread and the button still works.
  if (id === null && (tab === "all" || tab === "support")) await readTickets(owner, through);
  await readNotifications(owner, tab, id, through);
}
