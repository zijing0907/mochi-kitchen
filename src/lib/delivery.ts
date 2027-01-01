import { asapCollectAt, distanceKm, type Branch } from "./pickup";

export const ADDRESS_LABELS = ["home", "work", "other"] as const;
export type AddressLabel = (typeof ADDRESS_LABELS)[number];

/** How the rider should hand the order over. */
export const DELIVERY_PREFS = ["hand", "door", "reception", "call"] as const;
export type DeliveryPref = (typeof DELIVERY_PREFS)[number];

export type AddressFields = {
  label: AddressLabel;
  /** Street address, e.g. "12, Jalan Telawi 3, Bangsar Baru". */
  line: string;
  building: string;
  /** Block, floor and unit. */
  unit: string;
  postcode: string;
  city: string;
  state: string;
};

export type Point = { lat: number; lng: number };

/**
 * Where and to whom an order is delivered. `id` is the member's saved address, or the key of an
 * address a guest chose to keep on this device; null for one used just this once.
 */
export type DeliveryPlace = AddressFields &
  Point & {
    id: string | null;
    name: string;
    phone: string;
    /** Standing instructions for this address, offered again at checkout. */
    note: string;
    isDefault: boolean;
  };

/** An address suggestion from the map search, ready to fill the address form. */
export type FoundPlace = {
  title: string;
  subtitle: string;
  line: string;
  building: string;
  postcode: string;
  city: string;
  state: string;
  lat: number;
  lng: number;
};

/** What the customer confirms at checkout for a delivery order. */
export type DeliveryDetails = {
  place: DeliveryPlace;
  pref: DeliveryPref;
  remarks: string;
};

/** The café's delivery rules, all changeable in the database. Amounts are whole Ringgit. */
export type DeliveryRules = {
  /** Minimum product subtotal, before coupons. */
  minOrder: number;
  /** Product subtotal, before coupons, from which delivery is free; null when it never is. */
  freeFrom: number | null;
  /** Straight-line distance beyond which there is no delivery. */
  maxKm: number;
  /** Stretches the straight line into a road distance, for the travel time only. */
  roadFactor: number;
  minutesPerKm: number;
  bufferMinutes: number;
  etaSpreadMinutes: number;
  /** Fee steps by straight-line distance, nearest first. */
  tiers: { upToKm: number; fee: number }[];
};

export type DeliveryQuote =
  | {
      ok: true;
      branch: Branch;
      /** Straight-line distance from the branch. */
      km: number;
      /** The fee for that distance, before free delivery is considered. */
      fee: number;
      travelMinutes: number;
      etaMin: number;
      etaMax: number;
    }
  | { ok: false; reason: "out_of_range" | "closed" };

/** The fee for a straight-line distance, or null when it is beyond every fee step or the maximum. */
export function feeForDistance(km: number, rules: DeliveryRules): number | null {
  if (km > rules.maxKm) return null;
  const tier = [...rules.tiers].sort((a, b) => a.upToKm - b.upToKm).find((t) => km <= t.upToKm);
  return tier ? tier.fee : null;
}

/** Minutes on the road: the straight line stretched by the road multiplier. Never used for fees. */
export function travelMinutes(km: number, rules: DeliveryRules): number {
  return Math.max(Math.ceil(km * rules.roadFactor * rules.minutesPerKm), 1);
}

/**
 * Which branch delivers to a point, and for how much: the nearest branch within range that can
 * make the order now. A nearer branch that is closed is passed over; customers never pick the branch.
 */
export function deliveryQuote(
  point: Point,
  branches: readonly Branch[],
  rules: DeliveryRules,
  now: number,
): DeliveryQuote {
  const inRange = branches
    .filter((b) => b.active)
    .map((branch) => ({ branch, km: distanceKm(point, branch) }))
    .filter((c) => c.km <= rules.maxKm && feeForDistance(c.km, rules) !== null)
    .sort((a, b) => a.km - b.km);
  if (inRange.length === 0) return { ok: false, reason: "out_of_range" };
  const open = inRange.find((c) => asapCollectAt(c.branch, now) !== null);
  if (!open) return { ok: false, reason: "closed" };
  const travel = travelMinutes(open.km, rules);
  const etaMin = open.branch.prepMinutes + travel + rules.bufferMinutes;
  return {
    ok: true,
    branch: open.branch,
    km: open.km,
    fee: feeForDistance(open.km, rules) ?? 0,
    travelMinutes: travel,
    etaMin,
    etaMax: etaMin + rules.etaSpreadMinutes,
  };
}

/**
 * What delivery costs for a cart. Minimum spend and free delivery both look at the product
 * subtotal before any coupon.
 */
export function deliveryCharge(
  subtotal: number,
  distanceFee: number,
  rules: DeliveryRules,
): { fee: number; free: boolean; toFree: number | null; toMinimum: number } {
  const free = rules.freeFrom !== null && subtotal >= rules.freeFrom;
  return {
    fee: free ? 0 : distanceFee,
    free,
    toFree: rules.freeFrom === null || free ? null : rules.freeFrom - subtotal,
    toMinimum: Math.max(rules.minOrder - subtotal, 0),
  };
}

/**
 * What the customer pays and earns: the coupon comes off the food, the delivery fee is added after,
 * and points count the food after the coupon, never the fee.
 */
export function deliveryTotals(
  subtotal: number,
  couponOff: number,
  fee: number,
): { net: number; total: number; points: number } {
  const net = Math.max(subtotal - couponOff, 0);
  return { net, total: net + fee, points: net };
}

/** The steps a paid delivery order goes through, in order. "ready" is ready for dispatch, "done" is delivered. */
export const DELIVERY_STEPS = [
  "confirmed",
  "preparing",
  "ready",
  "rider_assigned",
  "picked_up",
  "on_the_way",
  "arrived",
  "done",
] as const;
export type DeliveryStep = (typeof DELIVERY_STEPS)[number];

/** What the demo's controls can make go wrong: the rider is held up, or finds nobody at the door. */
export const DEMO_TROUBLES = ["late", "unreached"] as const;
export type DemoTrouble = (typeof DEMO_TROUBLES)[number];

/** How long a simulated order stays in a step. The database keeps the same table and is the one that counts. */
export function stepSeconds(step: DeliveryStep, prepMinutes: number, travel: number): number {
  switch (step) {
    case "preparing":
      return Math.max(prepMinutes, 1) * 60;
    case "rider_assigned":
      return 120;
    case "picked_up":
      return 30;
    case "on_the_way":
      return Math.max(travel, 1) * 60;
    case "done":
      return 0;
    default:
      return 60;
  }
}

/**
 * How far along the route the rider is, 0 at the branch and 1 at the door. Only "on the way" moves,
 * by the time since that step began; `now` must be the server's clock, not the device's.
 */
export function riderProgress(step: string, stageAt: number, travel: number, now: number): number {
  if (step === "arrived" || step === "done") return 1;
  if (step !== "on_the_way") return 0;
  const share = (now - stageAt) / (Math.max(travel, 1) * 60_000);
  return Math.min(Math.max(share, 0), 0.97);
}

/** A gently curved line from the branch to the door. It is a drawing, not a real road route. */
export function routePoints(from: Point, to: Point, count = 32): Point[] {
  const dLat = to.lat - from.lat;
  const dLng = to.lng - from.lng;
  // The bend sits a fifth of the way off the straight line, at its middle.
  const bend = {
    lat: (from.lat + to.lat) / 2 - dLng * 0.2,
    lng: (from.lng + to.lng) / 2 + dLat * 0.2,
  };
  const points: Point[] = [];
  for (let i = 0; i <= count; i += 1) {
    const t = i / count;
    const a = (1 - t) ** 2;
    const b = 2 * (1 - t) * t;
    const c = t ** 2;
    points.push({
      lat: a * from.lat + b * bend.lat + c * to.lat,
      lng: a * from.lng + b * bend.lng + c * to.lng,
    });
  }
  return points;
}

/** The point a share of the way along a line of points. */
export function pointAlong(points: readonly Point[], share: number): Point | null {
  const first = points[0];
  if (!first) return null;
  const at = Math.min(Math.max(share, 0), 1) * (points.length - 1);
  const from = points[Math.floor(at)] ?? first;
  const to = points[Math.ceil(at)] ?? from;
  const part = at - Math.floor(at);
  return { lat: from.lat + (to.lat - from.lat) * part, lng: from.lng + (to.lng - from.lng) * part };
}

/** An address on one line: unit, building, street, postcode and city. */
export function formatAddress(a: AddressFields): string {
  const town = [a.postcode, a.city].filter(Boolean).join(" ");
  return [a.unit, a.building, a.line, town, a.state && a.state !== a.city ? a.state : ""]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(", ");
}

const text = (value: unknown, max: number): string =>
  typeof value === "string" ? value.slice(0, max) : "";

/** One address read back from the browser; anything that is not a usable address is dropped. */
export function toPlace(value: unknown): DeliveryPlace | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Record<string, unknown>;
  const { lat, lng } = v;
  if (typeof lat !== "number" || typeof lng !== "number") return null;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const line = text(v["line"], 120).trim();
  const name = text(v["name"], 60).trim();
  const phone = text(v["phone"], 20).trim();
  if (line.length < 3 || !name || !phone) return null;
  return {
    id: typeof v["id"] === "string" ? v["id"] : null,
    label: ADDRESS_LABELS.find((l) => l === v["label"]) ?? "other",
    line,
    building: text(v["building"], 80),
    unit: text(v["unit"], 40),
    postcode: text(v["postcode"], 5),
    city: text(v["city"], 60),
    state: text(v["state"], 60),
    note: text(v["note"], 200),
    name,
    phone,
    lat,
    lng,
    isDefault: v["isDefault"] === true,
  };
}

export function readSavedPlace(raw: string | null): DeliveryPlace | null {
  try {
    return toPlace(JSON.parse(raw ?? "null"));
  } catch {
    return null;
  }
}

/** The addresses a guest chose to keep on this device, at most five. */
export function readSavedPlaces(raw: string | null): DeliveryPlace[] {
  try {
    const parsed: unknown = JSON.parse(raw ?? "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => toPlace(item) ?? []).slice(0, 5);
  } catch {
    return [];
  }
}
