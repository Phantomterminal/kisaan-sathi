import { Capacitor } from "@capacitor/core";
import { fetchJson, isoDate, readStore, writeStore } from "./format";

export type Condition = "clear" | "partly" | "cloudy" | "fog" | "drizzle" | "rain" | "storm" | "snow";
export type HourPoint = { time: number; temp: number; rh: number; wind: number; rain: number; rainProb: number; condition: Condition; isDay: boolean };
export type DayPoint = { date: string; tMax: number; tMin: number; rain: number; rainProb: number; et0: number; windMax: number; condition: Condition };
/** Volumetric soil water content (m³/m³) at three depths. */
export type SoilReading = { surface: number | null; shallow: number | null; root: number | null; time: number };
export type Weather = {
  source: "Open-Meteo" | "MET Norway";
  fetchedAt: number;
  lat: number;
  lon: number;
  current: { temp: number; rh: number; wind: number; condition: Condition; isDay: boolean };
  hours: HourPoint[];
  days: DayPoint[];
  soil: SoilReading | null;
};

export const conditionLabel: Record<Condition, string> = {
  clear: "Clear sky", partly: "Partly cloudy", cloudy: "Overcast", fog: "Foggy",
  drizzle: "Light rain", rain: "Rain", storm: "Thunderstorm", snow: "Snow",
};
export const conditionLabelHi: Record<Condition, string> = {
  clear: "साफ़ आसमान", partly: "आंशिक बादल", cloudy: "घने बादल", fog: "कोहरा",
  drizzle: "हल्की बारिश", rain: "बारिश", storm: "आंधी-तूफ़ान", snow: "बर्फ़",
};

function fromWmo(code: number): Condition {
  if (code === 0) return "clear";
  if (code <= 2) return "partly";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 51 && code <= 57) return "drizzle";
  if ((code >= 61 && code <= 67) || (code >= 80 && code <= 82)) return "rain";
  if (code >= 95) return "storm";
  return "snow";
}

function fromSymbol(symbol = ""): Condition {
  if (symbol.includes("thunder")) return "storm";
  if (symbol.includes("snow") || symbol.includes("sleet")) return "snow";
  if (symbol.startsWith("light")) return "drizzle";
  if (symbol.includes("rain")) return "rain";
  if (symbol.startsWith("fog")) return "fog";
  if (symbol.startsWith("cloudy")) return "cloudy";
  if (symbol.startsWith("partly") || symbol.startsWith("fair")) return "partly";
  return "clear";
}

/** FAO-56 extraterrestrial radiation (MJ/m²/day) for a latitude and day of year. */
function extraterrestrialRadiation(latitude: number, date: Date) {
  const dayOfYear = Math.floor((date.getTime() - new Date(date.getFullYear(), 0, 0).getTime()) / 86400000);
  const phi = (latitude * Math.PI) / 180;
  const dr = 1 + 0.033 * Math.cos((2 * Math.PI * dayOfYear) / 365);
  const delta = 0.409 * Math.sin((2 * Math.PI * dayOfYear) / 365 - 1.39);
  const omega = Math.acos(Math.max(-1, Math.min(1, -Math.tan(phi) * Math.tan(delta))));
  return ((24 * 60) / Math.PI) * 0.082 * dr * (omega * Math.sin(phi) * Math.sin(delta) + Math.cos(phi) * Math.cos(delta) * Math.sin(omega));
}

/** Hargreaves reference evapotranspiration (mm/day) when a provider has no ET₀. */
export function hargreavesEt0(latitude: number, date: Date, tMax: number, tMin: number) {
  const ra = extraterrestrialRadiation(latitude, date);
  return Math.max(0, 0.0023 * ((tMax + tMin) / 2 + 17.8) * Math.sqrt(Math.max(0, tMax - tMin)) * ra * 0.408);
}

type OpenMeteoResponse = {
  utc_offset_seconds: number;
  current: { temperature_2m: number; relative_humidity_2m: number; wind_speed_10m: number; weather_code: number; is_day: number };
  hourly: {
    time: number[]; temperature_2m: number[]; relative_humidity_2m: number[]; precipitation_probability: (number | null)[];
    precipitation: number[]; wind_speed_10m: number[]; weather_code: number[]; is_day: number[];
    soil_moisture_0_to_1cm: (number | null)[]; soil_moisture_3_to_9cm: (number | null)[]; soil_moisture_9_to_27cm: (number | null)[];
  };
  daily: {
    time: number[]; weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_sum: number[];
    precipitation_probability_max: (number | null)[]; et0_fao_evapotranspiration: number[]; wind_speed_10m_max: number[];
  };
};

async function fromOpenMeteo(lat: number, lon: number): Promise<Weather> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: lat.toFixed(4), longitude: lon.toFixed(4), timezone: "auto", timeformat: "unixtime", forecast_days: "7",
    current: "temperature_2m,relative_humidity_2m,wind_speed_10m,weather_code,is_day",
    hourly: "temperature_2m,relative_humidity_2m,precipitation_probability,precipitation,wind_speed_10m,weather_code,is_day,soil_moisture_0_to_1cm,soil_moisture_3_to_9cm,soil_moisture_9_to_27cm",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,et0_fao_evapotranspiration,wind_speed_10m_max",
  }).toString();
  const data = await fetchJson<OpenMeteoResponse>(url.toString(), { timeoutMs: 6000 });
  const now = Date.now();
  const hours: HourPoint[] = data.hourly.time.map((time, index) => ({
    time: time * 1000,
    temp: data.hourly.temperature_2m[index],
    rh: data.hourly.relative_humidity_2m[index],
    wind: data.hourly.wind_speed_10m[index],
    rain: data.hourly.precipitation[index] ?? 0,
    rainProb: data.hourly.precipitation_probability[index] ?? 0,
    condition: fromWmo(data.hourly.weather_code[index]),
    isDay: data.hourly.is_day[index] === 1,
  }));
  const currentIndex = Math.max(0, data.hourly.time.findIndex((time) => time * 1000 > now) - 1);
  return {
    source: "Open-Meteo",
    fetchedAt: now,
    lat,
    lon,
    current: {
      temp: data.current.temperature_2m,
      rh: data.current.relative_humidity_2m,
      wind: data.current.wind_speed_10m,
      condition: fromWmo(data.current.weather_code),
      isDay: data.current.is_day === 1,
    },
    hours: hours.filter((hour) => hour.time >= now - 3600000),
    days: data.daily.time.map((time, index) => ({
      date: new Date((time + data.utc_offset_seconds) * 1000).toISOString().slice(0, 10),
      tMax: data.daily.temperature_2m_max[index],
      tMin: data.daily.temperature_2m_min[index],
      rain: data.daily.precipitation_sum[index] ?? 0,
      rainProb: data.daily.precipitation_probability_max[index] ?? 0,
      et0: data.daily.et0_fao_evapotranspiration[index] ?? 0,
      windMax: data.daily.wind_speed_10m_max[index] ?? 0,
      condition: fromWmo(data.daily.weather_code[index]),
    })),
    soil: {
      surface: data.hourly.soil_moisture_0_to_1cm[currentIndex] ?? null,
      shallow: data.hourly.soil_moisture_3_to_9cm[currentIndex] ?? null,
      root: data.hourly.soil_moisture_9_to_27cm[currentIndex] ?? null,
      time: data.hourly.time[currentIndex] * 1000,
    },
  };
}

type MetNoEntry = {
  time: string;
  data: {
    instant: { details: { air_temperature: number; relative_humidity: number; wind_speed: number; cloud_area_fraction?: number } };
    next_1_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number } };
    next_6_hours?: { summary: { symbol_code: string }; details: { precipitation_amount?: number } };
  };
};

const rainChance = (millimetres: number) => (millimetres <= 0 ? 5 : millimetres < 0.5 ? 35 : millimetres < 2 ? 60 : 85);

async function fromMetNorway(lat: number, lon: number): Promise<Weather> {
  const data = await fetchJson<{ properties: { timeseries: MetNoEntry[] } }>(
    `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(4)}&lon=${lon.toFixed(4)}`,
    // MET Norway rejects generic user agents; native HTTP in the app would send Android's default one.
    { timeoutMs: 10000, ...(Capacitor.isNativePlatform() ? { headers: { "User-Agent": "Kisaan Sathi/1.0 (Android app)" } } : {}) },
  );
  const series = data.properties.timeseries;
  const hours: HourPoint[] = [];
  const dayBuckets = new Map<string, { temps: number[]; rain: number; prob: number; wind: number; symbols: string[] }>();
  series.forEach((entry, index) => {
    const time = Date.parse(entry.time);
    const next = series[index + 1] ? Date.parse(series[index + 1].time) : time + 3600000;
    const stepHours = Math.round((next - time) / 3600000);
    const details = entry.data.instant.details;
    const period = stepHours >= 6 ? entry.data.next_6_hours : entry.data.next_1_hours ?? entry.data.next_6_hours;
    const rain = period?.details.precipitation_amount ?? 0;
    const symbol = period?.summary.symbol_code ?? "";
    const date = isoDate(new Date(time));
    const bucket = dayBuckets.get(date) ?? { temps: [], rain: 0, prob: 0, wind: 0, symbols: [] };
    bucket.temps.push(details.air_temperature);
    if (index < series.length - 1) bucket.rain += rain;
    bucket.prob = Math.max(bucket.prob, rainChance(stepHours >= 6 ? rain / 3 : rain));
    bucket.wind = Math.max(bucket.wind, details.wind_speed * 3.6);
    if (symbol) bucket.symbols.push(symbol);
    dayBuckets.set(date, bucket);
    if (stepHours === 1 && entry.data.next_1_hours) {
      hours.push({
        time,
        temp: details.air_temperature,
        rh: details.relative_humidity,
        wind: details.wind_speed * 3.6,
        rain,
        rainProb: rainChance(rain),
        condition: fromSymbol(symbol),
        isDay: symbol.endsWith("_day") || (!symbol.endsWith("_night") && new Date(time).getHours() >= 6 && new Date(time).getHours() < 18),
      });
    }
  });
  const days: DayPoint[] = [...dayBuckets.entries()]
    .filter(([, bucket]) => bucket.temps.length >= 2)
    .slice(0, 7)
    .map(([date, bucket]) => {
      const tMax = Math.max(...bucket.temps);
      const tMin = Math.min(...bucket.temps);
      const worst = bucket.symbols.map(fromSymbol).sort((a, b) => severityRank(b) - severityRank(a))[0] ?? "clear";
      return { date, tMax, tMin, rain: bucket.rain, rainProb: bucket.prob, et0: hargreavesEt0(lat, new Date(`${date}T12:00:00`), tMax, tMin), windMax: bucket.wind, condition: worst };
    });
  const first = hours[0] ?? { temp: series[0].data.instant.details.air_temperature, rh: series[0].data.instant.details.relative_humidity, wind: 0, condition: "clear" as Condition, isDay: true };
  return {
    source: "MET Norway",
    fetchedAt: Date.now(),
    lat,
    lon,
    current: { temp: first.temp, rh: first.rh, wind: first.wind, condition: first.condition, isDay: first.isDay },
    hours,
    days,
    soil: null,
  };
}

const severityRank = (condition: Condition) => ["clear", "partly", "cloudy", "fog", "drizzle", "rain", "snow", "storm"].indexOf(condition);

const WEATHER_CACHE = "kisaansathi:weather:v1";
const WEATHER_TTL = 30 * 60 * 1000;

/** Open-Meteo first (has soil moisture and ET₀), MET Norway as the fallback provider. */
export async function getWeather(lat: number, lon: number, force = false): Promise<Weather> {
  const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
  const cache = readStore<Record<string, Weather>>(WEATHER_CACHE, {});
  const cached = cache[key];
  if (!force && cached && Date.now() - cached.fetchedAt < WEATHER_TTL) return cached;
  // Both providers start together so a blocked Open-Meteo doesn't delay the fallback.
  const metNorway = fromMetNorway(lat, lon);
  metNorway.catch(() => undefined);
  let weather: Weather;
  try {
    weather = await fromOpenMeteo(lat, lon);
  } catch {
    try {
      weather = await metNorway;
    } catch (error) {
      if (cached) return cached;
      throw error;
    }
  }
  writeStore(WEATHER_CACHE, { [key]: weather });
  return weather;
}

export type SprayWindow = { start: number; end: number; hours: number };

/** Hours that are good for spraying: light wind, no rain soon after, moderate heat. */
export function sprayWindows(hours: HourPoint[], horizonHours = 48): SprayWindow[] {
  const upcoming = hours.slice(0, horizonHours);
  const good = upcoming.map((hour, index) => {
    const rainSoon = upcoming.slice(index, index + 4).some((next) => next.rainProb >= 40 || next.rain >= 0.3);
    return hour.isDay && hour.wind >= 2 && hour.wind <= 15 && hour.temp >= 12 && hour.temp <= 32 && hour.rh < 92 && !rainSoon;
  });
  const windows: SprayWindow[] = [];
  good.forEach((isGood, index) => {
    if (!isGood) return;
    const last = windows.at(-1);
    if (last && last.end === upcoming[index].time) {
      last.end = upcoming[index].time + 3600000;
      last.hours += 1;
    } else {
      windows.push({ start: upcoming[index].time, end: upcoming[index].time + 3600000, hours: 1 });
    }
  });
  return windows.filter((window) => window.hours >= 2);
}

/** Leaf-wetness proxy: humid, mild hours drive most fungal infections. */
export function fungalRisk(hours: HourPoint[]) {
  const humidHours = hours.slice(0, 48).filter((hour) => hour.rh >= 85 && hour.temp >= 15 && hour.temp <= 30).length;
  const level: "low" | "moderate" | "high" = humidHours >= 14 ? "high" : humidHours >= 6 ? "moderate" : "low";
  return { humidHours, level };
}

export type WeatherAlert = { id: string; tone: "danger" | "amber" | "sky"; title: string; detail: string };

export function weatherAlerts(weather: Weather): WeatherAlert[] {
  const alerts: WeatherAlert[] = [];
  for (const day of weather.days.slice(0, 5)) {
    const label = new Date(`${day.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long" });
    if (day.rain >= 20) alerts.push({ id: `rain-${day.date}`, tone: "sky", title: `Heavy rain ${label}`, detail: `${Math.round(day.rain)} mm expected. Clear drainage channels and delay fertilizer or spraying.` });
    if (day.tMax >= 40) alerts.push({ id: `heat-${day.date}`, tone: "danger", title: `Heat stress ${label}`, detail: `High of ${Math.round(day.tMax)}°C. Irrigate early morning and avoid midday field work.` });
    if (day.tMin <= 4) alerts.push({ id: `cold-${day.date}`, tone: "sky", title: `Frost risk ${label}`, detail: `Low of ${Math.round(day.tMin)}°C. Give a light irrigation in the evening to protect crops.` });
    if (day.windMax >= 35) alerts.push({ id: `wind-${day.date}`, tone: "amber", title: `Strong wind ${label}`, detail: `Gusts near ${Math.round(day.windMax)} km/h. Avoid spraying and support tall crops.` });
  }
  const risk = fungalRisk(weather.hours);
  if (risk.level === "high") alerts.push({ id: "fungal", tone: "amber", title: "High fungal disease risk", detail: `${risk.humidHours} humid hours in the next 2 days. Scout leaves and keep a protective spray ready.` });
  return alerts;
}
