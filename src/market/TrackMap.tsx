import L from "leaflet";
import type { Translate } from "./i18n";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef, useState } from "react";
import type { LatLon } from "./types";

type Point = [number, number];

/** Road route from OSRM's public demo server; a straight line when it is unreachable. */
async function roadRoute(from: LatLon, to: LatLon): Promise<Point[]> {
  try {
    const response = await fetch(`https://router.project-osrm.org/route/v1/driving/${from.lon},${from.lat};${to.lon},${to.lat}?overview=simplified&geometries=geojson`, { signal: AbortSignal.timeout(6000) });
    const data = (await response.json()) as { routes?: { geometry: { coordinates: [number, number][] } }[] };
    const coordinates = data.routes?.[0]?.geometry.coordinates;
    if (coordinates?.length) return coordinates.map(([lon, lat]) => [lat, lon]);
  } catch {
    // Offline or blocked: fall back below.
  }
  return [[from.lat, from.lon], [to.lat, to.lon]];
}

function length(a: Point, b: Point) {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

/** Point at `fraction` (0–1) of the way along a polyline. */
function along(path: Point[], fraction: number): Point {
  const total = path.slice(1).reduce((sum, point, index) => sum + length(path[index], point), 0);
  let remaining = total * Math.max(0, Math.min(1, fraction));
  for (let index = 1; index < path.length; index += 1) {
    const segment = length(path[index - 1], path[index]);
    if (remaining <= segment && segment > 0) {
      const t = remaining / segment;
      return [path[index - 1][0] + (path[index][0] - path[index - 1][0]) * t, path[index - 1][1] + (path[index][1] - path[index - 1][1]) * t];
    }
    remaining -= segment;
  }
  return path[path.length - 1];
}

const pin = (emoji: string, tone: string) => L.divIcon({
  className: "",
  html: `<div style="width:38px;height:38px;border-radius:50%;background:${tone};display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 4px 14px rgba(0,0,0,.35);border:2px solid #fff">${emoji}</div>`,
  iconSize: [38, 38],
  iconAnchor: [19, 19],
});

/** Farm → buyer map with the rider's live position. `progress` is 0–1 of the ride, or null before pickup. */
export function TrackMap({ from, to, progress, vehicle = "🛵", t = (text) => text }: { from: LatLon; to: LatLon; progress: number | null; vehicle?: string; t?: Translate }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const rider = useRef<L.Marker | null>(null);
  const [path, setPath] = useState<Point[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    void roadRoute(from, to).then((points) => !cancelled && setPath(points));
    return () => {
      cancelled = true;
    };
  }, [from.lat, from.lon, to.lat, to.lon]);

  useEffect(() => {
    if (!container.current || !path) return;
    const instance = L.map(container.current, { zoomControl: false, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(instance);
    const line = L.polyline(path, { color: "#ec7b5c", weight: 5, opacity: 0.85 }).addTo(instance);
    L.marker([from.lat, from.lon], { icon: pin("🌾", "#2f7d4a"), title: t("Farm") }).addTo(instance);
    L.marker([to.lat, to.lon], { icon: pin("🏠", "#2c5d8f"), title: t("Your address") }).addTo(instance);
    instance.fitBounds(line.getBounds(), { padding: [36, 36] });
    map.current = instance;
    return () => {
      instance.remove();
      map.current = null;
      rider.current = null;
    };
  }, [path, from.lat, from.lon, to.lat, to.lon]);

  useEffect(() => {
    if (!map.current || !path) return;
    if (progress == null) {
      rider.current?.remove();
      rider.current = null;
      return;
    }
    const position = along(path, progress);
    if (!rider.current) rider.current = L.marker(position, { icon: pin(vehicle, "#ec7b5c"), title: t("Rider"), zIndexOffset: 1000 }).addTo(map.current);
    else rider.current.setLatLng(position);
  }, [progress, path, vehicle]);

  return <div ref={container} className="h-72 w-full overflow-hidden rounded-[18px] border border-line bg-surface-2 sm:h-96" role="img" aria-label={t("Delivery route map")} />;
}
