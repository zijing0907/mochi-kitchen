import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LiveTopics, ORDERS_EVENT, RING_WINDOW_MS, type LiveStatus } from "@/lib/live-topics";

/** A stand-in for the live connection: records joins and lets the test drive status and signals. */
function fakeRealtime() {
  const channels: {
    name: string;
    isPrivate: boolean;
    event: string;
    events: string[];
    callbacks: Record<string, () => void>;
    removed: boolean;
    status: (s: string) => void;
    ring: () => void;
  }[] = [];
  const client = {
    channel(name: string, options: { config: { private: boolean } }) {
      const record = {
        name,
        isPrivate: options.config.private,
        event: "",
        events: [] as string[],
        callbacks: {} as Record<string, () => void>,
        removed: false,
        status: (_: string) => {},
        ring: () => {},
      };
      channels.push(record);
      const channel = {
        record,
        on(_type: "broadcast", filter: { event: string }, callback: () => void) {
          record.event ||= filter.event;
          record.events.push(filter.event);
          record.callbacks[filter.event] = callback;
          record.ring = callback;
          return channel;
        },
        subscribe(callback: (s: string) => void) {
          record.status = callback;
          return channel;
        },
      };
      return channel;
    },
    removeChannel(channel: never) {
      const record = (channel as { record: (typeof channels)[number] }).record;
      record.removed = true;
      // The real client reports CLOSED for a channel it was asked to remove.
      record.status("CLOSED");
    },
  };
  const open = () => channels.filter((c) => !c.removed);
  return { client, channels, open };
}

function listener() {
  const rings: string[] = [];
  const statuses: LiveStatus[] = [];
  return {
    rings,
    statuses,
    onRing: (reason: string) => void rings.push(reason),
    onStatus: (status: LiveStatus) => void statuses.push(status),
  };
}

describe("live order signals", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("joins a private topic once, however many listeners there are", () => {
    const rt = fakeRealtime();
    const topics = new LiveTopics(rt.client);
    const a = listener();
    const b = listener();
    const stopA = topics.subscribe("staff-orders", a);
    const stopB = topics.subscribe("staff-orders", b);

    expect(rt.channels).toHaveLength(1);
    expect(rt.channels[0]).toMatchObject({ name: "staff-orders", isPrivate: true });
    expect(rt.channels[0]?.event).toBe(ORDERS_EVENT);
    expect(rt.channels[0]?.events).toEqual([ORDERS_EVENT, "notifications_changed"]);

    stopA();
    expect(rt.open()).toHaveLength(1);
    stopB();
    stopB();
    expect(rt.open()).toHaveLength(0);
    expect(topics.size).toBe(0);
  });

  it("delivers several signals that arrive together as one update", () => {
    const rt = fakeRealtime();
    const topics = new LiveTopics(rt.client);
    const a = listener();
    topics.subscribe("staff-orders", a);
    rt.channels[0]?.status("SUBSCRIBED");
    a.rings.length = 0;

    rt.channels[0]?.ring();
    rt.channels[0]?.ring();
    rt.channels[0]?.ring();
    expect(a.rings).toEqual([]);
    vi.advanceTimersByTime(RING_WINDOW_MS);
    expect(a.rings).toEqual(["event"]);

    rt.channels[0]?.ring();
    vi.advanceTimersByTime(RING_WINDOW_MS);
    expect(a.rings).toEqual(["event", "event"]);
  });

  it("reports down when the connection fails, so the 20-second check takes over, then reconnects", () => {
    const rt = fakeRealtime();
    const topics = new LiveTopics(rt.client);
    const a = listener();
    topics.subscribe("member-orders:u1", a);
    expect(a.statuses).toEqual(["connecting"]);

    rt.channels[0]?.status("SUBSCRIBED");
    expect(a.statuses).toEqual(["connecting", "live"]);
    expect(a.rings).toEqual(["joined"]);

    rt.channels[0]?.status("CHANNEL_ERROR");
    expect(a.statuses.at(-1)).toBe("down");
    expect(rt.channels[0]?.removed).toBe(true);
    expect(rt.open()).toHaveLength(0);

    // First retry after one second, on a fresh channel, never two at once.
    vi.advanceTimersByTime(999);
    expect(rt.channels).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(rt.channels).toHaveLength(2);
    expect(rt.open()).toHaveLength(1);

    rt.channels[1]?.status("SUBSCRIBED");
    expect(a.statuses.at(-1)).toBe("live");
    // Signals may have been missed while away, so listeners are told to reload.
    expect(a.rings).toEqual(["joined", "resumed"]);
  });

  it("waits longer between failed retries and ignores an old channel's late messages", () => {
    const rt = fakeRealtime();
    const topics = new LiveTopics(rt.client);
    const a = listener();
    topics.subscribe("staff-orders", a);

    rt.channels[0]?.status("TIMED_OUT");
    vi.advanceTimersByTime(1_000);
    rt.channels[1]?.status("CHANNEL_ERROR");
    vi.advanceTimersByTime(1_999);
    expect(rt.channels).toHaveLength(2);
    vi.advanceTimersByTime(1);
    expect(rt.channels).toHaveLength(3);

    // The first, removed channel speaks up late: nothing changes and nothing is delivered.
    rt.channels[0]?.status("SUBSCRIBED");
    rt.channels[0]?.ring();
    vi.advanceTimersByTime(RING_WINDOW_MS);
    expect(a.statuses.at(-1)).toBe("down");
    expect(a.rings).toEqual([]);
    expect(rt.open()).toHaveLength(1);
  });

  it("retries at once when asked, and stops retrying after the last listener leaves", () => {
    const rt = fakeRealtime();
    const topics = new LiveTopics(rt.client);
    const a = listener();
    const stop = topics.subscribe("staff-orders", a);

    rt.channels[0]?.status("CHANNEL_ERROR");
    topics.retryNow();
    expect(rt.channels).toHaveLength(2);
    vi.advanceTimersByTime(60_000);
    expect(rt.channels).toHaveLength(2);

    rt.channels[1]?.status("CHANNEL_ERROR");
    stop();
    vi.advanceTimersByTime(60_000);
    expect(rt.channels).toHaveLength(2);
    expect(rt.open()).toHaveLength(0);
  });
});

describe("notification and order topic sharing",()=>{
 beforeEach(()=>vi.useFakeTimers());afterEach(()=>vi.useRealTimers());
 it("coalesces both signal types without another subscription",()=>{
  const rt=fakeRealtime(),topics=new LiveTopics(rt.client),a=listener(),b=listener();
  topics.subscribe("member-orders:test",a);topics.subscribe("member-orders:test",b);
  const ch=rt.channels[0];ch?.status("SUBSCRIBED");vi.advanceTimersByTime(RING_WINDOW_MS);a.rings.length=0;b.rings.length=0;
  ch?.callbacks["orders_changed"]?.();ch?.callbacks["notifications_changed"]?.();vi.advanceTimersByTime(RING_WINDOW_MS);
  expect(rt.channels).toHaveLength(1);expect(a.rings).toEqual(["event"]);expect(b.rings).toEqual(["event"]);
 });
});
