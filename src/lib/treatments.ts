export type Dose = { value: number; unit: "g" | "ml"; per: "L" | "acre" };
export type Product = { name: string; dose: Dose | null; doseText: string; note: string };
export type Condition = {
  id: string;
  name: string;
  hi: string;
  crops: string[];
  kind: "fungal" | "bacterial" | "viral" | "pest" | "nutrient" | "weed";
  symptoms: string;
  cause: string;
  organic: Product[];
  chemical: Product[];
  prevention: string[];
  weedType?: "broadleaf" | "grass" | "sedge";
};

const per = (value: number, unit: Dose["unit"], basis: Dose["per"] = "L"): Pick<Product, "dose" | "doseText"> => ({
  dose: { value, unit, per: basis },
  doseText: `${value} ${unit}/${basis === "L" ? "L water" : "acre"}`,
});

export const CONDITIONS: Condition[] = [
  {
    id: "early-blight", name: "Early blight", hi: "अगेती झुलसा", crops: ["Tomato", "Potato", "Brinjal"], kind: "fungal",
    symptoms: "Brown spots with target-like rings on older leaves, yellowing around the spots.",
    cause: "Alternaria fungus; spreads in warm, humid weather and from infected plant debris.",
    organic: [{ name: "Neem oil 1500 ppm", ...per(4, "ml"), note: "Add 1 ml mild soap per litre; spray in the evening." }, { name: "Bacillus subtilis / Trichoderma", ...per(5, "g"), note: "Bio-fungicide; repeat every 7–10 days." }],
    chemical: [{ name: "Mancozeb 75% WP", ...per(2.5, "g"), note: "Protective; repeat after 10 days if spots spread." }, { name: "Azoxystrobin 23% SC", ...per(1, "ml"), note: "Use when disease is spreading; max 2 sprays per season." }],
    prevention: ["Remove and burn lower infected leaves", "Rotate away from tomato/potato for 2 seasons", "Avoid overhead irrigation late in the day"],
  },
  {
    id: "late-blight", name: "Late blight", hi: "पछेती झुलसा", crops: ["Potato", "Tomato"], kind: "fungal",
    symptoms: "Water-soaked dark patches that spread fast, white mould under leaves in humid mornings.",
    cause: "Phytophthora; explodes in cool, cloudy, wet weather.",
    organic: [{ name: "Copper oxychloride 50% WP", ...per(3, "g"), note: "Allowed in organic farming; spray before rain." }],
    chemical: [{ name: "Metalaxyl 8% + Mancozeb 64% WP", ...per(2.5, "g"), note: "Systemic + contact; at first symptoms." }, { name: "Cymoxanil 8% + Mancozeb 64% WP", ...per(3, "g"), note: "Alternate with the above to avoid resistance." }],
    prevention: ["Use certified disease-free seed tubers", "Earth-up potatoes well", "Spray protectively when cool, wet weather is forecast"],
  },
  {
    id: "leaf-rust", name: "Leaf rust", hi: "पत्ती का रतुआ", crops: ["Wheat"], kind: "fungal",
    symptoms: "Small orange-brown powdery pustules scattered on leaves.",
    cause: "Puccinia fungus carried by wind; favoured by cool nights and dew.",
    organic: [{ name: "Resistant variety + early sowing", dose: null, doseText: "Field practice", note: "Most reliable long-term control." }],
    chemical: [{ name: "Propiconazole 25% EC", ...per(1, "ml"), note: "Spray at first appearance; repeat after 15 days if needed." }, { name: "Tebuconazole 25.9% EC", ...per(1, "ml"), note: "Alternative triazole." }],
    prevention: ["Grow rust-resistant varieties", "Avoid excess nitrogen", "Scout weekly from tillering"],
  },
  {
    id: "blast", name: "Blast", hi: "झोंका रोग", crops: ["Paddy"], kind: "fungal",
    symptoms: "Diamond-shaped grey spots with brown edges on leaves; neck turns black and breaks.",
    cause: "Magnaporthe fungus; humid nights and heavy nitrogen favour it.",
    organic: [{ name: "Pseudomonas fluorescens", ...per(5, "g"), note: "Spray at tillering and booting." }],
    chemical: [{ name: "Tricyclazole 75% WP", ...per(0.6, "g"), note: "Most effective on leaf and neck blast." }, { name: "Isoprothiolane 40% EC", ...per(1.5, "ml"), note: "Alternative systemic fungicide." }],
    prevention: ["Split nitrogen doses", "Treat seed before sowing", "Keep bunds weed-free"],
  },
  {
    id: "bacterial-blight", name: "Bacterial leaf blight", hi: "जीवाणु पत्ती झुलसा", crops: ["Paddy"], kind: "bacterial",
    symptoms: "Leaf tips and edges turn yellow then straw-coloured, with wavy margins.",
    cause: "Xanthomonas bacteria; spreads with irrigation water and storms.",
    organic: [{ name: "Fresh cow-dung extract", ...per(20, "g"), note: "Traditional spray; filter well." }],
    chemical: [{ name: "Copper hydroxide 77% WP", ...per(2, "g"), note: "Slows spread; drain the field for 2–3 days." }],
    prevention: ["Avoid excess nitrogen", "Do not let water flow from infected fields", "Use tolerant varieties"],
  },
  {
    id: "powdery-mildew", name: "Powdery mildew", hi: "चूर्णिल आसिता", crops: ["Pea", "Chilli", "Okra", "Mustard", "Wheat"], kind: "fungal",
    symptoms: "White powdery coating on leaves and stems.",
    cause: "Fungus favoured by dry days with cool, humid nights.",
    organic: [{ name: "Wettable sulphur 80% WP", ...per(2.5, "g"), note: "Do not spray in hot afternoons (>32°C)." }],
    chemical: [{ name: "Hexaconazole 5% EC", ...per(2, "ml"), note: "Repeat after 12–15 days if needed." }],
    prevention: ["Proper plant spacing", "Remove volunteer plants"],
  },
  {
    id: "yellow-mosaic", name: "Yellow mosaic virus", hi: "पीला मोज़ेक", crops: ["Moong", "Soybean", "Urad"], kind: "viral",
    symptoms: "Bright yellow and green patches on leaves; stunted plants.",
    cause: "Virus spread by whitefly; no cure once infected — control the whitefly.",
    organic: [{ name: "Neem oil 1500 ppm", ...per(5, "ml"), note: "Repels whitefly; spray undersides." }, { name: "Yellow sticky traps", dose: null, doseText: "10 traps/acre", note: "Monitor and trap whitefly." }],
    chemical: [{ name: "Thiamethoxam 25% WG", ...per(0.2, "g"), note: "For whitefly; only when traps show high numbers." }],
    prevention: ["Uproot infected plants early", "Use resistant varieties", "Sow on time"],
  },
  {
    id: "fall-armyworm", name: "Fall armyworm", hi: "फॉल आर्मीवर्म", crops: ["Maize", "Sorghum"], kind: "pest",
    symptoms: "Ragged holes in leaves, sawdust-like droppings inside the whorl.",
    cause: "Caterpillar that feeds inside the maize whorl; moths fly between fields.",
    organic: [{ name: "Neem seed kernel extract (NSKE) 5%", ...per(50, "g"), note: "Direct into the whorl." }, { name: "Sand + lime in whorl", dose: null, doseText: "A pinch per plant", note: "Traditional mechanical control." }],
    chemical: [{ name: "Emamectin benzoate 5% SG", ...per(0.4, "g"), note: "Spray into the whorl in the early morning." }, { name: "Spinetoram 11.7% SC", ...per(0.5, "ml"), note: "Alternate with emamectin." }],
    prevention: ["Install pheromone traps (5/acre)", "Intercrop with pulses", "Sow at the same time as neighbours"],
  },
  {
    id: "pod-borer", name: "Pod borer", hi: "फली छेदक", crops: ["Chickpea", "Pigeon pea", "Tomato"], kind: "pest",
    symptoms: "Round holes in pods or fruit; green caterpillars feeding inside.",
    cause: "Helicoverpa caterpillar; peaks at flowering and podding.",
    organic: [{ name: "HaNPV", ...per(0.5, "ml"), note: "Bio-pesticide; spray in the evening." }, { name: "NSKE 5%", ...per(50, "g"), note: "At early larval stage." }],
    chemical: [{ name: "Chlorantraniliprole 18.5% SC", ...per(0.3, "ml"), note: "Low toxicity to bees; at threshold damage." }, { name: "Emamectin benzoate 5% SG", ...per(0.4, "g"), note: "Alternative." }],
    prevention: ["Pheromone traps 5/acre", "Bird perches 20/acre", "Shake plants to count larvae before spraying"],
  },
  {
    id: "aphids", name: "Aphids", hi: "माहू", crops: ["Mustard", "Wheat", "Chilli", "Okra"], kind: "pest",
    symptoms: "Clusters of tiny insects on tender shoots; sticky leaves and curling.",
    cause: "Sap-sucking insects that multiply fast in cool, cloudy weather.",
    organic: [{ name: "Neem oil 1500 ppm", ...per(5, "ml"), note: "Spray on colonies." }, { name: "Verticillium lecanii", ...per(5, "g"), note: "Bio-control fungus for humid weather." }],
    chemical: [{ name: "Imidacloprid 17.8% SL", ...per(0.25, "ml"), note: "Spray only above economic threshold; avoid during bee activity." }],
    prevention: ["Timely sowing", "Yellow sticky traps", "Encourage ladybird beetles"],
  },
  {
    id: "wilt", name: "Fusarium wilt", hi: "उकठा रोग", crops: ["Chickpea", "Pigeon pea", "Tomato", "Cotton"], kind: "fungal",
    symptoms: "Plants droop suddenly and dry; brown streaks inside the stem.",
    cause: "Soil-borne Fusarium fungus; survives in soil for years.",
    organic: [{ name: "Trichoderma viride", ...per(5, "g"), note: "Soil drench around plants; also 4 g/kg seed treatment." }],
    chemical: [{ name: "Carbendazim 50% WP", ...per(1, "g"), note: "Drench the root zone of affected patches." }],
    prevention: ["Use wilt-resistant varieties", "Long crop rotation", "Deep summer ploughing"],
  },
  {
    id: "nitrogen", name: "Nitrogen deficiency", hi: "नाइट्रोजन की कमी", crops: [], kind: "nutrient",
    symptoms: "Older leaves turn pale yellow first; plants look thin and light green.",
    cause: "Low soil nitrogen, waterlogging, or heavy rain washing nutrients away.",
    organic: [{ name: "Jeevamrut / vermiwash", ...per(100, "ml"), note: "Foliar spray or with irrigation water." }],
    chemical: [{ name: "Urea 2% foliar spray", ...per(20, "g"), note: "Quick fix; follow with soil-test based top dressing." }],
    prevention: ["Get a Soil Health Card test", "Split nitrogen into 2–3 doses", "Improve drainage"],
  },
];

export const WEEDS: Condition[] = [
  {
    id: "phalaris", name: "Phalaris minor (Gulli danda)", hi: "गुल्ली डंडा", crops: ["Wheat"], kind: "weed", weedType: "grass",
    symptoms: "Grass weed that looks like wheat but with a reddish base and no ear-like hairs.",
    cause: "Most damaging grass weed of rice-wheat fields.",
    organic: [{ name: "Hand weeding at 30–35 days", dose: null, doseText: "Field practice", note: "Before seeds set." }],
    chemical: [{ name: "Clodinafop-propargyl 15% WP", ...per(160, "g", "acre"), note: "Post-emergence at 30–35 days; 150 L water/acre." }],
    prevention: ["Zero-till or early sowing", "Rotate herbicide groups", "Use clean seed"],
  },
  {
    id: "wheat-broadleaf", name: "Broadleaf weeds (Bathua, Krishnaneel)", hi: "चौड़ी पत्ती खरपतवार", crops: ["Wheat", "Barley"], kind: "weed", weedType: "broadleaf",
    symptoms: "Wide-leaved weeds competing with the crop in early growth.",
    cause: "Seed bank in soil; flushes after first irrigation.",
    organic: [{ name: "Hoeing at 25 and 45 days", dose: null, doseText: "Field practice", note: "Remove before flowering." }],
    chemical: [{ name: "Metsulfuron-methyl 20% WP", ...per(8, "g", "acre"), note: "30–35 days after sowing; 150 L water/acre." }, { name: "2,4-D sodium salt 80% WP", ...per(500, "g", "acre"), note: "Do not use near mustard or vegetables." }],
    prevention: ["Stale seedbed", "Line sowing for easy hoeing"],
  },
  {
    id: "soy-weeds", name: "Mixed weeds in soybean", hi: "सोयाबीन के खरपतवार", crops: ["Soybean", "Groundnut", "Moong"], kind: "weed", weedType: "broadleaf",
    symptoms: "Grasses and broadleaf weeds crowding rows in the first month.",
    cause: "Monsoon flushes; critical period is 20–45 days.",
    organic: [{ name: "Two hand weedings (20 & 40 days)", dose: null, doseText: "Field practice", note: "Or use a cycle hoe." }],
    chemical: [{ name: "Imazethapyr 10% SL", ...per(400, "ml", "acre"), note: "Post-emergence at 15–20 days." }, { name: "Quizalofop-ethyl 5% EC", ...per(400, "ml", "acre"), note: "For grass weeds only." }],
    prevention: ["Pre-emergence pendimethalin", "Proper row spacing"],
  },
  {
    id: "paddy-weeds", name: "Echinochloa & sedges in paddy", hi: "धान के खरपतवार", crops: ["Paddy"], kind: "weed", weedType: "grass",
    symptoms: "Barnyard grass and sedges in the standing crop.",
    cause: "Poor water management after transplanting.",
    organic: [{ name: "Keep 5 cm standing water", dose: null, doseText: "Field practice", note: "Suppresses most weeds." }],
    chemical: [{ name: "Bispyribac-sodium 10% SC", ...per(100, "ml", "acre"), note: "15–25 days after transplanting; drain field before spray." }, { name: "Pretilachlor 50% EC", ...per(600, "ml", "acre"), note: "Pre-emergence within 3 days of transplanting." }],
    prevention: ["Puddle well", "Maintain water level", "Use a cono-weeder"],
  },
  {
    id: "maize-weeds", name: "Weeds in maize", hi: "मक्का के खरपतवार", crops: ["Maize", "Sorghum", "Sugarcane"], kind: "weed", weedType: "broadleaf",
    symptoms: "Mixed weed flush between rows before canopy closure.",
    cause: "Wide row spacing leaves open soil for weeds.",
    organic: [{ name: "Inter-row hoeing at 20–25 days", dose: null, doseText: "Field practice", note: "Earth-up after hoeing." }],
    chemical: [{ name: "Atrazine 50% WP", ...per(500, "g", "acre"), note: "Pre-emergence within 2 days of sowing." }, { name: "Tembotrione 34.4% SC", ...per(115, "ml", "acre"), note: "Post-emergence at 2–4 leaf stage of weeds." }],
    prevention: ["Intercrop with legumes", "Mulch"],
  },
  {
    id: "cyperus", name: "Nutgrass (Motha)", hi: "मोथा", crops: ["Sugarcane", "Maize", "Cotton"], kind: "weed", weedType: "sedge",
    symptoms: "Triangular stems with underground nuts; regrows after weeding.",
    cause: "Spreads by tubers; hard to remove by hand.",
    organic: [{ name: "Summer deep ploughing", dose: null, doseText: "Field practice", note: "Exposes tubers to sun." }],
    chemical: [{ name: "Halosulfuron-methyl 75% WG", ...per(36, "g", "acre"), note: "Post-emergence; 150 L water/acre." }],
    prevention: ["Repeated cultivation in summer", "Avoid moving soil from infested fields"],
  },
  {
    id: "parthenium", name: "Parthenium (Congress grass)", hi: "गाजर घास", crops: [], kind: "weed", weedType: "broadleaf",
    symptoms: "Carrot-like leaves and small white flowers; spreads along bunds and roads.",
    cause: "Invasive weed; causes skin allergy and reduces yield.",
    organic: [{ name: "Uproot before flowering with gloves", dose: null, doseText: "Field practice", note: "Compost only before seed set." }, { name: "Zygogramma beetles", dose: null, doseText: "Bio-control", note: "Available from KVKs." }],
    chemical: [{ name: "Metribuzin 70% WP", ...per(3, "g"), note: "Only on bunds/non-crop areas." }],
    prevention: ["Community drives to remove it", "Grow competitive cover crops"],
  },
];

export function conditionsFor(crop: string, kind: "disease" | "weed") {
  const list = kind === "weed" ? WEEDS : CONDITIONS;
  const matches = list.filter((entry) => entry.crops.includes(crop));
  return matches.length ? matches : list.filter((entry) => entry.crops.length === 0);
}

/** Pulls "2.5 g/L" or "160 g/acre" out of free text (e.g. the AI model's answer) so the calculator can use it. */
export function parseDose(text: string): Dose | null {
  // Hindi units are mapped first; ranges such as "1-2 g/L" use the midpoint.
  const normalised = text
    .replace(/मिली\s*लीटर|मि\.?\s*ली\.?|मिली/g, "ml")
    .replace(/ग्राम|ग्रा\.?/g, "g")
    .replace(/लीटर|ली\./g, "L")
    .replace(/एकड़/g, "acre")
    .replace(/प्रति/g, "per");
  const match = /([\d.]+)(?:\s*[-–]\s*([\d.]+))?\s*(g|gm|grams?|ml|mL)\s*(?:\/|per)\s*(l|litre|liter|acre)/i.exec(normalised);
  if (!match) return null;
  const value = match[2] ? (Number(match[1]) + Number(match[2])) / 2 : Number(match[1]);
  if (!(value > 0)) return null;
  return { value, unit: match[3].toLowerCase().startsWith("m") ? "ml" : "g", per: match[4].toLowerCase() === "acre" ? "acre" : "L" };
}

export const TANK_LITRES = 16;

export function sprayPlan(dose: Dose, acres: number, waterPerAcre: number) {
  const totalWater = waterPerAcre * acres;
  const tanks = Math.ceil(totalWater / TANK_LITRES);
  const total = dose.per === "L" ? dose.value * totalWater : dose.value * acres;
  const perTank = dose.per === "L" ? dose.value * TANK_LITRES : dose.value / (waterPerAcre / TANK_LITRES);
  return { totalWater, tanks, total, perTank };
}
