import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { Owner } from "./order-history.server";
import { inspectImage } from "./support-image";
import {
  MAX_PHOTO_BYTES,
  rawDetailSchema,
  ticketListSchema,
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

export const PHOTO_BUCKET = "support-attachments";
/** Photos chosen but never sent are cleared after this long, the next time their owner uploads. */
const PENDING_TTL_MS = 60 * 60 * 1000;
const MAX_PENDING = 9;
const LINK_SECONDS = 300;

// The generated types mark every argument as required; the database accepts null for the absent owner half.
const who = (o: Owner) => ({ p_user: o.userId as string, p_guest: o.guestToken as string });
const known = (o: Owner) => Boolean(o.userId) !== Boolean(o.guestToken);
const mine = <T extends { eq: (c: string, v: string) => T; is: (c: string, v: null) => T }>(q: T, o: Owner): T =>
  o.userId ? q.eq("user_id", o.userId) : q.is("user_id", null).eq("guest_token", o.guestToken ?? "");
/** The database refuses input that does not fit the order or the rules with this code. */
const refused = (e: { code?: string }) => e.code === "22023" || e.code === "23505" || e.code === "22P02";

/** The browser reaches storage through its own address for the backend. */
function forBrowser(signedUrl: string): string {
  const internal = process.env["SUPABASE_URL"];
  const browser: string | undefined = import.meta.env["VITE_SUPABASE_URL"];
  return internal && browser ? signedUrl.replace(internal, browser) : signedUrl;
}

/** Checks a chosen photo on the server and keeps it privately until it is sent with a message. */
export async function uploadPhoto(owner: Owner, file: File): Promise<UploadResult> {
  if (!known(owner)) return { ok: false, error: "failed" };
  if (file.size > MAX_PHOTO_BYTES) return { ok: false, error: "too_large" };
  const image = inspectImage(new Uint8Array(await file.arrayBuffer()));
  if (!image) return { ok: false, error: "unsupported" };

  const waiting = await mine(
    supabaseAdmin.from("support_attachments").select("id, object_path, created_at").is("message_id", null),
    owner,
  ).limit(50);
  if (waiting.error) return { ok: false, error: "failed" };
  const stale = waiting.data.filter((a) => Date.now() - Date.parse(a.created_at) > PENDING_TTL_MS);
  if (stale.length > 0) {
    await supabaseAdmin.storage.from(PHOTO_BUCKET).remove(stale.map((a) => a.object_path));
    await supabaseAdmin.from("support_attachments").delete().in("id", stale.map((a) => a.id)).is("message_id", null);
  }
  if (waiting.data.length - stale.length >= MAX_PENDING) return { ok: false, error: "too_many" };

  const id = crypto.randomUUID();
  const path = `${id}.${image.mime === "image/jpeg" ? "jpg" : image.mime === "image/png" ? "png" : "webp"}`;
  const stored = await supabaseAdmin.storage.from(PHOTO_BUCKET).upload(path, image.bytes, { contentType: image.mime });
  if (stored.error) {
    console.error("support photo upload failed", stored.error);
    return { ok: false, error: "failed" };
  }
  const row = await supabaseAdmin.from("support_attachments").insert({
    id,
    user_id: owner.userId,
    guest_token: owner.userId ? null : owner.guestToken,
    object_path: path,
    mime: image.mime,
    size_bytes: image.bytes.length,
    width: image.width,
    height: image.height,
  });
  if (row.error) {
    console.error("support photo record failed", row.error);
    await supabaseAdmin.storage.from(PHOTO_BUCKET).remove([path]);
    return { ok: false, error: "failed" };
  }
  return { ok: true, id };
}

/** Removes a photo the owner chose but has not sent. Sent photos stay with their message. */
export async function removePhoto(owner: Owner, id: string): Promise<boolean> {
  if (!known(owner)) return false;
  const found = await mine(
    supabaseAdmin.from("support_attachments").select("id, object_path").eq("id", id).is("message_id", null),
    owner,
  ).maybeSingle();
  if (found.error || !found.data) return false;
  await supabaseAdmin.storage.from(PHOTO_BUCKET).remove([found.data.object_path]);
  const gone = await supabaseAdmin.from("support_attachments").delete().eq("id", id).is("message_id", null);
  return !gone.error;
}

export async function submitTicket(
  owner: Owner,
  input: {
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
  },
): Promise<SubmitResult> {
  if (!known(owner)) return { ok: false, error: "failed" };
  const { data, error } = await supabaseAdmin.rpc("support_submit_ticket", {
    ...who(owner),
    p_request_id: input.requestId,
    p_category: input.category,
    p_subject: input.subject,
    p_body: input.body,
    p_order_id: input.orderId as string,
    p_items: input.items,
    p_resolution: input.resolution as string,
    p_attachments: input.attachments,
    p_parent: input.parent as string,
    p_force: input.force,
  });
  if (error) {
    if (refused(error)) return { ok: false, error: "invalid" };
    console.error("support_submit_ticket failed", error);
    return { ok: false, error: "failed" };
  }
  const r = data as { status?: string; id?: string; reference?: string } | null;
  if (r?.status === "saved" && r.id && r.reference) return { ok: true, id: r.id, reference: r.reference };
  if (r?.status === "existing" && r.id && r.reference) {
    return { ok: false, error: "existing", id: r.id, reference: r.reference };
  }
  if (r?.status === "not_found" || r?.status === "parent_open") return { ok: false, error: r.status };
  return { ok: false, error: "failed" };
}

export async function addMessage(
  owner: Owner,
  input: { ticketId: string; requestId: string; body: string; attachments: string[]; reopen: boolean },
): Promise<MessageResult> {
  if (!known(owner)) return { ok: false, error: "failed" };
  const { data, error } = await supabaseAdmin.rpc("support_add_message", {
    ...who(owner),
    p_ticket: input.ticketId,
    p_request_id: input.requestId,
    p_body: input.body,
    p_attachments: input.attachments,
    p_reopen: input.reopen,
  });
  if (error) {
    if (refused(error)) return { ok: false, error: "invalid" };
    console.error("support_add_message failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "saved" || data === "reopened") return { ok: true, reopened: data === "reopened" };
  if (data === "closed" || data === "resolved" || data === "too_late" || data === "not_resolved" || data === "not_found") {
    return { ok: false, error: data };
  }
  return { ok: false, error: "failed" };
}

export async function closeTicket(owner: Owner, ticketId: string, action: "withdraw" | "confirm"): Promise<CloseResult> {
  if (!known(owner)) return { ok: false, error: "failed" };
  const { data, error } = await supabaseAdmin.rpc("support_close_ticket", {
    ...who(owner),
    p_ticket: ticketId,
    p_action: action,
  });
  if (error) {
    console.error("support_close_ticket failed", error);
    return { ok: false, error: "failed" };
  }
  if (data === "saved") return { ok: true };
  if (data === "closed" || data === "not_allowed" || data === "not_found") return { ok: false, error: data };
  return { ok: false, error: "failed" };
}

/** Records that the customer has seen the conversation up to one message they were shown. */
export async function markRead(owner: Owner, ticketId: string, messageId: string): Promise<boolean> {
  if (!known(owner)) return false;
  const { error } = await supabaseAdmin.rpc("support_mark_read", { ...who(owner), p_ticket: ticketId, p_message: messageId });
  if (error) console.error("support_mark_read failed", error);
  return !error;
}

export async function listTickets(
  owner: Owner,
  filter: TicketFilter,
  cursor: TicketCursor | null,
  limit: number,
): Promise<TicketList> {
  if (!known(owner)) return { items: [], unread: 0, unreadTickets: 0, total: 0, now: new Date().toISOString() };
  const { data, error } = await supabaseAdmin.rpc("support_ticket_list", {
    ...who(owner),
    p_filter: filter,
    p_before: cursor?.at as string,
    p_before_id: cursor?.id as string,
    p_limit: limit,
  });
  if (error) {
    console.error("support_ticket_list failed", error);
    throw new Error("Could not load your enquiries");
  }
  return ticketListSchema.parse(data);
}

/**
 * One enquiry with a page of its conversation, or null unless it is the caller's own. Photos come
 * back as short-lived private links made only after that ownership check.
 */
export async function ticketDetail(
  owner: Owner,
  ticketId: string,
  cursor: TicketCursor | null,
  limit: number,
): Promise<TicketDetail | null> {
  if (!known(owner)) return null;
  const { data, error } = await supabaseAdmin.rpc("support_ticket_detail", {
    ...who(owner),
    p_ticket: ticketId,
    p_before: cursor?.at as string,
    p_before_id: cursor?.id as string,
    p_limit: limit,
  });
  if (error) {
    console.error("support_ticket_detail failed", error);
    throw new Error("Could not load the enquiry");
  }
  if (data === null) return null;
  const raw = rawDetailSchema.parse(data);
  const paths = raw.messages.flatMap((m) => m.photos.map((p) => p.path));
  const links = new Map<string, string>();
  if (paths.length > 0) {
    const signed = await supabaseAdmin.storage.from(PHOTO_BUCKET).createSignedUrls(paths, LINK_SECONDS);
    if (signed.error) console.error("support photo links failed", signed.error);
    for (const s of signed.data ?? []) {
      if (s.path && s.signedUrl) links.set(s.path, forBrowser(s.signedUrl));
    }
  }
  return {
    ...raw,
    messages: raw.messages.map((m) => ({
      ...m,
      photos: m.photos.map((p) => ({ id: p.id, width: p.width, height: p.height, url: links.get(p.path) ?? null })),
    })),
  };
}

/**
 * A new short-lived link to one sent photo, for when the first one has run out; null unless the
 * photo is the caller's own. It lasts no longer than the first.
 */
export async function photoLink(owner: Owner, id: string): Promise<string | null> {
  if (!known(owner)) return null;
  const found = await mine(
    supabaseAdmin
      .from("support_attachments")
      .select("object_path")
      .eq("id", id)
      .not("message_id", "is", null),
    owner,
  ).maybeSingle();
  if (found.error) {
    console.error("support photo lookup failed", found.error);
    throw new Error("Could not load the photo");
  }
  if (!found.data) return null;
  const signed = await supabaseAdmin.storage
    .from(PHOTO_BUCKET)
    .createSignedUrl(found.data.object_path, LINK_SECONDS);
  if (signed.error) {
    console.error("support photo link failed", signed.error);
    throw new Error("Could not load the photo");
  }
  return forBrowser(signed.data.signedUrl);
}

/** General feedback: saved and acknowledged, with no conversation and no status. */
export async function submitFeedback(
  owner: Owner,
  input: { requestId: string; topic: FeedbackTopic; body: string },
): Promise<boolean> {
  if (!known(owner)) return false;
  const { data, error } = await supabaseAdmin.rpc("support_submit_feedback", {
    ...who(owner),
    p_request_id: input.requestId,
    p_topic: input.topic,
    p_body: input.body,
  });
  if (error) console.error("support_submit_feedback failed", error);
  return !error && data === "saved";
}
