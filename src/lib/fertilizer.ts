// Crop-wise fertiliser schedule: what to apply, how much per acre, and on
// which day after sowing. Doses are general recommended rates (kg/ha of N,
// P2O5, K2O) from ICAR / state agriculture university package-of-practices;
// a Soil Health Card result should always override them.
import type { Crop } from "./crops";

type Split = { day: number; share: number; stage: string; stageHi: string };
type Recipe = {
  /** kg per hectare: N, P2O5, K2O. */
  npk: [number, number, number];
  /** How nitrogen is split; P and K always go in at sowing. */
  nSplits: Split[];
  extras?: { day: number; text: string; textHi: string }[];
};

const basal = (share: number): Split => ({ day: 0, share, stage: "At sowing (basal)", stageHi: "बुवाई के समय (बेसल)" });

const RECIPES: Record<string, Recipe> = {
  Wheat: { npk: [120, 60, 40], nSplits: [basal(0.5), { day: 21, share: 0.25, stage: "Crown-root stage, with 1st irrigation", stageHi: "पहली सिंचाई (CRI अवस्था) पर" }, { day: 45, share: 0.25, stage: "Tillering, with 2nd irrigation", stageHi: "कल्ले निकलते समय, दूसरी सिंचाई पर" }], extras: [{ day: 0, text: "Zinc sulphate 10 kg/acre if the soil is zinc-deficient", textHi: "जिंक की कमी हो तो 10 किग्रा/एकड़ जिंक सल्फेट" }] },
  Paddy: { npk: [120, 60, 40], nSplits: [basal(0.5), { day: 25, share: 0.25, stage: "Active tillering", stageHi: "कल्ले बनने के समय" }, { day: 50, share: 0.25, stage: "Panicle initiation", stageHi: "बाली बनने की शुरुआत" }], extras: [{ day: 0, text: "Zinc sulphate 10 kg/acre at puddling", textHi: "रोपाई से पहले 10 किग्रा/एकड़ जिंक सल्फेट" }] },
  Maize: { npk: [120, 60, 40], nSplits: [basal(0.34), { day: 28, share: 0.33, stage: "Knee-high stage", stageHi: "घुटने तक ऊंचाई पर" }, { day: 52, share: 0.33, stage: "Tasselling", stageHi: "नर मंजरी निकलते समय" }] },
  Soybean: { npk: [20, 60, 40], nSplits: [basal(1)], extras: [{ day: 0, text: "Sulphur 8 kg/acre (or 50 kg gypsum); treat seed with Rhizobium", textHi: "8 किग्रा/एकड़ सल्फर (या 50 किग्रा जिप्सम); बीज को राइज़ोबियम से उपचारित करें" }] },
  Cotton: { npk: [120, 60, 60], nSplits: [basal(0.2), { day: 35, share: 0.4, stage: "Square formation", stageHi: "कलियां बनते समय" }, { day: 65, share: 0.4, stage: "Flowering", stageHi: "फूल आने पर" }], extras: [{ day: 70, text: "Spray 2% DAP or 1% magnesium sulphate if leaves redden", textHi: "पत्तियां लाल हों तो 2% DAP या 1% मैग्नीशियम सल्फेट का छिड़काव" }] },
  Chickpea: { npk: [20, 40, 20], nSplits: [basal(1)], extras: [{ day: 0, text: "Sulphur 8 kg/acre; treat seed with Rhizobium + PSB", textHi: "8 किग्रा/एकड़ सल्फर; बीज को राइज़ोबियम + PSB से उपचारित करें" }] },
  Mustard: { npk: [80, 40, 40], nSplits: [basal(0.5), { day: 28, share: 0.5, stage: "With first irrigation", stageHi: "पहली सिंचाई के साथ" }], extras: [{ day: 0, text: "Sulphur 16 kg/acre (100 kg gypsum) for oil content", textHi: "तेल की मात्रा के लिए 16 किग्रा/एकड़ सल्फर (100 किग्रा जिप्सम)" }] },
  "Pigeon pea": { npk: [20, 50, 20], nSplits: [basal(1)], extras: [{ day: 0, text: "Treat seed with Rhizobium + PSB", textHi: "बीज को राइज़ोबियम + PSB से उपचारित करें" }] },
  Moong: { npk: [20, 40, 20], nSplits: [basal(1)], extras: [{ day: 0, text: "Treat seed with Rhizobium", textHi: "बीज को राइज़ोबियम से उपचारित करें" }] },
  Groundnut: { npk: [20, 40, 40], nSplits: [basal(1)], extras: [{ day: 40, text: "Gypsum 200 kg/acre at pegging, worked into the soil near the plants", textHi: "सुइयां बनते समय 200 किग्रा/एकड़ जिप्सम पौधों के पास मिट्टी में मिलाएं" }] },
  Sugarcane: { npk: [250, 75, 75], nSplits: [basal(0.34), { day: 60, share: 0.33, stage: "Tillering", stageHi: "कल्ले निकलते समय" }, { day: 90, share: 0.33, stage: "Before earthing-up", stageHi: "मिट्टी चढ़ाने से पहले" }] },
  Tomato: { npk: [150, 80, 80], nSplits: [basal(0.34), { day: 30, share: 0.33, stage: "30 days after transplanting", stageHi: "रोपाई के 30 दिन बाद" }, { day: 60, share: 0.33, stage: "Flowering / first fruit set", stageHi: "फूल और पहले फल लगने पर" }], extras: [{ day: 45, text: "Spray boron 1 g/L and calcium nitrate 5 g/L against fruit cracking", textHi: "फल फटने से रोकने के लिए बोरॉन 1 ग्राम/लीटर और कैल्शियम नाइट्रेट 5 ग्राम/लीटर का छिड़काव" }] },
  Onion: { npk: [100, 50, 50], nSplits: [basal(0.34), { day: 30, share: 0.33, stage: "30 days after transplanting", stageHi: "रोपाई के 30 दिन बाद" }, { day: 45, share: 0.33, stage: "Bulb initiation", stageHi: "गांठ बनने की शुरुआत" }], extras: [{ day: 0, text: "Sulphur 12 kg/acre for pungency and storage", textHi: "तीखापन और भंडारण के लिए 12 किग्रा/एकड़ सल्फर" }] },
  Potato: { npk: [150, 80, 100], nSplits: [basal(0.5), { day: 28, share: 0.5, stage: "At earthing-up", stageHi: "मिट्टी चढ़ाते समय" }] },
  "Pearl millet": { npk: [80, 40, 0], nSplits: [basal(0.5), { day: 28, share: 0.5, stage: "After thinning, in moist soil", stageHi: "छंटाई के बाद, नम मिट्टी में" }] },
  Sorghum: { npk: [80, 40, 40], nSplits: [basal(0.5), { day: 30, share: 0.5, stage: "30 days after sowing", stageHi: "बुवाई के 30 दिन बाद" }] },
  Chilli: { npk: [120, 60, 60], nSplits: [basal(0.34), { day: 30, share: 0.33, stage: "30 days after transplanting", stageHi: "रोपाई के 30 दिन बाद" }, { day: 60, share: 0.33, stage: "Flowering", stageHi: "फूल आने पर" }] },
  Brinjal: { npk: [120, 60, 50], nSplits: [basal(0.5), { day: 30, share: 0.25, stage: "30 days after transplanting", stageHi: "रोपाई के 30 दिन बाद" }, { day: 60, share: 0.25, stage: "Flowering", stageHi: "फूल आने पर" }] },
  Okra: { npk: [100, 50, 50], nSplits: [basal(0.5), { day: 30, share: 0.5, stage: "30 days after sowing", stageHi: "बुवाई के 30 दिन बाद" }] },
};

const HA_PER_ACRE = 0.404686;
/**
 * Bag sizes and maximum retail prices (₹ per bag). Urea ₹266.50/45 kg is statutory; DAP ₹1,350/50 kg is the
 * government-held MRP; MOP ₹1,534/50 kg is from the Ministry of Chemicals & Fertilizers data on data.gov.in.
 */
export const FERTILISERS = {
  urea: { name: "Urea", hi: "यूरिया", bagKg: 45, bagPrice: 266.5, N: 0.46 },
  dap: { name: "DAP", hi: "डीएपी", bagKg: 50, bagPrice: 1350, N: 0.18, P: 0.46 },
  mop: { name: "MOP (potash)", hi: "एमओपी (पोटाश)", bagKg: 50, bagPrice: 1534, K: 0.6 },
} as const;
export type Fertiliser = keyof typeof FERTILISERS;

export type FertiliserDose = {
  key: string;
  day: number;
  stage: string;
  stageHi: string;
  /** kg for the whole area. */
  products: { product: Fertiliser; kg: number }[];
  extras: { text: string; textHi: string }[];
};

/** Soil Health Card style adjustment from the app's 0–100 nutrient index: low soils get more, rich soils less. */
function soilFactor(index: number | undefined) {
  if (index == null) return 1;
  if (index < 35) return 1.25;
  if (index > 70) return 0.75;
  return 1;
}

export function fertiliserSchedule(crop: Crop, acres: number, soil?: { N: number; P: number; K: number }): FertiliserDose[] {
  const recipe = RECIPES[crop.name];
  if (!recipe) return [];
  const area = acres * HA_PER_ACRE;
  const [nHa, pHa, kHa] = recipe.npk;
  const n = nHa * area * soilFactor(soil?.N);
  const p = pHa * area * soilFactor(soil?.P);
  const k = kHa * area * soilFactor(soil?.K);
  const dap = p / FERTILISERS.dap.P;
  const mop = k / FERTILISERS.mop.K;
  const nFromDap = dap * FERTILISERS.dap.N;
  const doses = recipe.nSplits.map((split, index): FertiliserDose => {
    // DAP's nitrogen counts toward the basal split.
    const nNeeded = Math.max(0, n * split.share - (split.day === 0 ? nFromDap : 0));
    const products: FertiliserDose["products"] = [];
    if (split.day === 0 && dap > 0) products.push({ product: "dap", kg: dap });
    if (split.day === 0 && mop > 0) products.push({ product: "mop", kg: mop });
    if (nNeeded > 0.5) products.push({ product: "urea", kg: nNeeded / FERTILISERS.urea.N });
    return { key: `fert-${index}`, day: split.day, stage: split.stage, stageHi: split.stageHi, products, extras: [] };
  });
  for (const extra of recipe.extras ?? []) {
    const target = doses.find((dose) => dose.day === extra.day);
    if (target) target.extras.push(extra);
    else doses.push({ key: `fert-x${extra.day}`, day: extra.day, stage: "Micronutrient / special", stageHi: "सूक्ष्म पोषक / विशेष", products: [], extras: [extra] });
  }
  return doses.sort((a, b) => a.day - b.day);
}

export const bags = (product: Fertiliser, kg: number) => kg / FERTILISERS[product].bagKg;
export const cost = (product: Fertiliser, kg: number) => bags(product, kg) * FERTILISERS[product].bagPrice;

export function describeDose(dose: FertiliserDose, lang: string) {
  const parts = dose.products.map(({ product, kg }) => {
    const info = FERTILISERS[product];
    const count = bags(product, kg);
    const bagText = count >= 0.5 ? ` (${Math.round(count * 2) / 2} ${lang === "en" ? "bag" : "बोरी"})` : "";
    return `${lang === "en" ? info.name : info.hi} ${Math.round(kg)} ${lang === "en" ? "kg" : "किग्रा"}${bagText}`;
  });
  const extras = dose.extras.map((extra) => (lang === "en" ? extra.text : extra.textHi));
  return [...parts, ...extras].join(" · ");
}
