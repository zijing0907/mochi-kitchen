import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

import {
  DEVICE_KINDS,
  DEVICE_MODELS,
  MAX_DEVICE_NAME,
  type AuthoriseResult,
  type ChoosePinResult,
  type DeviceEvent,
  type DeviceList,
  type DeviceState,
  type EnterResult,
  type RenameResult,
  type RevokeResult,
  type TicketResult,
} from "./device";
import {
  authoriseDevice,
  checkDevice,
  choosePin,
  enterAs,
  enterPin,
  readDeviceHistory,
  readDevices,
  renameDevice,
  revokeDevice,
  startPin,
} from "./device.server";
import { requireStaff } from "./require-staff";
import { staffAccess, whoProved } from "./staff-access.server";
import { deviceSecret, keepDevice } from "./staff-request.server";

// The café's shared tablets, see `device.server.ts`. The tablet itself is always the cookie of the request:
// no page ever says which one it is.

const uuid = z.string().uuid();
const pin = z.string().regex(/^\d{6}$/);
/** The sign-in of somebody who has just typed their password, used for this one request and kept nowhere. */
const proof = z.object({ token: z.string().min(1).max(8_000) });
const name = z.string().trim().min(1).max(MAX_DEVICE_NAME);

/** What this browser is to the café, and who is at it. Pages ask when they open, when it was rung and about once a minute. */
export const getDevice = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z
      .object({
        desk: uuid.nullable(),
        idle: z.number().int().min(0).nullable(),
        closed: uuid.nullable(),
        byItself: z.boolean(),
        listen: z.boolean(),
      })
      .parse(d),
  )
  .handler(async ({ data }): Promise<DeviceState> => {
    const state = await checkDevice(deviceSecret(), data);
    if (state.status === "active") keepDevice();
    return state;
  });

/** Makes this browser a shared tablet, for a manager or admin with their own sign-in. */
export const authoriseThisDevice = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) =>
    z
      .object({
        branchId: uuid,
        name,
        kind: z.enum(DEVICE_KINDS),
        model: z.enum(DEVICE_MODELS),
        requestId: uuid,
      })
      .parse(d),
  )
  .handler(async ({ data, context }): Promise<AuthoriseResult> => {
    // It lasts, so the sign-in itself must be good now: its token outlives it by up to an hour.
    if ((await staffAccess(context)).access !== "granted") return { result: "forbidden" };
    const { answer, cookie } = await authoriseDevice(context.userId, data, deviceSecret());
    if (cookie) keepDevice(cookie);
    return answer;
  });

/** Unlocks this tablet, or hands it to somebody else. */
export const unlockWithPin = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ pin }).parse(d))
  .handler(({ data }): Promise<EnterResult> | EnterResult => {
    const secret = deviceSecret();
    return secret ? enterPin(secret, data.pin) : { result: "gone" };
  });

/** The same with an email and password, which also lets PINs in again after too many wrong ones. */
export const unlockWithPassword = createServerFn({ method: "POST" })
  .inputValidator((d) => proof.parse(d))
  .handler(async ({ data }): Promise<EnterResult> => {
    const secret = deviceSecret();
    if (!secret) return { result: "gone" };
    const who = await whoProved(data.token);
    return "userId" in who ? enterAs(secret, who.userId) : who;
  });

/** Before choosing a PIN, for the first time or a new one. */
export const startMyPin = createServerFn({ method: "POST" })
  .inputValidator((d) => proof.parse(d))
  .handler(async ({ data }): Promise<TicketResult> => {
    const secret = deviceSecret();
    if (!secret) return { result: "gone" };
    const who = await whoProved(data.token);
    return "userId" in who ? startPin(secret, who.userId) : who;
  });

/** Asks whether they can have this PIN. With `again`, the same one typed once more, it is theirs from now on. */
export const chooseMyPin = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ ticket: uuid, pin, again: pin.nullable() }).parse(d))
  .handler(({ data }): Promise<ChoosePinResult> | ChoosePinResult => {
    const secret = deviceSecret();
    return secret ? choosePin(secret, data) : "expired";
  });

/** The shared tablets of a branch, or (null) of the whole café, for those who look after them. Null for everyone else. */
export const getDevices = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ branchId: uuid.nullable() }).parse(d))
  .handler(({ data, context }): Promise<DeviceList | null> =>
    readDevices(context.actor, data.branchId, deviceSecret()),
  );

/** What happened at one of them, newest first. */
export const getDeviceHistory = createServerFn({ method: "GET" })
  .middleware([requireStaff])
  .inputValidator((d) =>
    z.object({ deviceId: uuid, limit: z.number().int().min(1).max(200) }).parse(d),
  )
  .handler(({ data, context }): Promise<DeviceEvent[] | null> =>
    readDeviceHistory(context.actor, data.deviceId, data.limit),
  );

/** Takes one of them back, for good unless a manager approves it again there. */
export const revokeSharedDevice = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ deviceId: uuid }).parse(d))
  .handler(({ data, context }): Promise<RevokeResult> =>
    revokeDevice(context.actor, data.deviceId),
  );

export const renameSharedDevice = createServerFn({ method: "POST" })
  .middleware([requireStaff])
  .inputValidator((d) => z.object({ deviceId: uuid, name }).parse(d))
  .handler(({ data, context }): Promise<RenameResult> =>
    renameDevice(context.actor, data.deviceId, data.name),
  );
