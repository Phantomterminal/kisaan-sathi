import { growthStage, soilWater, type Crop } from "./crops";
import { addDays, isoDate } from "./format";
import type { Weather } from "./weather";
import type { IrrigationMethod } from "./yield";

export const LITRES_PER_MM_ACRE = 4046.86;
export const methodEfficiency: Record<IrrigationMethod, number> = { drip: 0.9, sprinkler: 0.75, flood: 0.55, rainfed: 0.55 };

export type MoistureSource =
  | { kind: "model"; value: number; label: string }
  | { kind: "sensor"; value: number; label: string }
  | { kind: "feel"; value: "dry" | "moist" | "wet"; label: string };

export type IrrigationDay = {
  date: string;
  et0: number;
  kc: number;
  etc: number;
  rain: number;
  effectiveRain: number;
  depletion: number;
  depletionPct: number;
  irrigate: boolean;
  netMm: number;
  grossMm: number;
  litres: number;
  pumpMinutes: number;
};

export type IrrigationPlan = {
  days: IrrigationDay[];
  taw: number;
  raw: number;
  startDepletionPct: number;
  totalLitres: number;
  totalPumpMinutes: number;
  savedVsFlood: number;
  assumedWeather: boolean;
};

const rootDepth = (crop: Crop) =>
  crop.group === "vegetable" ? 0.45 : crop.group === "cane" || crop.name === "Cotton" || crop.name === "Pigeon pea" ? 1.0 : crop.name === "Paddy" ? 0.3 : 0.8;

/**
 * FAO-56 root-zone water balance over the forecast week: crop water use
 * (ET₀ × Kc) minus effective rain; irrigate back to field capacity once
 * depletion passes the readily available water, unless real rain is due.
 */
export function planIrrigation(options: {
  crop: Crop;
  sowing: Date;
  soil: string;
  method: IrrigationMethod;
  acres: number;
  pumpLpm: number;
  moisture: MoistureSource;
  weather: Weather | null;
}): IrrigationPlan {
  const { crop, soil, method, acres, pumpLpm, weather } = options;
  const water = soilWater[soil] ?? soilWater["Clay loam"];
  const zr = rootDepth(crop);
  const taw = 1000 * (water.fc - water.wp) * zr;
  const allowable = crop.name === "Paddy" ? 0.2 : crop.group === "vegetable" ? 0.35 : 0.5;
  const raw = taw * allowable;
  const efficiency = methodEfficiency[method];

  let depletion: number;
  if (options.moisture.kind === "feel") depletion = taw * { dry: 0.7, moist: 0.35, wet: 0.08 }[options.moisture.value];
  else depletion = 1000 * (water.fc - options.moisture.value) * zr;
  depletion = Math.min(taw, Math.max(0, depletion));
  const startDepletionPct = Math.round((depletion / taw) * 100);

  const today = new Date();
  const forecast = weather?.days.length
    ? weather.days.slice(0, 7)
    : Array.from({ length: 7 }, (_, index) => ({ date: isoDate(addDays(today, index)), et0: 5, rain: 0 }));

  const days: IrrigationDay[] = forecast.map((day, index) => {
    const date = new Date(`${day.date}T12:00:00`);
    const stage = growthStage(crop, options.sowing, date);
    const kc = stage.key === "planned" ? 0 : stage.kc;
    const etc = day.et0 * kc;
    const effectiveRain = day.rain >= 5 ? day.rain * 0.8 : day.rain * 0.3;
    depletion = Math.min(taw, Math.max(0, depletion + etc - effectiveRain));
    const tomorrowRain = forecast[index + 1]?.rain ?? 0;
    // Irrigation stops as the crop matures (last 10% of the season) to aid drying and harvest.
    const maturing = stage.progress >= 0.9 && crop.group !== "cane";
    const irrigate = kc > 0 && !maturing && depletion >= raw && tomorrowRain < 10;
    const netMm = irrigate ? depletion : 0;
    const grossMm = netMm / efficiency;
    const litres = grossMm * LITRES_PER_MM_ACRE * acres;
    const entry: IrrigationDay = {
      date: day.date,
      et0: day.et0,
      kc,
      etc,
      rain: day.rain,
      effectiveRain,
      depletion,
      depletionPct: Math.round((depletion / taw) * 100),
      irrigate,
      netMm,
      grossMm,
      litres,
      pumpMinutes: pumpLpm > 0 ? litres / pumpLpm : 0,
    };
    if (irrigate) depletion = 0;
    return entry;
  });

  const totalLitres = days.reduce((sum, day) => sum + day.litres, 0);
  const floodLitres = days.reduce((sum, day) => sum + (day.netMm / methodEfficiency.flood) * LITRES_PER_MM_ACRE * acres, 0);
  return {
    days,
    taw,
    raw,
    startDepletionPct,
    totalLitres,
    totalPumpMinutes: pumpLpm > 0 ? totalLitres / pumpLpm : 0,
    savedVsFlood: Math.max(0, floodLitres - totalLitres),
    assumedWeather: !weather?.days.length,
  };
}
