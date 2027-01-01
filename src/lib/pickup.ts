import type { Cart } from "./cart";
import { parseLineKey } from "./cart";
import type { Text } from "./i18n";

/**
 * Every price is whole Malaysian Ringgit: `money(12)` is "12.00", `rm(12)` is "RM 12.00". What the counter takes
 * and gives back is in sen, because it can be less than that: `rmSen(1775)` is "RM 17.75".
 */
export function money(amount: number): string {
  return amount.toFixed(2);
}
export function rm(amount: number): string {
  return `RM ${money(amount)}`;
}
export function rmSen(sen: number): string {
  return rm(sen / 100);
}

/** What the QR code of a pickup says. It only names the order: whether it can be collected is asked of the server. */
export const pickupCode = (orderId: string): string => `MOCHI-PICKUP:${orderId}`;
/** The order that a QR code names; null when it is no pickup code. */
export const readPickupCode = (text: string): string | null =>
  /^MOCHI-PICKUP:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/.exec(text.trim())?.[1] ?? null;

export const MYT = "Asia/Kuala_Lumpur";

/** Malaysia time is UTC+8 all year, so local clock arithmetic needs no time-zone database. */
const MYT_OFFSET_MS = 8 * 60 * 60_000;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
export const SLOT_MINUTES = 15;
export const CLOSING_SOON_MINUTES = 30;

/** A pickup branch. Opening and closing are minutes after midnight, Malaysia time. */
export type Branch = {
  id: string;
  code: string;
  name: Text;
  address: Text;
  lat: number;
  lng: number;
  opensAt: number;
  closesAt: number;
  prepMinutes: number;
  active: boolean;
  /** Sample branches made up for the demo, shown as such. */
  fictional: boolean;
  /** Ids of dishes this branch does not sell. */
  unavailable: string[];
};

/** The Malaysia-local date ("2026-12-25") and minutes after midnight of an instant. */
export function mytClock(at: number): { date: string; minutes: number } {
  const local = new Date(at + MYT_OFFSET_MS);
  return {
    date: local.toISOString().slice(0, 10),
    minutes: local.getUTCHours() * 60 + local.getUTCMinutes(),
  };
}

/** The instant of midnight, Malaysia time, on the day `at` falls in. */
export function mytDayStart(at: number): number {
  return Math.floor((at + MYT_OFFSET_MS) / DAY) * DAY - MYT_OFFSET_MS;
}

/** "08:00" for 480 minutes after midnight. */
export function clockLabel(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** The Malaysia-local time of day of an instant, e.g. "10:15". */
export function mytTime(at: number): string {
  return clockLabel(mytClock(at).minutes);
}

/** Whether an instant is today or tomorrow in Malaysia; otherwise its date as "25/12". */
export function mytDay(at: number, now: number): "today" | "tomorrow" | string {
  const days = Math.round((mytDayStart(at) - mytDayStart(now)) / DAY);
  if (days === 0) return "today";
  if (days === 1) return "tomorrow";
  const [, month = "", day = ""] = mytClock(at).date.split("-");
  return `${day}/${month}`;
}

export type BranchStatus = "open" | "closingSoon" | "closed";

export function branchStatus(branch: Branch, now: number): BranchStatus {
  const { minutes } = mytClock(now);
  if (!branch.active || minutes < branch.opensAt || minutes >= branch.closesAt) return "closed";
  return branch.closesAt - minutes <= CLOSING_SOON_MINUTES ? "closingSoon" : "open";
}

/** When an order placed now would be ready, or null when the branch cannot make it before it closes. */
export function asapCollectAt(branch: Branch, now: number): number | null {
  if (!branch.active) return null;
  const start = mytDayStart(now);
  const ready = now + branch.prepMinutes * MINUTE;
  if (now < start + branch.opensAt * MINUTE || ready > start + branch.closesAt * MINUTE)
    return null;
  return ready;
}

/**
 * The pickup times a customer can book: every quarter hour today and tomorrow that is inside
 * opening hours and leaves the branch its preparation time. Past times are never offered.
 */
export function pickupSlots(branch: Branch, now: number): { today: number[]; tomorrow: number[] } {
  const step = SLOT_MINUTES * MINUTE;
  const prep = branch.prepMinutes * MINUTE;
  const soonest = Math.ceil((now + prep) / step) * step;
  const day = (start: number): number[] => {
    if (!branch.active) return [];
    const slots: number[] = [];
    const first = Math.ceil((start + branch.opensAt * MINUTE + prep) / step) * step;
    const last = start + branch.closesAt * MINUTE;
    for (let at = Math.max(first, soonest); at <= last; at += step) slots.push(at);
    return slots;
  };
  const today = mytDayStart(now);
  return { today: day(today), tomorrow: day(today + DAY) };
}

/**
 * A Malaysian mobile number in one form, "+60123456789", from the ways people type it
 * ("012-345 6789", "+60 12 345 6789", "60123456789"). Anything else is null.
 */
export function toMyMobile(input: string): string | null {
  const digits = input.replace(/[\s\-().]/g, "");
  const match = /^(?:\+?60|0)(1\d{8,9})$/.exec(digits);
  return match ? `+60${match[1]}` : null;
}

/** Straight-line distance between two points, in kilometres. */
export function distanceKm(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

/** The cart lines a branch cannot make. Switching branch keeps every other line. */
export function unavailableLines(cart: Cart, unavailable: readonly string[]): string[] {
  return Object.keys(cart).filter((key) => unavailable.includes(parseLineKey(key).dishId));
}

export function directionsUrl(branch: Pick<Branch, "lat" | "lng">): string {
  return `https://www.google.com/maps/dir/?api=1&destination=${branch.lat},${branch.lng}`;
}
