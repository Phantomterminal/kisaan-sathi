import { Ear, Languages, Navigation, Sparkles } from "lucide-react";
import { ChatPanel } from "../components/bot";
import { CallButton } from "../components/call";
import { IconTile, PageHeader } from "../components/ui";
import { VOICE_LANGUAGES } from "../lib/i18n";
import { aiLabel } from "../lib/api";
import { useFarm } from "../lib/store";
import { speechInputSupported } from "../lib/voice";

const commands = [
  ["“Open mandi”", "“मंडी भाव दिखाओ”", "Jump to market prices"],
  ["“Irrigation”", "“सिंचाई खोलो”", "Open the water planner"],
  ["“Scan my crop”", "“फसल स्कैन खोलो”", "Start a disease check"],
  ["“Show schemes”", "“योजना दिखाओ”", "Find government grants"],
];

export function Assistant() {
  const { ai, tx } = useFarm();
  return (
    <>
      <PageHeader route="assistant" subtitle={tx("A conversational assistant that removes the literacy barrier: speak in your own language, hear the answer read aloud, and get farm work done by voice.", "बातचीत वाला सहायक जो पढ़ने-लिखने की बाधा हटाता है: अपनी भाषा में बोलें, जवाब सुनें, और आवाज़ से खेत के काम करवाएं।")} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1fr_340px]">
        <section className="card card-pad">
          <ChatPanel />
        </section>
        <aside className="space-y-5">
          <div className="card card-pad border-accent">
            <p className="font-semibold">{tx("Sathi Call — talk, and it gets done", "साथी कॉल — बोलिए, काम हो जाएगा")}</p>
            <p className="mt-2 text-sm text-muted">{tx("Set reminders, record sowing in bigha or acres, ask how much urea you need, work out an insurance claim, set a mandi price alert — hands-free.", "रिमाइंडर लगाएं, बीघा या एकड़ में बुवाई दर्ज करें, यूरिया कितना लगेगा पूछें, बीमा क्लेम निकालें, मंडी भाव अलर्ट लगाएं — बिना हाथ लगाए।")}</p>
            <CallButton className="mt-3 w-full" />
          </div>
          <div className="card card-pad">
            <div className="flex items-center gap-3"><IconTile tone="accent" size="sm"><Ear size={16} /></IconTile><p className="font-semibold">{tx("Zero typing", "बिना टाइप किए")}</p></div>
            <p className="mt-2 text-sm text-muted">{tx("Turn on Zero typing and keep talking — Kisaan Sathi listens, answers aloud, then listens again.", "'बिना टाइप किए' चालू करें और बोलते रहें — किसान साथी सुनता है, बोलकर जवाब देता है, फिर सुनता है।")}</p>
            {!speechInputSupported && <p className="mt-2 rounded-xl bg-amber-soft px-3 py-2 text-xs text-amber">{tx("This browser has no speech recognition. Use Chrome or Edge for voice input.", "इस ब्राउज़र में आवाज़ पहचान नहीं है। Chrome या Edge इस्तेमाल करें।")}</p>}
          </div>
          <div className="card card-pad">
            <div className="flex items-center gap-3"><IconTile tone="sky" size="sm"><Navigation size={16} /></IconTile><p className="font-semibold">{tx("Voice commands", "आवाज़ से आदेश")}</p></div>
            <ul className="mt-3 space-y-2 text-sm">
              {commands.map(([english, hindi, effect]) => <li key={english} className="rounded-xl bg-surface-2 px-3 py-2"><b>{english}</b> / {hindi}<span className="block text-xs text-muted">{effect}</span></li>)}
            </ul>
          </div>
          <div className="card card-pad">
            <div className="flex items-center gap-3"><IconTile tone="leaf" size="sm"><Languages size={16} /></IconTile><p className="font-semibold">{tx("Regional languages", "क्षेत्रीय भाषाएं")}</p></div>
            <div className="mt-3 flex flex-wrap gap-1.5">{VOICE_LANGUAGES.map((language) => <span key={language.code} className="chip">{language.native}</span>)}</div>
          </div>
          <div className="card card-pad">
            <div className="flex items-center gap-3"><IconTile tone="amber" size="sm"><Sparkles size={16} /></IconTile><p className="font-semibold">{ai.available ? tx(`${aiLabel(ai)} connected`, `${aiLabel(ai)} जुड़ा है`) : tx("Offline mode", "ऑफ़लाइन मोड")}</p></div>
            <p className="mt-2 text-sm text-muted">{ai.available ? tx(`Answers come from ${aiLabel(ai)} with your farm's live context.`, `जवाब ${aiLabel(ai)} से आते हैं, आपके खेत की ताज़ा जानकारी के साथ।`) : tx("Answers come from your farm data, the weather and price models, Wikipedia and free translation. Farm commands work fully offline.", "जवाब आपके खेत के डेटा, मौसम और भाव मॉडल, विकिपीडिया और मुफ़्त अनुवाद से आते हैं। खेत के आदेश पूरी तरह ऑफ़लाइन चलते हैं।")}</p>
          </div>
        </aside>
      </div>
    </>
  );
}
