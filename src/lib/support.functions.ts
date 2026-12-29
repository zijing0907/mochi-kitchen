import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  CATEGORIES,
  FEEDBACK_TOPICS,
  MAX_MESSAGE,
  MAX_PHOTOS,
  MIN_DESCRIPTION,
  RESOLUTIONS,
  TICKET_FILTERS,
} from "./support";
import { limited } from "./guest-limits.server";
import { markTicketRead } from "./support-read.server";
import {
  addMessage,
  closeTicket,
  listTickets,
  photoLink,
  removePhoto,
  submitFeedback,
  submitTicket,
  ticketDetail,
  uploadPhoto,
} from "./support.server";

const guest = { guestToken: z.string().uuid() };
const member = (userId: string) => ({ userId, guestToken: null });
const visitor = (guestToken: string) => ({ userId: null, guestToken });
const photos = z.array(z.string().uuid()).max(MAX_PHOTOS);
const cursor = z.object({ at: z.string().datetime({ offset: true }), id: z.string().uuid() }).nullable();

const ticketFields = {
  requestId: z.string().uuid(),
  category: z.enum(CATEGORIES),
  subject: z.string().trim().min(1).max(120),
  body: z.string().trim().min(MIN_DESCRIPTION).max(MAX_MESSAGE),
  orderId: z.string().uuid().nullable(),
  items: z
    .array(z.object({ orderId: z.string().uuid(), line: z.number().int().min(0).max(199), qty: z.number().int().min(1).max(99) }))
    .max(30),
  resolution: z.enum(RESOLUTIONS).nullable(),
  attachments: photos,
  parent: z.string().uuid().nullable(),
  force: z.boolean(),
};
/** A member sends an enquiry about their own order, visit or account. */
export const sendTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(ticketFields).parse(d))
  .handler(({ data, context }) => submitTicket(member(context.userId), data));
/** A guest sends an enquiry. Needs the browser's private code. */
export const sendGuestTicket = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...ticketFields, ...guest }).parse(d))
  .handler(({ data }) =>
    limited("support", data, () => submitTicket(visitor(data.guestToken), data)),
  );

const messageFields = {
  ticketId: z.string().uuid(),
  requestId: z.string().uuid(),
  body: z.string().trim().min(1).max(MAX_MESSAGE),
  attachments: photos,
  reopen: z.boolean(),
};
export const sendTicketMessage = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(messageFields).parse(d))
  .handler(({ data, context }) => addMessage(member(context.userId), data));
export const sendGuestTicketMessage = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...messageFields, ...guest }).parse(d))
  .handler(({ data }) =>
    limited("support", data, () => addMessage(visitor(data.guestToken), data)),
  );

const closeFields = { ticketId: z.string().uuid(), action: z.enum(["withdraw", "confirm"]) };
export const closeMyTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(closeFields).parse(d))
  .handler(({ data, context }) => closeTicket(member(context.userId), data.ticketId, data.action));
export const closeGuestTicket = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...closeFields, ...guest }).parse(d))
  .handler(({ data }) => closeTicket(visitor(data.guestToken), data.ticketId, data.action));

const readFields = {
  ticketId: z.string().uuid(),
  messageId: z.string().uuid(),
  through: z.string().datetime({ offset: true }),
};
/** The customer has the enquiry on screen: its replies and the notices about it count as read. */
export const readTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(readFields).parse(d))
  .handler(({ data, context }) =>
    markTicketRead(member(context.userId), data.ticketId, data.messageId, data.through),
  );
export const readGuestTicket = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...readFields, ...guest }).parse(d))
  .handler(({ data }) =>
    markTicketRead(visitor(data.guestToken), data.ticketId, data.messageId, data.through),
  );

const listFields = { filter: z.enum(TICKET_FILTERS), cursor, limit: z.number().int().min(0).max(51) };
export const getTickets = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(listFields).parse(d))
  .handler(({ data, context }) => listTickets(member(context.userId), data.filter, data.cursor, data.limit));
export const getGuestTickets = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...listFields, ...guest }).parse(d))
  .handler(({ data }) => listTickets(visitor(data.guestToken), data.filter, data.cursor, data.limit));

const detailFields = { ticketId: z.string().uuid(), cursor, limit: z.number().int().min(1).max(51) };
export const getTicket = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(detailFields).parse(d))
  .handler(({ data, context }) => ticketDetail(member(context.userId), data.ticketId, data.cursor, data.limit));
export const getGuestTicket = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...detailFields, ...guest }).parse(d))
  .handler(({ data }) => ticketDetail(visitor(data.guestToken), data.ticketId, data.cursor, data.limit));

const feedbackFields = {
  requestId: z.string().uuid(),
  topic: z.enum(FEEDBACK_TOPICS),
  body: z.string().trim().min(MIN_DESCRIPTION).max(1000),
};
export const sendFeedback = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(feedbackFields).parse(d))
  .handler(({ data, context }) => submitFeedback(member(context.userId), data));
export const sendGuestFeedback = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...feedbackFields, ...guest }).parse(d))
  .handler(({ data }) =>
    limited("support", data, () => submitFeedback(visitor(data.guestToken), data)),
  );

function photoForm(d: unknown): { file: File; guestToken: unknown } {
  if (!(d instanceof FormData)) throw new Error("Invalid upload");
  const file = d.get("file");
  if (!(file instanceof File)) throw new Error("Invalid upload");
  return { file, guestToken: d.get("guestToken") };
}
/** A member's chosen photo, checked and kept privately until it is sent with a message. */
export const uploadTicketPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => ({ file: photoForm(d).file }))
  .handler(({ data, context }) => uploadPhoto(member(context.userId), data.file));
export const uploadGuestTicketPhoto = createServerFn({ method: "POST" })
  .inputValidator((d) => {
    const form = photoForm(d);
    return { file: form.file, guestToken: z.string().uuid().parse(form.guestToken) };
  })
  .handler(({ data }) =>
    limited("photo", { guestToken: data.guestToken }, () =>
      uploadPhoto(visitor(data.guestToken), data.file),
    ),
  );

const photoFields = { id: z.string().uuid() };
export const removeTicketPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(photoFields).parse(d))
  .handler(({ data, context }) => removePhoto(member(context.userId), data.id));
export const removeGuestTicketPhoto = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...photoFields, ...guest }).parse(d))
  .handler(({ data }) => removePhoto(visitor(data.guestToken), data.id));
/** A fresh short-lived link to one of the member's own sent photos. */
export const getTicketPhoto = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object(photoFields).parse(d))
  .handler(({ data, context }) => photoLink(member(context.userId), data.id));
export const getGuestTicketPhoto = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ...photoFields, ...guest }).parse(d))
  .handler(({ data }) => photoLink(visitor(data.guestToken), data.id));
