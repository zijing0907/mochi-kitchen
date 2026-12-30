import { createHmac } from "node:crypto";

import { getRequest } from "@tanstack/react-start/server";

import { supabaseAdmin } from "@/integrations/supabase/client.server";

import type { TooManyRequests } from "./order-types";

/** What guests can do without an account, each with its own limits in the `guest_limits` table. */
export type GuestAction = "order" | "support" | "photo" | "address";

type Guest = {
  guestToken: string | null;
  /** The code of the visitor's network; null when it is not known. */
  network: string | null;
  /** The code in the table's QR link. */
  table?: string | null;
  /** The same request again never counts twice. */
  requestId?: string | null;
};

/** Requests that came through another of the host's servers all show this address. */
const HOST_SERVERS = "2a06:98c0:3600::103";

/** One IPv4 address, or the /64 an IPv6 home or café shares; null when it is neither. */
function networkOf(address: string): string | null {
  const v4 = /^(?:::ffff:)?((?:\d{1,3}\.){3}\d{1,3})$/i.exec(address)?.[1];
  if (v4) return v4.split(".").every((part) => Number(part) <= 255) ? v4 : null;
  const [before = "", after, more] = address.toLowerCase().split("::");
  if (more !== undefined) return null;
  const head = before ? before.split(":") : [];
  const tail = after ? after.split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (after === undefined ? missing !== 0 : missing < 1) return null;
  const parts = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!parts.every((part) => /^[0-9a-f]{1,4}$/.test(part))) return null;
  return parts
    .slice(0, 4)
    .map((part) => parseInt(part, 16).toString(16))
    .join(":");
}

/**
 * A scrambled code for the network a request came from. It needs the server's secret and changes
 * every day, so the address cannot be read back or followed. Only the host's own header is trusted;
 * without it the network is unknown, because guessing could put strangers together.
 */
export function networkCode(headers: Headers, secret: string, now: Date): string | null {
  const address = headers.get("cf-connecting-ip")?.trim();
  if (!address || address === HOST_SERVERS || headers.has("cf-worker")) return null;
  const network = networkOf(address);
  if (!network) return null;
  const day = now.toISOString().slice(0, 10);
  return createHmac("sha256", secret).update(`guest network ${day} ${network}`).digest("hex");
}

function visitorNetwork(): string | null {
  const secret = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  return secret ? networkCode(getRequest().headers, secret, new Date()) : null;
}

/** Takes one turn: 0 when the guest may go on, otherwise the seconds to wait. */
export async function guestWait(action: GuestAction, guest: Guest): Promise<number> {
  // The generated types mark every argument as required; the database accepts null for what is unknown.
  const { data, error } = await supabaseAdmin.rpc("take_guest_turn", {
    p_action: action,
    p_guest: guest.guestToken as string,
    p_network: guest.network as string,
    p_table: (guest.table ?? null) as string,
    p_request_id: (guest.requestId ?? null) as string,
  });
  // A tally that does not work must not close the café.
  if (error) console.error("take_guest_turn failed", error.message);
  return error ? 0 : data;
}

/** Does what a guest asked for, unless this phone, table or network asked too often. */
export async function limited<T>(
  action: GuestAction,
  guest: Omit<Guest, "network"> & { network?: string | null },
  run: () => Promise<T>,
): Promise<T | TooManyRequests> {
  const network = guest.network === undefined ? visitorNetwork() : guest.network;
  const seconds = await guestWait(action, { ...guest, network });
  if (seconds === 0) return run();
  return { ok: false, error: "too_many_requests", minutes: Math.ceil(seconds / 60) };
}
