// Buyer location for Kisaan Bazaar: real coordinates from GPS, a pincode or
// a town name (OpenStreetMap Nominatim), so "farms near you" and delivery
// distances are true for any buyer in India.
import { fetchJson } from "../lib/format";
import { currentPosition, describePosition } from "../lib/geo";

export type BuyerPlace = { lat: number; lon: number; place: string; pincode: string };

type NominatimHit = { lat: string; lon: string; display_name: string; address?: Record<string, string> };

function label(address: Record<string, string> | undefined, fallback: string) {
  const town = address?.city ?? address?.town ?? address?.village ?? address?.suburb ?? address?.county ?? address?.state_district;
  return [town, address?.state].filter(Boolean).join(", ") || fallback.split(",").slice(0, 2).join(",");
}

/** 6-digit Indian pincode → coordinates and "Town, State". */
export async function placeFromPincode(pincode: string): Promise<BuyerPlace | null> {
  if (!/^[1-9]\d{5}$/.test(pincode)) return null;
  const hits = await fetchJson<NominatimHit[]>(`https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&addressdetails=1&postalcode=${pincode}`, { timeoutMs: 8000 });
  const hit = hits[0];
  if (!hit) return null;
  const lat = Number(hit.lat);
  const lon = Number(hit.lon);
  // Postcode hits rarely carry a town name; reverse-geocode for a readable label.
  const described = await describePosition(lat, lon).catch(() => null);
  return { lat, lon, pincode, place: described?.label ?? label(hit.address, hit.display_name) };
}

/** Town / city / village name → coordinates. */
export async function placeFromSearch(query: string): Promise<BuyerPlace[]> {
  const text = query.trim();
  if (text.length < 3) return [];
  const hits = await fetchJson<NominatimHit[]>(`https://nominatim.openstreetmap.org/search?format=json&limit=5&countrycodes=in&addressdetails=1&q=${encodeURIComponent(text)}`, { timeoutMs: 8000 });
  return hits.map((hit) => ({ lat: Number(hit.lat), lon: Number(hit.lon), pincode: hit.address?.postcode?.replace(/\D/g, "").slice(0, 6) ?? "", place: label(hit.address, hit.display_name) }));
}

/** Device GPS → coordinates, label and pincode. */
export async function placeFromGps(): Promise<BuyerPlace> {
  const position = await currentPosition();
  const data = await fetchJson<{ address?: Record<string, string> }>(`https://nominatim.openstreetmap.org/reverse?format=json&zoom=16&lat=${position.lat}&lon=${position.lon}`, { timeoutMs: 8000 }).catch(() => ({ address: undefined }));
  return { lat: position.lat, lon: position.lon, pincode: data.address?.postcode?.replace(/\D/g, "").slice(0, 6) ?? "", place: label(data.address, `${position.lat.toFixed(3)}, ${position.lon.toFixed(3)}`) };
}
