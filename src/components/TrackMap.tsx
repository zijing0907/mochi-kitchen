import "leaflet/dist/leaflet.css";

import L from "leaflet";
import { useEffect, useMemo, useRef } from "react";

import bearIcon from "@/assets/avatar.webp";
import { pointAlong, routePoints, type Point } from "@/lib/delivery";

const badge = (inner: string) =>
  `<span style="display:flex;width:34px;height:34px;align-items:center;justify-content:center;border-radius:9999px;background:#fff;border:2px solid var(--primary);box-shadow:0 1px 4px rgb(0 0 0 / 0.25)">${inner}</span>`;
const shop = L.divIcon({
  className: "",
  iconSize: [34, 34],
  iconAnchor: [17, 17],
  html: badge(
    `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="var(--ink)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 9l1-5h16l1 5"/><path d="M4 9v11h16V9"/><path d="M9 20v-6h6v6"/></svg>`,
  ),
});
const door = L.divIcon({
  className: "",
  iconSize: [32, 40],
  iconAnchor: [16, 40],
  html: `<svg width="32" height="40" viewBox="0 0 32 40" aria-hidden="true"><path d="M16 0C7.2 0 0 7 0 15.6 0 27 16 40 16 40s16-13 16-24.4C32 7 24.8 0 16 0z" fill="var(--primary)"/><circle cx="16" cy="15" r="6" fill="#fff"/></svg>`,
});
const rider = L.divIcon({
  className: "",
  iconSize: [40, 40],
  iconAnchor: [20, 20],
  html: `<img src="${bearIcon}" alt="" style="width:40px;height:40px;border-radius:9999px;background:#fff;border:2px solid var(--primary);box-shadow:0 1px 6px rgb(0 0 0 / 0.3);object-fit:contain" />`,
});

/**
 * The branch, the door and a simulated rider on a drawn line between them. The line is a sketch,
 * not a road route, and the rider's place is worked out from the order's progress: nobody is tracked.
 */
export default function TrackMap({
  from,
  to,
  progress,
  showRider,
  labels,
}: {
  from: Point;
  to: Point;
  /** 0 at the branch, 1 at the door. */
  progress: number;
  showRider: boolean;
  labels: { branch: string; door: string; rider: string };
}) {
  const holder = useRef<HTMLDivElement | null>(null);
  const map = useRef<L.Map | null>(null);
  const riderMarker = useRef<L.Marker | null>(null);
  const route = useMemo(
    () => routePoints(from, to),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the two ends are compared by value
    [from.lat, from.lng, to.lat, to.lng],
  );

  useEffect(() => {
    if (!holder.current) return;
    const created = L.map(holder.current, { zoomControl: false, scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap contributors",
    }).addTo(created);
    const line = L.polyline(
      route.map((p): [number, number] => [p.lat, p.lng]),
      { color: "var(--primary)", weight: 4, dashArray: "2 9", lineCap: "round" },
    ).addTo(created);
    L.marker([from.lat, from.lng], { icon: shop, title: labels.branch, alt: labels.branch }).addTo(
      created,
    );
    L.marker([to.lat, to.lng], { icon: door, title: labels.door, alt: labels.door }).addTo(created);
    created.fitBounds(line.getBounds(), { padding: [36, 36], maxZoom: 16 });
    map.current = created;
    return () => {
      created.remove();
      map.current = null;
      riderMarker.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- labels only name the pins
  }, [route]);

  useEffect(() => {
    const shown = map.current;
    if (!shown) return;
    const at = showRider ? pointAlong(route, progress) : null;
    if (!at) {
      riderMarker.current?.remove();
      riderMarker.current = null;
      return;
    }
    if (riderMarker.current) riderMarker.current.setLatLng([at.lat, at.lng]);
    else {
      riderMarker.current = L.marker([at.lat, at.lng], {
        icon: rider,
        title: labels.rider,
        alt: labels.rider,
        zIndexOffset: 500,
      }).addTo(shown);
    }
  }, [route, progress, showRider, labels.rider]);

  return (
    <div
      ref={holder}
      data-testid="track-map"
      data-progress={showRider ? progress.toFixed(3) : ""}
      className="relative isolate z-0 h-56 w-full overflow-hidden rounded-xl bg-muted"
    />
  );
}
