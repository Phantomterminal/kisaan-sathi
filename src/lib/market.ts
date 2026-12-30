import { cropByName, type Crop } from "./crops";
import { fetchJson, hashString, readStore, writeStore } from "./format";
import { districtsOf, stateName } from "./geo";

export type MarketQuote = { market: string; district: string; price: number; min: number; max: number; arrival: string; variety: string; distanceKm: number };
export type PricePoint = { label: string; price: number; projected?: boolean };
export type MarketView = {
  source: "live" | "estimate";
  sourceNote: string;
  crop: Crop;
  quotes: MarketQuote[];
  current: number;
  history: PricePoint[];
  average: number;
  nextMonth: number;
  signal: "sell" | "hold";
  reason: string;
};

// Commodity names as published by Agmarknet on data.gov.in.
const agmarknetName: Record<string, string> = {
  Wheat: "Wheat", Paddy: "Paddy(Dhan)(Common)", Maize: "Maize", Soybean: "Soyabean", Cotton: "Cotton",
  Chickpea: "Bengal Gram(Gram)(Whole)", Mustard: "Mustard", "Pigeon pea": "Arhar (Tur/Red Gram)(Whole)",
  Moong: "Green Gram (Moong)(Whole)", Groundnut: "Groundnut", Sugarcane: "Sugarcane", Tomato: "Tomato",
  Onion: "Onion", Potato: "Potato", "Pearl millet": "Bajra(Pearl Millet/Cumbu)", Sorghum: "Jowar(Sorghum)",
  Chilli: "Green Chilli", Brinjal: "Brinjal", Okra: "Bhindi(Ladies Finger)",
  Garlic: "Garlic", Cauliflower: "Cauliflower", Cabbage: "Cabbage", "Green pea": "Peas Wet", Coriander: "Corriander seed",
  Cumin: "Cummin Seed(Jeera)", Turmeric: "Turmeric", Ginger: "Ginger(Green)", "Bottle gourd": "Bottle gourd", Watermelon: "Water Melon",
};

// Public demo key published on data.gov.in (10 records per call); set
// VITE_DATA_GOV_API_KEY for full access.
const PUBLIC_SAMPLE_KEY = "579b464db66ec23bdd000001cdd3946e44ce4aad7209ff7b23ac571b";

type AgmarknetRecord = { state: string; district: string; market: string; commodity: string; variety?: string; arrival_date: string; min_price: string; max_price: string; modal_price: string };

const LIVE_CACHE = "kisaansathi:mandi:v1";
let liveUnavailableUntil = 0;
const LIVE_TTL = 6 * 60 * 60 * 1000;

async function liveQuotes(stateCode: string, district: string, crop: Crop): Promise<MarketQuote[]> {
  const cacheKey = `${stateCode}|${crop.name}`;
  const cache = readStore<Record<string, { at: number; records: AgmarknetRecord[] }>>(LIVE_CACHE, {});
  let records = cache[cacheKey] && Date.now() - cache[cacheKey].at < LIVE_TTL ? cache[cacheKey].records : null;
  if (!records) {
    if (Date.now() < liveUnavailableUntil) throw new Error("Agmarknet recently unreachable");
    const url = new URL("https://api.data.gov.in/resource/9ef84268-d588-465a-a308-a864a43d0070");
    url.searchParams.set("api-key", import.meta.env.VITE_DATA_GOV_API_KEY?.trim() || PUBLIC_SAMPLE_KEY);
    url.searchParams.set("format", "json");
    url.searchParams.set("limit", "200");
    url.searchParams.set("filters[state.keyword]", stateName(stateCode));
    url.searchParams.set("filters[commodity]", agmarknetName[crop.name] ?? crop.name);
    const data = await fetchJson<{ records?: AgmarknetRecord[] }>(url.toString(), { timeoutMs: 5000 }).catch((error: Error) => {
      liveUnavailableUntil = Date.now() + 10 * 60 * 1000;
      throw error;
    });
    records = data.records ?? [];
    writeStore(LIVE_CACHE, { ...cache, [cacheKey]: { at: Date.now(), records } });
  }
  return records
    .map((record) => ({
      market: record.market,
      district: record.district,
      price: Number(record.modal_price),
      min: Number(record.min_price),
      max: Number(record.max_price),
      arrival: record.arrival_date,
      variety: record.variety ?? "",
      distanceKm: record.district.toLowerCase() === district.toLowerCase() ? 10 : 60,
    }))
    .filter((quote) => quote.price > 0)
    .sort((a, b) => a.distanceKm - b.distanceKm || b.price - a.price);
}

/** Month multipliers: prices dip in harvest months and firm up in the lean season. */
function seasonalFactor(crop: Crop, month: number) {
  const harvestMonths = crop.sowMonths.map((sow) => ((sow - 1 + Math.round(crop.duration / 30)) % 12));
  const distance = Math.min(...harvestMonths.map((harvest) => Math.min(Math.abs(harvest - month), 12 - Math.abs(harvest - month))));
  const amplitude = crop.group === "vegetable" ? 0.14 : 0.06;
  return 1 - amplitude * Math.cos((Math.PI * Math.min(distance, 6)) / 6);
}

function estimatedQuotes(stateCode: string, district: string, crop: Crop): MarketQuote[] {
  const neighbours = districtsOf(stateCode).filter((name) => name !== district);
  const seed = hashString(`${stateCode}|${district}|${crop.name}`);
  const picks = [neighbours[seed % Math.max(1, neighbours.length)], neighbours[(seed >> 3) % Math.max(1, neighbours.length)]]
    .filter((name, index, list) => name && list.indexOf(name) === index);
  const base = crop.price * (1 + ((seed % 9) - 4) / 100) * seasonalFactor(crop, new Date().getMonth());
  const today = new Date().toLocaleDateString("en-GB");
  return [
    { market: `${district} Krishi Upaj Mandi`, district, offset: 0, distanceKm: 12 },
    ...picks.map((name, index) => ({ market: `${name} Mandi`, district: name, offset: index === 0 ? 0.025 : -0.015, distanceKm: index === 0 ? 55 : 80 })),
  ].map((entry) => {
    const price = Math.round((base * (1 + entry.offset)) / 10) * 10;
    return { market: entry.market, district: entry.district, price, min: Math.round(price * 0.93), max: Math.round(price * 1.06), arrival: today, variety: "FAQ (estimate)", distanceKm: entry.distanceKm };
  });
}

export async function loadMarket(stateCode: string, district: string, cropName: string): Promise<MarketView> {
  const crop = cropByName(cropName);
  let quotes: MarketQuote[] = [];
  let source: MarketView["source"] = "estimate";
  let sourceNote = "Estimated from reference prices and seasonal patterns. Not an official rate.";
  try {
    quotes = await liveQuotes(stateCode, district, crop);
    if (quotes.length) {
      source = "live";
      sourceNote = `Live Agmarknet arrivals via data.gov.in · ${quotes[0].arrival}`;
    }
  } catch {
    sourceNote = "Live Agmarknet feed unreachable; showing estimates. Not an official rate.";
  }
  if (!quotes.length) quotes = estimatedQuotes(stateCode, district, crop);
  const nearest = quotes.filter((quote) => quote.distanceKm === quotes[0].distanceKm);
  const current = Math.round(nearest.reduce((sum, quote) => sum + quote.price, 0) / nearest.length);

  // Trend line: seasonal model anchored to the current price.
  const month = new Date().getMonth();
  const anchor = current / seasonalFactor(crop, month);
  const history: PricePoint[] = Array.from({ length: 12 }, (_, index) => {
    const offset = index - 11;
    const date = new Date(new Date().getFullYear(), month + offset, 1);
    const wobble = 1 + (((hashString(`${crop.name}${date.getMonth()}${date.getFullYear()}`) % 7) - 3) / 100);
    return { label: date.toLocaleDateString("en-IN", { month: "short" }), price: offset === 0 ? current : Math.round(anchor * seasonalFactor(crop, date.getMonth()) * wobble) };
  });
  const nextMonth = Math.round(anchor * seasonalFactor(crop, (month + 1) % 12));
  history.push({ label: new Date(new Date().getFullYear(), month + 1, 1).toLocaleDateString("en-IN", { month: "short" }), price: nextMonth, projected: true });
  const average = Math.round(history.slice(0, 12).reduce((sum, point) => sum + point.price, 0) / 12);
  const expectedChange = (nextMonth - current) / current;
  const storageCost = crop.group === "vegetable" ? 0.04 : 0.01;
  const signal: MarketView["signal"] = expectedChange > storageCost + 0.01 ? "hold" : "sell";
  const reason = signal === "hold"
    ? `Prices usually rise about ${Math.round(expectedChange * 100)}% next month, more than the ~${Math.round(storageCost * 100)}% cost of storing.`
    : current >= average
      ? `Today's price is ${Math.round(((current - average) / average) * 100)}% above the 12-month average.`
      : `Prices are not expected to rise enough next month to cover storage and risk.`;
  return { source, sourceNote, crop, quotes, current, history, average, nextMonth, signal, reason };
}

export type SaleCosts = { transportPerQtlKm: number; commissionPct: number; handlingPerQtl: number };
export const defaultSaleCosts: SaleCosts = { transportPerQtlKm: 0.8, commissionPct: 1.5, handlingPerQtl: 15 };

export function netPerQuintal(quote: MarketQuote, costs: SaleCosts) {
  return quote.price - quote.distanceKm * costs.transportPerQtlKm - (quote.price * costs.commissionPct) / 100 - costs.handlingPerQtl;
}
