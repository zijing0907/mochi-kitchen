import {
  getCookie,
  getRequestHeader,
  setCookie,
  setResponseHeader,
} from "@tanstack/react-start/server";

import { DESK_HEADER } from "./desk-shown";
import { isShared, personAtDesk, secretOf } from "./device.server";
import type { Actor } from "./staff";
import { callerWith, type Caller } from "./staff-access.server";

// What a request says about the browser it comes from, and about who is in front of it.

// What makes a browser one of the café's shared tablets: a secret that its pages cannot read and that no
// other website can use. Only while developing, without https, it is an ordinary cookie.
const secure = !import.meta.env.DEV;
const COOKIE = secure ? "__Host-mochi-device" : "mochi-device";
/** The longest any browser keeps a cookie. Whether the tablet is still approved is for the database. */
const KEPT_SECONDS = 400 * 24 * 60 * 60;

/** The scramble of it, which is what the database knows; null for a browser that never had one. */
export function deviceSecret(): string | null {
  const cookie = getCookie(COOKIE);
  return cookie ? secretOf(cookie) : null;
}

/** Puts it in the browser, or keeps the one that is there for longer. */
export function keepDevice(cookie = getCookie(COOKIE)): void {
  if (!cookie) return;
  setCookie(COOKIE, cookie, {
    httpOnly: true,
    secure,
    sameSite: "strict",
    path: "/",
    maxAge: KEPT_SECONDS,
  });
}

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** Whoever has left the tablet is refused like anyone else without a role. */
const NOBODY = "00000000-0000-0000-0000-000000000000";

/** For whom a staff server function works, see `requireStaff`; with the client of their own sign-in, if they have one. */
export async function whoAsks(): Promise<{ actor: Actor; supabase: Caller["supabase"] | null }> {
  setResponseHeader("cache-control", "no-store");
  const secret = deviceSecret();
  const desk = getRequestHeader(DESK_HEADER);
  if (desk) {
    if (!UUID.test(desk)) throw new Error("Unauthorized: Not a session");
    const userId = (secret && (await personAtDesk(secret, desk))) || NOBODY;
    return { actor: { userId, desk }, supabase: null };
  }
  if (secret && (await isShared(secret))) throw new Error("Unauthorized: A shared tablet");
  const [kind, token] = getRequestHeader("authorization")?.split(" ") ?? [];
  const caller = kind === "Bearer" && token ? await callerWith(token) : null;
  if (!caller) throw new Error("Unauthorized: Nobody is signed in");
  return { actor: caller.userId, supabase: caller.supabase };
}
