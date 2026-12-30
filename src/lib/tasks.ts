// Dated field tasks for each crop on the farm: sowing, fertiliser splits,
// irrigation, scouting and harvest. The Planner calendar, the Today screen and
// reminders/notifications all read from here, so they never disagree.
import { careNotes, cropByName, type Crop } from "./crops";
import { describeDose, fertiliserSchedule } from "./fertilizer";
import { addDays, isoDate, parseIsoDate } from "./format";
import type { FarmCrop, FarmProfile } from "./store";

export type TaskKind = "sow" | "fertiliser" | "water" | "scout" | "flower" | "prep" | "harvest";
export type CropTask = { key: string; day: number; kind: TaskKind; title: string; detail: string };

const hiCare: Record<string, { seed: string; water: string; growth: string; harvest: string }> = {
  cereal: { seed: "प्रमाणित बीज लें; बुवाई से पहले ट्राइकोडर्मा (4 ग्राम/किग्रा) से उपचार करें।", water: "शीर्ष जड़, फूल और दाना भरने के समय सिंचाई न छोड़ें।", growth: "हर हफ्ते रतुआ, ब्लास्ट या तना छेदक की जांच करें।", harvest: "दाना सख्त होने पर कटाई करें; भंडारण से पहले 12–14% नमी तक सुखाएं।" },
  pulse: { seed: "बीज को राइज़ोबियम + PSB और ट्राइकोडर्मा से उपचारित करें; कतार में बोएं।", water: "शाखा और फली भरने पर हल्की सिंचाई; दलहन में पानी भराव न होने दें।", growth: "फूल से पहले फली छेदक के लिए 5 फेरोमोन ट्रैप/एकड़ और पक्षी ठिकाने लगाएं।", harvest: "ज़्यादातर फलियां भूरी होने पर कटाई करें; अच्छी तरह सुखाएं।" },
  oilseed: { seed: "प्रमाणित बीज सही मात्रा में; थायरम या ट्राइकोडर्मा से उपचार करें।", water: "फूल और फली भरने पर सिंचाई करें; बारिश के बाद पानी निकालें।", growth: "माहू, सफेद मक्खी और इल्लियों की जांच करें।", harvest: "70–80% फलियां पकने पर कटाई करें, ताकि दाने न झड़ें।" },
  vegetable: { seed: "स्वस्थ नर्सरी पौध लें; रोपाई से पहले जड़ों को ट्राइकोडर्मा में डुबोएं।", water: "नमी एक जैसी रखें, हो सके तो ड्रिप लगाएं; अनियमित पानी से फल फटते हैं।", growth: "पौधों को सहारा दें, मल्च करें, हफ्ते में दो बार छेदक, माइट और झुलसा देखें।", harvest: "सुबह ठंडे समय तुड़ाई करें; मंडी भेजने से पहले छंटाई करें।" },
  fibre: { seed: "स्वीकृत हाइब्रिड बीज और रिफ्यूज पंक्तियां लगाएं।", water: "कली, फूल और टिंडे बनते समय सिंचाई ज़रूरी है।", growth: "गुलाबी सुंडी के लिए फेरोमोन ट्रैप लगाएं; गुलाब जैसे फूल तोड़ दें।", harvest: "साफ, सूखी कपास चुनें; पत्तियों से बचाएं।" },
  cane: { seed: "10 महीने की स्वस्थ नर्सरी से 3 आंख वाले टुकड़े लें; फफूंदनाशी से उपचार करें।", water: "गर्मी में हर 7–10 दिन सिंचाई; ट्रेंच या ड्रिप से 30–40% पानी बचता है।", growth: "90–120 दिन पर मिट्टी चढ़ाएं और मानसून से पहले गन्ने बांधें।", harvest: "पूरी पकने पर कटाई करें और 24 घंटे में मिल भेजें।" },
  millet: { seed: "डाउनी मिल्ड्यू से बचाव के लिए बीज उपचार करें; उथली बुवाई करें।", water: "ज़्यादातर बारानी; सूखे में फूल पर एक सिंचाई उपज बढ़ाती है।", growth: "जल्दी छंटाई करें; देर से बोए खेत में तना मक्खी देखें।", harvest: "दाने सख्त होने पर बालियां काटें और साफ फर्श पर सुखाएं।" },
};

export function cropTasks(crop: Crop, acres: number, lang: string, soil?: FarmProfile["npk"]): CropTask[] {
  const en = lang === "en";
  const care = en ? careNotes(crop) : hiCare[crop.group];
  const fertiliser = fertiliserSchedule(crop, acres, soil).map((dose, index): CropTask => ({
    key: dose.key,
    day: dose.day,
    kind: "fertiliser",
    title: en ? `Fertiliser ${index === 0 && dose.day === 0 ? "at sowing" : `dose ${index + 1}`} · ${dose.stage}` : `खाद ${index === 0 && dose.day === 0 ? "बुवाई पर" : `किस्त ${index + 1}`} · ${dose.stageHi}`,
    detail: describeDose(dose, lang),
  }));
  const tasks: CropTask[] = [
    { key: "sow", day: 0, kind: "sow", title: en ? "Sowing & seed treatment" : "बुवाई और बीज उपचार", detail: care.seed },
    ...fertiliser,
    { key: "water1", day: Math.round(crop.duration * 0.18), kind: "water", title: en ? "First irrigation & weeding" : "पहली सिंचाई और निराई", detail: care.water },
    { key: "scout", day: Math.round(crop.duration * 0.3), kind: "scout", title: en ? "Pest & disease scouting" : "कीट और रोग की जांच", detail: care.growth },
    { key: "flower", day: Math.round(crop.duration * 0.55), kind: "flower", title: en ? "Flowering check" : "फूल अवस्था की जांच", detail: en ? "Critical stage: avoid water stress, check for pests and disease every 3–4 days." : "नाज़ुक अवस्था: पानी की कमी न होने दें, हर 3–4 दिन कीट-रोग देखें।" },
    { key: "prep", day: crop.duration - 10, kind: "prep", title: en ? "Harvest preparation" : "कटाई की तैयारी", detail: en ? "Stop irrigation as the crop matures, arrange labour/harvester, bags and dry storage. Check mandi prices." : "पकने पर सिंचाई बंद करें, मज़दूर/हार्वेस्टर, बोरी और सूखा भंडारण तैयार रखें। मंडी भाव देखें।" },
    { key: "harvest", day: crop.duration, kind: "harvest", title: en ? "Harvest" : "कटाई", detail: care.harvest },
  ];
  return tasks.sort((a, b) => a.day - b.day);
}

export type DatedTask = CropTask & { id: string; cropId: string; cropName: string; date: string };

/** Every crop task on the farm with its calendar date. */
export function farmTasks(profile: FarmProfile, lang: string): DatedTask[] {
  return profile.crops.flatMap((farmCrop: FarmCrop) => {
    const crop = cropByName(farmCrop.name);
    const sowing = parseIsoDate(farmCrop.sowing);
    return cropTasks(crop, farmCrop.acres, lang, profile.npk).map((task) => ({
      ...task,
      id: `${farmCrop.id}:${task.key}`,
      cropId: farmCrop.id,
      // Devanagari readers get the Hindi crop name (सोयाबीन, प्याज…).
      cropName: lang === "hi" || lang === "mr" ? crop.hi : farmCrop.name,
      date: isoDate(addDays(sowing, task.day)),
    }));
  }).sort((a, b) => a.date.localeCompare(b.date));
}

/** Tasks from `daysBack` ago to `daysAhead` from today that are not marked done. */
export function upcomingTasks(profile: FarmProfile, lang: string, done: Record<string, boolean>, daysBack = 3, daysAhead = 7) {
  const today = new Date();
  const from = isoDate(addDays(today, -daysBack));
  const to = isoDate(addDays(today, daysAhead));
  return farmTasks(profile, lang).filter((task) => !done[task.id] && task.date >= from && task.date <= to);
}
