import { useEffect, useRef, useState } from "react";

import { supabase } from "@/integrations/supabase/client";

import { LiveTopics, type RingReason } from "./live-topics";

export type { RingReason } from "./live-topics";

/** When the live connection is not available, orders are checked on this timer instead. */
export const FALLBACK_POLL_MS = 20_000;
/** On first connection, data older than this is reloaded once in case a signal was missed. */
export const STALE_ON_JOIN_MS = 10_000;

export const STAFF_TOPIC = "staff-orders";
export const memberTopic = (userId: string) => `member-orders:${userId}`;

/**
 * A guest's topic is named after a one-way scramble of the private code kept in their browser, so
 * the code itself (which is what reads their orders) is never sent to the live connection.
 */
export async function guestTopic(guestToken: string): Promise<string | null> {
  if (typeof window === "undefined" || !window.crypto?.subtle) return null;
  const bytes = new TextEncoder().encode(guestToken.toLowerCase());
  const digest = await window.crypto.subtle.digest("SHA-256", bytes);
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `guest-orders:${hex}`;
}

let topics: LiveTopics | null = null;

/** The one set of live connections for this browser tab. */
function liveTopics(): LiveTopics {
  if (!topics) {
    const shared = new LiveTopics(supabase);
    topics = shared;
    const retry = () => {
      if (document.visibilityState === "visible") shared.retryNow();
    };
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
  }
  return topics;
}

/**
 * Listens on one topic (or none, for `null`) and calls `onRing` when its orders changed.
 * Returns true while the live connection is up; while false, the caller checks on a timer.
 */
export function useLiveOrders(topic: string | null, onRing: (reason: RingReason) => void): boolean {
  const [live, setLive] = useState(false);
  const ring = useRef(onRing);
  useEffect(() => {
    ring.current = onRing;
  }, [onRing]);

  useEffect(() => {
    if (!topic) return;
    const stop = liveTopics().subscribe(topic, {
      onRing: (reason) => ring.current(reason),
      onStatus: (status) => setLive(status === "live"),
    });
    return () => {
      stop();
      setLive(false);
    };
  }, [topic]);

  return topic !== null && live;
}
