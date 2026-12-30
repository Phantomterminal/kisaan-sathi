// Sathi agent: turns what a farmer says ("कल सुबह 7 बजे यूरिया डालने की याद दिलाना",
// "3 bigha gehu 5 november ko boya", "mere gehu me kitna urea lagega") into
// actions on their farm. Works fully offline with a Hindi/Hinglish/English
// parser; when an AI model is connected it can also request the same actions
// with a [[do:{...}]] line (see ACTION_RULE in ai-core.ts).
import { CROPS, cropByName, type Crop } from "./crops";
import { bags, cost, fertiliserSchedule, FERTILISERS, type Fertiliser } from "./fertilizer";
import { addDays, isoDate, parseIsoDate, rupees, shortDate } from "./format";
import { claimFor, policyFor } from "./insurance";
import { formatArea, fromAcres, LAND_UNITS, localUnit, toAcres, type LandUnit } from "./land";
import type { CustomReminder, FarmCrop, FarmProfile, PriceAlert, Route } from "./store";
import { farmTasks, upcomingTasks } from "./tasks";

export type AgentAction =
  | { type: "add_reminder"; title: string; date: string; time: string }
  | { type: "add_crop"; crop: string; acres: number; sowing: string }
  | { type: "mark_done"; taskId: string }
  | { type: "price_alert"; crop: string; target: number }
  | { type: "open"; route: Route };

/** What the agent needs from the app to read the farm and change it. */
export type AgentContext = {
  profile: FarmProfile;
  lang: "en" | "hi";
  taskDone: Record<string, boolean>;
  reminders: CustomReminder[];
  priceAlerts: PriceAlert[];
  setReminders: (next: CustomReminder[]) => void;
  updateProfile: (fn: (current: FarmProfile) => FarmProfile) => void;
  toggleTask: (id: string) => void;
  setPriceAlerts: (next: PriceAlert[]) => void;
  navigate: (route: Route) => void;
};

export type AgentResult = { text: string; done: { label: string; undo?: () => void }[] };

// ---------- Parsing helpers ----------

const DEVANAGARI_DIGITS = "०१२३४५६७८९";
const NUMBER_WORDS: Record<string, number> = {
  "आधा": 0.5, "आधे": 0.5, aadha: 0.5, adha: 0.5, half: 0.5, "डेढ़": 1.5, "डेढ": 1.5, dedh: 1.5, "ढाई": 2.5, dhai: 2.5, dhaai: 2.5,
  "एक": 1, ek: 1, one: 1, "दो": 2, do: 2, two: 2, "तीन": 3, teen: 3, three: 3, "चार": 4, char: 4, chaar: 4, four: 4,
  "पांच": 5, "पाँच": 5, panch: 5, paanch: 5, five: 5, "छह": 6, "छः": 6, chhe: 6, six: 6, "सात": 7, saat: 7, seven: 7,
  "आठ": 8, aath: 8, eight: 8, "नौ": 9, nau: 9, nine: 9, "दस": 10, das: 10, ten: 10, "बारह": 12, barah: 12, "पंद्रह": 15, pandrah: 15,
  "बीस": 20, bees: 20, "पच्चीस": 25, pachchis: 25, "तीस": 30, tees: 30, "चालीस": 40, chalis: 40, "पचास": 50, pachas: 50,
};

// A number word only counts before a measure ("दो बीघा", "teen din"), so "बता दो" stays a verb.
const MEASURE = "(?:bigha|beegha|बीघा|बिघा|बीघे|biswa|बिस्वा|guntha|gunta|गुंठा|kanal|कनाल|marla|मरला|kattha|कट्ठा|acres?|ekad|ekar|एकड़|एकड|एकर|hectares?|हेक्टेयर|din|दिन|days?|baje|बजे|tarikh|तारीख|bori|बोरी|bags?|kg|किलो|quintal|क्विंटल|%|percent|pratishat|प्रतिशत|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|जनवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|अक्टूबर|नवंबर|दिसंबर)";

/** Lower-cases, maps Devanagari digits to ASCII and number words (before a measure) to digits. */
export function normalise(input: string) {
  let text = input.toLowerCase().replace(/[०-९]/g, (digit) => String(DEVANAGARI_DIGITS.indexOf(digit))).replace(/[,।!?]/g, " ").replace(/\s+/g, " ");
  for (const [word, value] of Object.entries(NUMBER_WORDS).sort((a, b) => b[0].length - a[0].length)) {
    text = text.replace(new RegExp(`(^|\\s)${word}(?=\\s+${MEASURE})`, "g"), (_match, lead: string) => `${lead}${value}`);
  }
  return text.trim();
}

const CROP_ALIASES: Record<string, string> = {
  gehu: "Wheat", gehun: "Wheat", gehoon: "Wheat", gehoo: "Wheat", "गेंहू": "Wheat", dhan: "Paddy", dhaan: "Paddy", chawal: "Paddy", rice: "Paddy", "चावल": "Paddy",
  makka: "Maize", makki: "Maize", corn: "Maize", "मकई": "Maize", soyabean: "Soybean", soya: "Soybean", "सोया": "Soybean", kapas: "Cotton", "कपास": "Cotton",
  chana: "Chickpea", chane: "Chickpea", "चने": "Chickpea", gram: "Chickpea", makke: "Maize", "मक्के": "Maize", "गेहूँ": "Wheat", sarso: "Mustard", sarson: "Mustard", rai: "Mustard", "सरसो": "Mustard", arhar: "Pigeon pea", tur: "Pigeon pea", toor: "Pigeon pea", "तुअर": "Pigeon pea",
  moong: "Moong", mung: "Moong", mungfali: "Groundnut", moongfali: "Groundnut", peanut: "Groundnut", ganna: "Sugarcane", "ऊख": "Sugarcane",
  tamatar: "Tomato", pyaz: "Onion", pyaaz: "Onion", kanda: "Onion", "प्याज़": "Onion", "कांदा": "Onion", aloo: "Potato", alu: "Potato", bajra: "Pearl millet",
  jowar: "Sorghum", mirch: "Chilli", mirchi: "Chilli", chilli: "Chilli", baingan: "Brinjal", bhindi: "Okra",
};

export function findCrop(text: string): Crop | null {
  const candidates: [string, string][] = [
    ...CROPS.flatMap((crop): [string, string][] => [[crop.name.toLowerCase(), crop.name], [crop.hi, crop.name]]),
    ...Object.entries(CROP_ALIASES),
  ].sort((a, b) => b[0].length - a[0].length);
  const hit = candidates.find(([word]) => (/^[a-z ]+$/.test(word) ? new RegExp(`\\b${word}\\b`).test(text) : text.includes(word)));
  return hit ? cropByName(hit[1]) : null;
}

const UNIT_WORDS: [RegExp, LandUnit][] = [
  [/(bigha|beegha|बीघा|बिघा|बीघे)/, "bigha"], [/(biswa|बिस्वा)/, "biswa"], [/(guntha|gunta|गुंठा|गुंठे)/, "guntha"], [/(kanal|कनाल)/, "kanal"],
  [/(marla|मरला)/, "marla"], [/(kattha|katha|कट्ठा|कठा)/, "kattha"], [/\b(cents?)\b|सेंट/, "cent"], [/(hectare|hectares|ha\b|हेक्टेयर|हेक्टर)/, "hectare"],
  [/(acre|acres|ekad|ekar|एकड़|एकड|एकर)/, "acre"],
];

/** "3 bigha" / "2.5 एकड़" → acres. Returns the first number+unit pair found. */
export function findArea(text: string, stateCode: string): { value: number; unit: LandUnit; acres: number } | null {
  for (const [pattern, unit] of UNIT_WORDS) {
    const match = new RegExp(`(\\d+(?:\\.\\d+)?)\\s*${pattern.source}`).exec(text);
    if (match) {
      const value = Number(match[1]);
      return { value, unit, acres: toAcres(value, unit, stateCode) };
    }
  }
  return null;
}

const MONTHS: [RegExp, number][] = [
  [/(jan|जनवरी)/, 0], [/(feb|फ़रवरी|फरवरी)/, 1], [/(mar|मार्च)/, 2], [/(apr|अप्रैल)/, 3], [/(may|मई)/, 4], [/(jun|जून)/, 5],
  [/(jul|जुलाई)/, 6], [/(aug|अगस्त)/, 7], [/(sep|सितंबर|सितम्बर)/, 8], [/(oct|अक्टूबर|अक्तूबर)/, 9], [/(nov|नवंबर|नवम्बर)/, 10], [/(dec|दिसंबर|दिसम्बर)/, 11],
];

/** Dates farmers say: aaj/kal/parso, "3 din baad", "5 november", "15 tarikh". `past` flips kal/parso backwards ("kal boya"). */
export function findDate(text: string, past = false, today = new Date()): Date | null {
  const sign = past ? -1 : 1;
  if (/(parso|parson|परसों|परसो)/.test(text)) return addDays(today, 2 * sign);
  if (/\b(kal|tomorrow|yesterday)\b|कल/.test(text)) return addDays(today, /yesterday/.test(text) ? -1 : /tomorrow/.test(text) ? 1 : sign);
  if (/\b(aaj|today)\b|आज/.test(text)) return today;
  const offset = /(\d+)\s*(din|दिन|days?)\s*(baad|bad|बाद|later|pehle|pahle|पहले|ago)/.exec(text);
  if (offset) return addDays(today, Number(offset[1]) * (/(pehle|pahle|पहले|ago)/.test(offset[3]) ? -1 : 1));
  for (const [pattern, month] of MONTHS) {
    const match = new RegExp(`(\\d{1,2})\\s*${pattern.source}|${pattern.source}\\w*\\s*(\\d{1,2})\\b`).exec(text);
    if (match) {
      const day = Number(match[1] ?? match[match.length - 1]);
      if (day >= 1 && day <= 31) {
        let date = new Date(today.getFullYear(), month, day, 12);
        // "5 november" said in October about sowing means this year; a reminder date in the past means next year.
        if (!past && date < addDays(today, -1)) date = new Date(today.getFullYear() + 1, month, day, 12);
        // "Sown on 5 November" said in October is a planned date; only a date far ahead means last year.
        if (past && date > addDays(today, 60)) date = new Date(today.getFullYear() - 1, month, day, 12);
        return date;
      }
    }
  }
  const tarikh = /(\d{1,2})\s*(tarikh|tareekh|तारीख़|तारीख|th\b|st\b|nd\b|rd\b)/.exec(text);
  if (tarikh) {
    const day = Number(tarikh[1]);
    if (day >= 1 && day <= 31) {
      let date = new Date(today.getFullYear(), today.getMonth(), day, 12);
      if (!past && date < addDays(today, -1)) date = new Date(today.getFullYear(), today.getMonth() + 1, day, 12);
      return date;
    }
  }
  return null;
}

/** "subah 7 baje" → 07:00, "shaam 6 बजे" → 18:00, "7 pm" → 19:00. */
export function findTime(text: string): string | null {
  const match = /(\d{1,2})(?:[:.](\d{2}))?\s*(baje|बजे|am|pm|o'?clock)/.exec(text);
  if (!match) {
    if (/(subah|सुबह|morning)/.test(text)) return "07:00";
    if (/(shaam|sham|शाम|evening)/.test(text)) return "18:00";
    return null;
  }
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const pm = match[3] === "pm" || /(shaam|sham|शाम|raat|रात|evening|night|dopahar|दोपहर)/.test(text);
  if (pm && hour < 12) hour += 12;
  if (match[3] === "am" && hour === 12) hour = 0;
  return `${String(Math.min(23, hour)).padStart(2, "0")}:${String(Math.min(59, minute)).padStart(2, "0")}`;
}

const has = (text: string, pattern: RegExp) => pattern.test(text);

// ---------- Answers ----------

function unitName(unit: LandUnit, lang: "en" | "hi") {
  const entry = LAND_UNITS.find((item) => item.unit === unit)!;
  return lang === "hi" ? entry.hi : entry.en.toLowerCase();
}

function fertiliserAnswer(crop: Crop, acres: number, areaLabel: string, ctx: AgentContext) {
  const hi = ctx.lang === "hi";
  const doses = fertiliserSchedule(crop, acres, ctx.profile.npk);
  if (!doses.length) return hi ? `${crop.hi} के लिए खाद की जानकारी अभी नहीं है।` : `I don't have a fertiliser schedule for ${crop.name} yet.`;
  const totals = (Object.keys(FERTILISERS) as Fertiliser[]).map((product) => ({ product, kg: doses.reduce((sum, dose) => sum + (dose.products.find((item) => item.product === product)?.kg ?? 0), 0) })).filter((item) => item.kg > 0);
  const spend = totals.reduce((sum, item) => sum + cost(item.product, item.kg), 0);
  const list = totals.map(({ product, kg }) => `${hi ? FERTILISERS[product].hi : FERTILISERS[product].name} ${Math.round(kg)} ${hi ? "किग्रा" : "kg"} (${Math.round(bags(product, kg) * 10) / 10} ${hi ? "बोरी" : "bags"})`).join(", ");
  const splits = doses.filter((dose) => dose.products.length).map((dose) => {
    const items = dose.products.map(({ product, kg }) => `${hi ? FERTILISERS[product].hi : FERTILISERS[product].name} ${Math.round(kg)}`).join(" + ");
    return hi ? `दिन ${dose.day} (${dose.stageHi}): ${items} किग्रा` : `day ${dose.day} (${dose.stage}): ${items} kg`;
  }).join("; ");
  return hi
    ? `${areaLabel} ${crop.hi} के लिए पूरे सीज़न में: ${list}। कब डालें — ${splits}। कुल खर्च लगभग ${rupees(spend)}।`
    : `For ${areaLabel} of ${crop.name}, the whole season needs ${list}. When: ${splits}. Total about ${rupees(spend)}.`;
}

function areaLabelFor(acres: number, area: { value: number; unit: LandUnit } | null, lang: "en" | "hi") {
  if (area && area.unit !== "acre") return `${formatArea(area.value)} ${unitName(area.unit, lang)} (${formatArea(acres)} ${lang === "hi" ? "एकड़" : "acres"})`;
  return `${formatArea(acres)} ${lang === "hi" ? "एकड़" : "acres"}`;
}

/** Executes an action and describes it; used by both the offline parser and AI tool calls. */
export function runAction(action: AgentAction, ctx: AgentContext): AgentResult {
  const hi = ctx.lang === "hi";
  switch (action.type) {
    case "add_reminder": {
      const reminder: CustomReminder = { id: `${Date.now()}`, title: action.title, date: action.date, time: action.time, done: false };
      const before = ctx.reminders;
      ctx.setReminders([...before, reminder].sort((a, b) => `${a.date}${a.time}`.localeCompare(`${b.date}${b.time}`)));
      const when = `${shortDate(parseIsoDate(action.date))}, ${action.time}`;
      return {
        text: hi ? `ठीक है, ${when} को याद दिला दूंगा: "${action.title}"।` : `Done — I'll remind you on ${when}: "${action.title}".`,
        done: [{ label: `${hi ? "रिमाइंडर" : "Reminder"} · ${when}`, undo: () => ctx.setReminders(before) }],
      };
    }
    case "add_crop": {
      const crop = cropByName(action.crop);
      const entry: FarmCrop = { id: `${crop.name}-${Date.now()}`, name: crop.name, acres: Math.round(action.acres * 1000) / 1000, sowing: action.sowing };
      ctx.updateProfile((current) => ({ ...current, crops: [...current.crops, entry] }));
      const firstDose = fertiliserSchedule(crop, entry.acres, ctx.profile.npk)[0];
      const next = firstDose ? (hi ? ` बुवाई पर खाद: ${firstDose.products.map(({ product, kg }) => `${FERTILISERS[product].hi} ${Math.round(kg)} किग्रा`).join(", ")}।` : ` Basal dose at sowing: ${firstDose.products.map(({ product, kg }) => `${FERTILISERS[product].name} ${Math.round(kg)} kg`).join(", ")}.`) : "";
      return {
        text: hi
          ? `${crop.hi} ${formatArea(entry.acres)} एकड़ जोड़ दी, बुवाई ${shortDate(parseIsoDate(entry.sowing))}। पूरा खाद-पानी कैलेंडर तैयार है।${next}`
          : `Added ${formatArea(entry.acres)} acres of ${crop.name}, sown ${shortDate(parseIsoDate(entry.sowing))}. Its fertiliser and care calendar is ready.${next}`,
        done: [{ label: `${hi ? crop.hi : crop.name} · ${formatArea(entry.acres)} ${hi ? "एकड़" : "ac"}`, undo: () => ctx.updateProfile((current) => ({ ...current, crops: current.crops.filter((item) => item.id !== entry.id) })) }],
      };
    }
    case "mark_done": {
      const task = farmTasks(ctx.profile, ctx.lang).find((item) => item.id === action.taskId);
      if (!task) return { text: hi ? "वह काम नहीं मिला।" : "I couldn't find that task.", done: [] };
      if (!ctx.taskDone[task.id]) ctx.toggleTask(task.id);
      const next = upcomingTasks(ctx.profile, ctx.lang, { ...ctx.taskDone, [task.id]: true }, 3, 30)[0];
      const nextText = next ? (hi ? ` अगला काम: ${next.cropName} — ${next.title}, ${shortDate(parseIsoDate(next.date))}।` : ` Next: ${next.cropName} — ${next.title} on ${shortDate(parseIsoDate(next.date))}.`) : "";
      return {
        text: (hi ? `बढ़िया! "${task.cropName}: ${task.title}" पूरा हो गया।` : `Great — marked "${task.cropName}: ${task.title}" as done.`) + nextText,
        done: [{ label: `✓ ${task.title}`, undo: () => ctx.toggleTask(task.id) }],
      };
    }
    case "price_alert": {
      const crop = cropByName(action.crop);
      const alert: PriceAlert = { id: `${Date.now()}`, crop: crop.name, target: Math.round(action.target) };
      const before = ctx.priceAlerts;
      ctx.setPriceAlerts([...before.filter((item) => item.crop !== crop.name), alert]);
      return {
        text: hi ? `${crop.hi} का भाव ₹${alert.target.toLocaleString("en-IN")}/क्विंटल पहुंचते ही बता दूंगा।` : `I'll alert you when ${crop.name} reaches ₹${alert.target.toLocaleString("en-IN")}/quintal.`,
        done: [{ label: `${hi ? "भाव अलर्ट" : "Price alert"} · ₹${alert.target.toLocaleString("en-IN")}`, undo: () => ctx.setPriceAlerts(before) }],
      };
    }
    case "open":
      ctx.navigate(action.route);
      return { text: "", done: [] };
  }
}

/**
 * Offline understanding of farm commands. Returns null when the sentence is
 * not a command, so the caller can ask the AI or the offline Q&A brain.
 */
export function understand(raw: string, ctx: AgentContext): AgentResult | null {
  const text = normalise(raw);
  const hi = ctx.lang === "hi";
  const crop = findCrop(text);
  const area = findArea(text, ctx.profile.stateCode);
  const farmCrop = crop ? ctx.profile.crops.find((item) => item.name === crop.name) : null;

  // 1. Reminder: "kal subah 7 baje urea daalne ki yaad dilana", "remind me to call the dealer on 15th"
  if (has(text, /(yaad|याद|remind|reminder|रिमाइंडर|alarm|अलार्म)/) && !has(text, /(bhav|भाव|price|rate)/)) {
    const date = findDate(text) ?? addDays(new Date(), 1);
    const time = findTime(text) ?? "07:00";
    const title = raw
      .replace(/(मुझे|mujhe|please|plz|कृपया)/gi, "")
      .replace(/(की|ki|ka|का)?\s*(याद\s*(दिलाना|दिला\s*देना|दिला\s*दो|दिलाओ|दिलाएं|करवाना)|yaad\s*(dilana|dila\s*dena|dila\s*do|dilao|karwana)|remind\s*me(\s*to)?|set\s*(a\s*)?reminder(\s*to)?|reminder\s*(lagao|laga\s*do)?|रिमाइंडर\s*(लगाओ|लगा\s*दो)?)/gi, "")
      .replace(/(\d+|[०-९]+)\s*(din|दिन)\s*(baad|bad|बाद)|\d{1,2}\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*|\d{1,2}\s*(जनवरी|फ़रवरी|फरवरी|मार्च|अप्रैल|मई|जून|जुलाई|अगस्त|सितंबर|सितम्बर|अक्टूबर|नवंबर|नवम्बर|दिसंबर|दिसम्बर)|\d{1,2}\s*(tarikh|तारीख|th|st|nd|rd)\b/gi, "")
      .replace(/\b(wale|wala)\s+ko\b/gi, "$1 ko")
      .replace(/(परसों|परसो|parso|parson|कल|\bkal\b|\btomorrow\b|आज|\baaj\b|\btoday\b)/gi, "")
      .replace(/(सुबह|subah|शाम|shaam|sham|रात|raat|morning|evening)/gi, "")
      .replace(/\d{1,2}([:.]\d{2})?\s*(बजे|baje|am|pm)/gi, "")
      .replace(/\b(on|at|ko|को)\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/^[,.\s-]+|[,.\s-]+$/g, "");
    return runAction({ type: "add_reminder", title: title || (hi ? "खेत का काम" : "Farm task"), date: isoDate(date), time }, ctx);
  }

  // 2. Task done: "urea daal diya", "पानी दे दिया", "harvest ho gaya"
  if (has(text, /(daal\s*di|dal\s*di|daal\s*diya|dal\s*diya|डाल\s*दी|डाल\s*दिया|de\s*diya|दे\s*दिया|kar\s*diya|कर\s*दिया|ho\s*gaya|हो\s*गया|हो\s*गई|done|finished|completed)/)) {
    const wantKind = has(text, /(khaad|khad|खाद|urea|यूरिया|dap|डीएपी|potash|पोटाश|fertili)/) ? "fertiliser"
      : has(text, /(paani|pani|पानी|sinchai|सिंचाई|irrigat|water)/) ? "water"
      : has(text, /(katai|कटाई|harvest)/) ? "harvest"
      : has(text, /(buwai|bowai|बुवाई|sow)/) ? "sow"
      : has(text, /(spray|छिड़काव|dawa|दवा)/) ? "scout" : null;
    const candidates = upcomingTasks(ctx.profile, ctx.lang, ctx.taskDone, 10, 5)
      .filter((task) => (!crop || task.cropName === crop.name || task.cropName === crop.hi) && (!wantKind || task.kind === wantKind));
    if (candidates.length) return runAction({ type: "mark_done", taskId: candidates[0].id }, ctx);
    if (wantKind || crop) return { text: hi ? "इस हफ्ते ऐसा कोई काम बाकी नहीं मिला। कैलेंडर में देख लें।" : "I didn't find a matching task due this week. Check the calendar.", done: [] };
  }

  // 3. Add a crop: "3 bigha gehu 5 november ko boya", "I sowed 2 acres of onion yesterday"
  if (crop && area && has(text, /(boya|boyi|boye|bowai|buwai|बोया|बोई|बोए|बुवाई|lagaya|lagayi|लगाया|लगाई|sowed|sown|planted|ugaya|उगाया)/)) {
    const sowing = findDate(text, true) ?? new Date();
    return runAction({ type: "add_crop", crop: crop.name, acres: area.acres, sowing: isoDate(sowing) }, ctx);
  }

  // 4. Price alert: "jab gehu ka bhav 2600 ho jaye to batana"
  const price = /(?:₹|rs\.?|rupaye|रुपये|रुपए)?\s*(\d{3,6})\s*(?:₹|rs|rupaye|रुपये|रुपए|\/q|quintal|क्विंटल)?/.exec(text);
  if (crop && price && has(text, /(bhav|भाव|price|rate|daam|दाम)/) && has(text, /(jab|जब|alert|batana|बताना|bata\s*dena|बता\s*देना|notify|tell me)/)) {
    return runAction({ type: "price_alert", crop: crop.name, target: Number(price[1]) }, ctx);
  }

  // 5. Fertiliser need: "3 bigha gehu me kitna urea lagega", "how much DAP for 2 acres wheat"
  if (has(text, /(khaad|khad|खाद|urea|यूरिया|dap|डीएपी|potash|पोटाश|mop|fertili|npk)/) && (crop || farmCrop)) {
    const target = crop ?? cropByName(ctx.profile.crops[0].name);
    const acres = area?.acres ?? farmCrop?.acres ?? 1;
    const label = areaLabelFor(acres, area, ctx.lang);
    const prefix = !area && !farmCrop ? (hi ? "(1 एकड़ मानकर) " : "(Assuming 1 acre) ") : "";
    let text2 = prefix + fertiliserAnswer(target, acres, label, ctx);
    if (farmCrop) {
      const due = upcomingTasks(ctx.profile, ctx.lang, ctx.taskDone, 10, 30).find((task) => task.cropId === farmCrop.id && task.kind === "fertiliser");
      if (due) text2 += hi ? ` आपके खेत में अगली किस्त ${shortDate(parseIsoDate(due.date))} को: ${due.detail}।` : ` On your farm, the next dose is due ${shortDate(parseIsoDate(due.date))}: ${due.detail}.`;
    }
    return { text: text2, done: [] };
  }

  // 6. Insurance claim: "40% nuksan hua to bima me kitna milega"
  if (has(text, /(bima|बीमा|insurance|claim|क्लेम|muavza|मुआवज़ा|मुआवजा)/)) {
    const lossMatch = /(\d{1,3})\s*(%|percent|pratishat|प्रतिशत|टका)/.exec(text);
    const target = farmCrop ?? (crop ? { id: "x", name: crop.name, acres: area?.acres ?? 1, sowing: isoDate(new Date()) } : ctx.profile.crops[0]);
    if (target) {
      const policy = policyFor(target.name, area?.acres ?? target.acres, target.sowing);
      const loss = lossMatch ? Math.min(100, Number(lossMatch[1])) : null;
      const name = hi ? policy.crop.hi : policy.crop.name;
      const base = hi
        ? `${name} (${formatArea(policy.acres)} एकड़) का बीमा: आपका प्रीमियम ${rupees(policy.farmerPremium)}, कुल बीमा लगभग ${rupees(policy.sumInsured)}।`
        : `${name} (${formatArea(policy.acres)} acres): your premium is ${rupees(policy.farmerPremium)} for about ${rupees(policy.sumInsured)} of cover.`;
      const claim = loss != null
        ? (hi ? ` ${loss}% नुकसान पर लगभग ${rupees(claimFor(policy, loss))} मिलेंगे। नुकसान के 72 घंटे में 14447 पर सूचना दें।` : ` A ${loss}% yield loss would pay about ${rupees(claimFor(policy, loss))}. Report damage within 72 hours on 14447.`)
        : (hi ? " नुकसान का प्रतिशत बताएं तो क्लेम भी बता दूंगा।" : " Tell me the loss percentage and I'll work out the claim.");
      ctx.navigate("insurance");
      return { text: base + claim, done: [] };
    }
  }

  // 7. Land conversion: "5 bigha kitne acre", "2 hectare in guntha"
  if (area && !crop) {
    const want = UNIT_WORDS.map(([pattern, unit]) => ({ unit, index: text.search(pattern) })).filter((item) => item.index >= 0 && item.unit !== area.unit).sort((a, b) => a.index - b.index)[0]?.unit;
    const targets: LandUnit[] = want ? [want] : [...new Set<LandUnit>(["acre", "hectare", localUnit(ctx.profile.stateCode)])].filter((unit) => unit !== area.unit);
    const parts = targets.map((unit) => `${formatArea(fromAcres(area.acres, unit, ctx.profile.stateCode))} ${unitName(unit, ctx.lang)}`);
    return { text: hi ? `${formatArea(area.value)} ${unitName(area.unit, "hi")} = ${parts.join(" = ")}।` : `${formatArea(area.value)} ${unitName(area.unit, "en")} = ${parts.join(" = ")}.`, done: [] };
  }

  // 8. What to do today/this week
  if (has(text, /(aaj kya|आज क्या|kya karna|क्या करना|kaam|काम|what should i do|to ?do|tasks?)/)) {
    const tasks = upcomingTasks(ctx.profile, ctx.lang, ctx.taskDone, 3, 7).slice(0, 3);
    if (!tasks.length) return { text: hi ? "इस हफ्ते खेत में कोई तय काम नहीं है।" : "No field tasks are due this week.", done: [] };
    const list = tasks.map((task) => `${task.cropName}: ${task.title} (${shortDate(parseIsoDate(task.date))})`).join(hi ? "; " : "; ");
    return { text: hi ? `इस हफ्ते के काम — ${list}।` : `This week — ${list}.`, done: [] };
  }
  return null;
}

/** Pulls AI-requested actions ([[do:{...}]] lines) out of a reply and validates them. */
export function extractActions(reply: string, ctx: AgentContext): { text: string; actions: AgentAction[] } {
  const actions: AgentAction[] = [];
  const text = reply.replace(/\[\[do:(\{[\s\S]*?\})\]\]/g, (_match, json: string) => {
    try {
      const raw = JSON.parse(json) as Record<string, unknown>;
      const crop = typeof raw.crop === "string" ? findCrop(normalise(raw.crop)) : null;
      const date = typeof raw.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(raw.date) ? raw.date : null;
      if (raw.type === "add_reminder" && typeof raw.title === "string" && date) {
        actions.push({ type: "add_reminder", title: raw.title.slice(0, 120), date, time: typeof raw.time === "string" && /^\d{2}:\d{2}$/.test(raw.time) ? raw.time : "07:00" });
      } else if (raw.type === "add_crop" && crop && Number(raw.area) > 0) {
        const unit = LAND_UNITS.some((item) => item.unit === raw.unit) ? (raw.unit as LandUnit) : "acre";
        actions.push({ type: "add_crop", crop: crop.name, acres: toAcres(Number(raw.area), unit, ctx.profile.stateCode), sowing: date ?? isoDate(new Date()) });
      } else if (raw.type === "price_alert" && crop && Number(raw.target) > 0) {
        actions.push({ type: "price_alert", crop: crop.name, target: Number(raw.target) });
      }
    } catch {
      // Ignore malformed action lines.
    }
    return "";
  });
  return { text: text.trim(), actions };
}
