import { motion } from "framer-motion";
import { Activity, CloudRain, Droplets, Gauge, RefreshCw, Timer, Waves } from "lucide-react";
import { useState } from "react";
import { Bar, CartesianGrid, ComposedChart, Legend, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AiInsight, Badge, cx, EmptyState, Field, IconTile, PageHeader, Segmented, Spinner } from "../components/ui";
import { cropByName, growthStage, SOILS, soilWater } from "../lib/crops";
import { parseIsoDate, round, timeAgo, weekday } from "../lib/format";
import { planIrrigation, type MoistureSource } from "../lib/irrigation";
import { useFarm } from "../lib/store";
import type { IrrigationMethod } from "../lib/yield";

const formatMinutes = (minutes: number) => (minutes >= 60 ? `${Math.floor(minutes / 60)} h ${Math.round(minutes % 60)} min` : `${Math.round(minutes)} min`);

function SensorGauge({ label, value, fc, wp }: { label: string; value: number | null; fc: number; wp: number }) {
  const pct = value == null ? null : Math.round(Math.min(100, Math.max(0, ((value - wp) / (fc - wp)) * 100)));
  const tone = pct == null ? "text-faint" : pct < 35 ? "text-danger" : pct < 60 ? "text-amber" : "text-leaf";
  return (
    <div className="rounded-2xl bg-surface-2 p-4">
      <p className="stat-label">{label}</p>
      <p className={cx("mt-2 text-2xl font-bold", tone)}>{value == null ? "—" : `${round(value * 100)}%`}</p>
      <p className="text-xs text-muted">{pct == null ? "no reading" : `${pct}% of available water`}</p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-3"><motion.div className={cx("h-full rounded-full", pct == null ? "" : pct < 35 ? "bg-danger" : pct < 60 ? "bg-amber" : "bg-leaf")} initial={{ width: 0 }} animate={{ width: `${pct ?? 0}%` }} /></div>
    </div>
  );
}

export function Irrigation() {
  const { profile, updateProfile, weather, weatherState, refreshWeather, tx } = useFarm();
  const [cropId, setCropId] = useState(profile.crops[0]?.id ?? "");
  const farmCrop = profile.crops.find((crop) => crop.id === cropId) ?? profile.crops[0];
  const modelAvailable = weather?.soil?.root != null;
  const [sourceKind, setSourceKind] = useState<MoistureSource["kind"]>(modelAvailable ? "model" : "feel");
  const [sensorPct, setSensorPct] = useState(28);
  const [feel, setFeel] = useState<"dry" | "moist" | "wet">("moist");
  const water = soilWater[profile.soil] ?? soilWater["Clay loam"];

  if (!farmCrop) {
    return (
      <>
        <PageHeader route="irrigation" />
        <EmptyState icon={<Droplets size={22} />} title={tx("Add a crop first", "पहले फसल जोड़ें")} detail={tx("The water planner needs a crop and its sowing date. Add one in My Farm.", "पानी की योजना के लिए फसल और बुवाई की तारीख चाहिए। 'मेरा खेत' में जोड़ें।")} />
      </>
    );
  }

  const crop = cropByName(farmCrop.name);
  const kind = sourceKind === "model" && !modelAvailable ? "feel" : sourceKind;
  const moisture: MoistureSource = kind === "model"
    ? { kind: "model", value: weather!.soil!.root!, label: "Open-Meteo soil model" }
    : kind === "sensor"
      ? { kind: "sensor", value: sensorPct / 100, label: "Your sensor" }
      : { kind: "feel", value: feel, label: "Hand-feel test" };
  const plan = planIrrigation({ crop, sowing: parseIsoDate(farmCrop.sowing), soil: profile.soil, method: profile.method, acres: farmCrop.acres, pumpLpm: profile.pumpLpm, moisture, weather });
  const stage = growthStage(crop, parseIsoDate(farmCrop.sowing));
  const today = plan.days[0];
  const next = plan.days.find((day) => day.irrigate);
  const chartData = plan.days.map((day) => ({ day: weekday(parseIsoDate(day.date)), use: round(day.etc), rain: round(day.effectiveRain), depletion: day.depletionPct, irrigation: round(day.grossMm) }));
  const rawPct = Math.round((plan.raw / plan.taw) * 100);

  return (
    <>
      <PageHeader
        route="irrigation"
        subtitle={tx("Crop water use (ET₀ × crop coefficient) is balanced against rain and the water held in your root zone. Irrigate only when the crop actually needs it.", "फसल की पानी की खपत को बारिश और जड़ों में रुकी नमी से मिलाया जाता है। सिंचाई तभी करें जब फसल को सच में ज़रूरत हो।")}
        actions={<button className="btn-ghost" onClick={refreshWeather} disabled={weatherState === "loading"}>{weatherState === "loading" ? <Spinner /> : <RefreshCw size={15} />} Refresh data</button>}
      />

      <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className={cx("card mb-5 flex flex-col gap-5 p-6 sm:flex-row sm:items-center sm:p-8", today.irrigate ? "border-sky/40" : "")}>
        <IconTile tone={today.irrigate ? "sky" : "leaf"} size="lg">{today.irrigate ? <Droplets size={26} /> : <CloudRain size={26} />}</IconTile>
        <div className="flex-1">
          <p className="kicker">{tx("Today's decision", "आज का फ़ैसला")} · {tx(crop.name, crop.hi)}</p>
          <h2 className="mt-1 text-3xl font-bold tracking-tight">
            {today.irrigate
              ? tx(`Irrigate ${round(today.grossMm, 0)} mm today`, `आज ${round(today.grossMm, 0)} मिमी सिंचाई करें`)
              : next ? tx(`Skip today — next on ${weekday(parseIsoDate(next.date))}`, `आज नहीं — अगली सिंचाई ${weekday(parseIsoDate(next.date))} को`) : tx("No irrigation needed this week", "इस हफ्ते सिंचाई की ज़रूरत नहीं")}
          </h2>
          <p className="mt-1 text-muted">
            {today.irrigate
              ? tx(`Run the pump for ${formatMinutes(today.pumpMinutes)} (${Math.round(today.litres).toLocaleString("en-IN")} L on ${farmCrop.acres} acres). Early morning is best.`, `पंप ${formatMinutes(today.pumpMinutes)} चलाएं (${farmCrop.acres} एकड़ पर ${Math.round(today.litres).toLocaleString("en-IN")} लीटर)। सुबह जल्दी सबसे अच्छा।`)
              : tx(`Root zone is ${today.depletionPct}% depleted; the crop starts to stress at ${rawPct}%. ${weather?.days.some((day) => day.rain >= 5) ? "Forecast rain will help." : ""}`, `जड़ों की नमी ${today.depletionPct}% घटी है; ${rawPct}% पर फसल पर दबाव शुरू होता है। ${weather?.days.some((day) => day.rain >= 5) ? "आने वाली बारिश मदद करेगी।" : ""}`)}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-center sm:w-64">
          <div className="rounded-2xl bg-surface-2 p-3"><p className="text-lg font-bold">{Math.round(plan.totalLitres / 1000).toLocaleString("en-IN")} kL</p><p className="text-[11px] text-muted">{tx("water this week", "इस हफ्ते पानी")}</p></div>
          <div className="rounded-2xl bg-surface-2 p-3"><p className="text-lg font-bold text-leaf">{Math.round(plan.savedVsFlood / 1000).toLocaleString("en-IN")} kL</p><p className="text-[11px] text-muted">{tx("saved vs flood", "नाली सिंचाई से बचत")}</p></div>
        </div>
      </motion.section>

      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[360px_1fr]">
        <section className="card card-pad space-y-4">
          <p className="kicker">{tx("Field setup", "खेत की जानकारी")}</p>
          <Field label="Crop"><select className="input" value={farmCrop.id} onChange={(event) => setCropId(event.target.value)}>{profile.crops.map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.acres} acres</option>)}</select></Field>
          <p className="-mt-2 text-xs text-muted">Stage: {stage.label} · Kc {round(stage.kc, 2)}</p>
          <Field label="Soil"><select className="input" value={profile.soil} onChange={(event) => updateProfile({ soil: event.target.value })}>{SOILS.map((soil) => <option key={soil}>{soil}</option>)}</select></Field>
          <Field group label="Method"><Segmented size="sm" label="Irrigation method" value={profile.method} onChange={(method: IrrigationMethod) => updateProfile({ method })} options={[{ value: "drip", label: tx("Drip", "ड्रिप") }, { value: "sprinkler", label: tx("Sprinkler", "स्प्रिंकलर") }, { value: "flood", label: tx("Flood", "नाली") }, { value: "rainfed", label: tx("Rainfed", "बारानी") }]} /></Field>
          <Field label={tx("Pump flow (litres / minute)", "पंप का बहाव (लीटर / मिनट)")} hint={tx("A 5 HP pump often gives 250–400 L/min. Time a bucket fill to measure yours.", "5 HP पंप आमतौर पर 250–400 लीटर/मिनट देता है। बाल्टी भरने का समय नापकर जांचें।")}><input className="input" type="number" min="20" step="10" value={profile.pumpLpm} onChange={(event) => updateProfile({ pumpLpm: Math.max(20, Number(event.target.value) || 20) })} /></Field>
        </section>

        <div className="space-y-5">
          <section className="card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <IconTile tone="sky" size="sm"><Activity size={16} /></IconTile>
                <div><p className="font-semibold">{tx("Soil moisture telemetry", "मिट्टी की नमी")}</p><p className="text-xs text-muted">{modelAvailable ? `Virtual sensors · Open-Meteo · ${timeAgo(weather!.soil!.time)}` : "No live soil feed from the current weather provider"}</p></div>
              </div>
              <Segmented size="sm" label="Moisture source" value={kind} onChange={setSourceKind} options={[...(modelAvailable ? [{ value: "model" as const, label: tx("Live model", "लाइव मॉडल") }] : []), { value: "sensor" as const, label: tx("My sensor", "मेरा सेंसर") }, { value: "feel" as const, label: tx("Hand feel", "हाथ से जांच") }]} />
            </div>
            {kind === "model" && (
              <div className="mt-4 grid grid-cols-3 gap-3">
                <SensorGauge label="0–1 cm" value={weather!.soil!.surface} fc={water.fc} wp={water.wp} />
                <SensorGauge label="3–9 cm" value={weather!.soil!.shallow} fc={water.fc} wp={water.wp} />
                <SensorGauge label="9–27 cm (roots)" value={weather!.soil!.root} fc={water.fc} wp={water.wp} />
              </div>
            )}
            {kind === "sensor" && (
              <div className="mt-4 grid items-end gap-3 sm:grid-cols-[1fr_auto]">
                <Field label="Volumetric water content from your IoT / handheld sensor (%)" hint={`${profile.soil}: field capacity ≈ ${Math.round(water.fc * 100)}%, wilting point ≈ ${Math.round(water.wp * 100)}%`}>
                  <input className="input" type="number" min="1" max="60" value={sensorPct} onChange={(event) => setSensorPct(Math.min(60, Math.max(1, Number(event.target.value) || 1)))} />
                </Field>
                <SensorGauge label="Your reading" value={sensorPct / 100} fc={water.fc} wp={water.wp} />
              </div>
            )}
            {kind === "feel" && (
              <div className="mt-4">
                <p className="text-sm text-muted">{tx("Squeeze a handful of soil from 15 cm deep:", "15 सेमी गहराई की मुट्ठी भर मिट्टी दबाकर देखें:")}</p>
                <div className="mt-3 grid gap-2 sm:grid-cols-3">
                  {([["dry", tx("Dry", "सूखी"), tx("Crumbles, won't hold shape", "भुरभुरी, गोला नहीं बनता")], ["moist", tx("Moist", "नम"), tx("Forms a ball, breaks easily", "गोला बनता है, आसानी से टूटता है")], ["wet", tx("Wet", "गीली"), tx("Sticky, water on the palm", "चिपचिपी, हथेली पर पानी")]] as const).map(([value, label, detail]) => (
                    <button key={value} onClick={() => setFeel(value)} aria-pressed={feel === value} className={cx("rounded-2xl border p-3 text-left", feel === value ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                      <p className="font-semibold">{label}</p><p className="text-xs text-muted">{detail}</p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          <section className="card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="kicker">{tx("7-day water balance", "7 दिन का पानी हिसाब")}</p><h2 className="mt-1 text-xl font-bold">{tx("Crop use, rain & root-zone depletion", "फसल की खपत, बारिश और जड़ों की नमी")}</h2></div>
              {plan.assumedWeather ? <Badge tone="amber">Forecast offline · assumed 5 mm/day</Badge> : <Badge tone="sky">{weather?.source} forecast</Badge>}
            </div>
            <div className="mt-4 h-64">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chartData} margin={{ top: 8, right: 4, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--line-strong)" />
                  <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 12 }} />
                  <YAxis yAxisId="mm" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(value: number) => `${value} mm`} width={64} />
                  <YAxis yAxisId="pct" orientation="right" domain={[0, 100]} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} unit="%" width={40} />
                  <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 14, color: "var(--ink)" }} cursor={{ fill: "var(--surface-2)" }} />
                  <Legend wrapperStyle={{ fontSize: 12, color: "var(--muted)" }} />
                  <Bar yAxisId="mm" dataKey="use" name="Crop water use" fill="var(--amber)" radius={[6, 6, 0, 0]} />
                  <Bar yAxisId="mm" dataKey="rain" name="Effective rain" fill="var(--sky)" radius={[6, 6, 0, 0]} />
                  <Bar yAxisId="mm" dataKey="irrigation" name="Irrigation" fill="var(--leaf)" radius={[6, 6, 0, 0]} />
                  <Line yAxisId="pct" dataKey="depletion" name="Depletion %" stroke="var(--accent)" strokeWidth={2.5} dot={{ r: 3 }} />
                  <ReferenceLine yAxisId="pct" y={rawPct} stroke="var(--danger)" strokeDasharray="5 5" label={{ value: "stress", fill: "var(--danger)", fontSize: 11, position: "insideTopRight" }} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-5 grid gap-2 sm:grid-cols-7">
              {plan.days.map((day) => (
                <div key={day.date} className={cx("rounded-2xl p-3 text-center", day.irrigate ? "bg-sky-soft" : "bg-surface-2")}>
                  <p className="text-xs font-semibold text-muted">{weekday(parseIsoDate(day.date))}</p>
                  {day.irrigate ? <><Droplets size={16} className="mx-auto mt-2 text-sky" /><p className="mt-1 text-sm font-bold">{Math.round(day.grossMm)} mm</p><p className="text-[11px] text-muted">{formatMinutes(day.pumpMinutes)}</p></> : <><Waves size={16} className="mx-auto mt-2 text-faint" /><p className="mt-1 text-sm font-semibold text-muted">{tx("Skip", "नहीं")}</p><p className="text-[11px] text-faint">{day.depletionPct}% {tx("dry", "सूखा")}</p></>}
                </div>
              ))}
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-xs">
              <span className="chip"><Gauge size={12} /> Root-zone water {Math.round(plan.taw)} mm</span>
              <span className="chip"><Timer size={12} /> Pump time this week {formatMinutes(plan.totalPumpMinutes)}</span>
              <span className="chip">Moisture: {moisture.label}</span>
            </div>
          </section>

          <AiInsight
            topic="irrigation"
            data={() => ({ crop: crop.name, stage: stage.label, soil: profile.soil, method: profile.method, acres: farmCrop.acres, days: plan.days.map((day) => ({ date: day.date, cropUseMm: round(day.etc), rainMm: round(day.rain), depletionPct: day.depletionPct, irrigateMm: round(day.grossMm), pumpMinutes: Math.round(day.pumpMinutes) })) })}
            fallback={() => [
              next ? tx(`Next irrigation: ${weekday(parseIsoDate(next.date))}, ${Math.round(next.grossMm)} mm (${formatMinutes(next.pumpMinutes)} of pumping).`, `अगली सिंचाई: ${weekday(parseIsoDate(next.date))}, ${Math.round(next.grossMm)} मिमी (${formatMinutes(next.pumpMinutes)} पंप)।`) : tx("No irrigation is needed in the next 7 days.", "अगले 7 दिन सिंचाई की ज़रूरत नहीं।"),
              tx(`${crop.name} is in the "${stage.label}" stage, using about ${round(today.etc)} mm of water a day.`, `${crop.hi} "${stage.label}" अवस्था में है और रोज़ लगभग ${round(today.etc)} मिमी पानी ले रही है।`),
              profile.method === "flood" ? tx("Switching to drip could save around 40% of this water — check the PMKSY subsidy in Schemes.", "ड्रिप अपनाने से लगभग 40% पानी बच सकता है — 'योजनाएं' में PMKSY सब्सिडी देखें।") : tx("Irrigate in the early morning to cut evaporation losses.", "भाप से नुकसान कम करने के लिए सुबह जल्दी सिंचाई करें।"),
              tx("Re-check soil moisture after any rain above 10 mm before running the pump.", "10 मिमी से ज़्यादा बारिश के बाद पंप चलाने से पहले नमी दोबारा जांचें।"),
            ]}
          />
        </div>
      </div>
    </>
  );
}
