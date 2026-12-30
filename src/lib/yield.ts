import type { ClimateNormals } from "./climate";
import type { Crop } from "./crops";
import { clamp } from "./format";
import type { Weather } from "./weather";

export type IrrigationMethod = "drip" | "sprinkler" | "flood" | "rainfed";
export type Severity = "none" | "low" | "moderate" | "high";

export type YieldInputs = {
  crop: Crop;
  acres: number;
  sowing: Date;
  soil: string;
  method: IrrigationMethod;
  npk: { N: number; P: number; K: number };
  seed: "certified" | "saved";
  cropHealth: Severity;
  price: number;
};

export type YieldFactor = { key: string; label: string; effect: number; note: string };

export type YieldForecast = {
  perAcre: number;
  low: number;
  high: number;
  total: number;
  revenue: number;
  harvestDate: Date;
  factors: YieldFactor[];
  seasonRain: number | null;
  waterNeed: number;
  confidence: number;
};

const seasonWaterNeed = (crop: Crop) =>
  crop.name === "Paddy" ? 1100 : crop.name === "Sugarcane" ? 1800 : crop.water === "high" ? 900 : crop.water === "medium" ? 520 : 360;

/**
 * Rule-based agronomic ensemble: a typical yield adjusted by soil fit, nutrient
 * balance, water supply, heat stress, sowing timing, seed quality and crop health.
 * Each factor is reported so the farmer can see why the number moved.
 */
export function forecastYield(inputs: YieldInputs, weather: Weather | null, normals: ClimateNormals | null): YieldForecast {
  const { crop } = inputs;
  const factors: YieldFactor[] = [];

  const soilFit = crop.soils.includes(inputs.soil);
  factors.push({ key: "soil", label: "Soil match", effect: soilFit ? 0.04 : -0.08, note: soilFit ? `${inputs.soil} suits ${crop.name}.` : `${crop.name} prefers ${crop.soils.slice(0, 2).join(" or ")}.` });

  const gap = (Math.abs(inputs.npk.N - crop.npk.N) + Math.abs(inputs.npk.P - crop.npk.P) + Math.abs(inputs.npk.K - crop.npk.K)) / 3;
  const weakest = (["N", "P", "K"] as const).reduce((worst, key) => (inputs.npk[key] - crop.npk[key] < inputs.npk[worst] - crop.npk[worst] ? key : worst), "N" as "N" | "P" | "K");
  factors.push({ key: "nutrients", label: "Nutrient balance", effect: clamp((12 - gap) / 100, -0.18, 0.06), note: gap < 12 ? "Soil N-P-K is close to the crop's needs." : `Largest gap is ${({ N: "nitrogen", P: "phosphorus", K: "potassium" })[weakest]}; correct it with a soil-test dose.` });

  const harvestDate = new Date(inputs.sowing.getTime() + crop.duration * 86400000);
  const waterNeed = seasonWaterNeed(crop);
  let seasonRain: number | null = null;
  if (normals) {
    seasonRain = 0;
    for (let offset = 0; offset < crop.duration; offset += 30) {
      const month = new Date(inputs.sowing.getTime() + offset * 86400000).getMonth();
      seasonRain += normals.months[month].rain * Math.min(1, (crop.duration - offset) / 30);
    }
    seasonRain = Math.round(seasonRain);
  }
  const methodEffect: Record<IrrigationMethod, number> = { drip: 0.08, sprinkler: 0.04, flood: 0, rainfed: 0 };
  let waterEffect = methodEffect[inputs.method];
  let waterNote = { drip: "Drip keeps moisture even and feeds roots directly.", sprinkler: "Sprinklers give fairly even water.", flood: "Flood irrigation works but wastes water at the edges.", rainfed: "" }[inputs.method];
  if (inputs.method === "rainfed") {
    const ratio = seasonRain === null ? 0.7 : seasonRain / waterNeed;
    waterEffect = -clamp((1 - ratio) * 0.45, 0, 0.4);
    waterNote = seasonRain === null
      ? "Rainfall normals unavailable; assuming a typical rainfed shortfall."
      : `Normal season rain ≈ ${seasonRain} mm vs ${waterNeed} mm crop need.`;
  }
  factors.push({ key: "water", label: "Water supply", effect: waterEffect, note: waterNote });

  let heatEffect = 0;
  let heatNote = "No heat stress expected in the forecast window.";
  const floweringMonth = new Date(inputs.sowing.getTime() + crop.duration * 0.6 * 86400000).getMonth();
  const floweringTemp = normals?.months[floweringMonth].temp;
  if (floweringTemp !== undefined && floweringTemp > crop.heatLimit - 6) {
    heatEffect -= clamp((floweringTemp - (crop.heatLimit - 6)) * 0.025, 0, 0.15);
    heatNote = `Flowering falls in a warm month (~${floweringTemp}°C mean).`;
  }
  const now = Date.now();
  if (weather && inputs.sowing.getTime() <= now && harvestDate.getTime() >= now) {
    const hotDays = weather.days.filter((day) => day.tMax > crop.heatLimit).length;
    if (hotDays) {
      heatEffect -= Math.min(0.15, hotDays * 0.03);
      heatNote = `${hotDays} day(s) above ${crop.heatLimit}°C in the 7-day forecast.`;
    }
  }
  factors.push({ key: "heat", label: "Heat stress", effect: clamp(heatEffect, -0.25, 0), note: heatNote });

  const sowMonth = inputs.sowing.getMonth() + 1;
  const monthGap = Math.min(...crop.sowMonths.map((month) => Math.min(Math.abs(month - sowMonth), 12 - Math.abs(month - sowMonth))));
  factors.push({ key: "timing", label: "Sowing time", effect: monthGap === 0 ? 0.02 : monthGap === 1 ? -0.05 : -0.15, note: monthGap === 0 ? "Sown in the ideal window." : `Ideal sowing months: ${crop.sowMonths.map((month) => new Date(2026, month - 1, 1).toLocaleDateString("en-IN", { month: "short" })).join(", ")}.` });

  factors.push({ key: "seed", label: "Seed quality", effect: inputs.seed === "certified" ? 0.05 : -0.06, note: inputs.seed === "certified" ? `Certified seed (${crop.variety}).` : "Farm-saved seed loses vigour over seasons." });

  const healthEffect: Record<Severity, number> = { none: 0, low: -0.03, moderate: -0.1, high: -0.22 };
  factors.push({ key: "health", label: "Crop health", effect: healthEffect[inputs.cropHealth], note: inputs.cropHealth === "none" ? "No disease from your latest scans." : `Latest scan showed ${inputs.cropHealth} severity; treat early to limit loss.` });

  const multiplier = factors.reduce((total, factor) => total * (1 + factor.effect), 1);
  const perAcre = crop.baseYield * multiplier;
  const spread = 0.1 + (inputs.method === "rainfed" ? 0.06 : 0) + (normals?.source === "NASA POWER" ? 0 : 0.03) + (weather ? 0 : 0.03);
  const total = perAcre * inputs.acres;
  return {
    perAcre,
    low: perAcre * (1 - spread),
    high: perAcre * (1 + spread),
    total,
    revenue: total * inputs.price,
    harvestDate,
    factors,
    seasonRain,
    waterNeed,
    confidence: Math.round((1 - spread) * 100),
  };
}
