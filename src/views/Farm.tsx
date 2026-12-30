import { Cpu, Crosshair, Download, FileText, MapPin, Plus, RotateCcw, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { AreaInput, LandConverterButton, useAreaText } from "../components/land";
import { useGpsLocator } from "../components/location";
import { Badge, Field, IconTile, Modal, PageHeader, Segmented, Spinner } from "../components/ui";
import { aiLabel, aiStatus } from "../lib/api";
import { CROP_NAMES, SOILS } from "../lib/crops";
import { isoDate } from "../lib/format";
import { districtsOf, STATES } from "../lib/geo";
import { UI_LANGUAGES, VOICE_LANGUAGES, type UiLang, type VoiceCode } from "../lib/i18n";
import { printFarmReport } from "../lib/report";
import { saveTextFile } from "../lib/save-file";
import { useFarm } from "../lib/store";
import type { IrrigationMethod } from "../lib/yield";

export function Farm() {
  const { profile, updateProfile, settings, updateSettings, user, ai, totalAcres, scans, clearScans, isPro, navigate, tx } = useFarm();
  const areaText = useAreaText();
  const gps = useGpsLocator();
  const [newCrop, setNewCrop] = useState({ name: CROP_NAMES[0], acres: 1, sowing: isoDate(new Date()) });
  const [formKey, setFormKey] = useState(0);
  const [confirmReset, setConfirmReset] = useState(false);
  const [checking, setChecking] = useState(false);
  const [aiNote, setAiNote] = useState("");

  function addCrop(event: FormEvent) {
    event.preventDefault();
    const acres = Math.round(newCrop.acres * 1000) / 1000;
    if (!(acres > 0)) return;
    updateProfile((current) => ({ ...current, crops: [...current.crops, { id: `${newCrop.name}-${Date.now()}`, name: newCrop.name, acres, sowing: newCrop.sowing }] }));
    setNewCrop({ ...newCrop, acres: 1 });
    setFormKey((key) => key + 1);
  }

  function exportData() {
    const json = JSON.stringify({ exportedAt: new Date().toISOString(), profile, settings, scans: scans.map(({ thumb: _thumb, ...scan }) => scan) }, null, 2);
    void saveTextFile("kisaansathi-farm.json", json, "application/json");
  }

  async function recheckAi() {
    setChecking(true);
    const status = await aiStatus(true);
    setChecking(false);
    setAiNote(status.available ? `${aiLabel(status)} is connected. Reload the page to use it everywhere.` : "No AI model is available on the server.");
  }

  return (
    <>
      <PageHeader route="farm" subtitle={tx(`Signed in as ${user.guest ? `${user.name} (guest — saved on this device)` : user.email}. Everything here personalises forecasts, irrigation, prices and schemes.`, `${user.guest ? `${user.name} (मेहमान — इसी फ़ोन में सहेजा)` : user.email} के रूप में। यहां की जानकारी से पूर्वानुमान, सिंचाई, भाव और योजनाएं आपके हिसाब से बनती हैं।`)} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-2">
        <section className="card card-pad space-y-4">
          <p className="kicker">{tx("Farmer & location", "किसान और स्थान")}</p>
          <Field label={tx("Your name", "आपका नाम")}><input className="input" value={profile.name} onChange={(event) => updateProfile({ name: event.target.value })} /></Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx("State / UT", "राज्य")}><select className="input" value={profile.stateCode} onChange={(event) => updateProfile({ stateCode: event.target.value, district: districtsOf(event.target.value)[0] ?? "", gps: null })}>{STATES.map((state) => <option key={state.code} value={state.code}>{state.name}</option>)}</select></Field>
            <Field label={tx("District", "ज़िला")}><select className="input" value={profile.district} onChange={(event) => updateProfile({ district: event.target.value, gps: null })}>{districtsOf(profile.stateCode).map((district) => <option key={district}>{district}</option>)}</select></Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button className="btn-ghost" onClick={gps.locate} disabled={gps.busy}>{gps.busy ? <Spinner /> : <Crosshair size={15} />} Use GPS for exact field</button>
            {profile.gps && <><Badge tone="leaf"><MapPin size={11} /> {profile.gps.lat.toFixed(3)}, {profile.gps.lon.toFixed(3)}</Badge><button className="text-xs text-muted underline" onClick={() => updateProfile({ gps: null })}>Clear GPS</button></>}
          </div>
          {gps.message && <p className="text-xs text-muted" role="status">{gps.message}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={tx("Soil type", "मिट्टी का प्रकार")}><select className="input" value={profile.soil} onChange={(event) => updateProfile({ soil: event.target.value })}>{SOILS.map((soil) => <option key={soil}>{soil}</option>)}</select></Field>
            <Field label={tx("Pump flow (L/min)", "पंप बहाव (ली/मिनट)")}><input className="input" type="number" min="20" value={profile.pumpLpm} onChange={(event) => updateProfile({ pumpLpm: Math.max(20, Number(event.target.value) || 20) })} /></Field>
          </div>
          <Field group label={tx("Irrigation method", "सिंचाई का तरीका")}><Segmented size="sm" label="Irrigation method" value={profile.method} onChange={(method: IrrigationMethod) => updateProfile({ method })} options={[{ value: "drip", label: "Drip" }, { value: "sprinkler", label: "Sprinkler" }, { value: "flood", label: "Flood" }, { value: "rainfed", label: "Rainfed" }]} /></Field>
        </section>

        <section className="card card-pad">
          <div className="flex items-center justify-between"><p className="kicker">{tx("Crops on the farm", "खेत की फसलें")}</p><span className="chip">{areaText(totalAcres)}</span></div>
          <ul className="mt-4 space-y-2">
            {profile.crops.map((crop) => (
              <li key={crop.id} className="flex flex-wrap items-center gap-2 rounded-2xl bg-surface-2 p-2 pl-4">
                <span className="min-w-0 flex-1 basis-full font-semibold sm:basis-auto">{crop.name}</span>
                <AreaInput className="w-44" acres={crop.acres} label={`${crop.name} area`} onChange={(acres) => updateProfile((current) => ({ ...current, crops: current.crops.map((entry) => entry.id === crop.id ? { ...entry, acres: Math.round(acres * 1000) / 1000 } : entry) }))} />
                <input className="input w-auto min-w-0 flex-1 py-1.5 sm:w-36 sm:flex-none" type="date" value={crop.sowing} aria-label={`${crop.name} sowing date`} onChange={(event) => event.target.value && updateProfile((current) => ({ ...current, crops: current.crops.map((entry) => entry.id === crop.id ? { ...entry, sowing: event.target.value } : entry) }))} />
                <button className="icon-btn h-9 w-9 hover:text-danger" onClick={() => updateProfile((current) => ({ ...current, crops: current.crops.filter((entry) => entry.id !== crop.id) }))} aria-label={`Remove ${crop.name}`}><Trash2 size={14} /></button>
              </li>
            ))}
            {!profile.crops.length && <li className="text-sm text-muted">{tx("No crops yet. Add your first crop below.", "अभी कोई फसल नहीं। नीचे पहली फसल जोड़ें।")}</li>}
          </ul>
          <form className="mt-4 grid grid-cols-2 gap-2 border-t border-line pt-4 sm:grid-cols-[1fr_170px_140px_auto]" onSubmit={addCrop}>
            <select className="input" value={newCrop.name} onChange={(event) => setNewCrop({ ...newCrop, name: event.target.value })} aria-label="New crop">{CROP_NAMES.map((name) => <option key={name}>{name}</option>)}</select>
            <AreaInput key={formKey} acres={newCrop.acres} onChange={(acres) => setNewCrop({ ...newCrop, acres })} label="New crop area" />
            <input className="input" type="date" value={newCrop.sowing} onChange={(event) => setNewCrop({ ...newCrop, sowing: event.target.value })} aria-label="New crop sowing date" required />
            <button className="btn-primary"><Plus size={15} /> Add crop</button>
          </form>
        </section>

        <section className="card card-pad space-y-4">
          <p className="kicker">{tx("Language & display", "भाषा और दिखावट")}</p>
          <Field label="App language"><select className="input" aria-label="App language" value={settings.ui} onChange={(event) => updateSettings({ ui: event.target.value as UiLang })}>{UI_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.native}</option>)}</select></Field>
          <div className="flex flex-wrap items-end gap-2">
            <LandConverterButton />
          </div>
          <Field label={tx("Voice & bot language", "आवाज़ और बॉट की भाषा")}><select className="input" value={settings.voice} onChange={(event) => updateSettings({ voice: event.target.value as VoiceCode })}>{VOICE_LANGUAGES.map((language) => <option key={language.code} value={language.code}>{language.native} · {language.name}</option>)}</select></Field>
          <Field group label={tx("Theme", "थीम")}><Segmented size="sm" label="Theme" value={settings.theme} onChange={(theme) => updateSettings({ theme })} options={[{ value: "dark", label: tx("Dark field", "गहरा") }, { value: "light", label: tx("Daylight", "उजाला") }]} /></Field>
          <label className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2.5 text-sm">{tx("Read bot replies aloud", "बॉट के जवाब बोलकर सुनाएं")}<input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={settings.speakReplies} onChange={(event) => updateSettings({ speakReplies: event.target.checked })} /></label>
        </section>

        <section className="card card-pad space-y-4">
          <p className="kicker">{tx("AI engine & data", "AI इंजन और डेटा")}</p>
          <div className="flex items-start gap-3 rounded-2xl bg-surface-2 p-4">
            <IconTile tone={ai.available ? "leaf" : "amber"} size="sm"><Cpu size={16} /></IconTile>
            <div className="text-sm">
              <p className="font-semibold">{ai.available ? `${aiLabel(ai)} connected · ${ai.provider}` : "AI model not connected"}</p>
              <p className="mt-1 text-muted">{ai.available ? `Photo diagnosis, the bot and AI advice use ${aiLabel(ai)} through the Kisaan Sathi server${ai.fallbacks?.length ? `, with ${ai.fallbacks.join(" and ")} as backup` : ""}.` : "Every feature is running on built-in models and free open data. Start OmniRoute (KISAANSATHI_OMNIROUTE=on) or set ANTHROPIC_API_KEY in .env.local, then restart."}</p>
              <button className="mt-2 text-xs font-semibold text-accent" onClick={recheckAi} disabled={checking}>{checking ? "Checking…" : "Re-check connection"}</button>
              {aiNote && <p className="mt-1 text-xs text-muted" role="status">{aiNote}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn-ghost" onClick={() => (isPro ? printFarmReport({ profile, settings, scans }) : navigate("plans"))}><FileText size={15} /> {tx("Farm report for bank / KCC", "बैंक / KCC के लिए खेत रिपोर्ट")}{!isPro && " · Pro"}</button>
            <button className="btn-ghost" onClick={exportData}><Download size={15} /> Export my data</button>
            <button className="btn-ghost text-danger" onClick={() => setConfirmReset(true)}><RotateCcw size={15} /> Reset farm data</button>
          </div>
        </section>
      </div>

      <Modal open={confirmReset} onClose={() => setConfirmReset(false)} title="Reset farm data?">
        <p className="text-sm text-muted">This removes all crops, your GPS point and the scan history saved on this device. It cannot be undone.</p>
        <div className="mt-5 flex justify-end gap-2">
          <button className="btn-ghost" onClick={() => setConfirmReset(false)}>Cancel</button>
          <button className="btn-primary" onClick={() => { updateProfile({ crops: [], gps: null }); clearScans(); setConfirmReset(false); }}>Reset</button>
        </div>
      </Modal>
    </>
  );
}
