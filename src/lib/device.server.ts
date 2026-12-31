import { createHash, randomBytes } from "node:crypto";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

import { listBranches } from "./branches.server";
import type {
  AuthoriseResult,
  ChoosePinResult,
  DeviceCheck,
  DeviceEvent,
  DeviceKind,
  DeviceList,
  DeviceModel,
  DeviceRow,
  DeviceState,
  EnterResult,
  RenameResult,
  RevokeResult,
  SharedDevice,
  TicketResult,
} from "./device";
import { isPersonalPin, isWeakPin, pinCode } from "./pins.server";
import type { Actor, StaffRole } from "./staff";
import { by } from "./staff-actor.server";
import { openOrdersAt } from "./staff-live.server";
import { stateOf, watch } from "./staff-watch";

// The café's shared tablets. What a tablet, a PIN or a person may do is decided by the functions of
// migration 0022, in one step with what they change. `secret` is always the scramble of the tablet's
// cookie, see `staff-request.server.ts`: the secret itself is nowhere but in that cookie.

const scramble = (text: string) => createHash("sha256").update(text).digest("hex");
export const secretOf = (cookie: string) => scramble(cookie);

type Failure = { message: string } | null;
/** Says what did not work, and never with what. */
function failed(what: string, error: Failure): boolean {
  if (error) console.error(`${what} failed`, error.message);
  return error !== null;
}

/** Someone at a tablet as every staff page takes them. An admin is one only at that branch there. */
const deskOf = (
  { id, userId, name, role }: { id: string; userId: string; name: string | null; role: StaffRole },
  branchId: string,
): SharedDevice["desk"] => ({
  id,
  userId,
  me: { name: name ?? "", admin: false, places: [{ branchId, role }] },
});

/**
 * A code for each order at the branch that is new now, by the same rule as on the staff pages. A locked
 * tablet can sound for it, but not find out anything about it.
 */
async function newsAt(deviceId: string, branchId: string): Promise<string[]> {
  const [{ orders, at }, branches] = await Promise.all([
    openOrdersAt(branchId, false),
    listBranches(),
  ]);
  const prepAt = (id: string | null) => branches.find((b) => b.id === id)?.prepMinutes;
  return watch(orders, prepAt, false, at)
    .filter((one) => stateOf(one) === "new")
    .map(({ order }) => scramble(`${deviceId} ${order.id}`).slice(0, 16));
}

/** What this browser is to the café right now, and who is at it. */
export async function checkDevice(
  secret: string | null,
  { desk, idle, closed, byItself, listen }: DeviceCheck,
): Promise<DeviceState> {
  if (!secret) return { status: "none" };
  const { data, error } = await supabaseAdmin.rpc("check_device", {
    p_secret: secret,
    ...(desk && { p_desk: desk }),
    ...(idle !== null && { p_idle: idle }),
    ...(closed && { p_closed: closed, p_idle_lock: byItself }),
  });
  if (failed("check_device", error)) throw new Error("Could not check this device");
  type Found =
    | Exclude<DeviceState, SharedDevice | { status: "none" }>
    | (Omit<SharedDevice, "desk" | "news"> & { desk: Parameters<typeof deskOf>[0] | null });
  const found = data as unknown as Found | null;
  if (!found) return { status: "none" };
  if (found.status !== "active") return found;
  return {
    ...found,
    desk: found.desk && deskOf(found.desk, found.branchId),
    // A tablet that cannot hear about new orders still works.
    news:
      listen && !found.desk
        ? await newsAt(found.id, found.branchId).catch((reason: unknown) => {
            console.error("Reading the new orders failed", reason);
            return null;
          })
        : null,
  };
}

/** Whether this browser is a shared tablet right now. */
export async function isShared(secret: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("staff_devices")
    .select("id")
    .eq("secret_hash", secret)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (failed("Looking for the device", error)) throw new Error("Could not check this device");
  return data !== null;
}

/** Whom a request from a tablet is for; whether they are still there is asked with everything they do. */
export async function personAtDesk(secret: string, desk: string): Promise<string | null> {
  const { data, error } = await supabaseAdmin.rpc("desk_person", {
    p_secret: secret,
    p_desk: desk,
  });
  if (failed("desk_person", error)) throw new Error("Could not check who is at this device");
  return data;
}

/**
 * Approves a browser as a shared tablet, for a manager or admin with their own sign-in. The answer has the
 * cookie for it: that is the only time it exists outside the tablet.
 */
export async function authoriseDevice(
  actor: string,
  device: {
    branchId: string;
    name: string;
    kind: DeviceKind;
    model: DeviceModel;
    requestId: string;
  },
  oldSecret: string | null,
): Promise<{ answer: AuthoriseResult; cookie: string | null }> {
  const cookie = randomBytes(32).toString("base64url");
  const { data, error } = await supabaseAdmin.rpc("authorise_device", {
    p_actor: actor,
    p_branch_id: device.branchId,
    p_name: device.name,
    p_kind: device.kind,
    p_model: device.model,
    p_secret: secretOf(cookie),
    p_request_id: device.requestId,
    ...(oldSecret && { p_old_secret: oldSecret }),
  });
  if (failed("authorise_device", error)) return { answer: { result: "failed" }, cookie: null };
  const answer = data as unknown as AuthoriseResult;
  return { answer, cookie: answer.result === "authorised" ? cookie : null };
}

/** Opens the tablet with a PIN. */
export async function enterPin(secret: string, pin: string): Promise<EnterResult> {
  const { data, error } = await supabaseAdmin.rpc("enter_pin", {
    p_secret: secret,
    p_pin: pinCode(pin),
  });
  return failed("enter_pin", error) ? { result: "failed" } : (data as unknown as EnterResult);
}

/** Opens it for somebody who has just signed in with their email and password. */
export async function enterAs(secret: string, userId: string): Promise<EnterResult> {
  const { data, error } = await supabaseAdmin.rpc("enter_password", {
    p_secret: secret,
    p_user_id: userId,
  });
  return failed("enter_password", error)
    ? { result: "failed" }
    : { result: data as "open" | "denied" | "gone" };
}

/** Lets somebody who has just signed in with their email and password choose a PIN at this tablet. */
export async function startPin(secret: string, userId: string): Promise<TicketResult> {
  const { data, error } = await supabaseAdmin.rpc("open_pin_ticket", {
    p_secret: secret,
    p_user_id: userId,
  });
  return failed("open_pin_ticket", error)
    ? { result: "failed" }
    : (data as unknown as TicketResult);
}

/**
 * Asks whether they can have this PIN, and with `again` keeps it. The answer to one that is easy to guess
 * is the same as to one that somebody has.
 */
export async function choosePin(
  secret: string,
  { ticket, pin, again }: { ticket: string; pin: string; again: string | null },
): Promise<ChoosePinResult> {
  const { data: person, error } = await supabaseAdmin.rpc("pin_ticket_person", {
    p_secret: secret,
    p_ticket: ticket,
  });
  if (failed("pin_ticket_person", error)) return "failed";
  if (!person) return "expired";
  if (again !== null && again !== pin) return "mismatch";
  const { data: known, error: unknown } = await supabaseAdmin
    .from("profiles")
    .select("dob:date_of_birth, phone")
    .eq("id", person)
    .maybeSingle();
  if (failed("Reading their details", unknown)) return "failed";
  const easy = isWeakPin(pin) || isPersonalPin(pin, known ?? { dob: null, phone: null });
  const { data, error: refused } = await supabaseAdmin.rpc("choose_pin", {
    p_secret: secret,
    p_ticket: ticket,
    p_save: again !== null,
    ...(!easy && { p_pin: pinCode(pin) }),
  });
  return failed("choose_pin", refused) ? "failed" : (data as ChoosePinResult);
}

const time = (at: string) => Date.parse(at);
const timeOrNull = (at: string | null) => (at ? time(at) : null);

/** The tablets of a branch, or (null) of the whole café. The answer is null for whoever does not look after them. */
export async function readDevices(
  actor: Actor,
  branchId: string | null,
  secret: string | null,
): Promise<DeviceList | null> {
  const [list, here, settings] = await Promise.all([
    supabaseAdmin.rpc("staff_device_list", {
      ...by(actor),
      ...(branchId && { p_branch_id: branchId }),
    }),
    secret
      ? supabaseAdmin.from("staff_devices").select("id").eq("secret_hash", secret).maybeSingle()
      : null,
    supabaseAdmin.from("cafe_settings").select("device_lock_minutes").single(),
  ]);
  if (failed("staff_device_list", list.error ?? settings.error) || !settings.data) {
    throw new Error("Could not load the devices");
  }
  type Row = Omit<DeviceRow, "authorisedAt" | "lastSeenAt" | "endedAt"> & {
    authorisedAt: string;
    lastSeenAt: string | null;
    endedAt: string | null;
  };
  const rows = list.data as unknown as Row[] | null;
  return (
    rows && {
      at: Date.now(),
      here: here?.data?.id ?? null,
      lockMinutes: settings.data.device_lock_minutes,
      devices: rows.map((row) => ({
        ...row,
        authorisedAt: time(row.authorisedAt),
        lastSeenAt: timeOrNull(row.lastSeenAt),
        endedAt: timeOrNull(row.endedAt),
      })),
    }
  );
}

/** What happened at a tablet, newest first; null for whoever does not look after it. */
export async function readDeviceHistory(
  actor: Actor,
  deviceId: string,
  limit: number,
): Promise<DeviceEvent[] | null> {
  const { data, error } = await supabaseAdmin.rpc("staff_device_history", {
    ...by(actor),
    p_device_id: deviceId,
    p_limit: limit,
  });
  if (failed("staff_device_history", error)) throw new Error("Could not load the activity");
  const events = data as unknown as (Omit<DeviceEvent, "at"> & { at: string })[] | null;
  return events && events.map((event) => ({ ...event, at: time(event.at) }));
}

/** Takes a tablet back: from now on it opens nothing, wherever it is. */
export async function revokeDevice(actor: Actor, deviceId: string): Promise<RevokeResult> {
  const { data, error } = await supabaseAdmin.rpc("revoke_device", {
    ...by(actor),
    p_device_id: deviceId,
  });
  return failed("revoke_device", error) ? "failed" : (data as RevokeResult);
}

export async function renameDevice(
  actor: Actor,
  deviceId: string,
  name: string,
): Promise<RenameResult> {
  const { data, error } = await supabaseAdmin.rpc("rename_device", {
    ...by(actor),
    p_device_id: deviceId,
    p_name: name,
  });
  return failed("rename_device", error) ? "failed" : (data as RenameResult);
}
