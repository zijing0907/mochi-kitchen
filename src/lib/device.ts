import type { StaffMe } from "./staff";

// The café's shared tablets. A manager approves a browser for one branch; the team there then opens it
// with their own PIN, one person at a time. All of it is decided by the server and the database.

/** What a tablet is for. A kitchen display never locks by itself, and only shows the kitchen's view. */
export const DEVICE_KINDS = ["counter", "kitchen", "tablet"] as const;
export type DeviceKind = (typeof DEVICE_KINDS)[number];
/** What it looks like from the outside, only for showing. */
export const DEVICE_MODELS = ["ipad", "android", "computer", "phone", "other"] as const;
export type DeviceModel = (typeof DEVICE_MODELS)[number];
export const MAX_DEVICE_NAME = 40;

export const PIN_LENGTH = 6;
/** How often a tablet says that it is there, and how long it may be silent before it counts as offline. */
export const BEAT_MS = 45_000;
export const ONLINE_MS = 2 * 60_000 + 15_000;

/** Someone at a tablet, from their PIN until it locks or somebody else enters theirs. */
export type DeskSession = {
  id: string;
  userId: string;
  me: StaffMe;
  /** It shows the kitchen display, which only a PIN or password can leave. */
  kitchen: boolean;
};
export type SharedDevice = {
  status: "active";
  id: string;
  name: string;
  branchId: string;
  kind: DeviceKind;
  /** Where it hears that something changed. */
  topic: string;
  /** How long nobody may touch it before it locks; null for never. */
  lockMinutes: number | null;
  /** There were too many wrong PINs: only a password opens it now. */
  paused: boolean;
  /** null while it is locked. */
  desk: DeskSession | null;
  /** While it is locked: a code for each new order at the branch, which says nothing about it. */
  news: string[] | null;
};
/** What this browser is to the café: one of its tablets, one that was, or somebody's own. */
export type DeviceState =
  | { status: "none" }
  | { status: "revoked" | "expired"; name: string; branchId: string }
  | SharedDevice;

/** What a page tells about itself when it asks what the tablet is. */
export type DeviceCheck = {
  /** Whose pages are open, and for how many seconds nobody touched them. */
  desk: string | null;
  idle: number | null;
  /** The session this page has locked, by itself or because somebody said so. */
  closed: string | null;
  byItself: boolean;
  /** Whether to say which orders are new. */
  listen: boolean;
};

export type AuthoriseResult =
  | { result: "authorised"; id: string; name: string }
  | { result: "forbidden" | "name_taken" | "already" | "failed" };
/** "gone": the tablet is not approved any more. */
export type EnterResult =
  | { result: "open" | "paused" | "gone" | "denied" | "unconfirmed" | "failed" }
  | { result: "wrong"; left: number };
/** Somebody who has proven who they are, and may choose a PIN now. */
export type PinTicket = { ticket: string; name: string; role: StaffRoleHere; hasPin: boolean };
type StaffRoleHere = StaffMe["places"][number]["role"];
export type TicketResult =
  | ({ result: "ready" } & PinTicket)
  | { result: "gone" | "denied" | "too_many" | "unconfirmed" | "failed" };
/** "refused" never says why: it could be a colleague's PIN. */
export type ChoosePinResult = "free" | "saved" | "refused" | "mismatch" | "expired" | "failed";

/** A tablet on the page where managers look after them. */
export type DeviceRow = {
  id: string;
  /** "KLC-002" */
  code: string;
  branchId: string;
  name: string;
  kind: DeviceKind;
  model: DeviceModel;
  lockMinutes: number | null;
  authorisedBy: string | null;
  authorisedAt: number;
  lastSeenAt: number | null;
  /** When it stopped being one of the café's tablets, who took it back, or that nobody used it for too long. */
  endedAt: number | null;
  revokedBy: string | null;
  unused: boolean;
};
/**
 * All of a branch's, what time it was at the server, and which one of them this browser is. `lockMinutes`
 * is how long a new one will wait before it locks, unless it is a kitchen display.
 */
export type DeviceList = {
  at: number;
  devices: DeviceRow[];
  here: string | null;
  lockMinutes: number;
};

export type DeviceAction =
  | "device_authorised"
  | "device_renamed"
  | "device_revoked"
  | "device_offline"
  | "device_online"
  | "pin_created"
  | "pin_reset"
  | "pin_refused"
  | "pin_wrong"
  | "pin_paused"
  | "signed_in"
  | "staff_switched"
  | "screen_locked"
  | "auto_locked"
  | "access_ended";
export type DeviceEvent = {
  id: number;
  at: number;
  action: DeviceAction;
  /** Whom it is about; null when nobody is known, or they left the team. */
  name: string | null;
  /** The old and new name of the tablet, or who was there before. */
  before: string | null;
  after: string | null;
  password: boolean;
};
export type RevokeResult = "revoked" | "already" | "forbidden" | "not_found" | "failed";
export type RenameResult = "saved" | "name_taken" | "forbidden" | "not_found" | "failed";

/** Whether a tablet is there right now, as far as the server knows. */
export const isOnline = ({ lastSeenAt, endedAt }: DeviceRow, now: number): boolean =>
  endedAt === null && lastSeenAt !== null && now - lastSeenAt < ONLINE_MS;

/** "KLCC Counter 01": the first number that is still free, whatever the names there are written like. */
export function freeName(start: string, taken: readonly string[]): string {
  const known = new Set(taken.map((name) => name.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = `${start} ${String(n).padStart(2, "0")}`.slice(-MAX_DEVICE_NAME);
    if (!known.has(name.toLowerCase())) return name;
  }
}

type Browser = Pick<Navigator, "userAgent" | "maxTouchPoints">;
/** What the browser says it runs on. An iPad calls itself a Mac, but has a screen to touch. */
export function modelOf({ userAgent, maxTouchPoints }: Browser): DeviceModel {
  if (/iPad/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) return "ipad";
  if (/iPhone|iPod/.test(userAgent)) return "phone";
  if (/Android/.test(userAgent)) return /Mobile/.test(userAgent) ? "phone" : "android";
  return /Macintosh|Windows|CrOS|Linux/.test(userAgent) ? "computer" : "other";
}
