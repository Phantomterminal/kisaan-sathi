// Pick an exact spot on the map: tap anywhere or drag the pin. Used for the
// seller's farm location (sets the 20 km delivery radius) and the buyer's
// delivery point (sets distance and delivery charge).
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { LatLon } from "./types";

const pinIcon = (emoji: string) => L.divIcon({
  className: "",
  html: `<div style="width:36px;height:36px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#d9603f;border:2px solid #fff;box-shadow:0 4px 12px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center"><span style="transform:rotate(45deg);font-size:16px">${emoji}</span></div>`,
  iconSize: [36, 36],
  iconAnchor: [18, 36],
});

export function MapPicker({ value, onChange, kind, label, className = "h-64" }: { value: LatLon; onChange: (next: LatLon) => void; kind: "farm" | "home"; label: string; className?: string }) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const marker = useRef<L.Marker | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;

  useEffect(() => {
    if (!container.current) return;
    const instance = L.map(container.current, { zoomControl: true, scrollWheelZoom: false }).setView([value.lat, value.lon], 14);
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "© OpenStreetMap" }).addTo(instance);
    const pin = L.marker([value.lat, value.lon], { draggable: true, icon: pinIcon(kind === "farm" ? "🌾" : "🏠"), title: label, keyboard: true }).addTo(instance);
    const report = (point: L.LatLng) => changed.current({ lat: Math.round(point.lat * 1e6) / 1e6, lon: Math.round(point.lng * 1e6) / 1e6 });
    pin.on("dragend", () => report(pin.getLatLng()));
    instance.on("click", (event: L.LeafletMouseEvent) => {
      pin.setLatLng(event.latlng);
      report(event.latlng);
    });
    map.current = instance;
    marker.current = pin;
    return () => {
      instance.remove();
      map.current = null;
      marker.current = null;
    };
    // The map is created once; later value changes move the pin below.
  }, []);

  // Outside changes (GPS button, pincode search) move the pin and the view.
  useEffect(() => {
    const pin = marker.current;
    if (!pin || !map.current) return;
    const current = pin.getLatLng();
    if (Math.abs(current.lat - value.lat) < 1e-6 && Math.abs(current.lng - value.lon) < 1e-6) return;
    pin.setLatLng([value.lat, value.lon]);
    map.current.setView([value.lat, value.lon], Math.max(map.current.getZoom(), 14));
  }, [value.lat, value.lon]);

  return <div ref={container} className={`w-full overflow-hidden rounded-2xl border border-line ${className}`} role="application" aria-label={label} />;
}
