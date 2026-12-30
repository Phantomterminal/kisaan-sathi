import { fetchJson, readStore, writeStore } from "./format";

export type MonthNormal = { month: number; label: string; rain: number; temp: number; rh: number };
export type ClimateNormals = { source: "NASA POWER" | "Regional profile"; months: MonthNormal[] };

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KEYS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// Coarse regional rainfall (mm) / mean temperature (°C) used only when NASA POWER is unreachable.
const regions: Record<string, { rain: number[]; temp: number[] }> = {
  north: { rain: [22, 25, 20, 12, 18, 60, 190, 170, 85, 14, 5, 10], temp: [13, 16, 22, 28, 33, 33, 30, 29, 28, 25, 19, 14] },
  west: { rain: [3, 2, 2, 2, 6, 60, 210, 190, 90, 12, 4, 2], temp: [19, 21, 26, 30, 32, 31, 28, 27, 28, 27, 23, 20] },
  central: { rain: [12, 8, 9, 5, 10, 130, 300, 290, 170, 30, 12, 6], temp: [17, 20, 25, 30, 33, 30, 26, 25, 26, 25, 21, 17] },
  east: { rain: [14, 22, 26, 45, 95, 240, 320, 300, 250, 110, 18, 6], temp: [18, 21, 26, 30, 31, 30, 29, 29, 29, 27, 23, 19] },
  south: { rain: [8, 8, 14, 40, 90, 120, 120, 125, 160, 180, 110, 35], temp: [24, 26, 28, 30, 30, 28, 27, 27, 27, 26, 25, 24] },
  northeast: { rain: [14, 30, 70, 160, 300, 420, 400, 340, 280, 140, 30, 10], temp: [16, 18, 22, 25, 27, 28, 28, 28, 27, 25, 21, 17] },
};
const regionOf: Record<string, keyof typeof regions> = {
  JK: "north", LA: "north", HP: "north", PB: "north", HR: "north", CH: "north", DL: "north", UP: "north", UK: "north",
  RJ: "west", GJ: "west", DH: "west", GA: "west", MP: "central", MH: "central", CG: "central",
  BR: "east", JH: "east", OD: "east", WB: "east", AN: "east",
  AP: "south", TG: "south", KA: "south", KL: "south", TN: "south", PY: "south", LD: "south",
  AR: "northeast", AS: "northeast", MN: "northeast", ML: "northeast", MZ: "northeast", NL: "northeast", SK: "northeast", TR: "northeast",
};

function regionalNormals(stateCode: string): ClimateNormals {
  const profile = regions[regionOf[stateCode] ?? "central"];
  return {
    source: "Regional profile",
    months: MONTHS.map((label, month) => ({ month, label, rain: profile.rain[month], temp: profile.temp[month], rh: 60 })),
  };
}

const CACHE = "kisaansathi:climate:v1";

/** 30-year monthly climatology for the exact farm point from NASA POWER (free, no key). */
export async function getClimateNormals(lat: number, lon: number, stateCode: string): Promise<ClimateNormals> {
  const key = `${lat.toFixed(1)},${lon.toFixed(1)}`;
  const cache = readStore<Record<string, ClimateNormals>>(CACHE, {});
  if (cache[key]) return cache[key];
  try {
    const data = await fetchJson<{ properties: { parameter: Record<string, Record<string, number>> } }>(
      `https://power.larc.nasa.gov/api/temporal/climatology/point?parameters=PRECTOTCORR,T2M,RH2M&community=AG&longitude=${lon.toFixed(2)}&latitude=${lat.toFixed(2)}&format=JSON`,
      { timeoutMs: 15000 },
    );
    const parameter = data.properties.parameter;
    const normals: ClimateNormals = {
      source: "NASA POWER",
      months: KEYS.map((name, month) => ({
        month,
        label: MONTHS[month],
        rain: Math.round((parameter.PRECTOTCORR?.[name] ?? 0) * DAYS[month]),
        temp: Math.round((parameter.T2M?.[name] ?? 0) * 10) / 10,
        rh: Math.round(parameter.RH2M?.[name] ?? 0),
      })),
    };
    writeStore(CACHE, { ...cache, [key]: normals });
    return normals;
  } catch {
    return regionalNormals(stateCode);
  }
}
