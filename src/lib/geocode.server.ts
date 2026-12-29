import { z } from "zod";

import type { FoundPlace } from "./delivery";

// Photon (photon.komoot.io) searches OpenStreetMap and is built for search-as-you-type, which the
// public Nominatim service forbids. Its terms ask for fair use, so the browser waits between
// keystrokes and only the typed text or a map position is ever sent: never a name, phone or unit.
const PHOTON = "https://photon.komoot.io";
// Kuala Lumpur and the Klang Valley: west, south, east, north.
const AREA = "101.3,2.8,101.95,3.4";
const CENTRE = { lat: 3.139, lng: 101.6869 };

const text = z.string().optional().catch(undefined);
const feature = z.object({
  geometry: z.object({ coordinates: z.tuple([z.number(), z.number()]) }),
  properties: z.object({
    name: text,
    street: text,
    housenumber: text,
    locality: text,
    district: text,
    city: text,
    state: text,
    postcode: text,
    osm_key: text,
    countrycode: text,
  }),
});
const collection = z.object({ features: z.array(z.unknown()) });

function toFound(raw: unknown): FoundPlace | null {
  const parsed = feature.safeParse(raw);
  if (!parsed.success) return null;
  const p = parsed.data.properties;
  if (p.countrycode && p.countrycode !== "MY") return null;
  const [lng, lat] = parsed.data.geometry.coordinates;
  const isRoad = p.osm_key === "highway";
  const street = p.street ?? (isRoad ? p.name : undefined);
  const area = p.locality ?? p.district;
  const line = [[p.housenumber, street].filter(Boolean).join(", "), area]
    .filter(Boolean)
    .join(", ");
  const building = !isRoad && p.name ? p.name : "";
  const title = p.name ?? street ?? area ?? "";
  if (!title) return null;
  const postcode = p.postcode && /^\d{5}$/.test(p.postcode) ? p.postcode : "";
  return {
    title: title.slice(0, 80),
    subtitle: [street && street !== title ? street : "", area, postcode, p.city]
      .filter(Boolean)
      .join(", ")
      .slice(0, 120),
    line: (line || title).slice(0, 120),
    building: building.slice(0, 80),
    postcode,
    city: (p.city ?? "").slice(0, 60),
    state: (p.state ?? "").slice(0, 60),
    lat,
    lng,
  };
}

async function ask(path: string, params: Record<string, string>): Promise<FoundPlace[] | null> {
  try {
    const response = await fetch(`${PHOTON}${path}?${new URLSearchParams(params)}`, {
      headers: {
        Accept: "application/json",
        "User-Agent": "MochisLittleKitchen/1.0 (demo café ordering app)",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) {
      console.error("address lookup failed", response.status);
      return null;
    }
    const parsed = collection.safeParse(await response.json());
    if (!parsed.success) return null;
    return parsed.data.features.flatMap((f) => toFound(f) ?? []);
  } catch (error) {
    console.error("address lookup failed", error);
    return null;
  }
}

/** Address suggestions for what the customer typed, around Kuala Lumpur. Null when the search is unavailable. */
export function searchPlaces(query: string): Promise<FoundPlace[] | null> {
  return ask("/api/", {
    q: query,
    limit: "6",
    lang: "en",
    lat: String(CENTRE.lat),
    lon: String(CENTRE.lng),
    bbox: AREA,
  });
}

/** The address nearest a map position, or null when none is known or the lookup is unavailable. */
export async function reversePlace(lat: number, lng: number): Promise<FoundPlace | null> {
  // Four decimals is about ten metres: enough for a street, and not a precise home position.
  const found = await ask("/reverse", { lat: lat.toFixed(4), lon: lng.toFixed(4), lang: "en" });
  return found?.[0] ?? null;
}
