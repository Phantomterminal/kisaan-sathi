import L from "leaflet";
import type { Translate } from "./i18n";
import "leaflet/dist/leaflet.css";
import { useEffect, useRef } from "react";
import type { Farmer, LatLon } from "./types";

const icon = (html: string, size: number) => L.divIcon({ className: "", html, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
const farmIcon = icon('<div style="width:34px;height:34px;border-radius:50%;background:#2f7d4a;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 4px 12px rgba(0,0,0,.35)">🌾</div>', 34);
const homeIcon = icon('<div style="width:34px;height:34px;border-radius:50%;background:#2c5d8f;border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 4px 12px rgba(0,0,0,.35)">🏠</div>', 34);

/** Buyer at the centre, farms as pins; retail buyers also see their delivery radius. */
export function FarmsMap({ center, farms, radiusKm, onOpen, t = (text) => text }: { center: LatLon; farms: { farmer: Farmer; products: number }[]; radiusKm: number | null; onOpen: (farmerId: string) => void; t?: Translate }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!container.current) return;
    const map = L.map(container.current, { zoomControl: true, scrollWheelZoom: false });
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap" }).addTo(map);
    const bounds = L.latLngBounds([[center.lat, center.lon]]);
    L.marker([center.lat, center.lon], { icon: homeIcon, title: t("You") }).addTo(map);
    if (radiusKm != null) {
      const circle = L.circle([center.lat, center.lon], { radius: radiusKm * 1000, color: "#ec7b5c", weight: 2, fillOpacity: 0.06 }).addTo(map);
      bounds.extend(circle.getBounds());
    }
    for (const { farmer, products } of farms) {
      const marker = L.marker([farmer.location.lat, farmer.location.lon], { icon: farmIcon, title: farmer.name }).addTo(map);
      const popup = document.createElement("div");
      popup.innerHTML = `<b></b><br><span></span><br><button style="margin-top:6px;font-weight:700;color:#d9603f">See produce →</button>`;
      popup.querySelector("b")!.textContent = farmer.name;
      popup.querySelector("span")!.textContent = `${farmer.village} · ${products} product${products === 1 ? "" : "s"}`;
      popup.querySelector("button")!.addEventListener("click", () => onOpen(farmer.id));
      marker.bindPopup(popup);
      bounds.extend([farmer.location.lat, farmer.location.lon]);
    }
    map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    return () => {
      map.remove();
    };
  }, [center.lat, center.lon, farms, radiusKm, onOpen]);
  return <div ref={container} className="h-80 w-full overflow-hidden rounded-[18px] border border-line sm:h-[420px]" role="region" aria-label={t("Map of farms")} />;
}
