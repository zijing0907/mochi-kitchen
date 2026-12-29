/**
 * Live "something changed" signals from the database, one shared connection per topic.
 *
 * The signal carries no data: listeners reload through their usual protected path. Each topic is
 * joined once however many components listen, a lost connection is retried with a growing delay,
 * and `status` tells listeners when to fall back to checking on a timer.
 */
export type LiveStatus = "connecting" | "live" | "down";
/** "event": the database rang. "resumed": the connection came back, so signals may have been missed. "joined": first connection. */
export type RingReason = "event" | "resumed" | "joined";

export type LiveListener = {
  onRing: (reason: RingReason) => void;
  onStatus: (status: LiveStatus) => void;
};

type ChannelLike = {
  on(type: "broadcast", filter: { event: string }, callback: () => void): ChannelLike;
  subscribe(callback: (status: string) => void): unknown;
};
export type RealtimeLike = {
  channel(name: string, options: { config: { private: boolean } }): ChannelLike;
  removeChannel(channel: never): unknown;
};

type Entry = {
  listeners: Set<LiveListener>;
  channel: ChannelLike | null;
  status: LiveStatus;
  /** Bumped whenever the channel is replaced, so callbacks from an old channel are ignored. */
  generation: number;
  attempt: number;
  everLive: boolean;
  retryTimer: ReturnType<typeof setTimeout> | null;
  ringTimer: ReturnType<typeof setTimeout> | null;
};

export const ORDERS_EVENT = "orders_changed";
export const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000] as const;
/** Signals that arrive together (one order rings once per change) are delivered as one. */
export const RING_WINDOW_MS = 150;

export class LiveTopics {
  private readonly entries = new Map<string, Entry>();

  constructor(private readonly client: RealtimeLike) {}

  /** Starts listening; returns the function that stops. The topic is joined only once. */
  subscribe(topic: string, listener: LiveListener): () => void {
    let entry = this.entries.get(topic);
    if (!entry) {
      entry = {
        listeners: new Set(),
        channel: null,
        status: "connecting",
        generation: 0,
        attempt: 0,
        everLive: false,
        retryTimer: null,
        ringTimer: null,
      };
      this.entries.set(topic, entry);
      entry.listeners.add(listener);
      this.open(topic, entry);
    } else {
      entry.listeners.add(listener);
    }
    listener.onStatus(entry.status);

    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      const current = this.entries.get(topic);
      if (!current) return;
      current.listeners.delete(listener);
      if (current.listeners.size > 0) return;
      this.close(current);
      if (current.retryTimer) clearTimeout(current.retryTimer);
      if (current.ringTimer) clearTimeout(current.ringTimer);
      this.entries.delete(topic);
    };
  }

  /** Tries again at once on every topic that is waiting to retry, e.g. when the network returns. */
  retryNow(): void {
    for (const [topic, entry] of this.entries) {
      if (entry.status !== "down") continue;
      if (entry.retryTimer) clearTimeout(entry.retryTimer);
      entry.retryTimer = null;
      this.open(topic, entry);
    }
  }

  /** How many topics are joined or being joined. */
  get size(): number {
    return this.entries.size;
  }

  private open(topic: string, entry: Entry): void {
    this.close(entry);
    const generation = entry.generation;
    const channel = this.client
      .channel(topic, { config: { private: true } })
      .on("broadcast", { event: ORDERS_EVENT }, () => {
        if (entry.generation === generation) this.ring(entry, "event");
      })
      .on("broadcast", { event: "notifications_changed" }, () => {
        if (entry.generation === generation) this.ring(entry, "event");
      });
    entry.channel = channel;
    channel.subscribe((status) => {
      if (entry.generation !== generation) return;
      if (status === "SUBSCRIBED") {
        entry.attempt = 0;
        this.setStatus(entry, "live");
        this.ring(entry, entry.everLive ? "resumed" : "joined");
        entry.everLive = true;
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        this.close(entry);
        this.setStatus(entry, "down");
        const delay =
          RETRY_DELAYS_MS[Math.min(entry.attempt, RETRY_DELAYS_MS.length - 1)] ?? 30_000;
        entry.attempt += 1;
        if (entry.retryTimer) clearTimeout(entry.retryTimer);
        entry.retryTimer = setTimeout(() => {
          entry.retryTimer = null;
          if (this.entries.get(topic) === entry) this.open(topic, entry);
        }, delay);
      }
    });
  }

  private close(entry: Entry): void {
    entry.generation += 1;
    const channel = entry.channel;
    entry.channel = null;
    if (channel) void this.client.removeChannel(channel as never);
  }

  private setStatus(entry: Entry, status: LiveStatus): void {
    if (entry.status === status) return;
    entry.status = status;
    for (const listener of [...entry.listeners]) listener.onStatus(status);
  }

  private ring(entry: Entry, reason: RingReason): void {
    if (reason !== "event") {
      for (const listener of [...entry.listeners]) listener.onRing(reason);
      return;
    }
    if (entry.ringTimer) return;
    entry.ringTimer = setTimeout(() => {
      entry.ringTimer = null;
      for (const listener of [...entry.listeners]) listener.onRing("event");
    }, RING_WINDOW_MS);
  }
}
