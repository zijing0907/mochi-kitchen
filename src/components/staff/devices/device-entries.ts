import type { DeviceKind, DeviceList, DeviceRow } from "@/lib/device";
import { isOnline } from "@/lib/device";

/** The two lists of the devices page: those that work, and those that were taken back or are out of use. */
export type DeviceTab = "authorised" | "revoked";

/** A tablet as the page shows it. */
export type DeviceEntry = DeviceRow & {
  online: boolean;
  /** For how many minutes it has been silent; null when it never said anything. */
  silentFor: number | null;
  /** The one this page is open on. */
  here: boolean;
};

export type DeviceFilter = { text: string; kind: DeviceKind | null; status: DeviceStatus | null };
export type DeviceStatus = "online" | "offline";
export const NO_DEVICE_FILTER: DeviceFilter = { text: "", kind: null, status: null };

export const deviceTab = ({ endedAt }: Pick<DeviceRow, "endedAt">): DeviceTab =>
  endedAt === null ? "authorised" : "revoked";

/** `now` is the time at the server: a tablet counts as offline by its clock, not by this browser's. */
export function toDevices({ devices, here }: DeviceList, now: number): DeviceEntry[] {
  const entries = devices.map((row) => ({
    ...row,
    online: isOnline(row, now),
    silentFor: row.lastSeenAt === null ? null : Math.max(0, (now - row.lastSeenAt) / 60_000),
    here: row.id === here,
  }));
  const works = entries.filter((one) => deviceTab(one) === "authorised");
  // Of the others, the last one that was taken back is the one somebody looks for.
  const ended = entries
    .filter((one) => deviceTab(one) === "revoked")
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0));
  return [...works, ...ended];
}

/** Every word that was typed is somewhere in its name or number. Being online only matters while it works. */
export function matchesDevice(device: DeviceEntry, { text, kind, status }: DeviceFilter): boolean {
  const about = `${device.name} ${device.code}`.toLowerCase();
  return (
    text
      .toLowerCase()
      .split(/\s+/)
      .every((word) => about.includes(word)) &&
    (kind === null || device.kind === kind) &&
    (status === null ||
      deviceTab(device) === "revoked" ||
      (status === "online" ? device.online : !device.online))
  );
}
