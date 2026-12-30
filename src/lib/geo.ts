import { getAllStates, getDistricts } from "india-state-district";
import { fetchJson, readStore, writeStore } from "./format";

export const STATES = getAllStates();
export const districtsOf = (stateCode: string) => getDistricts(stateCode);
export const stateName = (code: string) => STATES.find((state) => state.code === code)?.name ?? code;

export type Place = { lat: number; lon: number; label: string; precision: "gps" | "district" | "state" };

// Approximate agricultural centre for each state/UT, used only when district
// geocoding is unavailable (offline, blocked network).
const stateCentres: Record<string, [number, number]> = {
  AP: [16.51, 80.52], AR: [27.08, 93.61], AS: [26.14, 91.79], BR: [25.59, 85.14], CG: [21.25, 81.63],
  GA: [15.49, 73.83], GJ: [23.22, 72.65], HR: [29.69, 76.99], HP: [31.1, 77.17], JH: [23.34, 85.31],
  KA: [12.97, 77.59], KL: [8.52, 76.94], MP: [23.26, 77.41], MH: [18.52, 73.86], MN: [24.82, 93.94],
  ML: [25.58, 91.89], MZ: [23.73, 92.72], NL: [25.67, 94.11], OD: [20.3, 85.82], PB: [30.9, 75.85],
  RJ: [26.91, 75.79], SK: [27.33, 88.61], TN: [13.08, 80.27], TG: [17.39, 78.49], TR: [23.83, 91.29],
  UP: [26.85, 80.95], UK: [30.32, 78.03], WB: [22.57, 88.36], AN: [11.62, 92.73], CH: [30.73, 76.78],
  DH: [20.27, 73.02], JK: [34.08, 74.8], LA: [34.15, 77.58], LD: [10.57, 72.64], DL: [28.61, 77.21],
  PY: [11.94, 79.81],
};

const GEO_CACHE = "kisaansathi:geo:v1";

export async function locateDistrict(stateCode: string, district: string): Promise<Place> {
  const state = stateName(stateCode);
  const cacheKey = `${stateCode}|${district}`;
  const cache = readStore<Record<string, Place>>(GEO_CACHE, {});
  if (cache[cacheKey]) return cache[cacheKey];
  const remember = (place: Place) => {
    writeStore(GEO_CACHE, { ...readStore<Record<string, Place>>(GEO_CACHE, {}), [cacheKey]: place });
    return place;
  };
  try {
    const results = await fetchJson<{ lat: string; lon: string }[]>(
      `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(`${district}, ${state}, India`)}`,
      { timeoutMs: 8000 },
    );
    if (results[0]) return remember({ lat: Number(results[0].lat), lon: Number(results[0].lon), label: `${district}, ${state}`, precision: "district" });
  } catch {
    // Try the next provider.
  }
  try {
    const data = await fetchJson<{ results?: { latitude: number; longitude: number; admin1?: string }[] }>(
      `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(district)}&count=5&countryCode=IN&format=json`,
      { timeoutMs: 6000 },
    );
    const match = data.results?.find((result) => result.admin1?.toLowerCase() === state.toLowerCase()) ?? data.results?.[0];
    if (match) return remember({ lat: match.latitude, lon: match.longitude, label: `${district}, ${state}`, precision: "district" });
  } catch {
    // Fall back to the state centre below.
  }
  const [lat, lon] = stateCentres[stateCode] ?? [22.97, 78.65];
  return { lat, lon, label: `${district}, ${state}`, precision: "state" };
}

export function currentPosition(): Promise<{ lat: number; lon: number; accuracy: number }> {
  return new Promise((resolve, reject) => {
    if (!("geolocation" in navigator)) {
      reject(new Error("GPS is not available on this device."));
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => resolve({ lat: position.coords.latitude, lon: position.coords.longitude, accuracy: position.coords.accuracy }),
      (error) => reject(new Error(error.code === error.PERMISSION_DENIED ? "Location permission was denied." : "Could not read your GPS position.")),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5 * 60 * 1000 },
    );
  });
}

/** Reverse-geocode GPS coordinates to the nearest state code and district in our list. */
export async function describePosition(lat: number, lon: number) {
  const data = await fetchJson<{ address?: Record<string, string> }>(
    `https://nominatim.openstreetmap.org/reverse?format=json&zoom=10&lat=${lat}&lon=${lon}`,
    { timeoutMs: 8000 },
  );
  const address = data.address ?? {};
  const state = STATES.find((entry) => entry.name.toLowerCase() === (address.state ?? "").toLowerCase());
  const candidates = [address.state_district, address.county, address.city, address.town, address.village]
    .filter(Boolean)
    .map((value) => value!.replace(/ (district|tahsil|tehsil)$/i, "").toLowerCase());
  const district = state
    ? districtsOf(state.code).find((name) => candidates.some((candidate) => candidate === name.toLowerCase() || candidate.includes(name.toLowerCase())))
    : undefined;
  const label = [address.village ?? address.town ?? address.city ?? address.county, address.state].filter(Boolean).join(", ");
  return { stateCode: state?.code, district, label: label || `${lat.toFixed(3)}, ${lon.toFixed(3)}` };
}
