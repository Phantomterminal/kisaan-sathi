// Offline brain for Kisaan Sathi Bot: used when no AI model is configured or
// reachable. Answers come from the farm's own data plus open APIs (Wikipedia,
// MyMemory translation), so voice commands and common questions always work.
import { CROPS, cropByName, currentSeason, growthStage } from "./crops";
import { fetchJson, parseIsoDate, rupees } from "./format";
import { planIrrigation } from "./irrigation";
import { loadMarket } from "./market";
import { matchSchemes } from "./schemes";
import type { FarmProfile, Route } from "./store";
import { CONDITIONS, WEEDS } from "./treatments";
import { conditionLabel, sprayWindows, type Weather } from "./weather";

// Each page's words: English, romanised Hindi, Indian languages, and English said in Hindi mode
// (Chrome's hi-IN recogniser writes "market" as "मार्केट", "open" as "ओपन").
const routeWords: Record<Route, string[]> = {
  today: ["home", "today", "dashboard", "होम", "आज", "मुख्य", "मुख्यपृष्ठ", "टुडे", "डैशबोर्ड", "முகப்பு", "హోమ్", "হোম", "હોમ", "ಮುಖಪುಟ", "ഹോം", "ਹੋਮ"],
  scan: ["scan", "scanner", "crop scan", "camera", "disease", "photo", "leaf", "weed", "bimari", "rog", "स्कैन", "स्कैनर", "रोग", "बीमारी", "कैमरा", "फोटो", "फ़ोटो", "पत्ती", "खरपतवार", "लीफ", "वीड", "डिजीज", "तण", "நோய்", "வ்யாதி", "వ్యాధి", "রোগ", "રોગ", "ರೋಗ", "രോഗം", "ਬਿਮਾਰੀ"],
  yield: ["yield", "harvest", "production", "upaj", "paidavar", "उपज", "पैदावार", "उत्पादन", "उत्पन्न", "यील्ड", "हार्वेस्ट", "மகசூல்", "దిగుబడి", "ফলন", "ઉપજ", "ಇಳುವರಿ", "വിളവ്", "ਝਾੜ"],
  irrigation: ["irrigation", "irrigate", "water", "pump", "sinchai", "pani", "सिंचाई", "पानी", "पाणी", "सिंचन", "इरिगेशन", "वॉटर", "पंप", "நீர்ப்பாசனம்", "தண்ணீர்", "నీటిపారుదల", "నీరు", "সেচ", "সিঞ্চন", "સિંચાઈ", "ನೀರಾವರಿ", "ജലസേചനം", "ਸਿੰਚਾਈ", "ਪਾਣੀ"],
  climate: ["weather", "climate", "rain", "temperature", "spray window", "mausam", "barish", "baarish", "मौसम", "बारिश", "तापमान", "हवामान", "पाऊस", "वेदर", "क्लाइमेट", "टेम्परेचर", "வானிலை", "மழை", "వాతావరణం", "వర్షం", "আবহাওয়া", "বৃষ্টি", "હવામાન", "વરસાદ", "ಹವಾಮಾನ", "ಮಳೆ", "കാലാവസ്ഥ", "മഴ", "ਮੌਸਮ", "ਮੀਂਹ"],
  market: ["market", "mandi", "price", "rate", "sell", "bhav", "bhaav", "daam", "bazaar", "bazar", "मंडी", "भाव", "बाजार", "बाज़ार", "दाम", "बाजारभाव", "मार्केट", "मार्किट", "प्राइस", "रेट", "சந்தை", "விலை", "మార్కెట్", "ధర", "বাজার", "দাম", "બજાર", "ભાવ", "ಮಾರುಕಟ್ಟೆ", "ಬೆಲೆ", "വിപണി", "വില", "ਮੰਡੀ", "ਭਾਅ"],
  schemes: ["scheme", "subsidy", "yojana", "yojna", "government", "sarkari", "grant", "योजना", "योजनाएं", "सब्सिडी", "अनुदान", "सरकारी", "स्कीम", "திட்டம்", "மானியம்", "పథకం", "সরকারি", "প্রকল্প", "યોજના", "ಯೋಜನೆ", "പദ്ധതി", "ਯੋਜਨਾ"],
  planner: ["planner", "calendar", "which crop", "sowing", "plan", "buvai", "buwai", "कैलेंडर", "बुवाई", "कौन सी फसल", "पेरणी", "प्लानर", "प्लान", "விதைப்பு", "విత్తనం", "বপন", "વાવણી", "ಬಿತ್ತನೆ", "വിതയ്ക്കൽ", "ਬਿਜਾਈ"],
  assistant: ["assistant", "bot", "chat", "सहायक", "बॉट", "असिस्टेंट", "चैट"],
  farm: ["profile", "settings", "my farm", "प्रोफ़ाइल", "प्रोफाइल", "सेटिंग", "मेरा खेत", "माझे शेत", "फार्म"],
  insurance: ["insurance", "bima", "pmfby", "claim", "बीमा", "फसल बीमा", "विमा", "इंश्योरेंस", "इंशोरेंस", "इन्शुरन्स", "क्लेम", "காப்பீடு", "బీమా", "বিমা", "વીમો", "ವಿಮೆ", "ഇൻഷുറൻസ്", "ਬੀਮਾ"],
  plans: ["pro plan", "subscription", "upgrade", "premium", "प्रो प्लान", "सदस्यता", "सब्सक्रिप्शन", "अपग्रेड"],
  sell: ["sell my", "selling", "kisaan bazaar", "kisan bazaar", "bechna", "bechni", "becho", "बेचना", "बेचनी", "बेचें", "बेचो", "बिक्री", "सेल", "listing"],
};
const openVerbs = [
  "open", "go to", "go", "show", "see", "view", "check", "take me", "navigate", "want",
  // Not "बताओ" (tell me): "पानी कितना दें बताओ" is a question for the assistant, not a page change.
  "kholo", "dikhao", "chalo", "jao",
  "ओपन", "खोल", "दिखा", "चलो", "चलिए", "जाओ", "जाइए", "उघडा", "दाखवा",
  "திற", "காட்டு", "తెరువు", "చూపించు", "খোলো", "দেখাও", "ખોલો", "બતાવો", "ತೆರೆ", "ತೋರಿಸು", "തുറക്കുക", "കാണിക്കുക", "ਖੋਲ੍ਹੋ", "ਦਿਖਾਓ",
];

const normalise = (text: string) => text.toLowerCase().replace(/[.,!?।]/g, " ").replace(/\s+/g, " ").trim();
const includesAny = (text: string, words: string[]) => words.some((word) => text.includes(word));

const LATIN = /^[a-z0-9 ]+$/;
/**
 * Word-aware match. English words must be whole words (a plural "s" is fine), so "rain" doesn't
 * fire on "grain" or "plan" on "plant". Indian-language words only need to start a word, so
 * inflected forms ("मंडियों", "दिखाइए", "खोलिए") still count.
 */
function mentions(text: string, word: string) {
  const padded = ` ${text} `;
  if (LATIN.test(word)) return padded.includes(` ${word} `) || padded.includes(` ${word}s `);
  return padded.includes(` ${word}`);
}
const mentionsAny = (text: string, words: string[]) => words.some((word) => mentions(text, word));

/** Voice/typed navigation: "open mandi", "मंडी भाव दिखाओ", "मार्केट खोलो", or a one-to-three word command. */
export function detectRoute(input: string): Route | null {
  const text = normalise(input);
  const short = text.split(" ").length <= 3;
  if (!short && !mentionsAny(text, openVerbs)) return null;
  // Specific pages first; "plans" (Pro) before "planner" so "pro plan" doesn't open the calendar.
  const order: Route[] = ["sell", "insurance", "schemes", "market", "irrigation", "yield", "scan", "climate", "farm", "plans", "planner", "assistant", "today"];
  return order.find((route) => mentionsAny(text, routeWords[route])) ?? null;
}

export function mentionedCrop(input: string) {
  const text = normalise(input);
  return CROPS.find((crop) => text.includes(crop.name.toLowerCase()) || text.includes(crop.hi)) ?? null;
}

type BotContext = { profile: FarmProfile; weather: Weather | null; placeLabel: string };

async function compose(input: string, context: BotContext): Promise<string> {
  const text = normalise(input);
  const { profile, weather } = context;
  const crop = mentionedCrop(input) ?? cropByName(profile.crops[0]?.name ?? "Wheat");
  const farmCrop = profile.crops.find((entry) => entry.name === crop.name);

  if (includesAny(text, ["hello", "hi ", "namaste", "नमस्ते", "नमस्कार", "help", "मदद"]) || text === "hi") {
    return `Namaste ${profile.name}! I am Kisaan Sathi Bot. Ask me about weather, mandi prices, irrigation, crop diseases, yield, or government schemes. You can also say "open market" to move around the app by voice.`;
  }
  if (includesAny(text, routeWords.schemes)) {
    const matches = matchSchemes({ ...profile.scheme, stateCode: profile.stateCode, acres: profile.crops.reduce((sum, entry) => sum + entry.acres, 0), method: profile.method, growsHorticulture: profile.crops.some((entry) => cropByName(entry.name).group === "vegetable") })
      .filter((match) => match.verdict === "eligible")
      .slice(0, 3);
    if (!matches.length) return "I could not find a clear match. Open the Schemes section and fill in your details for a full check.";
    return `Top schemes for you: ${matches.map((match) => `${match.scheme.name} — ${match.scheme.benefit}`).join(" ")} Apply on the official portal or at a Common Service Centre.`;
  }
  if (includesAny(text, routeWords.market)) {
    const market = await loadMarket(profile.stateCode, profile.district, crop.name);
    const best = market.quotes[0];
    return `${crop.name} near ${profile.district}: about ${rupees(market.current)} per quintal (${market.source === "live" ? "live Agmarknet rate" : "estimate, not an official rate"}). Best market: ${best.market}. My advice: ${market.signal === "sell" ? "sell now" : "hold for now"} — ${market.reason}`;
  }
  if (includesAny(text, routeWords.irrigation)) {
    const plan = planIrrigation({ crop, sowing: parseIsoDate(farmCrop?.sowing ?? new Date().toISOString().slice(0, 10)), soil: profile.soil, method: profile.method, acres: farmCrop?.acres ?? 1, pumpLpm: profile.pumpLpm, moisture: weather?.soil?.root != null ? { kind: "model", value: weather.soil.root, label: "model" } : { kind: "feel", value: "moist", label: "assumed" }, weather });
    const next = plan.days.find((day) => day.irrigate);
    if (!next) return `${crop.name} does not need irrigation in the next 7 days. Soil water is enough${weather ? " with the forecast rain and heat" : ""}.`;
    const when = next === plan.days[0] ? "today" : `on ${new Date(`${next.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "long" })}`;
    return `Irrigate ${crop.name} ${when}: about ${Math.round(next.grossMm)} mm, which is ${Math.round(next.pumpMinutes)} minutes of pump time for ${farmCrop?.acres ?? 1} acre(s). Irrigate early morning to reduce loss.`;
  }
  if (includesAny(text, routeWords.climate) || includesAny(text, ["spray", "छिड़काव", "फवारणी"])) {
    if (!weather) return "Live weather is not available right now. Please check your internet connection.";
    const windows = sprayWindows(weather.hours);
    const days = weather.days.slice(0, 3).map((day) => `${new Date(`${day.date}T12:00:00`).toLocaleDateString("en-IN", { weekday: "short" })} ${Math.round(day.tMax)}°/${Math.round(day.tMin)}°${day.rain >= 1 ? `, ${Math.round(day.rain)} mm rain` : ""}`).join("; ");
    const spray = windows[0] ? ` Best spray window: ${new Date(windows[0].start).toLocaleString("en-IN", { weekday: "short", hour: "numeric" })} for ${windows[0].hours} hours.` : " No safe spray window in the next 2 days.";
    return `Now ${Math.round(weather.current.temp)}°C, ${conditionLabel[weather.current.condition].toLowerCase()}, humidity ${Math.round(weather.current.rh)}%. Next days: ${days}.${spray}`;
  }
  const condition = [...CONDITIONS, ...WEEDS].find((entry) => text.includes(entry.name.toLowerCase().split(" (")[0]) || text.includes(entry.hi));
  if (condition) {
    const chemical = condition.chemical[0];
    const organic = condition.organic[0];
    return `${condition.name}: ${condition.symptoms} Organic: ${organic ? `${organic.name}, ${organic.doseText}` : "field sanitation"}. Chemical: ${chemical ? `${chemical.name}, ${chemical.doseText}` : "not needed"}. Always follow the label and wear protection.`;
  }
  if (includesAny(text, routeWords.scan) || includesAny(text, ["pest", "insect", "कीट", "कीड़े", "spots", "धब्बे", "yellow", "पीला"])) {
    const common = CONDITIONS.filter((entry) => entry.crops.includes(crop.name)).slice(0, 3);
    return `For the best diagnosis, open Crop Scan and take a clear photo of one leaf. Common problems in ${crop.name}: ${common.length ? common.map((entry) => entry.name).join(", ") : "nutrient deficiency, leaf spots and sucking pests"}.`;
  }
  if (includesAny(text, routeWords.yield)) {
    if (!farmCrop) return `Add ${crop.name} to your farm in My Farm, then open Yield for a full forecast.`;
    const stage = growthStage(crop, parseIsoDate(farmCrop.sowing));
    return `${crop.name} is at "${stage.label}" (day ${Math.max(0, stage.dayOfSeason)} of about ${crop.duration}). A typical well-managed yield is ${crop.baseYield} quintal per acre. Open Yield to see your farm's forecast and what is pulling it down.`;
  }
  if (includesAny(text, routeWords.planner) || includesAny(text, ["grow", "उगा", "लगाऊं", "लगाएं"])) {
    const season = currentSeason();
    const options = CROPS.filter((entry) => entry.seasons.includes(season) && entry.soils.includes(profile.soil)).slice(0, 4);
    return `For ${season} season on ${profile.soil.toLowerCase()}, good options are ${options.map((entry) => entry.name).join(", ")}. Open the Planner to compare profit per acre.`;
  }
  return "";
}

const wikiLanguages = new Set(["hi", "mr", "bn", "te", "ta", "gu", "kn", "ml", "pa"]);

async function wikipedia(query: string, language: string) {
  const host = wikiLanguages.has(language) && /[^\u0000-\u007f]/.test(query) ? language : "en";
  const search = await fetchJson<{ query?: { search?: { title: string }[] } }>(
    `https://${host}.wikipedia.org/w/api.php?action=query&list=search&srlimit=1&format=json&origin=*&srsearch=${encodeURIComponent(query)}`,
    { timeoutMs: 7000 },
  );
  const title = search.query?.search?.[0]?.title;
  if (!title) return null;
  const summary = await fetchJson<{ extract?: string }>(`https://${host}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`, { timeoutMs: 7000 });
  return summary.extract ? { text: summary.extract.split(/(?<=[.।])\s/).slice(0, 3).join(" "), title, host } : null;
}

/** Free MyMemory translation, sentence-chunked to stay within its 500-character limit. */
export async function translate(text: string, target: string) {
  if (target === "en" || !text) return text;
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    if ((current + sentence).length > 450 && current) {
      chunks.push(current);
      current = "";
    }
    current += `${sentence} `;
  }
  if (current.trim()) chunks.push(current);
  try {
    const translated = await Promise.all(chunks.map(async (chunk) => {
      const data = await fetchJson<{ responseData?: { translatedText?: string }; responseStatus?: number }>(
        `https://api.mymemory.translated.net/get?langpair=en|${target}&q=${encodeURIComponent(chunk.trim())}`,
        { timeoutMs: 8000 },
      );
      if (data.responseStatus !== 200 || !data.responseData?.translatedText) throw new Error("translate");
      return data.responseData.translatedText;
    }));
    return translated.join(" ");
  } catch {
    return text;
  }
}

export async function offlineReply(input: string, context: BotContext, voiceCode: string) {
  const language = voiceCode.slice(0, 2);
  const answer = await compose(input, context);
  if (answer) return { text: await translate(answer, language), source: "Kisaan Sathi data" };
  try {
    const article = await wikipedia(input, language);
    if (article) {
      const text = article.host === language || language === "en" ? article.text : await translate(article.text, language);
      return { text: `${text}\n\n(Source: Wikipedia — ${article.title})`, source: "Wikipedia" };
    }
  } catch {
    // Fall through to the help text.
  }
  const help = "I can answer questions about your weather, mandi prices, irrigation, crop diseases, yield and government schemes. For open-ended questions, connect an AI model in the server settings.";
  return { text: await translate(help, language), source: "Kisaan Sathi data" };
}
