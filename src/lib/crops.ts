export type Season = "Kharif" | "Rabi" | "Zaid";
export type CropGroup = "cereal" | "pulse" | "oilseed" | "vegetable" | "fibre" | "cane" | "millet";

export type Crop = {
  name: string;
  hi: string;
  group: CropGroup;
  seasons: Season[];
  /** Days from sowing to harvest. */
  duration: number;
  /** FAO-56 crop coefficients: initial, mid-season, late-season. */
  kc: [number, number, number];
  /** Typical yield, quintal per acre, under good management. */
  baseYield: number;
  /**
   * Reference price, ₹ per quintal: the Minimum Support Price where one exists — Kharif 2026-27
   * (CCEA, 13 May 2026) and Rabi marketing season 2027-28 (CCEA, 30 Sep 2026); cotton is medium staple,
   * sorghum is hybrid jowar. Vegetables and sugarcane have no MSP: typical mandi modal / FRP-linked price.
   */
  price: number;
  /** Soil nutrient preference on the app's 0–100 index scale. */
  npk: { N: number; P: number; K: number };
  soils: string[];
  /** Daily maximum (°C) above which yield losses begin. */
  heatLimit: number;
  water: "low" | "medium" | "high";
  /** Months (1–12) suited for sowing. */
  sowMonths: number[];
  variety: string;
};

export const SOILS = ["Black soil", "Clay", "Clay loam", "Alluvial", "Sandy loam", "Red soil", "Laterite"];
export const SOIL_HI: Record<string, string> = { "Black soil": "काली मिट्टी", Clay: "चिकनी मिट्टी", "Clay loam": "चिकनी दोमट", Alluvial: "जलोढ़ मिट्टी", "Sandy loam": "बलुई दोमट", "Red soil": "लाल मिट्टी", Laterite: "लैटेराइट" };
/** Hindi for scheme levels and insurance plan kinds. */
export const LEVEL_HI: Record<string, string> = { Central: "केंद्र", State: "राज्य", "Crop-specific": "फसल-विशेष" };

/** Field capacity and wilting point (m³/m³) for each soil, used by the water balance. */
export const soilWater: Record<string, { fc: number; wp: number }> = {
  "Black soil": { fc: 0.42, wp: 0.24 }, Clay: { fc: 0.4, wp: 0.22 }, "Clay loam": { fc: 0.36, wp: 0.18 },
  Alluvial: { fc: 0.3, wp: 0.13 }, "Sandy loam": { fc: 0.22, wp: 0.09 }, "Red soil": { fc: 0.25, wp: 0.12 }, Laterite: { fc: 0.24, wp: 0.12 },
};

export const CROPS: Crop[] = [
  { name: "Wheat", hi: "गेहूं", group: "cereal", seasons: ["Rabi"], duration: 125, kc: [0.4, 1.15, 0.3], baseYield: 18, price: 2610, npk: { N: 70, P: 55, K: 58 }, soils: ["Alluvial", "Clay loam", "Black soil"], heatLimit: 32, water: "medium", sowMonths: [11, 12], variety: "HD-3226 / GW-322" },
  { name: "Paddy", hi: "धान", group: "cereal", seasons: ["Kharif"], duration: 120, kc: [1.05, 1.2, 0.9], baseYield: 22, price: 2441, npk: { N: 75, P: 50, K: 55 }, soils: ["Clay", "Clay loam", "Alluvial"], heatLimit: 38, water: "high", sowMonths: [6, 7], variety: "Pusa Basmati 1509 / MTU-1010" },
  { name: "Maize", hi: "मक्का", group: "cereal", seasons: ["Kharif", "Rabi"], duration: 110, kc: [0.3, 1.2, 0.5], baseYield: 24, price: 2410, npk: { N: 72, P: 58, K: 60 }, soils: ["Alluvial", "Clay loam", "Black soil", "Red soil"], heatLimit: 38, water: "medium", sowMonths: [6, 7, 10, 11], variety: "DHM-117 hybrid" },
  { name: "Soybean", hi: "सोयाबीन", group: "oilseed", seasons: ["Kharif"], duration: 100, kc: [0.4, 1.15, 0.5], baseYield: 9, price: 5708, npk: { N: 38, P: 55, K: 62 }, soils: ["Black soil", "Clay loam"], heatLimit: 37, water: "medium", sowMonths: [6, 7], variety: "JS-20-34 / NRC-150" },
  { name: "Cotton", hi: "कपास", group: "fibre", seasons: ["Kharif"], duration: 165, kc: [0.35, 1.15, 0.6], baseYield: 7, price: 8267, npk: { N: 65, P: 55, K: 60 }, soils: ["Black soil", "Clay loam", "Alluvial"], heatLimit: 42, water: "medium", sowMonths: [5, 6], variety: "Bt hybrid (approved)" },
  { name: "Chickpea", hi: "चना", group: "pulse", seasons: ["Rabi"], duration: 110, kc: [0.4, 1.0, 0.35], baseYield: 7, price: 5958, npk: { N: 34, P: 64, K: 46 }, soils: ["Black soil", "Clay loam", "Sandy loam"], heatLimit: 33, water: "low", sowMonths: [10, 11], variety: "JG-14 / RVG-202" },
  { name: "Mustard", hi: "सरसों", group: "oilseed", seasons: ["Rabi"], duration: 115, kc: [0.35, 1.05, 0.35], baseYield: 6.5, price: 6613, npk: { N: 55, P: 52, K: 50 }, soils: ["Alluvial", "Sandy loam", "Clay loam"], heatLimit: 30, water: "low", sowMonths: [10, 11], variety: "Pusa Mustard-28 / RH-725" },
  { name: "Pigeon pea", hi: "अरहर", group: "pulse", seasons: ["Kharif"], duration: 160, kc: [0.4, 1.15, 0.45], baseYield: 5.5, price: 8450, npk: { N: 30, P: 62, K: 48 }, soils: ["Black soil", "Red soil", "Sandy loam"], heatLimit: 40, water: "low", sowMonths: [6, 7], variety: "ICPL-87119 / TJT-501" },
  { name: "Moong", hi: "मूंग", group: "pulse", seasons: ["Zaid", "Kharif"], duration: 70, kc: [0.4, 1.05, 0.6], baseYield: 4, price: 8780, npk: { N: 32, P: 60, K: 44 }, soils: ["Sandy loam", "Alluvial", "Red soil"], heatLimit: 40, water: "low", sowMonths: [3, 4, 7], variety: "IPM-205-7 / SML-668" },
  { name: "Groundnut", hi: "मूंगफली", group: "oilseed", seasons: ["Kharif", "Zaid"], duration: 115, kc: [0.4, 1.15, 0.6], baseYield: 9, price: 7517, npk: { N: 35, P: 60, K: 55 }, soils: ["Sandy loam", "Red soil", "Alluvial"], heatLimit: 38, water: "medium", sowMonths: [2, 3, 6, 7], variety: "GJG-32 / TG-37A" },
  { name: "Sugarcane", hi: "गन्ना", group: "cane", seasons: ["Zaid", "Rabi"], duration: 330, kc: [0.4, 1.25, 0.75], baseYield: 320, price: 355, npk: { N: 80, P: 55, K: 70 }, soils: ["Alluvial", "Black soil", "Clay loam"], heatLimit: 42, water: "high", sowMonths: [2, 3, 10], variety: "Co-0238 / CoM-0265" },
  { name: "Tomato", hi: "टमाटर", group: "vegetable", seasons: ["Kharif", "Rabi", "Zaid"], duration: 120, kc: [0.6, 1.15, 0.8], baseYield: 100, price: 1800, npk: { N: 65, P: 65, K: 72 }, soils: ["Sandy loam", "Red soil", "Alluvial", "Clay loam"], heatLimit: 35, water: "medium", sowMonths: [1, 6, 7, 10, 11], variety: "Arka Rakshak (hybrid)" },
  { name: "Onion", hi: "प्याज", group: "vegetable", seasons: ["Rabi", "Kharif"], duration: 130, kc: [0.7, 1.05, 0.75], baseYield: 100, price: 1700, npk: { N: 60, P: 55, K: 65 }, soils: ["Alluvial", "Sandy loam", "Clay loam", "Red soil"], heatLimit: 36, water: "medium", sowMonths: [6, 7, 11, 12], variety: "Bhima Super / N-53" },
  { name: "Potato", hi: "आलू", group: "vegetable", seasons: ["Rabi"], duration: 110, kc: [0.5, 1.15, 0.75], baseYield: 100, price: 1300, npk: { N: 70, P: 65, K: 75 }, soils: ["Alluvial", "Sandy loam"], heatLimit: 30, water: "medium", sowMonths: [10, 11], variety: "Kufri Pukhraj / Kufri Jyoti" },
  { name: "Pearl millet", hi: "बाजरा", group: "millet", seasons: ["Kharif", "Zaid"], duration: 85, kc: [0.3, 1.0, 0.3], baseYield: 8, price: 2900, npk: { N: 55, P: 40, K: 40 }, soils: ["Sandy loam", "Alluvial", "Red soil"], heatLimit: 42, water: "low", sowMonths: [3, 6, 7], variety: "HHB-67 Improved" },
  { name: "Sorghum", hi: "ज्वार", group: "millet", seasons: ["Kharif", "Rabi"], duration: 110, kc: [0.3, 1.0, 0.55], baseYield: 7, price: 4023, npk: { N: 55, P: 45, K: 45 }, soils: ["Black soil", "Red soil", "Clay loam"], heatLimit: 40, water: "low", sowMonths: [6, 7, 9, 10], variety: "CSH-16 / M-35-1" },
  { name: "Chilli", hi: "मिर्च", group: "vegetable", seasons: ["Kharif", "Rabi"], duration: 150, kc: [0.6, 1.05, 0.9], baseYield: 50, price: 2500, npk: { N: 62, P: 58, K: 65 }, soils: ["Black soil", "Red soil", "Sandy loam"], heatLimit: 37, water: "medium", sowMonths: [6, 7, 8, 10], variety: "Pusa Jwala / G-4" },
  { name: "Brinjal", hi: "बैंगन", group: "vegetable", seasons: ["Kharif", "Rabi", "Zaid"], duration: 140, kc: [0.6, 1.05, 0.9], baseYield: 100, price: 1500, npk: { N: 62, P: 55, K: 62 }, soils: ["Sandy loam", "Clay loam", "Alluvial", "Red soil"], heatLimit: 37, water: "medium", sowMonths: [2, 6, 7, 10], variety: "Pusa Purple Long" },
  { name: "Okra", hi: "भिंडी", group: "vegetable", seasons: ["Zaid", "Kharif"], duration: 100, kc: [0.5, 1.0, 0.85], baseYield: 45, price: 2000, npk: { N: 58, P: 52, K: 55 }, soils: ["Sandy loam", "Alluvial", "Clay loam"], heatLimit: 40, water: "medium", sowMonths: [2, 3, 6, 7], variety: "Arka Anamika / Parbhani Kranti" },
  // More vegetables and spices (no MSP: typical mandi modal prices; yields are good-management averages).
  { name: "Garlic", hi: "लहसुन", group: "vegetable", seasons: ["Rabi"], duration: 150, kc: [0.7, 1.0, 0.7], baseYield: 40, price: 6000, npk: { N: 60, P: 55, K: 62 }, soils: ["Alluvial", "Sandy loam", "Clay loam"], heatLimit: 30, water: "medium", sowMonths: [10, 11], variety: "G-282 / Yamuna Safed-3" },
  { name: "Cauliflower", hi: "फूलगोभी", group: "vegetable", seasons: ["Rabi", "Kharif"], duration: 100, kc: [0.7, 1.05, 0.95], baseYield: 80, price: 1500, npk: { N: 70, P: 60, K: 62 }, soils: ["Alluvial", "Clay loam", "Sandy loam"], heatLimit: 30, water: "medium", sowMonths: [8, 9, 10], variety: "Pusa Snowball K-1 / Pusa Sharad" },
  { name: "Cabbage", hi: "पत्तागोभी", group: "vegetable", seasons: ["Rabi"], duration: 100, kc: [0.7, 1.05, 0.95], baseYield: 100, price: 1000, npk: { N: 70, P: 58, K: 62 }, soils: ["Alluvial", "Clay loam", "Sandy loam"], heatLimit: 30, water: "medium", sowMonths: [9, 10, 11], variety: "Golden Acre / Pusa Drumhead" },
  { name: "Green pea", hi: "मटर", group: "vegetable", seasons: ["Rabi"], duration: 100, kc: [0.5, 1.15, 1.1], baseYield: 35, price: 2500, npk: { N: 35, P: 60, K: 50 }, soils: ["Alluvial", "Clay loam", "Sandy loam"], heatLimit: 30, water: "low", sowMonths: [10, 11], variety: "Arkel / Pusa Pragati" },
  { name: "Coriander", hi: "धनिया", group: "vegetable", seasons: ["Rabi"], duration: 110, kc: [0.5, 1.0, 0.6], baseYield: 5, price: 7000, npk: { N: 45, P: 50, K: 45 }, soils: ["Black soil", "Clay loam", "Sandy loam"], heatLimit: 30, water: "low", sowMonths: [10, 11], variety: "RCr-436 / Hisar Anand" },
  { name: "Cumin", hi: "जीरा", group: "vegetable", seasons: ["Rabi"], duration: 110, kc: [0.4, 1.0, 0.6], baseYield: 2.5, price: 20000, npk: { N: 40, P: 45, K: 40 }, soils: ["Sandy loam", "Alluvial"], heatLimit: 30, water: "low", sowMonths: [11, 12], variety: "GC-4 / RZ-209" },
  { name: "Turmeric", hi: "हल्दी", group: "vegetable", seasons: ["Kharif"], duration: 240, kc: [0.5, 1.05, 0.8], baseYield: 20, price: 12000, npk: { N: 65, P: 55, K: 70 }, soils: ["Clay loam", "Red soil", "Alluvial"], heatLimit: 38, water: "high", sowMonths: [5, 6], variety: "Pratibha / Salem (yield as dried rhizome)" },
  { name: "Ginger", hi: "अदरक", group: "vegetable", seasons: ["Kharif"], duration: 240, kc: [0.5, 1.05, 0.8], baseYield: 60, price: 3500, npk: { N: 65, P: 55, K: 70 }, soils: ["Sandy loam", "Red soil", "Clay loam", "Laterite"], heatLimit: 35, water: "high", sowMonths: [4, 5, 6], variety: "Varada / Mahima" },
  { name: "Bottle gourd", hi: "लौकी", group: "vegetable", seasons: ["Zaid", "Kharif"], duration: 90, kc: [0.5, 1.0, 0.75], baseYield: 100, price: 1200, npk: { N: 55, P: 50, K: 55 }, soils: ["Sandy loam", "Alluvial", "Clay loam"], heatLimit: 40, water: "medium", sowMonths: [2, 3, 6, 7], variety: "Pusa Naveen / Arka Bahar" },
  { name: "Watermelon", hi: "तरबूज", group: "vegetable", seasons: ["Zaid"], duration: 90, kc: [0.4, 1.0, 0.75], baseYield: 120, price: 1000, npk: { N: 50, P: 50, K: 60 }, soils: ["Sandy loam", "Alluvial"], heatLimit: 42, water: "medium", sowMonths: [1, 2, 3], variety: "Sugar Baby / Arka Manik" },
];

export const cropByName = (name: string) => CROPS.find((crop) => crop.name === name) ?? CROPS[0];
export const CROP_NAMES = CROPS.map((crop) => crop.name);

export type GrowthStage = { key: "initial" | "development" | "mid" | "late" | "harvest" | "planned"; label: string; kc: number; progress: number; dayOfSeason: number };

/** Growth stage and FAO-56 crop coefficient for a crop sown on `sowing`, as of `on`. */
export function growthStage(crop: Crop, sowing: Date, on = new Date()): GrowthStage {
  const day = Math.floor((on.getTime() - sowing.getTime()) / 86400000);
  const progress = Math.min(1, Math.max(0, day / crop.duration));
  const [ini, mid, end] = crop.kc;
  if (day < 0) return { key: "planned", label: "Not sown yet", kc: 0, progress: 0, dayOfSeason: day };
  if (day > crop.duration) return { key: "harvest", label: "Ready to harvest", kc: end, progress: 1, dayOfSeason: day };
  if (progress < 0.15) return { key: "initial", label: "Establishment", kc: ini, progress, dayOfSeason: day };
  if (progress < 0.4) {
    const t = (progress - 0.15) / 0.25;
    return { key: "development", label: "Vegetative growth", kc: ini + (mid - ini) * t, progress, dayOfSeason: day };
  }
  if (progress < 0.8) return { key: "mid", label: crop.group === "vegetable" ? "Flowering & fruiting" : "Flowering & grain fill", kc: mid, progress, dayOfSeason: day };
  const t = (progress - 0.8) / 0.2;
  return { key: "late", label: "Maturity", kc: mid + (end - mid) * t, progress, dayOfSeason: day };
}

export function currentSeason(date = new Date()): Season {
  const month = date.getMonth() + 1;
  if (month >= 6 && month <= 9) return "Kharif";
  if (month >= 10 || month <= 2) return "Rabi";
  return "Zaid";
}

type CareNotes = { seed: string; water: string; growth: string; harvest: string };
const groupCare: Record<CropGroup, CareNotes> = {
  cereal: { seed: "Use certified seed; treat with a seed fungicide or Trichoderma (4 g/kg) before sowing.", water: "Never skip irrigation at crown-root, flowering and grain-fill stages.", growth: "Top-dress nitrogen in two splits and scout weekly for rust, blast or stem borer.", harvest: "Harvest when grains are hard; dry to about 12–14% moisture before storage." },
  pulse: { seed: "Treat seed with Rhizobium + PSB culture and Trichoderma; sow in rows for easy weeding.", water: "Light irrigation at branching and pod fill only; pulses dislike waterlogging.", growth: "Install pheromone traps (5/acre) and bird perches for pod borer before flowering.", harvest: "Harvest when most pods turn brown; dry well to avoid storage bruchids." },
  oilseed: { seed: "Use certified seed at the recommended rate; treat with Thiram or Trichoderma.", water: "Irrigate at flowering and pod or seed fill; keep the field drained after rain.", growth: "Apply sulphur (gypsum) for oil content; watch aphids, whitefly and leaf-eating caterpillars.", harvest: "Harvest at 70–80% pod maturity to avoid shattering losses." },
  vegetable: { seed: "Raise healthy nursery seedlings; dip roots in Trichoderma or Pseudomonas before transplanting.", water: "Keep moisture even with drip if possible; irregular watering causes fruit cracking.", growth: "Stake or support plants, mulch, and scout twice a week for borers, mites and blight.", harvest: "Pick at market maturity in the cool morning; grade before sending to mandi." },
  fibre: { seed: "Use approved hybrid seed and refuge rows; sow at proper spacing for air movement.", water: "Critical irrigation at square formation, flowering and boll development.", growth: "Monitor pink bollworm with pheromone traps; remove rosette flowers.", harvest: "Pick clean, dry kapas in rounds; keep it free of leaves and contamination." },
  cane: { seed: "Use 3-bud setts from a healthy 10-month nursery; treat setts with fungicide.", water: "Irrigate every 7–10 days in summer; trench or drip saves 30–40% water.", growth: "Earth-up at 90–120 days and tie canes before the monsoon winds.", harvest: "Harvest at full maturity (Brix 18%+) and send to the mill within 24 hours." },
  millet: { seed: "Treat seed against downy mildew; millets need only shallow sowing.", water: "Mostly rainfed; one irrigation at flowering lifts yield in dry spells.", growth: "Thin to proper spacing early; watch shoot fly in late-sown fields.", harvest: "Harvest ear-heads when grains are hard and dry them on a clean floor." },
};

export const careNotes = (crop: Crop) => groupCare[crop.group];

export const stageLabelHi: Record<GrowthStage["key"], string> = {
  planned: "अभी बोई नहीं", harvest: "कटाई के लिए तैयार", initial: "अंकुरण", development: "बढ़वार", mid: "फूल और दाना/फल", late: "पकना",
};
