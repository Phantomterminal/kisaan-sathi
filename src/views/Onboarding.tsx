import { ArrowLeft, ArrowRight, Crosshair, MapPin, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { AreaInput } from "../components/land";
import { useGpsLocator } from "../components/location";
import { cx, Field, Logo, Segmented, Spinner } from "../components/ui";
import { CROP_NAMES, cropByName, SOILS } from "../lib/crops";
import { isoDate } from "../lib/format";
import { districtsOf, STATES } from "../lib/geo";
import { UI_LANGUAGES, type VoiceCode } from "../lib/i18n";
import { useFarm, type FarmCrop } from "../lib/store";
import type { IrrigationMethod } from "../lib/yield";

/** First-run setup: language, location and crops, so every screen shows the farmer's own farm instead of a sample. */
export function Onboarding() {
  const { profile, updateProfile, settings, updateSettings, finishOnboarding, t, tx, user } = useFarm();
  const gps = useGpsLocator();
  const [step, setStep] = useState(0);
  const [draft, setDraft] = useState<{ name: string; acres: number; sowing: string }>({ name: "Wheat", acres: 1, sowing: isoDate(new Date()) });
  const steps = [tx("Language", "भाषा"), tx("Location", "स्थान"), tx("Crops", "फसलें")];

  function addCrop() {
    if (!(draft.acres > 0)) return;
    const crop: FarmCrop = { id: `${draft.name}-${Date.now()}`, name: draft.name, acres: Math.round(draft.acres * 1000) / 1000, sowing: draft.sowing };
    updateProfile((current) => ({ ...current, crops: [...current.crops, crop] }));
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col px-4 pb-10 pt-8">
      <div className="flex items-center gap-3">
        <Logo size={44} />
        <div>
          <p className="text-xl font-extrabold tracking-tight">Kisaan Sathi</p>
          <p className="text-xs text-muted">{tx("Your farm, in your language", "आपका खेत, आपकी भाषा में")}</p>
        </div>
      </div>

      <ol className="mt-8 flex gap-2" aria-label={tx("Setup steps", "सेटअप के चरण")}>
        {steps.map((label, index) => (
          <li key={label} className="flex-1">
            <span className={cx("block h-1.5 rounded-full", index <= step ? "bg-accent" : "bg-surface-3")} />
            <span className={cx("mt-1.5 block text-xs font-semibold", index === step ? "text-ink" : "text-faint")}>{label}</span>
          </li>
        ))}
      </ol>

      <section className="card card-pad mt-6">
        {step === 0 && (
          <div className="space-y-5">
            <h1 className="text-2xl font-bold">{tx(`Namaste, ${user.name}!`, `नमस्ते, ${user.name}!`)}</h1>
            <Field group label={t("common.language")}>
              <div className="grid grid-cols-3 gap-2">
                {UI_LANGUAGES.map((language) => (
                  <button
                    key={language.code}
                    type="button"
                    aria-pressed={settings.ui === language.code}
                    onClick={() => updateSettings({ ui: language.code, voice: language.voice as VoiceCode })}
                    className={cx("rounded-2xl border px-2 py-3 text-sm font-semibold", settings.ui === language.code ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface-2 text-muted")}
                  >
                    {language.native}
                  </button>
                ))}
              </div>
            </Field>
            <Field label={tx("Your name", "आपका नाम")}><input className="input" value={profile.name} onChange={(event) => updateProfile({ name: event.target.value })} /></Field>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">{tx("Where is your farm?", "आपका खेत कहां है?")}</h1>
            <p className="text-sm text-muted">{tx("Weather, mandi prices, schemes and land units all depend on this.", "मौसम, मंडी भाव, योजनाएं और ज़मीन की इकाई इसी पर निर्भर हैं।")}</p>
            <button className="btn-primary w-full" onClick={gps.locate} disabled={gps.busy}>{gps.busy ? <Spinner /> : <Crosshair size={16} />} {t("common.useGps")}</button>
            {gps.message && <p className="rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted" role="status">{gps.message}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tx("State / UT", "राज्य")}>
                <select className="input" value={profile.stateCode} onChange={(event) => updateProfile({ stateCode: event.target.value, district: districtsOf(event.target.value)[0] ?? "", gps: null })}>
                  {STATES.map((state) => <option key={state.code} value={state.code}>{state.name}</option>)}
                </select>
              </Field>
              <Field label={tx("District", "ज़िला")}>
                <select className="input" value={profile.district} onChange={(event) => updateProfile({ district: event.target.value, gps: null })}>
                  {districtsOf(profile.stateCode).map((district) => <option key={district}>{district}</option>)}
                </select>
              </Field>
            </div>
            {profile.gps && <p className="flex items-center gap-2 text-xs text-leaf"><MapPin size={13} /> {profile.gps.label}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={tx("Soil type", "मिट्टी का प्रकार")}><select className="input" value={profile.soil} onChange={(event) => updateProfile({ soil: event.target.value })}>{SOILS.map((soil) => <option key={soil}>{soil}</option>)}</select></Field>
              <Field group label={tx("Irrigation", "सिंचाई")}>
                <Segmented size="sm" label={tx("Irrigation method", "सिंचाई का तरीका")} value={profile.method} onChange={(method: IrrigationMethod) => updateProfile({ method })} options={[{ value: "drip", label: tx("Drip", "ड्रिप") }, { value: "sprinkler", label: tx("Sprinkler", "स्प्रिंकलर") }, { value: "flood", label: tx("Flood", "नाली") }, { value: "rainfed", label: tx("Rainfed", "बारानी") }]} />
              </Field>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h1 className="text-2xl font-bold">{tx("What are you growing?", "आप क्या उगा रहे हैं?")}</h1>
            <p className="text-sm text-muted">{tx("Enter area in whatever unit your land papers use — bigha, guntha, kanal, acre…", "रकबा उसी इकाई में डालें जो आपके कागज़ों में है — बीघा, गुंठा, कनाल, एकड़…")}</p>
            <div className="grid gap-3 rounded-2xl bg-surface-2 p-3">
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label={tx("Crop", "फसल")}><select className="input py-2" aria-label="Crop" value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })}>{CROP_NAMES.map((name) => <option key={name} value={name}>{settings.ui === "en" ? name : `${cropByName(name).hi} · ${name}`}</option>)}</select></Field>
                <Field label={tx("Sowing date (or planned)", "बुवाई की तारीख (या योजना)")}><input className="input py-2" type="date" value={draft.sowing} onChange={(event) => event.target.value && setDraft({ ...draft, sowing: event.target.value })} /></Field>
              </div>
              <Field label={tx("Area", "रकबा")}><AreaInput acres={draft.acres} onChange={(acres) => setDraft({ ...draft, acres })} label={tx("Crop area", "फसल का रकबा")} /></Field>
              <button className="btn-soft" onClick={addCrop}><Plus size={15} /> {tx("Add this crop", "यह फसल जोड़ें")}</button>
            </div>
            <ul className="space-y-2">
              {profile.crops.map((crop) => (
                <li key={crop.id} className="flex items-center justify-between gap-2 rounded-2xl border border-line px-4 py-2.5 text-sm">
                  <span><b>{crop.name}</b> · {Math.round(crop.acres * 100) / 100} {tx("acres", "एकड़")} · {crop.sowing}</span>
                  <button className="icon-btn h-8 w-8" onClick={() => updateProfile((current) => ({ ...current, crops: current.crops.filter((entry) => entry.id !== crop.id) }))} aria-label={`${tx("Remove", "हटाएं")} ${crop.name}`}><Trash2 size={14} /></button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="mt-8 flex items-center justify-between gap-3">
          {step > 0 ? <button className="btn-ghost" onClick={() => setStep(step - 1)}><ArrowLeft size={15} /> {t("common.back")}</button> : <span />}
          {step < 2 ? (
            <button
              className="btn-primary"
              onClick={() => {
                setStep(step + 1);
              }}
            >
              {t("common.next")} <ArrowRight size={15} />
            </button>
          ) : (
            <button className="btn-primary" onClick={() => finishOnboarding("farm", profile)} disabled={!profile.crops.length}>{tx("Open my farm", "मेरा खेत खोलें")} <ArrowRight size={15} /></button>
          )}
        </div>
        {step === 2 && !profile.crops.length && <p className="mt-2 text-right text-xs text-faint">{tx("Add at least one crop to continue.", "आगे बढ़ने के लिए कम से कम एक फसल जोड़ें।")}</p>}
      </section>

      <button className="mx-auto mt-5 inline-flex items-center gap-2 text-sm font-semibold text-accent" onClick={() => finishOnboarding("demo")}>
        <Sparkles size={15} /> {tx("Just exploring? Open the demo farm", "बस देख रहे हैं? डेमो खेत खोलें")}
      </button>
    </div>
  );
}
