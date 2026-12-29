import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";

import type { DeliveryRules } from "./delivery";
import type { Branch } from "./pickup";

/** "08:00:00" as minutes after midnight. */
function toMinutes(time: string): number {
  const [h = "0", m = "0"] = time.split(":");
  return Number(h) * 60 + Number(m);
}

/** A client with the public key: it can read only what the database lets anyone read. */
export function publicClient() {
  const url = process.env["SUPABASE_URL"];
  const key = process.env["SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Could not reach the café's public information");
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    // The public key is not a JWT: it travels as apikey only.
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

/**
 * Every branch with the dishes it does not sell. Public information, read with the public key:
 * the database lets anyone read these tables and nothing else.
 */
export async function listBranches(): Promise<Branch[]> {
  const supabase = publicClient();
  const [branches, overrides] = await Promise.all([
    supabase
      .from("branches")
      .select(
        "id, code, name_en, name_zh, address_en, address_zh, lat, lng, opens_at, closes_at, prep_minutes, active, fictional",
      )
      .order("sort_order")
      .order("id")
      .limit(200),
    supabase
      .from("branch_menu_overrides")
      .select("branch_id, dish_id")
      .eq("available", false)
      .order("branch_id")
      .order("dish_id")
      .limit(1000),
  ]);
  const failed = branches.error ?? overrides.error;
  if (failed) {
    console.error("listBranches failed", failed);
    throw new Error("Could not load the branches");
  }
  return (branches.data ?? []).map((b) => ({
    id: b.id,
    code: b.code,
    name: { en: b.name_en, zh: b.name_zh },
    address: { en: b.address_en, zh: b.address_zh },
    lat: b.lat,
    lng: b.lng,
    opensAt: toMinutes(b.opens_at),
    closesAt: toMinutes(b.closes_at),
    prepMinutes: b.prep_minutes,
    active: b.active,
    fictional: b.fictional,
    unavailable: (overrides.data ?? []).filter((o) => o.branch_id === b.id).map((o) => o.dish_id),
  }));
}

/** The delivery rules: minimum spend, free delivery, how far, and the fee for each distance. Public. */
export async function readDeliveryRules(): Promise<DeliveryRules> {
  const supabase = publicClient();
  const [settings, tiers] = await Promise.all([
    supabase
      .from("delivery_settings")
      .select(
        "min_order, free_from, max_km, road_factor, minutes_per_km, buffer_minutes, eta_spread_minutes",
      )
      .maybeSingle(),
    supabase.from("delivery_fee_tiers").select("up_to_km, fee").order("up_to_km").limit(20),
  ]);
  const failed = settings.error ?? tiers.error;
  if (failed || !settings.data) {
    console.error("readDeliveryRules failed", failed);
    throw new Error("Could not load the delivery rules");
  }
  const s = settings.data;
  return {
    minOrder: s.min_order,
    freeFrom: s.free_from,
    maxKm: Number(s.max_km),
    roadFactor: Number(s.road_factor),
    minutesPerKm: Number(s.minutes_per_km),
    bufferMinutes: s.buffer_minutes,
    etaSpreadMinutes: s.eta_spread_minutes,
    tiers: (tiers.data ?? []).map((t) => ({ upToKm: Number(t.up_to_km), fee: t.fee })),
  };
}
