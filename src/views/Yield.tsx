import { motion } from "framer-motion";
import { CalendarCheck, Sprout, Target, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { AiInsight, Badge, cx, Field, IconTile, PageHeader, Segmented } from "../components/ui";
import { CROP_NAMES, cropByName, SOILS } from "../lib/crops";
import { compactRupees, isoDate, parseIsoDate, round, shortDate } from "../lib/format";
import { loadMarket } from "../lib/market";
import { useFarm } from "../lib/store";
import { forecastYield, type IrrigationMethod, type Severity } from "../lib/yield";

export function YieldView() {
  const { profile, updateProfile, weather, normals, scans, tx } = useFarm();
  const firstCrop = profile.crops[0];
  const [cropName, setCropName] = useState(firstCrop?.name ?? "Wheat");
  const farmCrop = profile.crops.find((crop) => crop.name === cropName);
  const [acres, setAcres] = useState(farmCrop?.acres ?? 1);
  const [sowing, setSowing] = useState(farmCrop?.sowing ?? isoDate(new Date()));
  const [method, setMethod] = useState<IrrigationMethod>(profile.method);
  const [seed, setSeed] = useState<"certified" | "saved">("certified");
  const latestScan = scans.find((scan) => scan.crop === cropName && scan.mode === "disease" && Date.now() - scan.time < 30 * 86400000);
  const [health, setHealth] = useState<Severity>(latestScan?.severity ?? "none");
  const [price, setPrice] = useState<{ value: number; live: boolean } | null>(null);
  const crop = cropByName(cropName);

  useEffect(() => {
    const match = profile.crops.find((entry) => entry.name === cropName);
    if (match) {
      setAcres(match.acres);
      setSowing(match.sowing);
    }
    const scan = scans.find((entry) => entry.crop === cropName && entry.mode === "disease" && Date.now() - entry.time < 30 * 86400000);
    setHealth(scan?.severity ?? "none");
    let cancelled = false;
    setPrice(null);
    loadMarket(profile.stateCode, profile.district, cropName).then((market) => !cancelled && setPrice({ value: market.current, live: market.source === "live" }));
    return () => {
      cancelled = true;
    };
  }, [cropName, profile.crops, profile.stateCode, profile.district, scans]);

  const inputs = { crop, acres, sowing: parseIsoDate(sowing), soil: profile.soil, method, npk: profile.npk, seed, cropHealth: health, price: price?.value ?? crop.price };
  const forecast = forecastYield(inputs, weather, normals);
  const potential = forecastYield({ ...inputs, method: "drip", seed: "certified", npk: crop.npk, cropHealth: "none", soil: crop.soils.includes(profile.soil) ? profile.soil : crop.soils[0] }, weather, normals);
  const maxEffect = Math.max(0.1, ...forecast.factors.map((factor) => Math.abs(factor.effect)));

  return (
    <>
      <PageHeader route="yield" subtitle={tx("An agronomic model combines your soil, nutrients, water, sowing date, seed, crop health and the live forecast plus 30-year climate normals for your exact location.", "कृषि मॉडल आपकी मिट्टी, पोषक तत्व, पानी, बुवाई की तारीख, बीज, फसल की सेहत, मौसम पूर्वानुमान और 30 साल के जलवायु औसत को जोड़कर उपज का अनुमान देता है।")} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[380px_1fr]">
        <section className="card card-pad space-y-4">
          <p className="kicker">{tx("Field inputs", "खेत की जानकारी")}</p>
          <Field label={tx("Crop", "फसल")}><select className="input" value={cropName} onChange={(event) => setCropName(event.target.value)}>{CROP_NAMES.map((name) => <option key={name} value={name}>{name}{profile.crops.some((entry) => entry.name === name) ? " (on farm)" : ""}</option>)}</select></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tx("Area (acres)", "रकबा (एकड़)")}><input className="input" type="number" min="0.1" step="0.1" value={acres} onChange={(event) => setAcres(Math.max(0.1, Number(event.target.value) || 0.1))} /></Field>
            <Field label={tx("Sowing date", "बुवाई की तारीख")}><input className="input" type="date" value={sowing} onChange={(event) => event.target.value && setSowing(event.target.value)} /></Field>
          </div>
          <Field label={tx("Soil type", "मिट्टी का प्रकार")}><select className="input" value={profile.soil} onChange={(event) => updateProfile({ soil: event.target.value })}>{SOILS.map((soil) => <option key={soil}>{soil}</option>)}</select></Field>
          <Field group label={tx("Irrigation", "सिंचाई")}>
            <Segmented size="sm" label="Irrigation method" value={method} onChange={setMethod} options={[{ value: "drip", label: tx("Drip", "ड्रिप") }, { value: "sprinkler", label: tx("Sprinkler", "स्प्रिंकलर") }, { value: "flood", label: tx("Flood", "नाली") }, { value: "rainfed", label: tx("Rainfed", "बारानी") }]} />
          </Field>
          <Field group label={tx("Seed", "बीज")}><Segmented size="sm" label="Seed quality" value={seed} onChange={setSeed} options={[{ value: "certified", label: tx("Certified / hybrid", "प्रमाणित / हाइब्रिड") }, { value: "saved", label: tx("Farm-saved", "घर का बीज") }]} /></Field>
          <Field group label={tx("Crop health", "फसल की सेहत")} hint={latestScan ? tx(`From your scan: ${latestScan.title}`, `आपके स्कैन से: ${latestScan.title}`) : tx("Scan your crop to fill this automatically", "अपने आप भरने के लिए फसल स्कैन करें")}>
            <Segmented size="sm" label="Crop health" value={health} onChange={setHealth} options={[{ value: "none", label: tx("Healthy", "स्वस्थ") }, { value: "low", label: tx("Mild", "हल्की") }, { value: "moderate", label: tx("Moderate", "मध्यम") }, { value: "high", label: tx("Severe", "गंभीर") }]} />
          </Field>
          <div>
            <p className="field">{tx("Soil N-P-K index", "मिट्टी का N-P-K सूचकांक")} <span className="font-normal text-faint">{tx("(from your Soil Health Card)", "(मृदा स्वास्थ्य कार्ड से)")}</span></p>
            {(["N", "P", "K"] as const).map((key) => (
              <label key={key} className="mt-2 flex items-center gap-3 text-sm">
                <span className="w-24 text-muted">{({ N: tx("Nitrogen", "नाइट्रोजन"), P: tx("Phosphorus", "फॉस्फोरस"), K: tx("Potassium", "पोटाश") })[key]}</span>
                <input type="range" min="0" max="100" className="flex-1" value={profile.npk[key]} onChange={(event) => updateProfile({ npk: { ...profile.npk, [key]: Number(event.target.value) } })} aria-label={`${key} index`} />
                <b className="w-8 text-right">{profile.npk[key]}</b>
              </label>
            ))}
            <p className="mt-1 text-[11px] text-faint">{tx(`${crop.name} prefers`, `${crop.hi} के लिए उचित`)} N {crop.npk.N} · P {crop.npk.P} · K {crop.npk.K}</p>
          </div>
        </section>

        <div className="space-y-5">
          <section className="card relative overflow-hidden p-6 sm:p-8">
            <div className="absolute -right-20 -top-20 h-64 w-64 rounded-full bg-leaf/10 blur-3xl" aria-hidden />
            <div className="flex flex-wrap items-start justify-between gap-3">
              <p className="kicker">{tx("Predicted yield", "अनुमानित उपज")} · {tx(crop.name, crop.hi)}</p>
              <Badge tone="sky">{forecast.confidence}% {tx("model confidence", "मॉडल भरोसा")}</Badge>
            </div>
            <motion.p key={round(forecast.perAcre)} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="mt-3 text-6xl font-bold tracking-tighter">
              {round(forecast.perAcre)}<span className="ml-2 text-xl font-medium tracking-normal text-muted">{tx("qtl / acre", "क्विं / एकड़")}</span>
            </motion.p>
            <p className="mt-1 text-sm text-muted">{tx(`Likely range ${round(forecast.low)}–${round(forecast.high)} qtl/acre · typical ${crop.baseYield}`, `संभावित ${round(forecast.low)}–${round(forecast.high)} क्विं/एकड़ · सामान्य ${crop.baseYield}`)}</p>
            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <div className="rounded-2xl bg-surface-2 p-4"><IconTile tone="leaf" size="sm"><Sprout size={15} /></IconTile><p className="mt-3 text-xl font-bold">{round(forecast.total)} qtl</p><p className="text-xs text-muted">{tx(`Total on ${acres} acres`, `${acres} एकड़ पर कुल`)}</p></div>
              <div className="rounded-2xl bg-surface-2 p-4"><IconTile tone="amber" size="sm"><TrendingUp size={15} /></IconTile><p className="mt-3 text-xl font-bold">{compactRupees(forecast.revenue)}</p><p className="text-xs text-muted">{tx("Gross at", "कुल आय")} {price ? `₹${price.value.toLocaleString("en-IN")}${price.live ? tx(" (live)", " (ताज़ा)") : tx(" (est.)", " (अनुमान)")}` : tx("reference price", "संदर्भ भाव")}</p></div>
              <div className="rounded-2xl bg-surface-2 p-4"><IconTile tone="sky" size="sm"><CalendarCheck size={15} /></IconTile><p className="mt-3 text-xl font-bold">{shortDate(forecast.harvestDate)}</p><p className="text-xs text-muted">{tx("Expected harvest", "संभावित कटाई")}</p></div>
            </div>
          </section>

          <section className="card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div><p className="kicker">{tx("Why this number", "यह अनुमान क्यों")}</p><h2 className="mt-1 text-xl font-bold">{tx("Factor breakdown", "कारकों का असर")}</h2></div>
              <span className="chip">{tx("Climate", "जलवायु")}: {normals?.source ?? tx("loading", "लोड")} · {tx("Forecast", "पूर्वानुमान")}: {weather?.source ?? tx("offline", "ऑफ़लाइन")}</span>
            </div>
            <div className="mt-5 space-y-3">
              {forecast.factors.map((factor) => (
                <div key={factor.key} className="grid grid-cols-[110px_1fr_56px] items-center gap-3 text-sm sm:grid-cols-[140px_1fr_64px]">
                  <span className="font-medium">{factor.label}</span>
                  <div className="relative h-7 rounded-lg bg-surface-2">
                    <span className="absolute inset-y-0 left-1/2 w-px bg-line-strong" />
                    <motion.span
                      className={cx("absolute inset-y-1 rounded-md", factor.effect >= 0 ? "left-1/2 bg-leaf" : "right-1/2 bg-danger")}
                      initial={{ width: 0 }}
                      animate={{ width: `${(Math.abs(factor.effect) / maxEffect) * 50}%` }}
                      transition={{ duration: 0.5 }}
                    />
                  </div>
                  <span className={cx("text-right font-bold", factor.effect >= 0 ? "text-leaf" : "text-danger")}>{factor.effect >= 0 ? "+" : ""}{Math.round(factor.effect * 100)}%</span>
                  <span className="col-span-3 -mt-1 text-xs text-muted">{factor.note}</span>
                </div>
              ))}
            </div>
            <div className="mt-6 flex flex-wrap items-center gap-4 rounded-2xl border border-leaf/30 bg-leaf-soft p-4">
              <IconTile tone="leaf"><Target size={20} /></IconTile>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{tx(`Best-practice potential: ${round(potential.perAcre)} qtl/acre`, `बेहतर तरीकों से संभावना: ${round(potential.perAcre)} क्विं/एकड़`)}</p>
                <p className="text-sm text-muted">{tx(`Drip irrigation, certified seed, soil-test fertilizer and a disease-free crop could add ${round(Math.max(0, potential.total - forecast.total))} qtl (${compactRupees(Math.max(0, potential.revenue - forecast.revenue))}) on this field.`, `ड्रिप सिंचाई, प्रमाणित बीज, मिट्टी जांच के हिसाब से खाद और रोग-मुक्त फसल से इस खेत में ${round(Math.max(0, potential.total - forecast.total))} क्विं (${compactRupees(Math.max(0, potential.revenue - forecast.revenue))}) ज़्यादा मिल सकता है।`)}</p>
              </div>
            </div>
          </section>

          <AiInsight
            topic="yield"
            data={() => ({ crop: crop.name, acres, sowing, soil: profile.soil, method, seed, health, forecastQtlPerAcre: round(forecast.perAcre), range: [round(forecast.low), round(forecast.high)], factors: forecast.factors, seasonRainMm: forecast.seasonRain, waterNeedMm: forecast.waterNeed })}
            fallback={() => forecast.factors.filter((factor) => factor.effect < 0).sort((a, b) => a.effect - b.effect).map((factor) => `${factor.label} (${Math.round(factor.effect * 100)}%): ${factor.note}`).concat(forecast.factors.every((factor) => factor.effect >= 0) ? [tx("Every factor is in your favour — keep scouting weekly to protect this yield.", "हर कारक आपके पक्ष में है — इस उपज को बचाने के लिए हर हफ्ते निगरानी करते रहें।")] : [])}
          />
        </div>
      </div>
    </>
  );
}
