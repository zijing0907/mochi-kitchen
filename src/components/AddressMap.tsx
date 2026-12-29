import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useEffect, useRef } from "react";

import type { Point } from "@/lib/delivery";

// Kuala Lumpur city centre: where the map opens before a spot is chosen.
const CENTRE: [number, number] = [3.1478, 101.6953];

const pin = L.divIcon({
  className: "",
  iconSize: [32, 40],
  iconAnchor: [16, 40],
  html: `<svg width="32" height="40" viewBox="0 0 32 40" aria-hidden="true"><path d="M16 0C7.2 0 0 7 0 15.6 0 27 16 40 16 40s16-13 16-24.4C32 7 24.8 0 16 0z" fill="var(--primary)"/><circle cx="16" cy="15" r="6" fill="#fff"/></svg>`,
});

/**
 * A map for choosing where to deliver: tap the map or drag the pin. OpenStreetMap tiles, with their
 * credit. Loaded only in the browser.
 */
export default function AddressMap({
  point,
  label,
  onMove,
}: {
  point: Point | null;
  /** What the pin is, for screen readers. */
  label: string;
  onMove: (point: Point) => void;
}) {
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const move = useRef(onMove);
  useEffect(() => {
    move.current = onMove;
  }, [onMove]);

  useEffect(() => {
    if (!holder.current) return;
    const created = L.map(holder.current, { zoomControl: true, attributionControl: true }).setView(
      CENTRE,
      12,
    );
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(created);
    created.on("click", (event) => {
      move.current({ lat: event.latlng.lat, lng: event.latlng.lng });
    });
    map.current = created;
    return () => {
      created.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    const shown = map.current;
    if (!shown || !point) return;
    const at: [number, number] = [point.lat, point.lng];
    if (marker.current) marker.current.setLatLng(at);
    else {
      const added = L.marker(at, { icon: pin, draggable: true, title: label, alt: label });
      added.on("dragend", () => {
        const next = added.getLatLng();
        move.current({ lat: next.lat, lng: next.lng });
      });
      added.addTo(shown);
      marker.current = added;
    }
    shown.setView(at, Math.max(shown.getZoom(), 16));
  }, [point, label]);

  return (
    <div
      ref={holder}
      data-testid="address-map"
      data-lat={point?.lat.toFixed(5)}
      data-lng={point?.lng.toFixed(5)}
      className="relative isolate z-0 h-56 w-full overflow-hidden rounded-xl bg-muted"
    />
  );
}
