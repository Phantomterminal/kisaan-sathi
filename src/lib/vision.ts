import { aiDiagnose, type AiDiagnosis } from "./api";
import { CROP_NAMES } from "./crops";
import { classifyLeaf, classifyWeed, modelDiagnoses, modelDownloadAllowed, type LeafPrediction, type WeedPrediction } from "./leaf-model";
import { CONDITIONS, conditionsFor, parseDose, WEEDS, type Product } from "./treatments";
import type { Severity } from "./yield";

export type ScanMode = "disease" | "weed";

/** Scan crop choice meaning "let the AI work out which crop this is". */
export const AUTO_CROP = "Auto-detect";
const UNKNOWN_CROP = "Unidentified crop";

/** Maps the AI's free-text crop ("soya bean plant", "Rice") onto the app's crop list when it can. */
function matchCropName(subject: string) {
  const text = subject.toLowerCase();
  const aliases: Record<string, string> = { soya: "Soybean", rice: "Paddy", gram: "Chickpea", chana: "Chickpea", tur: "Pigeon pea", arhar: "Pigeon pea", bajra: "Pearl millet", jowar: "Sorghum", bhindi: "Okra", "lady": "Okra", eggplant: "Brinjal", "green gram": "Moong", "mung": "Moong", peanut: "Groundnut", "rapeseed": "Mustard", pepper: "Chilli", corn: "Maize" };
  const direct = CROP_NAMES.find((name) => text.includes(name.toLowerCase()));
  if (direct) return direct;
  // Longest alias first, so "green gram" wins over "gram".
  const alias = Object.entries(aliases).sort((a, b) => b[0].length - a[0].length).find(([key]) => text.includes(key));
  return alias ? alias[1] : subject.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
export type ScanResult = {
  id: string;
  time: number;
  mode: ScanMode;
  crop: string;
  thumb: string;
  /** "On-device", "Pl@ntNet", or "<model> vision". */
  source: string;
  title: string;
  localName: string;
  subject: string;
  healthy: boolean;
  severity: Severity;
  confidence: number;
  symptoms: string;
  cause: string;
  organic: Product[];
  chemical: Product[];
  prevention: string[];
  weedType?: string;
  note?: string;
};

async function drawToCanvas(source: Blob, maxSide: number) {
  const bitmap = await createImageBitmap(source);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas is not available");
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return { canvas, context };
}

function hsv(r: number, g: number, b: number) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const range = max - min;
  if (!range) return { h: 0, s: 0, v: max / 255 };
  const h = ((max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range) * 60 + 360) % 360;
  return { h, s: range / max, v: max / 255 };
}

/** Colour-share analysis of plant tissue: healthy green vs yellowing vs brown lesions. */
function colourShares(context: CanvasRenderingContext2D, width: number, height: number) {
  const pixels = context.getImageData(0, 0, width, height).data;
  const at = (x: number, y: number) => {
    const index = (y * width + x) * 4;
    return hsv(pixels[index], pixels[index + 1], pixels[index + 2]);
  };
  const leafy = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false;
    const { h, s, v } = at(x, y);
    return v >= 0.12 && s >= 0.2 && h >= 40 && h <= 170;
  };
  // Dark, grey or purple spots (fungal lesions, scab, blight) are counted only where leaf surrounds them,
  // so a dark background or shadow never reads as disease.
  const reach = 6;
  const around = [[reach, 0], [-reach, 0], [0, reach], [0, -reach], [reach, reach], [-reach, -reach], [reach, -reach], [-reach, reach]];
  let green = 0, yellow = 0, brown = 0, lesion = 0, counted = 0;
  for (let y = 0; y < height; y += 4) {
    for (let x = 0; x < width; x += 4) {
      const { h, s, v } = at(x, y);
      counted += 1;
      if (v >= 0.12 && s >= 0.2) {
        if (h >= 65 && h <= 170) { green += 1; continue; }
        if (h >= 40 && h < 65 && v > 0.35) { yellow += 1; continue; }
        if ((h < 40 || h >= 340) && v < 0.75) { brown += 1; continue; }
      }
      if (v < 0.5 || (h >= 250 && h < 340 && s >= 0.15)) {
        if (around.filter(([dx, dy]) => leafy(x + dx, y + dy)).length >= 5) lesion += 1;
      }
    }
  }
  const plant = green + yellow + brown + lesion;
  return {
    plantShare: plant / Math.max(1, counted), greenShare: green / Math.max(1, counted),
    brownShare: brown / Math.max(1, plant), yellowShare: yellow / Math.max(1, plant), lesionShare: lesion / Math.max(1, plant),
  };
}

function fromCondition(conditionId: string, base: Omit<ScanResult, "title" | "localName" | "symptoms" | "cause" | "organic" | "chemical" | "prevention">, crop: string): ScanResult {
  const entry = conditionsFor(crop, base.mode).find((condition) => condition.id === conditionId) ?? CONDITIONS.find((condition) => condition.id === conditionId)!;
  return { ...base, title: entry.name, localName: entry.hi, symptoms: entry.symptoms, cause: entry.cause, organic: entry.organic, chemical: entry.chemical, prevention: entry.prevention, weedType: entry.weedType };
}

async function onDevice(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D, base: Omit<ScanResult, "source" | "title" | "localName" | "symptoms" | "cause" | "organic" | "chemical" | "prevention" | "healthy" | "severity" | "confidence" | "subject">): Promise<ScanResult> {
  const shares = colourShares(context, canvas.width, canvas.height);
  const common = { ...base, source: "On-device" as const, subject: base.crop };
  const unclear: ScanResult = {
    ...common, healthy: false, severity: "none", confidence: 0, title: "Photo not clear enough", localName: "फोटो स्पष्ट नहीं",
    symptoms: "Not enough plant tissue was visible to analyse.", cause: "The leaf may be too small in the frame, blurry, or in deep shade.",
    organic: [], chemical: [], prevention: ["Fill the frame with one leaf", "Shoot in daylight against a plain background"],
  };
  if (shares.plantShare < 0.12) return unclear;
  const confidence = Math.round(Math.min(62, 40 + shares.plantShare * 30));
  const note = "On-device colour screening. Connect an AI model for species-level identification.";
  if (base.mode === "weed") {
    const options = conditionsFor(base.crop, "weed");
    const density = shares.greenShare > 0.45 ? "high" : shares.greenShare > 0.25 ? "moderate" : "low";
    const result = fromCondition(options[0].id, { ...common, healthy: false, severity: density === "high" ? "high" : density === "moderate" ? "moderate" : "low", confidence }, base.crop);
    return { ...result, title: `${density[0].toUpperCase()}${density.slice(1)} weed cover`, symptoms: `About ${Math.round(shares.greenShare * 100)}% of the photo is green vegetation. Most common weed for ${base.crop}: ${options[0].name}.`, note };
  }
  // Brown patches plus dark/purple spots inside the leaf (calibrated: a spotted leaf ~15%, a clean leaf ~1%).
  const spotted = shares.brownShare + shares.lesionShare;
  if (shares.brownShare >= 0.13 || spotted >= 0.1) {
    const fungal = conditionsFor(base.crop, "disease").find((condition) => condition.kind === "fungal") ?? CONDITIONS[0];
    const severity: Severity = spotted > 0.3 ? "high" : "moderate";
    const result = fromCondition(fungal.id, { ...common, healthy: false, severity, confidence }, base.crop);
    return { ...result, title: `Leaf spots — possible ${fungal.name.toLowerCase()}`, symptoms: `About ${Math.round(spotted * 100)}% of the leaf area shows spots or dead patches. ${fungal.symptoms}`, note };
  }
  if (shares.yellowShare >= 0.2) {
    const viral = conditionsFor(base.crop, "disease").find((condition) => condition.kind === "viral");
    const result = fromCondition(viral?.id ?? "nitrogen", { ...common, healthy: false, severity: shares.yellowShare > 0.4 ? "moderate" : "low", confidence }, base.crop);
    return { ...result, title: viral ? `Yellowing — possible ${viral.name.toLowerCase()}` : "Yellowing — possible nitrogen deficiency", symptoms: `${Math.round(shares.yellowShare * 100)}% of the leaf area is yellow. ${result.symptoms}`, note };
  }
  // Colour screening only measures how much of the photo is brown or yellow; small, dark or purple spots
  // slip through. So it never declares a leaf healthy — it says it found nothing obvious, at low confidence.
  return {
    ...common, healthy: true, severity: "none", confidence: Math.min(confidence, 35), title: "No obvious problem found (basic check)", localName: "मोटी जांच में कोई साफ़ समस्या नहीं दिखी",
    symptoms: "Most of the leaf is green, but this basic colour check can miss small, dark or purple spots.",
    cause: "Not confirmed. Scan again when the AI is reachable, or compare the leaf closely with a healthy one.",
    organic: [], chemical: [], prevention: ["Retake in daylight with one leaf filling the frame", "Check the underside of leaves for spots and pests", "Keep scouting weekly"], note,
  };
}

async function plantNet(blob: Blob): Promise<{ name: string; score: number } | null> {
  const key = import.meta.env.VITE_PLANTNET_API_KEY?.trim();
  if (!key) return null;
  const form = new FormData();
  form.append("organs", "leaf");
  form.append("images", blob, "leaf.jpg");
  const response = await fetch(`https://my-api.plantnet.org/v2/diseases/identify?api-key=${encodeURIComponent(key)}&nb-results=1&lang=en`, { method: "POST", body: form, signal: AbortSignal.timeout(15000) });
  if (!response.ok) return null;
  const data = (await response.json()) as { results?: { name?: string; description?: string; score?: number }[] };
  const top = data.results?.[0];
  return top ? { name: top.description || top.name || "Unknown condition", score: Math.round((top.score ?? 0) * 100) } : null;
}

function fromAi(diagnosis: AiDiagnosis, label: string, base: Omit<ScanResult, "source" | "title" | "localName" | "symptoms" | "cause" | "organic" | "chemical" | "prevention" | "healthy" | "severity" | "confidence" | "subject">): ScanResult {
  return {
    ...base,
    // When the farmer chose "auto-detect" (or picked the wrong crop), the photo wins.
    crop: diagnosis.subject && (!base.crop || base.crop === AUTO_CROP || diagnosis.subject.toLowerCase() !== base.crop.toLowerCase()) ? matchCropName(diagnosis.subject) : base.crop,
    source: `${label} vision`,
    subject: diagnosis.subject || base.crop,
    title: diagnosis.isPlant ? diagnosis.condition : "No crop found in photo",
    localName: diagnosis.localName,
    healthy: diagnosis.healthy,
    severity: diagnosis.severity,
    confidence: Math.max(0, Math.min(100, Math.round(diagnosis.confidence))),
    symptoms: diagnosis.symptoms,
    cause: diagnosis.cause,
    organic: diagnosis.organic.map((item) => ({ name: item.name, dose: parseDose(item.dosePerLitre), doseText: item.dosePerLitre, note: item.note })),
    chemical: diagnosis.chemical.map((item) => ({ name: item.activeIngredient, dose: parseDose(item.dosePerLitre), doseText: item.dosePerLitre, note: item.note })),
    prevention: diagnosis.prevention,
    weedType: diagnosis.weedType === "none" ? undefined : diagnosis.weedType,
  };
}

/** Turns our own model's prediction into a scan result, with treatment from the field guide. */
function fromLeafModel(prediction: LeafPrediction, base: Omit<ScanResult, "source" | "title" | "localName" | "symptoms" | "cause" | "organic" | "chemical" | "prevention" | "healthy" | "severity" | "confidence" | "subject">): ScanResult {
  const { entry, confidence, runnerUp, classAccuracy } = prediction;
  const common = { ...base, crop: entry.crop, subject: entry.crop, source: "Kisaan Sathi model (offline)", confidence };
  // Weak classes say so: frogeye leaf spot, for example, was right only about half the time in testing.
  const weak = classAccuracy !== undefined && classAccuracy < 80 ? `In testing, our model was right about ${Math.round(classAccuracy / 10)} times in 10 for this disease, so confirm with your local KVK before spraying. ` : "";
  const note = `Our own offline model, trained on PlantVillage and Indian field-crop photos. ${weak}${runnerUp.confidence >= 10 ? `Second guess: ${runnerUp.entry.name} (${runnerUp.confidence}%).` : ""}`.trim();
  if (entry.healthy) {
    return {
      ...common, healthy: true, severity: "none", title: entry.name, localName: entry.hi,
      symptoms: "No disease pattern found on this leaf.", cause: "The leaf matches healthy leaves of this crop.",
      organic: [], chemical: [], prevention: ["Keep scouting weekly", "Check the underside of leaves for pests"], note,
    };
  }
  const severity: Severity = confidence >= 90 ? "moderate" : "low";
  if (entry.condition) {
    const guide = fromCondition(entry.condition, { ...common, healthy: false, severity }, entry.crop);
    return { ...guide, title: entry.name, localName: entry.hi, note };
  }
  return {
    ...common, healthy: false, severity, title: entry.name, localName: entry.hi,
    symptoms: `The leaf pattern matches ${entry.name.toLowerCase()}.`, cause: entry.kind === "pest" ? "Pest feeding damage." : "Infection of the leaf tissue.",
    organic: entry.organic ?? [], chemical: entry.chemical ?? [], prevention: entry.prevention ?? [], note,
  };
}

/** Weed result from our weed model; control advice from the field guide entry for this crop and weed type. */
function fromWeedModel(prediction: WeedPrediction, base: Omit<ScanResult, "source" | "title" | "localName" | "symptoms" | "cause" | "organic" | "chemical" | "prevention" | "healthy" | "severity" | "confidence" | "subject">): ScanResult {
  const { weed, confidence, runnerUp } = prediction;
  const options = conditionsFor(base.crop, "weed");
  const guide = (weed.condition && WEEDS.find((entry) => entry.id === weed.condition))
    ?? options.find((entry) => entry.weedType === weed.weedType) ?? options[0] ?? WEEDS[0];
  const typeText = { broadleaf: "broadleaf weed", grass: "grass weed", sedge: "sedge" }[weed.weedType];
  return {
    ...base, source: "Kisaan Sathi weed model (offline)", subject: base.crop, healthy: false, severity: "moderate", confidence,
    title: weed.name, localName: weed.hi, weedType: weed.weedType,
    symptoms: `Identified as ${weed.name} — a ${typeText}.${runnerUp.confidence >= 10 ? ` Could also be ${runnerUp.weed.name} (${runnerUp.confidence}%).` : ""}`,
    cause: guide.cause, organic: guide.organic, chemical: guide.chemical, prevention: guide.prevention,
    note: `Our own offline weed model (Maharashtra and rice-field weed photos). Control advice: ${guide.name} — check the herbicide is safe for your crop.`,
  };
}

/**
 * AI vision first (the server tries the OpenCode CLI, then OmniRoute and the rest of its chain), then our
 * own offline models, then Pl@ntNet, then colour screening, so a scan always returns something useful.
 */
export async function analysePhoto(file: Blob, mode: ScanMode, crop: string, language: string, useAi = true): Promise<ScanResult> {
  // 768 px keeps leaf detail while cutting AI latency and image tokens roughly in half.
  const { canvas, context } = await drawToCanvas(file, 768);
  const upload = canvas.toDataURL("image/jpeg", 0.85);
  const { canvas: small } = await drawToCanvas(file, 320);
  const auto = !crop || crop === AUTO_CROP;
  const base = { id: `${Date.now()}`, time: Date.now(), mode, crop: auto ? AUTO_CROP : crop, thumb: small.toDataURL("image/jpeg", 0.7) };
  const ai = useAi ? await aiDiagnose(upload, mode, auto ? "" : crop, language) : { ok: false as const, reason: "limit" };
  if (ai.ok) return fromAi(ai.diagnosis, ai.label, base);
  // AI unavailable (offline, quota, every provider down): our own models. Only for crops they were trained
  // on, and only on photos with real plant tissue.
  const plantShare = colourShares(context, canvas.width, canvas.height).plantShare;
  let leaf: LeafPrediction | null = null;
  if (mode === "disease" && modelDownloadAllowed() && (auto || (await modelDiagnoses(crop))) && plantShare >= 0.12) {
    leaf = await classifyLeaf(canvas, auto ? undefined : crop);
    // Auto-detect has to be surer: the photo might be a crop or a plant part the model never saw.
    if (leaf && leaf.confidence >= (auto ? 85 : 70)) return fromLeafModel(leaf, base);
  }
  if (mode === "weed" && modelDownloadAllowed() && plantShare >= 0.12) {
    const weed = await classifyWeed(canvas);
    if (weed && weed.confidence >= 70) return fromWeedModel(weed, auto ? { ...base, crop: UNKNOWN_CROP } : base);
  }
  // A less certain answer from our model still beats colour screening.
  // Below 60% the model is usually looking at a crop or disease it never learned, so colour screening is safer.
  if (leaf && leaf.confidence >= 60) return { ...fromLeafModel(leaf, base), note: `Less certain (${leaf.confidence}%) — retake the photo closer to the leaf, in daylight, to confirm. ${fromLeafModel(leaf, base).note}` };
  // Colour screening can't tell crops apart, so an auto-detect scan gets generic advice.
  const local = await onDevice(canvas, context, auto ? { ...base, crop: UNKNOWN_CROP } : base);
  if (mode === "disease") {
    try {
      const plantnet = await plantNet(await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("encode"))), "image/jpeg", 0.85)));
      if (plantnet) {
        return { ...local, source: "Pl@ntNet", title: plantnet.name, confidence: plantnet.score, healthy: false, note: "Disease identified by Pl@ntNet; treatment from the Kisaan Sathi field guide for your crop." };
      }
    } catch {
      // Pl@ntNet is optional.
    }
  }
  if (ai.reason === "limit") return { ...local, note: "Free daily AI scans used up — this is the on-device check. Upgrade to Pro for unlimited AI diagnosis." };
  return { ...local, note: ai.reason === "offline" ? local.note : `${local.note ?? ""} (${ai.reason})`.trim() };
}

/** Draws a synthetic sample photo so the scanner can be tried without a field visit. */
export async function sampleImage(kind: "healthy" | "blight" | "yellowing" | "weeds"): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const context = canvas.getContext("2d")!;
  let seed = kind.length * 977;
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  if (kind === "weeds") {
    context.fillStyle = "#6b4a2f";
    context.fillRect(0, 0, 640, 480);
    for (let blade = 0; blade < 260; blade += 1) {
      const x = random() * 640;
      const y = 480 - random() * 140;
      context.strokeStyle = `hsl(${95 + random() * 30}, 60%, ${28 + random() * 20}%)`;
      context.lineWidth = 3 + random() * 4;
      context.beginPath();
      context.moveTo(x, y);
      context.quadraticCurveTo(x + (random() - 0.5) * 80, y - 120, x + (random() - 0.5) * 120, y - 180 - random() * 140);
      context.stroke();
    }
  } else {
    context.fillStyle = "#e9ece6";
    context.fillRect(0, 0, 640, 480);
    context.save();
    context.translate(320, 240);
    context.rotate(-0.35);
    const leaf = new Path2D();
    leaf.moveTo(-250, 0);
    leaf.bezierCurveTo(-120, -190, 140, -190, 250, 0);
    leaf.bezierCurveTo(140, 190, -120, 190, -250, 0);
    context.fillStyle = kind === "yellowing" ? "#9fb83a" : "#3f8f3a";
    context.fill(leaf);
    context.clip(leaf);
    if (kind === "yellowing") {
      for (let patch = 0; patch < 26; patch += 1) {
        context.fillStyle = `rgba(226, 205, 60, ${0.6 + random() * 0.4})`;
        context.beginPath();
        context.ellipse(-220 + random() * 440, -120 + random() * 240, 20 + random() * 40, 14 + random() * 30, random() * 3, 0, Math.PI * 2);
        context.fill();
      }
    }
    if (kind === "blight") {
      for (let spot = 0; spot < 22; spot += 1) {
        const x = -210 + random() * 420;
        const y = -110 + random() * 220;
        const radius = 12 + random() * 22;
        for (let ring = 3; ring > 0; ring -= 1) {
          context.fillStyle = ring % 2 ? "#5a3a1e" : "#7b5530";
          context.beginPath();
          context.arc(x, y, (radius * ring) / 3, 0, Math.PI * 2);
          context.fill();
        }
      }
    }
    context.strokeStyle = "rgba(255,255,255,0.35)";
    context.lineWidth = 4;
    context.beginPath();
    context.moveTo(-240, 0);
    context.lineTo(240, 0);
    for (let vein = -180; vein <= 180; vein += 60) {
      context.moveTo(vein, 0);
      context.lineTo(vein + 70, -110);
      context.moveTo(vein, 0);
      context.lineTo(vein + 70, 110);
    }
    context.stroke();
    context.restore();
  }
  return new Promise((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("Could not draw sample"))), "image/jpeg", 0.9));
}
