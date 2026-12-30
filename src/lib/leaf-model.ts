// Kisaan Sathi's own leaf-disease model (ml/train.py, ml/train_multi.py): MobileNetV3 trained on
// PlantVillage plus Indian field-crop datasets (rice, sugarcane, cotton, soybean, mango; groundnut and
// chilli are described below but not in the current model), exported to ONNX and run in the browser with onnxruntime-web, so Crop Scan works offline
// and without API limits. The class list comes from public/models/leaf-disease.json.
import { parseDose, type Product } from "./treatments";

const product = (name: string, doseText: string, note = ""): Product => ({ name, dose: parseDose(doseText), doseText, note });

export type LeafClass = {
  /** App crop name (matches src/lib/crops.ts where the crop exists there). */
  crop: string;
  name: string;
  hi: string;
  healthy: boolean;
  /** Field-guide condition in src/lib/treatments.ts whose treatment applies. */
  condition?: string;
  kind?: "fungal" | "bacterial" | "viral" | "pest" | "other";
  /** Treatment for classes the field guide doesn't cover. */
  organic?: Product[];
  chemical?: Product[];
  prevention?: string[];
};

const healthy = (crop: string, hi: string): LeafClass => ({ crop, name: `Healthy ${crop.toLowerCase()} leaf`, hi: `स्वस्थ ${hi} पत्ती`, healthy: true });
const fungal = (crop: string, name: string, hi: string, condition = "early-blight"): LeafClass => ({ crop, name, hi, healthy: false, condition, kind: "fungal" });
const mites: Pick<LeafClass, "organic" | "chemical" | "prevention"> = {
  organic: [product("Neem oil (1500 ppm)", "5 ml/L", "Spray leaf undersides")],
  chemical: [product("Wettable sulphur 80% WP", "3 g/L"), product("Spiromesifen 22.9% SC", "0.8 ml/L")],
  prevention: ["Spray water on leaf undersides in dry spells", "Remove heavily webbed leaves", "Avoid broad-spectrum insecticides that kill predatory mites"],
};

/** PlantVillage's 38 label names, in training order (ids 0–37). */
const PLANTVILLAGE = ["Apple___Apple_scab", "Apple___Black_rot", "Apple___Cedar_apple_rust", "Apple___healthy", "Blueberry___healthy",
  "Cherry_(including_sour)___Powdery_mildew", "Cherry_(including_sour)___healthy", "Corn_(maize)___Cercospora_leaf_spot Gray_leaf_spot",
  "Corn_(maize)___Common_rust_", "Corn_(maize)___Northern_Leaf_Blight", "Corn_(maize)___healthy", "Grape___Black_rot", "Grape___Esca_(Black_Measles)",
  "Grape___Leaf_blight_(Isariopsis_Leaf_Spot)", "Grape___healthy", "Orange___Haunglongbing_(Citrus_greening)", "Peach___Bacterial_spot", "Peach___healthy",
  "Pepper,_bell___Bacterial_spot", "Pepper,_bell___healthy", "Potato___Early_blight", "Potato___Late_blight", "Potato___healthy", "Raspberry___healthy",
  "Soybean___healthy", "Squash___Powdery_mildew", "Strawberry___Leaf_scorch", "Strawberry___healthy", "Tomato___Bacterial_spot", "Tomato___Early_blight",
  "Tomato___Late_blight", "Tomato___Leaf_Mold", "Tomato___Septoria_leaf_spot", "Tomato___Spider_mites Two-spotted_spider_mite", "Tomato___Target_Spot",
  "Tomato___Tomato_Yellow_Leaf_Curl_Virus", "Tomato___Tomato_mosaic_virus", "Tomato___healthy"];

/** PlantVillage classes, in the order above. */
const PLANTVILLAGE_CLASSES: LeafClass[] = [
  fungal("Apple", "Apple scab", "सेब की पपड़ी (स्कैब)"),
  fungal("Apple", "Apple black rot", "सेब का काला सड़न रोग"),
  fungal("Apple", "Cedar apple rust", "सेब का गेरुआ (रस्ट)", "leaf-rust"),
  healthy("Apple", "सेब"),
  healthy("Blueberry", "ब्लूबेरी"),
  fungal("Cherry", "Cherry powdery mildew", "चेरी का चूर्णी फफूंद", "powdery-mildew"),
  healthy("Cherry", "चेरी"),
  fungal("Maize", "Maize grey leaf spot", "मक्का का धूसर पत्ती धब्बा"),
  fungal("Maize", "Maize common rust", "मक्का का गेरुआ (रस्ट)", "leaf-rust"),
  fungal("Maize", "Maize northern leaf blight", "मक्का का उत्तरी पत्ती झुलसा"),
  healthy("Maize", "मक्का"),
  fungal("Grape", "Grape black rot", "अंगूर का काला सड़न"),
  fungal("Grape", "Grape esca (black measles)", "अंगूर का एस्का रोग"),
  fungal("Grape", "Grape leaf blight", "अंगूर का पत्ती झुलसा"),
  healthy("Grape", "अंगूर"),
  {
    crop: "Orange", name: "Citrus greening (HLB)", hi: "नींबू वर्गीय ग्रीनिंग रोग", healthy: false, kind: "bacterial",
    organic: [product("Neem oil (1500 ppm) against psyllid", "5 ml/L")],
    chemical: [product("Imidacloprid 17.8% SL (psyllid control)", "0.3 ml/L")],
    prevention: ["No cure: remove and burn infected trees", "Control citrus psyllid on new flushes", "Plant certified disease-free saplings"],
  },
  { crop: "Peach", name: "Peach bacterial spot", hi: "आड़ू का जीवाणु धब्बा", healthy: false, condition: "bacterial-blight", kind: "bacterial" },
  healthy("Peach", "आड़ू"),
  { crop: "Chilli", name: "Capsicum bacterial spot", hi: "शिमला मिर्च का जीवाणु धब्बा", healthy: false, condition: "bacterial-blight", kind: "bacterial" },
  healthy("Chilli", "शिमला मिर्च"),
  fungal("Potato", "Potato early blight", "आलू का अगेती झुलसा", "early-blight"),
  fungal("Potato", "Potato late blight", "आलू का पछेती झुलसा", "late-blight"),
  healthy("Potato", "आलू"),
  healthy("Raspberry", "रास्पबेरी"),
  healthy("Soybean", "सोयाबीन"),
  fungal("Squash", "Squash powdery mildew", "कद्दू का चूर्णी फफूंद", "powdery-mildew"),
  fungal("Strawberry", "Strawberry leaf scorch", "स्ट्रॉबेरी का पत्ती झुलसा"),
  healthy("Strawberry", "स्ट्रॉबेरी"),
  { crop: "Tomato", name: "Tomato bacterial spot", hi: "टमाटर का जीवाणु धब्बा", healthy: false, condition: "bacterial-blight", kind: "bacterial" },
  fungal("Tomato", "Tomato early blight", "टमाटर का अगेती झुलसा", "early-blight"),
  fungal("Tomato", "Tomato late blight", "टमाटर का पछेती झुलसा", "late-blight"),
  fungal("Tomato", "Tomato leaf mould", "टमाटर का पत्ती फफूंद"),
  fungal("Tomato", "Tomato septoria leaf spot", "टमाटर का सेप्टोरिया पत्ती धब्बा"),
  { crop: "Tomato", name: "Spider mites (two-spotted)", hi: "मकड़ी (लाल) माइट", healthy: false, kind: "pest", ...mites },
  fungal("Tomato", "Tomato target spot", "टमाटर का टारगेट स्पॉट"),
  { crop: "Tomato", name: "Tomato yellow leaf curl virus", hi: "टमाटर का पीला पत्ती मोड़क विषाणु", healthy: false, condition: "yellow-mosaic", kind: "viral" },
  { crop: "Tomato", name: "Tomato mosaic virus", hi: "टमाटर का मोज़ेक विषाणु", healthy: false, condition: "yellow-mosaic", kind: "viral" },
  healthy("Tomato", "टमाटर"),
];

const custom = (crop: string, name: string, hi: string, kind: LeafClass["kind"], organic: Product[], chemical: Product[], prevention: string[]): LeafClass =>
  ({ crop, name, hi, healthy: false, kind, organic, chemical, prevention });
const like = (crop: string, name: string, hi: string, condition: string, kind: LeafClass["kind"] = "fungal"): LeafClass => ({ crop, name, hi, healthy: false, condition, kind });
const removeAndClean = ["Pull out and destroy infected plants early", "Use certified healthy seed / planting material", "Control the insect that spreads it"];

/** Indian field-crop classes from ml/train_multi.py (doses: ICAR / state agriculture university recommendations). */
const FIELD_CLASSES: Record<string, LeafClass> = {
  // Rice (app crop "Paddy")
  Rice___Bacterial_leaf_blight: like("Paddy", "Rice bacterial leaf blight", "धान का जीवाणु पत्ती झुलसा", "bacterial-blight", "bacterial"),
  Rice___Bacterial_leaf_streak: like("Paddy", "Rice bacterial leaf streak", "धान की जीवाणु पत्ती धारी", "bacterial-blight", "bacterial"),
  Rice___Bacterial_panicle_blight: like("Paddy", "Rice bacterial panicle blight", "धान की बाली का जीवाणु झुलसा", "bacterial-blight", "bacterial"),
  Rice___Blast: like("Paddy", "Rice blast", "धान का झोंका (ब्लास्ट)", "blast"),
  Rice___Brown_spot: custom("Paddy", "Rice brown spot", "धान का भूरा धब्बा", "fungal",
    [product("Pseudomonas fluorescens", "10 g/L")], [product("Mancozeb 75% WP", "2.5 g/L"), product("Propiconazole 25% EC", "1 ml/L")],
    ["Apply potash and zinc as per soil test", "Treat seed with Carbendazim 2 g/kg", "Avoid water stress"]),
  Rice___Tungro: custom("Paddy", "Rice tungro virus", "धान का टुंग्रो विषाणु", "viral",
    [product("Neem oil (1500 ppm) against leafhopper", "5 ml/L")], [product("Imidacloprid 17.8% SL (green leafhopper)", "0.3 ml/L")], removeAndClean),
  Rice___Leaf_scald: custom("Paddy", "Rice leaf scald", "धान का पत्ती झुलसन", "fungal",
    [product("Trichoderma viride", "5 g/L")], [product("Carbendazim 50% WP", "1 g/L")], ["Avoid excess nitrogen", "Keep field bunds clean"]),
  Rice___Sheath_blight: custom("Paddy", "Rice sheath blight", "धान का आवरण झुलसा (शीथ ब्लाइट)", "fungal",
    [product("Pseudomonas fluorescens", "10 g/L")], [product("Hexaconazole 5% EC", "2 ml/L"), product("Validamycin 3% L", "2.5 ml/L")],
    ["Wider spacing, avoid excess nitrogen", "Drain the field for a few days at tillering"]),
  Rice___Dead_heart: custom("Paddy", "Stem borer damage (dead heart)", "तना छेदक (डेड हार्ट)", "pest",
    [product("Neem seed kernel extract 5%", "50 g/L", "Plus Trichogramma egg cards, 5 per acre")], [product("Chlorantraniliprole 18.5% SC", "0.3 ml/L"), product("Cartap hydrochloride 50% SP", "2 g/L")],
    ["Install pheromone traps (5/acre)", "Clip seedling tips before transplanting", "Pull out dead hearts"]),
  Rice___Downy_mildew: custom("Paddy", "Rice downy mildew", "धान का मृदुरोमिल फफूंद", "fungal",
    [], [product("Metalaxyl 8% + Mancozeb 64% WP", "2.5 g/L")], ["Avoid waterlogged nursery", "Remove infected seedlings"]),
  Rice___Hispa: custom("Paddy", "Rice hispa", "धान का हिस्पा कीट", "pest",
    [product("Neem oil (1500 ppm)", "5 ml/L")], [product("Chlorpyrifos 20% EC", "2.5 ml/L")], ["Clip and destroy leaf tips with grubs", "Avoid excess nitrogen"]),
  Rice___healthy: healthy("Paddy", "धान"),
  // Sugarcane
  Sugarcane___Banded_chlorosis: custom("Sugarcane", "Sugarcane banded chlorosis", "गन्ने का पट्टीदार हरिमाहीनता", "other",
    [], [], ["Caused by cold nights; plants usually recover", "Give balanced N-P-K and a light irrigation"]),
  Sugarcane___Brown_spot: custom("Sugarcane", "Sugarcane brown spot", "गन्ने का भूरा धब्बा", "fungal",
    [], [product("Mancozeb 75% WP", "2.5 g/L")], ["Remove dry infected leaves", "Balanced fertiliser"]),
  Sugarcane___Brown_rust: like("Sugarcane", "Sugarcane brown rust", "गन्ने का भूरा गेरुआ", "leaf-rust"),
  Sugarcane___Grassy_shoot: custom("Sugarcane", "Sugarcane grassy shoot", "गन्ने का घासीय प्ररोह रोग", "bacterial",
    [], [product("Imidacloprid 17.8% SL (leafhopper vector)", "0.3 ml/L")], ["Rogue out affected clumps", "Hot-water treat setts (50 °C, 2 h)", "Do not ratoon affected fields"]),
  Sugarcane___Pokkah_boeng: custom("Sugarcane", "Sugarcane pokkah boeng", "गन्ने का पोक्का बोइंग", "fungal",
    [], [product("Carbendazim 50% WP", "1 g/L"), product("Copper oxychloride 50% WP", "3 g/L")], ["Spray at the first twisted top leaves", "Avoid excess nitrogen in monsoon"]),
  Sugarcane___Sett_rot: custom("Sugarcane", "Sugarcane sett rot", "गन्ने का बीज टुकड़ा सड़न", "fungal",
    [product("Trichoderma (sett dip)", "10 g/L")], [product("Carbendazim 50% WP (sett dip, 15 min)", "1 g/L")], ["Plant healthy setts in well-drained soil"]),
  Sugarcane___Smut: custom("Sugarcane", "Sugarcane smut", "गन्ने का कंडुआ (स्मट)", "fungal",
    [], [product("Propiconazole 25% EC (sett treatment)", "1 ml/L")], ["Cut and bag smut whips before they burst", "Use resistant varieties", "Avoid ratooning infected crop"]),
  Sugarcane___Viral_disease: custom("Sugarcane", "Sugarcane mosaic / viral disease", "गन्ने का विषाणु रोग", "viral",
    [], [product("Imidacloprid 17.8% SL (aphid vector)", "0.3 ml/L")], removeAndClean),
  Sugarcane___Yellow_leaf: custom("Sugarcane", "Sugarcane yellow leaf disease", "गन्ने का पीली पत्ती रोग", "viral",
    [], [product("Imidacloprid 17.8% SL (aphid vector)", "0.3 ml/L")], ["Use virus-free (tissue culture) seed cane", "Control aphids early"]),
  Sugarcane___healthy: healthy("Sugarcane", "गन्ना"),
  // Cotton
  Cotton___Alternaria_leaf_spot: custom("Cotton", "Cotton alternaria leaf spot", "कपास का आल्टरनेरिया पत्ती धब्बा", "fungal",
    [], [product("Mancozeb 75% WP", "2.5 g/L"), product("Propiconazole 25% EC", "1 ml/L")], ["Remove lower infected leaves", "Avoid potash deficiency"]),
  Cotton___Bacterial_blight: like("Cotton", "Cotton bacterial blight", "कपास का जीवाणु झुलसा", "bacterial-blight", "bacterial"),
  Cotton___Fusarium_wilt: like("Cotton", "Cotton fusarium wilt", "कपास का फ्यूजेरियम उकठा", "wilt"),
  Cotton___Verticillium_wilt: like("Cotton", "Cotton verticillium wilt", "कपास का वर्टिसिलियम उकठा", "wilt"),
  Cotton___healthy: healthy("Cotton", "कपास"),
  // Soybean
  Soybean___Bacterial_blight: like("Soybean", "Soybean bacterial blight", "सोयाबीन का जीवाणु झुलसा", "bacterial-blight", "bacterial"),
  Soybean___Septoria_brown_spot: custom("Soybean", "Soybean septoria brown spot", "सोयाबीन का भूरा धब्बा", "fungal",
    [], [product("Tebuconazole 25.9% EC", "1 ml/L"), product("Carbendazim 50% WP", "1 g/L")], ["Rotate with non-legume crops", "Bury crop residue"]),
  Soybean___Vein_necrosis: custom("Soybean", "Soybean vein necrosis virus", "सोयाबीन का शिरा परिगलन विषाणु", "viral",
    [], [product("Thiamethoxam 25% WG (thrips vector)", "0.3 g/L")], removeAndClean),
  Soybean___Semilooper_caterpillar: custom("Soybean", "Semilooper caterpillar damage", "सेमीलूपर इल्ली का नुकसान", "pest",
    [product("Neem seed kernel extract 5%", "50 g/L"), product("Bacillus thuringiensis", "2 g/L")], [product("Chlorantraniliprole 18.5% SC", "0.3 ml/L")],
    ["Install bird perches (20/acre)", "Spray when 4 larvae per metre row are seen"]),
  Soybean___Frogeye_leaf_spot: custom("Soybean", "Soybean frogeye leaf spot", "सोयाबीन का मेंढक-आँख पत्ती धब्बा", "fungal",
    [], [product("Tebuconazole 25.9% EC", "1 ml/L")], ["Use resistant varieties", "Treat seed with Carbendazim + Thiram"]),
  Soybean___Mosaic: like("Soybean", "Soybean (yellow) mosaic", "सोयाबीन का पीला मोज़ेक", "yellow-mosaic", "viral"),
  Soybean___Rust: like("Soybean", "Soybean rust", "सोयाबीन का गेरुआ", "leaf-rust"),
  // Groundnut
  Groundnut___Alternaria_leaf_spot: custom("Groundnut", "Groundnut alternaria leaf spot", "मूंगफली का आल्टरनेरिया पत्ती धब्बा", "fungal",
    [], [product("Mancozeb 75% WP", "2.5 g/L")], ["Remove infected leaves", "Crop rotation"]),
  Groundnut___Leaf_spot: custom("Groundnut", "Groundnut tikka leaf spot", "मूंगफली का टिक्का रोग", "fungal",
    [], [product("Carbendazim 12% + Mancozeb 63% WP", "2 g/L"), product("Tebuconazole 25.9% EC", "1 ml/L")], ["Spray at 30 and 45 days after sowing", "Bury crop residue"]),
  Groundnut___Rosette: custom("Groundnut", "Groundnut rosette virus", "मूंगफली का रोज़ेट विषाणु", "viral",
    [product("Neem oil (1500 ppm) against aphids", "5 ml/L")], [product("Imidacloprid 17.8% SL (aphid vector)", "0.3 ml/L")], ["Close spacing and early sowing", ...removeAndClean]),
  Groundnut___Rust: like("Groundnut", "Groundnut rust", "मूंगफली का गेरुआ", "leaf-rust"),
  Groundnut___healthy: healthy("Groundnut", "मूंगफली"),
  // Mango
  Mango___Anthracnose: custom("Mango", "Mango anthracnose", "आम का श्यामवर्ण (एन्थ्रेक्नोज)", "fungal",
    [], [product("Carbendazim 50% WP", "1 g/L"), product("Copper oxychloride 50% WP", "3 g/L")], ["Prune and burn infected twigs", "Spray at flowering in humid weather"]),
  Mango___Bacterial_canker: like("Mango", "Mango bacterial canker", "आम का जीवाणु कैंकर", "bacterial-blight", "bacterial"),
  Mango___Cutting_weevil: custom("Mango", "Mango leaf-cutting weevil", "आम का पत्ती काटने वाला घुन", "pest",
    [], [product("Lambda-cyhalothrin 5% EC", "1 ml/L")], ["Collect and destroy cut leaves with eggs"]),
  Mango___Die_back: custom("Mango", "Mango die back", "आम का शीर्ष सूखा (डाई बैक)", "fungal",
    [], [product("Copper oxychloride 50% WP", "3 g/L")], ["Cut 10 cm below the dried part and paste Bordeaux on cuts"]),
  Mango___Gall_midge: custom("Mango", "Mango gall midge", "आम का गाल मिज", "pest",
    [], [product("Thiamethoxam 25% WG", "0.3 g/L")], ["Plough the orchard floor to expose pupae", "Spray at bud burst"]),
  Mango___Powdery_mildew: like("Mango", "Mango powdery mildew", "आम का चूर्णी फफूंद", "powdery-mildew"),
  Mango___Sooty_mould: custom("Mango", "Mango sooty mould", "आम का कज्जली फफूंद", "fungal",
    [product("Starch (maida) spray", "20 g/L")], [product("Imidacloprid 17.8% SL (hopper control)", "0.3 ml/L")], ["Control mango hoppers that secrete honeydew"]),
  Mango___healthy: healthy("Mango", "आम"),
  // Chilli
  Chilli___Anthracnose: custom("Chilli", "Chilli anthracnose (fruit rot / die back)", "मिर्च का श्यामवर्ण (फल सड़न)", "fungal",
    [], [product("Propiconazole 25% EC", "1 ml/L"), product("Carbendazim 50% WP", "1 g/L")], ["Remove infected fruits", "Use disease-free seed"]),
  Chilli___Cercospora_leaf_spot: custom("Chilli", "Chilli cercospora (frog-eye) leaf spot", "मिर्च का सर्कोस्पोरा पत्ती धब्बा", "fungal",
    [], [product("Mancozeb 75% WP", "2.5 g/L")], ["Remove infected leaves", "Avoid overhead irrigation"]),
  Chilli___Leaf_curl: like("Chilli", "Chilli leaf curl virus", "मिर्च का पत्ती मरोड़ (कुकड़ा) रोग", "yellow-mosaic", "viral"),
  Chilli___Powdery_mildew: like("Chilli", "Chilli powdery mildew", "मिर्च का चूर्णी फफूंद", "powdery-mildew"),
  Chilli___healthy: healthy("Chilli", "मिर्च"),
};

/** Every class the app knows, by training label name. */
const KNOWN: Record<string, LeafClass> = { ...Object.fromEntries(PLANTVILLAGE.map((name, index) => [name, PLANTVILLAGE_CLASSES[index]])), ...FIELD_CLASSES };

/** A readable entry for a label the app has no details for yet ("Crop___Some_disease"). */
function fromLabel(label: string): LeafClass {
  const [crop, disease = ""] = label.split("___");
  const pretty = disease.replace(/_/g, " ").trim();
  return /healthy/i.test(pretty) ? healthy(crop, crop) : { crop, name: `${crop} ${pretty.toLowerCase()}`, hi: `${crop} ${pretty}`, healthy: false, kind: "other" };
}

type ModelInfo = { classes: string[]; testAccuracy?: number; perClassAccuracy?: Record<string, number> };

/** The model's class list (6 KB), fetched once. Decides which crops the 17 MB model is worth loading for. */
let infoLoading: Promise<ModelInfo> | null = null;
const modelInfo = () => {
  infoLoading ??= within(fetch("/models/leaf-disease.json", { cache: "no-cache" }).then((response) => {
    if (!response.ok) throw new Error("No leaf model in this build");
    return response.json() as Promise<ModelInfo>;
  }), 10_000);
  infoLoading.catch(() => { infoLoading = null; });
  return infoLoading;
};

/**
 * Whether the shipped model has at least one disease class for this crop. Read from the model's own class
 * list, not from the hand-written tables, so groundnut (described in FIELD_CLASSES but not trained yet) is
 * skipped, and a retrained model with a new crop is used without a code change.
 */
export async function modelDiagnoses(crop: string): Promise<boolean> {
  try {
    const info = await modelInfo();
    return info.classes.some((label) => { const entry = KNOWN[label] ?? fromLabel(label); return entry.crop === crop && !entry.healthy; });
  } catch {
    return false;
  }
}

/**
 * The 17 MB model plus 14 MB runtime is a big first download on a metered rural connection. Skip it on
 * Data Saver or 2G (the AI path uploads one small photo instead); offline, always try it, since it can
 * only come from the cache then.
 */
export function modelDownloadAllowed() {
  if (typeof navigator === "undefined" || !navigator.onLine) return true;
  const link = (navigator as Navigator & { connection?: { saveData?: boolean; effectiveType?: string } }).connection;
  return !link || (link.saveData !== true && !/(^|-)2g$/.test(link.effectiveType ?? ""));
}

/** Weeds the weed-ID model (ml/train_weeds.py) knows, with the type that decides the herbicide. */
export type WeedClass = { name: string; hi: string; weedType: "broadleaf" | "grass" | "sedge"; condition?: "parthenium" | "cyperus" };
const WEED_INFO: Record<string, WeedClass> = {
  Parthenium_hysterophorus: { name: "Parthenium (congress grass)", hi: "गाजर घास", weedType: "broadleaf", condition: "parthenium" },
  Cyperus_rotundus: { name: "Nutgrass (Cyperus rotundus)", hi: "मोथा", weedType: "sedge", condition: "cyperus" },
  Cyperus_ochraceus: { name: "Cyperus sedge", hi: "मोथा (साइपेरस)", weedType: "sedge", condition: "cyperus" },
  Fimbristylis_littoralis: { name: "Fimbristylis (grass-like sedge)", hi: "जलमोथा (फिम्ब्रिस्टिलिस)", weedType: "sedge" },
  Chenopodium_album: { name: "Lamb's quarters (Chenopodium)", hi: "बथुआ", weedType: "broadleaf" },
  Cynodon_dactylon: { name: "Bermuda grass (Cynodon)", hi: "दूब घास", weedType: "grass" },
  Digitaria_sanguinalis: { name: "Crabgrass (Digitaria)", hi: "मकड़ा घास (डिजिटेरिया)", weedType: "grass" },
  Panicum_repens: { name: "Torpedo grass (Panicum repens)", hi: "पैनिकम घास", weedType: "grass" },
  Paspalum_scrobiculatum: { name: "Wild kodo grass (Paspalum)", hi: "जंगली कोदो (पास्पालम)", weedType: "grass" },
  Commelina_benghalensis: { name: "Benghal dayflower (Commelina)", hi: "कनकौआ (कोमेलिना)", weedType: "broadleaf" },
  Argemone_mexicana: { name: "Mexican prickly poppy (Argemone)", hi: "सत्यानाशी (पीली कटेरी)", weedType: "broadleaf" },
  Euphorbia_hirta: { name: "Asthma weed (Euphorbia hirta)", hi: "छोटी दूधी", weedType: "broadleaf" },
  Euphorbia_geniculata: { name: "Wild poinsettia (Euphorbia geniculata)", hi: "बड़ी दूधी", weedType: "broadleaf" },
  Euphorbia_hypericifolia: { name: "Graceful spurge (Euphorbia hypericifolia)", hi: "दूधी (यूफोर्बिया)", weedType: "broadleaf" },
  Boerhavia_diffusa: { name: "Punarnava (Boerhavia)", hi: "पुनर्नवा (साठी)", weedType: "broadleaf" },
  Senna_obtusifolia: { name: "Sicklepod (Senna obtusifolia)", hi: "चकवड़ (पवाड़)", weedType: "broadleaf" },
  Chamaecrista_pumila: { name: "Dwarf cassia (Chamaecrista)", hi: "छोटी कसौंदी", weedType: "broadleaf" },
  Clitoria_ternatea: { name: "Butterfly pea (Clitoria)", hi: "अपराजिता बेल", weedType: "broadleaf" },
  Ipomoea_obscura: { name: "Obscure morning glory (Ipomoea)", hi: "जंगली बेल (इपोमिया)", weedType: "broadleaf" },
  Ipomoea_aquatica: { name: "Water spinach (Ipomoea aquatica)", hi: "कलमी साग", weedType: "broadleaf" },
  Malva_parviflora: { name: "Little mallow (Malva)", hi: "छोटी खुब्बाजी (मालवा)", weedType: "broadleaf" },
  Alternanthera_philoxeroides: { name: "Alligator weed (Alternanthera)", hi: "एल्टरनेंथेरा (मगरमच्छ घास)", weedType: "broadleaf" },
  Centella_asiatica: { name: "Indian pennywort (Centella)", hi: "ब्राह्मी बूटी (मंडूकपर्णी)", weedType: "broadleaf" },
  Marsilea_minuta: { name: "Water clover (Marsilea)", hi: "चौपतिया (सुसनी)", weedType: "broadleaf" },
  Pteris_vittata: { name: "Brake fern (Pteris)", hi: "फर्न (टेरिस)", weedType: "broadleaf" },
  Synedrella_nodiflora: { name: "Nodeweed (Synedrella)", hi: "सिनेड्रेला खरपतवार", weedType: "broadleaf" },
};
const weedFromLabel = (label: string): WeedClass => WEED_INFO[label] ?? { name: label.replace(/_/g, " "), hi: label.replace(/_/g, " "), weedType: "broadleaf" };

type WeedSession = { ort: OrtModule; session: Session; entries: WeedClass[] };
let weedLoading: Promise<WeedSession> | null = null;
type Session = { run: (feeds: Record<string, unknown>) => Promise<Record<string, { data: Float32Array }>> };
type OrtModule = typeof import("onnxruntime-web/wasm");
let loading: Promise<{ ort: OrtModule; session: Session; entries: LeafClass[]; accuracy: (number | undefined)[] }> | null = null;

/** Rejects if `promise` takes longer than `ms`, so a missing or stuck model never freezes Crop Scan. */
const within = <T,>(promise: Promise<T>, ms: number) => Promise.race([promise, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), ms))]);

function load() {
  loading ??= modelInfo().then(async (info) => ({ info, ort: await import("onnxruntime-web/wasm") })).then(async ({ info, ort }) => {
    // The bundled build already contains the JS glue; only the WebAssembly binary comes from our own /ort/ folder.
    ort.env.wasm.wasmPaths = { wasm: "/ort/ort-wasm-simd-threaded.wasm" };
    // One thread: multi-threading needs cross-origin isolation, which would break the map tiles and Razorpay.
    ort.env.wasm.numThreads = 1;
    // Versioned by the class list so the offline cache can never pair an old model with a new class list.
    const version = `${info.classes?.length ?? 38}-${info.testAccuracy ?? 0}`;
    const session = await within(ort.InferenceSession.create(`/models/leaf-disease.onnx?v=${version}`, { executionProviders: ["wasm"] }), 45_000);
    // The model's own label list decides the order, so a retrained model with more crops needs no code change.
    const labels = info.classes?.length ? info.classes : PLANTVILLAGE;
    const entries = labels.map((label) => KNOWN[label] ?? fromLabel(label));
    const accuracy = labels.map((label) => info.perClassAccuracy?.[label]);
    return { ort, session: session as unknown as Session, entries, accuracy };
  });
  loading.catch(() => { loading = null; });
  return loading;
}

/** Same preprocessing as training: shorter side to 256 px, centre 224 px crop, RGB scaled 0..1 (normalisation is inside the model). */
function toTensor(image: CanvasImageSource & { width: number; height: number }) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 224;
  const context = canvas.getContext("2d", { willReadFrequently: true })!;
  const scale = 256 / Math.min(image.width, image.height);
  const width = image.width * scale;
  const height = image.height * scale;
  context.drawImage(image, (224 - width) / 2, (224 - height) / 2, width, height);
  const { data } = context.getImageData(0, 0, 224, 224);
  const tensor = new Float32Array(3 * 224 * 224);
  for (let pixel = 0; pixel < 224 * 224; pixel += 1) {
    tensor[pixel] = data[pixel * 4] / 255;
    tensor[224 * 224 + pixel] = data[pixel * 4 + 1] / 255;
    tensor[2 * 224 * 224 + pixel] = data[pixel * 4 + 2] / 255;
  }
  return tensor;
}

export type LeafPrediction = {
  entry: LeafClass;
  confidence: number;
  /** How often this class was right on the held-out test photos (from leaf-disease.json), if known. */
  classAccuracy?: number;
  runnerUp: { entry: LeafClass; confidence: number };
};

/**
 * Top prediction for a leaf photo, or null if the model can't be loaded. When the farmer named the crop,
 * only that crop's classes compete.
 */
export async function classifyLeaf(image: CanvasImageSource & { width: number; height: number }, crop?: string): Promise<LeafPrediction | null> {
  try {
    const { ort, session, entries, accuracy } = await load();
    const output = await within(session.run({ image: new ort.Tensor("float32", toTensor(image), [1, 3, 224, 224]) }), 15_000);
    // A named crop the model has no disease class for: no answer, rather than letting other crops' classes compete.
    if (crop && !entries.some((entry) => entry.crop === crop && !entry.healthy)) return null;
    const allowed = crop ? (index: number) => entries[index]?.crop === crop : () => true;
    // Choose only among allowed classes, but keep the raw probability as confidence: if the model thinks the photo
    // looks like another crop or a disease it never learned, the answer stays uncertain instead of being forced.
    const order = Array.from(output.probabilities.data).map((score, index) => ({ score, index })).filter((item) => allowed(item.index)).sort((a, b) => b.score - a.score);
    // This model doesn't cover the farmer's crop (e.g. an older model without rice).
    if (order.length < 2) return null;
    return {
      entry: entries[order[0].index],
      confidence: Math.round(order[0].score * 100),
      classAccuracy: accuracy[order[0].index],
      runnerUp: { entry: entries[order[1].index], confidence: Math.round(order[1].score * 100) },
    };
  } catch (problem) {
    console.warn("[leaf-model] not used:", problem);
    return null;
  }
}

/** The weed-ID model (public/models/weed-id.*), loaded the same way as the disease model. */
function loadWeeds() {
  weedLoading ??= within(fetch("/models/weed-id.json", { cache: "no-cache" }).then(async (response) => {
    if (!response.ok) throw new Error("No weed model in this build");
    const info = (await response.json()) as ModelInfo;
    return { info, ort: await import("onnxruntime-web/wasm") };
  }), 10_000).then(async ({ info, ort }) => {
    ort.env.wasm.wasmPaths = { wasm: "/ort/ort-wasm-simd-threaded.wasm" };
    ort.env.wasm.numThreads = 1;
    const session = await within(ort.InferenceSession.create(`/models/weed-id.onnx?v=${info.classes.length}-${info.testAccuracy ?? 0}`, { executionProviders: ["wasm"] }), 45_000);
    return { ort, session: session as unknown as Session, entries: info.classes.map(weedFromLabel) };
  });
  weedLoading.catch(() => { weedLoading = null; });
  return weedLoading;
}

export type WeedPrediction = { weed: WeedClass; confidence: number; runnerUp: { weed: WeedClass; confidence: number } };

/** Top weed for a photo, or null if the weed model can't be loaded. */
export async function classifyWeed(image: CanvasImageSource & { width: number; height: number }): Promise<WeedPrediction | null> {
  try {
    const { ort, session, entries } = await loadWeeds();
    const output = await within(session.run({ image: new ort.Tensor("float32", toTensor(image), [1, 3, 224, 224]) }), 15_000);
    const order = Array.from(output.probabilities.data).map((score, index) => ({ score, index })).sort((a, b) => b.score - a.score);
    return {
      weed: entries[order[0].index],
      confidence: Math.round(order[0].score * 100),
      runnerUp: { weed: entries[order[1].index], confidence: Math.round(order[1].score * 100) },
    };
  } catch (problem) {
    console.warn("[weed-model] not used:", problem);
    return null;
  }
}

/** Starts downloading the model (~17 MB, cached afterwards) before the farmer takes a photo. */
