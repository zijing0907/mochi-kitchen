import { beforeEach, describe, expect, it, vi } from "vitest";

import { markNoticesRead, markTicketRead } from "@/lib/support-read.server";
import { photoLink, ticketDetail } from "@/lib/support.server";

// The server's own steps, against a stand-in that answers the way the café's SQL functions do. Nothing
// here reaches a database: whether the SQL itself is right is for the integration tests.

type Message = { id: string; ticket_id: string; author: string; created_at: string };
type Enquiry = { id: string; owner: string; readAt: string };
type Notice = { id: string; owner: string; category: string; ticketId: string | null; at: string };
type Photo = { id: string; owner: string; object_path: string; message_id: string | null };

const db = vi.hoisted(() => ({
  enquiries: [] as Enquiry[],
  messages: [] as Message[],
  notices: [] as (Notice & { readAt: string | null })[],
  photos: [] as Photo[],
  /** SQL functions, tables or "storage" that do not work right now. */
  broken: new Set<string>(),
  /** Every private link that was made, and for how long it works. */
  links: [] as { path: string; seconds: number }[],
}));

vi.mock("@/integrations/supabase/client.server", () => {
  type Args = Record<string, string | number | null>;
  const caller = (a: Args) => (a["p_user"] ? `member:${a["p_user"]}` : `guest:${a["p_guest"]}`);
  const unreadIn = (e: Enquiry) =>
    db.messages.filter(
      (m) => m.ticket_id === e.id && m.author === "staff" && m.created_at > e.readAt,
    ).length;
  /** Newest first, from the last one the caller already has. */
  const page = <Row extends { id: string; at: string }>(rows: Row[], a: Args) =>
    rows
      .sort((x, y) => y.at.localeCompare(x.at) || y.id.localeCompare(x.id))
      .filter((r) => {
        const [at, id] = [a["p_before"] as string | null, a["p_before_id"] as string | null];
        return !at || r.at < at || (r.at === at && r.id < (id ?? ""));
      })
      .slice(0, Math.min(Number(a["p_limit"]), 51));

  const functions: Record<string, (a: Args) => unknown> = {
    support_mark_read(a) {
      const message = db.messages.find((m) => m.id === a["p_message"]);
      const enquiry = db.enquiries.find((e) => e.id === a["p_ticket"] && e.owner === caller(a));
      if (!enquiry || message?.ticket_id !== enquiry.id) return null;
      if (enquiry.readAt < message.created_at) enquiry.readAt = message.created_at;
      return null;
    },
    support_ticket_list(a) {
      const mine = db.enquiries
        .filter((e) => e.owner === caller(a))
        .map((e) => ({
          id: e.id,
          reference: "SUP",
          category: "other",
          subject: "",
          status: "submitted",
          at: db.messages.filter((m) => m.ticket_id === e.id).at(-1)?.created_at ?? e.readAt,
          createdAt: e.readAt,
          unread: unreadIn(e),
          order: null,
          preview: null,
        }));
      const unreadTickets = mine.filter((e) => e.unread > 0).length;
      const unread = mine.reduce((sum, e) => sum + e.unread, 0);
      return { items: page(mine, a), unread, unreadTickets, total: mine.length, now: NOW };
    },
    notification_feed(a) {
      const mine = db.notices.filter((n) => n.owner === caller(a));
      const unread = (category?: string) =>
        mine.filter((n) => n.readAt === null && (!category || n.category === category)).length;
      const rows = mine
        .filter((n) => a["p_tab"] === "all" || n.category === a["p_tab"])
        .map((n) => ({
          id: n.id,
          category: n.category,
          event_type: "support_reply",
          payload: n.ticketId ? { ticketId: n.ticketId } : {},
          read_at: n.readAt,
          at: n.at,
          expires_at: "2027-01-01T00:00:00+00:00",
          announcement: false,
        }));
      return {
        items: page(rows, a),
        counts: {
          all: unread(),
          orders: unread("orders"),
          rewards: 0,
          promotions: 0,
          support: unread("support"),
        },
        now: NOW,
        nextCheck: null,
        expiresNext: null,
      };
    },
    read_notifications(a) {
      for (const n of db.notices) {
        if (n.owner !== caller(a) || n.at > String(a["p_through"])) continue;
        if (a["p_tab"] !== "all" && n.category !== a["p_tab"]) continue;
        if (a["p_id"] === null || a["p_id"] === n.id) n.readAt ??= NOW;
      }
      return null;
    },
    support_ticket_detail: (a) => ({
      ticket: {
        id: a["p_ticket"],
        reference: "SUP",
        category: "other",
        subject: "",
        status: "submitted",
        createdAt: NOW,
        resolvedAt: null,
        closedAt: null,
        closeReason: null,
        resolution: null,
        preferred: null,
        readAt: NOW,
        reopenUntil: null,
        unread: 0,
        parent: null,
        followUps: [],
      },
      order: null,
      items: [],
      events: [],
      messages: [
        {
          id: "m",
          author: "customer",
          body: "",
          at: NOW,
          photos: [{ id: "p", width: 1, height: 1, path: "mine.jpg" }],
        },
      ],
      now: NOW,
    }),
  };

  /** Just enough of a table: it keeps the rows that fit, as the real one would. */
  const from = (table: string) => {
    type Row = Record<string, unknown>;
    let rows: Row[] =
      table === "support_messages"
        ? [...db.messages]
        : db.photos.map(({ owner, ...photo }) => ({
            ...photo,
            user_id: owner.startsWith("member:") ? owner.slice(7) : null,
            guest_token: owner.startsWith("guest:") ? owner.slice(6) : null,
          }));
    const newest: string[] = [];
    const error = db.broken.has(table) ? { message: "not working" } : null;
    const answer = () => {
      const by = (row: Row) => newest.map((column) => String(row[column])).join("|");
      if (newest.length > 0) rows.sort((x, y) => by(y).localeCompare(by(x)));
      return rows;
    };
    const keep = (fits: (row: Row) => boolean) => {
      rows = rows.filter(fits);
      return query;
    };
    const query = {
      select: () => query,
      eq: (column: string, value: unknown) => keep((row) => row[column] === value),
      is: (column: string, value: unknown) => keep((row) => row[column] === value),
      not: (column: string, _: string, value: unknown) => keep((row) => row[column] !== value),
      lte: (column: string, value: string) => keep((row) => String(row[column]) <= value),
      order: (column: string) => {
        newest.push(column);
        return query;
      },
      limit: async (n: number) => ({ data: error ? null : answer().slice(0, n), error }),
      maybeSingle: async () => ({ data: error ? null : (answer()[0] ?? null), error }),
    };
    return query;
  };

  const link = (path: string, seconds: number) => {
    db.links.push({ path, seconds });
    return `https://photos.test/${path}?link=${db.links.length}`;
  };
  const error = { message: "not working" };
  return {
    supabaseAdmin: {
      rpc: async (name: string, args: Args) =>
        db.broken.has(name)
          ? { data: null, error }
          : { data: functions[name]?.(args) ?? null, error: null },
      from,
      storage: {
        from: () => ({
          createSignedUrl: async (path: string, seconds: number) =>
            db.broken.has("storage")
              ? { data: null, error }
              : { data: { signedUrl: link(path, seconds) }, error: null },
          createSignedUrls: async (paths: string[], seconds: number) => ({
            data: paths.map((path) => ({ path, signedUrl: link(path, seconds) })),
            error: null,
          }),
        }),
      },
    },
  };
});

const NOW = "2026-06-15T04:00:00+00:00";
const MEI = "99999999-9999-4999-8999-999999999999";
const GUEST = "88888888-8888-4888-8888-888888888888";
const mei = { userId: MEI, guestToken: null };
const guest = { userId: null, guestToken: GUEST };

let made = 0;
const newId = (kind: string) => `${kind}${String(++made).padStart(4, "0")}`;
const time = (minute: number) => new Date(Date.UTC(2026, 5, 15, 2, minute)).toISOString();
/** An enquiry with the customer's message, answered by the café at this minute; and the notice about it. */
const answered = (owner: string, minute: number) => {
  const id = newId("enquiry");
  db.enquiries.push({ id, owner, readAt: time(0) });
  db.messages.push({ id: newId("m"), ticket_id: id, author: "customer", created_at: time(0) });
  const reply = reach(id, owner, minute);
  return { id, reply };
};
/** The café writes in an enquiry: a message, and a notice about it. */
const reach = (ticket: string, owner: string, minute: number) => {
  const id = newId("m");
  db.messages.push({ id, ticket_id: ticket, author: "staff", created_at: time(minute) });
  db.notices.push({
    id: newId("notice"),
    owner,
    category: "support",
    ticketId: ticket,
    at: time(minute),
    readAt: null,
  });
  return id;
};
const orderNotice = (owner: string, minute: number) =>
  db.notices.push({
    id: newId("notice"),
    owner,
    category: "orders",
    ticketId: null,
    at: time(minute),
    readAt: null,
  });
const unreadNotices = (about?: string | null) =>
  db.notices.filter((n) => n.readAt === null && (about === undefined || n.ticketId === about))
    .length;
/** Enquiries that still count as having an unread reply. */
const unreadEnquiries = () =>
  db.enquiries
    .filter((e) =>
      db.messages.some(
        (m) => m.ticket_id === e.id && m.author === "staff" && m.created_at > e.readAt,
      ),
    )
    .map((e) => e.id);

beforeEach(() => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  for (const table of [db.enquiries, db.messages, db.notices, db.photos, db.links]) {
    table.length = 0;
  }
  db.broken.clear();
  made = 0;
});

describe("reading an enquiry", () => {
  it.each([
    ["a member", mei, `member:${MEI}`],
    ["a guest", guest, `guest:${GUEST}`],
  ])("marks the reply and its notice as read for %s, and nothing else", async (_, who, owner) => {
    const one = answered(owner, 10);
    const other = answered(owner, 11);
    orderNotice(owner, 12);
    const stranger = answered("guest:someone-else", 13);

    expect(await markTicketRead(who, one.id, one.reply, NOW)).toBe(true);
    expect(unreadEnquiries()).toEqual([other.id, stranger.id]);
    expect(unreadNotices(one.id)).toBe(0);
    expect(unreadNotices()).toBe(3);
  });

  it("leaves a reply that came after the customer looked", async () => {
    const one = answered(`member:${MEI}`, 10);
    reach(one.id, `member:${MEI}`, 20);
    await markTicketRead(mei, one.id, one.reply, time(15));
    expect(unreadEnquiries()).toEqual([one.id]);
    expect(unreadNotices(one.id)).toBe(1);
  });

  it("finds the notice behind a long list of newer ones", async () => {
    const old = answered(`member:${MEI}`, 1);
    for (let i = 0; i < 120; i++) answered(`member:${MEI}`, 2 + Math.floor(i / 3));
    expect(await markTicketRead(mei, old.id, old.reply, NOW)).toBe(true);
    expect(unreadNotices(old.id)).toBe(0);
    expect(unreadNotices()).toBe(120);
  });

  it.each(["support_mark_read", "notification_feed", "read_notifications"])(
    "says that it is not done when %s does not work, so it is asked again",
    async (what) => {
      const one = answered(`member:${MEI}`, 10);
      db.broken.add(what);
      expect(await markTicketRead(mei, one.id, one.reply, NOW)).toBe(false);

      db.broken.clear();
      expect(await markTicketRead(mei, one.id, one.reply, NOW)).toBe(true);
      expect([unreadEnquiries(), unreadNotices()]).toEqual([[], 0]);
    },
  );

  it("does nothing with an enquiry of someone else", async () => {
    const theirs = answered(`guest:${GUEST}`, 10);
    await markTicketRead(mei, theirs.id, theirs.reply, NOW);
    expect(unreadEnquiries()).toEqual([theirs.id]);
    expect(unreadNotices(theirs.id)).toBe(1);
  });
});

describe("Mark all as read", () => {
  it.each(["all", "support"] as const)("in %s covers the enquiries too", async (tab) => {
    // More than the list gives at once.
    for (let i = 0; i < 60; i++) answered(`member:${MEI}`, 1 + Math.floor(i / 4));
    const stranger = answered(`guest:${GUEST}`, 10);
    orderNotice(`member:${MEI}`, 30);

    await markNoticesRead(mei, tab, null, NOW);
    expect(unreadEnquiries()).toEqual([stranger.id]);
    expect(unreadNotices(null)).toBe(tab === "all" ? 0 : 1);
    expect(unreadNotices(stranger.id)).toBe(1);
    expect(unreadNotices()).toBe(tab === "all" ? 1 : 2);
  });

  it("leaves what came after the page was shown", async () => {
    const one = answered(`member:${MEI}`, 10);
    reach(one.id, `member:${MEI}`, 20);
    await markNoticesRead(mei, "all", null, time(15));
    expect(unreadEnquiries()).toEqual([one.id]);
    expect(unreadNotices()).toBe(1);
  });

  it("in Orders leaves the enquiries alone, and so does opening one notice", async () => {
    const one = answered(`member:${MEI}`, 10);
    orderNotice(`member:${MEI}`, 11);
    await markNoticesRead(mei, "orders", null, NOW);
    expect([unreadEnquiries(), unreadNotices()]).toEqual([[one.id], 1]);
    await markNoticesRead(mei, "all", db.notices[0]?.id ?? "", NOW);
    expect([unreadEnquiries(), unreadNotices()]).toEqual([[one.id], 0]);
  });

  it("leaves the notices unread when the enquiries could not be saved, so it can be tried again", async () => {
    const one = answered(`member:${MEI}`, 10);
    db.broken.add("support_mark_read");
    await expect(markNoticesRead(mei, "all", null, NOW)).rejects.toThrow();
    expect([unreadEnquiries(), unreadNotices()]).toEqual([[one.id], 1]);
  });
});

describe("a new link to a sent photo", () => {
  const photo = (owner: string, over: Partial<Photo> = {}) => {
    const id = newId("photo");
    db.photos.push({ id, owner, object_path: `${id}.jpg`, message_id: "m1", ...over });
    return id;
  };

  it("is made for the customer who sent it, member or guest, and works for five minutes", async () => {
    const [hers, theirs] = [photo(`member:${MEI}`), photo(`guest:${GUEST}`)];
    expect(await photoLink(mei, hers)).toContain(`${hers}.jpg`);
    expect(await photoLink(guest, theirs)).toContain(`${theirs}.jpg`);
    expect(db.links.map((made) => made.seconds)).toEqual([300, 300]);

    // No longer than the ones that come with the enquiry.
    await ticketDetail(mei, "enquiry", null, 31);
    expect(db.links.at(-1)).toEqual({ path: "mine.jpg", seconds: 300 });
  });

  it("is never the old one again", async () => {
    const id = photo(`member:${MEI}`);
    expect(await photoLink(mei, id)).not.toBe(await photoLink(mei, id));
  });

  it("is not made for anyone else, nor for a photo that was never sent", async () => {
    const hers = photo(`member:${MEI}`);
    const unsent = photo(`member:${MEI}`, { message_id: null });
    expect(await photoLink(guest, hers)).toBeNull();
    expect(await photoLink({ userId: GUEST, guestToken: null }, hers)).toBeNull();
    expect(await photoLink({ userId: null, guestToken: null }, hers)).toBeNull();
    expect(await photoLink({ userId: MEI, guestToken: GUEST }, hers)).toBeNull();
    expect(await photoLink(mei, unsent)).toBeNull();
    expect(await photoLink(mei, "no-such-photo")).toBeNull();
    expect(db.links).toEqual([]);
  });

  it.each(["support_attachments", "storage"])(
    "is a failure, not a missing photo, when %s does not work",
    async (what) => {
      const id = photo(`member:${MEI}`);
      db.broken.add(what);
      await expect(photoLink(mei, id)).rejects.toThrow("Could not load the photo");
    },
  );
});
