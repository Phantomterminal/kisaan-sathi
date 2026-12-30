import { motion } from "framer-motion";
import { ArrowUpRight, Bot, CalendarCheck, Check, CloudRain, Droplets, FlaskConical, Landmark, ScanLine, Sprout, SprayCan, ThermometerSun, TrendingUp, Umbrella, Wind } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useBot } from "../components/bot";
import { CallButton } from "../components/call";
import { LandConverterButton, useAreaText } from "../components/land";
import { Badge, cx, IconTile, Landscape, Meter, Spinner } from "../components/ui";
import { cropByName, growthStage, stageLabelHi } from "../lib/crops";
import { addDays, isoDate, parseIsoDate, round, rupees, shortDate, weekday } from "../lib/format";
import { stateName } from "../lib/geo";
import { planIrrigation } from "../lib/irrigation";
import { loadMarket, type MarketView } from "../lib/market";
import { matchSchemes } from "../lib/schemes";
import { useFarm, type Route } from "../lib/store";
import { upcomingTasks } from "../lib/tasks";
import { conditionLabel, conditionLabelHi, sprayWindows } from "../lib/weather";

function WeekTasks() {
  const { profile, settings, taskDone, toggleTask, navigate, t, tx } = useFarm();
  const tasks = upcomingTasks(profile, settings.ui, taskDone, 3, 7).slice(0, 5);
  const todayIso = isoDate(new Date());
  return (
    <div className="card card-pad">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <IconTile tone="accent"><CalendarCheck size={20} /></IconTile>
          <h2 className="text-xl font-bold">{t("tasks.thisWeek")}</h2>
        </div>
        <button className="btn-soft" onClick={() => navigate("planner")}>{t("tasks.viewAll")}</button>
      </div>
      {!tasks.length && <p className="mt-4 text-sm text-muted">{t("tasks.none")}</p>}
      <ul className="mt-4 space-y-2">
        {tasks.map((task) => {
          const label = task.date < todayIso ? t("tasks.overdue") : task.date === todayIso ? t("tasks.today") : `${weekday(parseIsoDate(task.date))} ${shortDate(parseIsoDate(task.date))}`;
          return (
            <li key={task.id} className={cx("flex items-start gap-3 rounded-2xl border p-3", task.kind === "fertiliser" ? "border-accent/40 bg-accent-soft" : "border-line bg-surface-2")}>
              <span className="mt-0.5 text-accent">{task.kind === "fertiliser" ? <FlaskConical size={17} /> : task.kind === "water" ? <Droplets size={17} /> : <Sprout size={17} />}</span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold">{task.cropName}: {task.title}</p>
                <p className="mt-0.5 text-xs text-muted">{task.detail}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1.5">
                <Badge tone={task.date < todayIso ? "danger" : task.date === todayIso ? "amber" : "sky"}>{label}</Badge>
                <button className="chip py-1 text-[11px]" onClick={() => toggleTask(task.id)} aria-label={`${t("tasks.markDone")}: ${task.cropName} ${task.title}`}><Check size={11} /> {t("tasks.markDone")}</button>
              </div>
            </li>
          );
        })}
      </ul>
      {!settings.notify && tasks.length > 0 && (
        <button className="mt-3 text-xs font-semibold text-accent" onClick={() => { navigate("planner"); window.setTimeout(() => document.getElementById("reminders")?.scrollIntoView({ behavior: "smooth" }), 400); }}>
          {tx("Get these as phone notifications →", "ये फ़ोन पर सूचना के रूप में पाएं →")}
        </button>
      )}
    </div>
  );
}

function Tile({ route, children, className }: { route: Route; children: ReactNode; className?: string }) {
  const { navigate } = useFarm();
  return (
    <motion.button whileHover={{ y: -2 }} onClick={() => navigate(route)} className={cx("card card-pad group relative flex flex-col text-left transition hover:border-line-strong", className)}>
      <ArrowUpRight size={18} className="absolute right-5 top-5 text-faint transition group-hover:text-accent" />
      {children}
    </motion.button>
  );
}

export function Today() {
  const { profile, user, settings, weather, weatherState, weatherError, refreshWeather, t, tx, navigate, primaryCrop, totalAcres, scans, alerts, place } = useFarm();
  const areaText = useAreaText();
  const hindi = settings.ui === "hi" || settings.ui === "mr";
  const condition = (key: keyof typeof conditionLabel) => (hindi ? conditionLabelHi[key] : conditionLabel[key]);
  const { setOpen } = useBot();
  const [market, setMarket] = useState<MarketView | null>(null);
  const now = new Date();
  const greeting = now.getHours() < 12 ? t("greet.morning") : now.getHours() < 17 ? t("greet.afternoon") : t("greet.evening");

  useEffect(() => {
    if (!primaryCrop) return;
    let cancelled = false;
    loadMarket(profile.stateCode, profile.district, primaryCrop.name).then((result) => !cancelled && setMarket(result));
    return () => {
      cancelled = true;
    };
  }, [primaryCrop, profile.stateCode, profile.district]);

  const irrigation = useMemo(() => {
    if (!primaryCrop) return null;
    return planIrrigation({
      crop: cropByName(primaryCrop.name), sowing: parseIsoDate(primaryCrop.sowing), soil: profile.soil, method: profile.method,
      acres: primaryCrop.acres, pumpLpm: profile.pumpLpm,
      moisture: weather?.soil?.root != null ? { kind: "model", value: weather.soil.root, label: "Open-Meteo" } : { kind: "feel", value: "moist", label: "assumed" },
      weather,
    });
  }, [primaryCrop, profile.soil, profile.method, profile.pumpLpm, weather]);
  const nextIrrigation = irrigation?.days.find((day) => day.irrigate);
  const windows = weather ? sprayWindows(weather.hours) : [];
  const eligibleSchemes = useMemo(() => matchSchemes({
    ...profile.scheme, stateCode: profile.stateCode, acres: totalAcres, method: profile.method,
    growsHorticulture: profile.crops.some((crop) => cropByName(crop.name).group === "vegetable"),
  }).filter((match) => match.verdict === "eligible"), [profile, totalAcres]);

  return (
    <div className="space-y-5">
      <section className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.55fr_1fr]">
        <div className="card relative overflow-hidden p-6 sm:p-8">
          <Landscape className="pointer-events-none absolute inset-y-0 right-0 hidden h-full w-[40%] opacity-90 [mask-image:linear-gradient(to_right,transparent,black_45%)] md:block" />
          <p className="kicker relative">{now.toLocaleDateString(settings.ui === "en" ? "en-IN" : `${settings.ui}-IN`, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="relative mt-3 text-4xl font-bold leading-[1.02] tracking-tight sm:text-5xl">{greeting},<br />{user.name}.</h1>
          <p className="relative mt-4 max-w-sm text-muted">
            {tx(
              `${profile.crops.length} crops on ${areaText(totalAcres)} in ${place?.label ?? `${profile.district}, ${stateName(profile.stateCode)}`}. ${alerts.length ? `${alerts.length} thing${alerts.length > 1 ? "s" : ""} need${alerts.length > 1 ? "" : "s"} your attention today.` : "Nothing urgent today."}`,
              `${place?.label ?? `${profile.district}, ${stateName(profile.stateCode)}`} में ${areaText(totalAcres)} पर ${profile.crops.length} फसलें। ${alerts.length ? `आज ${alerts.length} ${alerts.length > 1 ? "बातों" : "बात"} पर ध्यान दें।` : "आज कुछ ज़रूरी नहीं।"}`,
            )}
          </p>
          <div className="relative mt-6 flex flex-wrap gap-2">
            <CallButton />
            <button className="btn-ghost" onClick={() => navigate("scan")}><ScanLine size={16} /> {tx("Scan a crop", "फसल स्कैन करें")}</button>
            <LandConverterButton />
          </div>
        </div>

        <div className="card relative overflow-hidden p-6 sm:p-8">
          <div className="flex items-start justify-between gap-2">
            <p className="kicker">{tx("Field weather now", "खेत का मौसम अभी")}</p>
            <button className="chip hover:text-ink" onClick={() => navigate("climate")}>{weather?.source ?? tx("Forecast", "पूर्वानुमान")} <ArrowUpRight size={12} /></button>
          </div>
          {weather ? (
            <>
              <div className="mt-4 flex items-end gap-3">
                <span className="text-6xl font-bold tracking-tighter">{Math.round(weather.current.temp)}°</span>
                <span className="pb-2 text-lg text-muted">{condition(weather.current.condition)}</span>
              </div>
              <div className="mt-5 grid grid-cols-3 gap-2 text-sm">
                <span className="rounded-2xl bg-surface-2 p-3"><Droplets size={15} className="text-sky" /><b className="mt-1 block">{Math.round(weather.current.rh)}%</b><span className="text-xs text-muted">{tx("Humidity", "नमी")}</span></span>
                <span className="rounded-2xl bg-surface-2 p-3"><Wind size={15} className="text-leaf" /><b className="mt-1 block">{Math.round(weather.current.wind)} km/h</b><span className="text-xs text-muted">{tx("Wind", "हवा")}</span></span>
                <span className="rounded-2xl bg-surface-2 p-3"><CloudRain size={15} className="text-accent" /><b className="mt-1 block">{Math.round(weather.days[0]?.rain ?? 0)} mm</b><span className="text-xs text-muted">{tx("Rain today", "आज बारिश")}</span></span>
              </div>
            </>
          ) : weatherState === "loading" ? (
            <p className="mt-8 flex items-center gap-2 text-muted"><Spinner /> {tx("Reading local forecast…", "स्थानीय पूर्वानुमान आ रहा है…")}</p>
          ) : (
            <div className="mt-6 text-sm text-muted">
              <p>{weatherError}</p>
              <button className="btn-soft mt-3" onClick={refreshWeather}>{tx("Try again", "फिर कोशिश करें")}</button>
            </div>
          )}
        </div>
      </section>

      <section className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.55fr_1fr]">
        <WeekTasks />
        <button className="card card-pad flex flex-col text-left transition hover:border-line-strong" onClick={() => navigate("insurance")}>
          <IconTile tone="sky"><Umbrella size={20} /></IconTile>
          <p className="stat-label mt-4">{tx("Crop insurance (PMFBY)", "फसल बीमा (PMFBY)")}</p>
          <p className="mt-1 text-2xl font-bold">{tx("Is your crop covered?", "क्या आपकी फसल का बीमा है?")}</p>
          <p className="mt-1 text-sm text-muted">{tx("See your premium, the government's share and what you'd get if the crop fails.", "अपना प्रीमियम, सरकार का हिस्सा और फसल खराब होने पर मिलने वाली राशि देखें।")}</p>
        </button>
      </section>

      <section className="grid gap-5 [&>*]:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
        <Tile route="irrigation">
          <IconTile tone="sky"><Droplets size={20} /></IconTile>
          <p className="stat-label mt-4">{tx("Irrigation", "सिंचाई")} · {primaryCrop ? (hindi ? cropByName(primaryCrop.name).hi : primaryCrop.name) : "—"}</p>
          {nextIrrigation ? (
            <>
              <p className="mt-1 text-2xl font-bold">{nextIrrigation === irrigation?.days[0] ? tx("Irrigate today", "आज सिंचाई करें") : `${tx("Next", "अगली")}: ${weekday(parseIsoDate(nextIrrigation.date))}`}</p>
              <p className="mt-1 text-sm text-muted">{Math.round(nextIrrigation.grossMm)} mm · {nextIrrigation.pumpMinutes >= 60 ? `${round(nextIrrigation.pumpMinutes / 60)} h` : `${Math.round(nextIrrigation.pumpMinutes)} min`} {tx("of pumping", "पंप चलाएं")}</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-2xl font-bold">{tx("No water needed", "पानी की ज़रूरत नहीं")}</p>
              <p className="mt-1 text-sm text-muted">{tx("Soil moisture is enough for 7 days", "7 दिन के लिए मिट्टी में नमी काफ़ी है")}</p>
            </>
          )}
        </Tile>
        <Tile route="climate">
          <IconTile tone="leaf"><SprayCan size={20} /></IconTile>
          <p className="stat-label mt-4">{tx("Next spray window", "छिड़काव का अगला समय")}</p>
          {windows[0] ? (
            <>
              <p className="mt-1 text-2xl font-bold">{new Date(windows[0].start).toLocaleString("en-IN", { weekday: "short", hour: "numeric" })}</p>
              <p className="mt-1 text-sm text-muted">{tx(`${windows[0].hours} calm, dry hours`, `${windows[0].hours} घंटे शांत, सूखा मौसम`)}</p>
            </>
          ) : (
            <>
              <p className="mt-1 text-2xl font-bold">{weather ? tx("Hold sprays", "छिड़काव रोकें") : "—"}</p>
              <p className="mt-1 text-sm text-muted">{weather ? tx("Wind, heat or rain in the next 48 h", "अगले 48 घंटे में हवा, गर्मी या बारिश") : tx("Waiting for forecast", "पूर्वानुमान का इंतज़ार")}</p>
            </>
          )}
        </Tile>
        <Tile route="market">
          <IconTile tone="amber"><TrendingUp size={20} /></IconTile>
          <p className="stat-label mt-4">{tx("Mandi", "मंडी")} · {primaryCrop ? (hindi ? cropByName(primaryCrop.name).hi : primaryCrop.name) : "—"}</p>
          {market ? (
            <>
              <p className="mt-1 text-2xl font-bold">{rupees(market.current)}<span className="text-sm font-medium text-muted"> /qtl</span></p>
              <p className="mt-1 flex items-center gap-2 text-sm text-muted"><Badge tone={market.signal === "sell" ? "leaf" : "amber"}>{market.signal === "sell" ? tx("Sell", "बेचें") : tx("Hold", "रोकें")}</Badge>{market.source === "live" ? tx("Live rate", "ताज़ा भाव") : tx("Estimate", "अनुमान")}</p>
            </>
          ) : <p className="mt-2 flex items-center gap-2 text-muted"><Spinner /> {tx("Loading", "लोड हो रहा है")}</p>}
        </Tile>
        <Tile route="schemes">
          <IconTile tone="accent"><Landmark size={20} /></IconTile>
          <p className="stat-label mt-4">{tx("Government schemes", "सरकारी योजनाएं")}</p>
          <p className="mt-1 text-2xl font-bold">{tx(`${eligibleSchemes.length} you qualify for`, `${eligibleSchemes.length} के आप पात्र हैं`)}</p>
          <p className="mt-1 truncate text-sm text-muted">{eligibleSchemes.slice(0, 2).map((match) => match.scheme.name).join(", ") || tx("Complete your profile", "अपनी प्रोफ़ाइल पूरी करें")}</p>
        </Tile>
      </section>

      <section className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.55fr_1fr]">
        <div className="card card-pad">
          <div className="flex items-center justify-between">
            <div>
              <p className="kicker">{tx("Your crops", "आपकी फसलें")}</p>
              <h2 className="mt-1 text-xl font-bold">{tx("Season progress", "मौसम की प्रगति")}</h2>
            </div>
            <button className="btn-soft" onClick={() => navigate("farm")}><Sprout size={15} /> {tx("Manage", "बदलें")}</button>
          </div>
          <div className="mt-5 space-y-3">
            {profile.crops.length === 0 && <p className="text-sm text-muted">{tx("No crops yet — add them in My Farm.", "अभी कोई फसल नहीं — 'मेरा खेत' में जोड़ें।")}</p>}
            {profile.crops.map((farmCrop) => {
              const crop = cropByName(farmCrop.name);
              const stage = growthStage(crop, parseIsoDate(farmCrop.sowing));
              const harvest = addDays(parseIsoDate(farmCrop.sowing), crop.duration);
              return (
                <div key={farmCrop.id} className="rounded-2xl border border-line bg-surface-2 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{hindi ? crop.hi : crop.name} <span className="font-normal text-muted">· {areaText(farmCrop.acres)}</span></p>
                    <Badge tone={stage.key === "harvest" ? "amber" : stage.key === "planned" ? "sky" : "leaf"}>{hindi ? stageLabelHi[stage.key] : stage.label}</Badge>
                  </div>
                  <div className="mt-3"><Meter value={stage.progress * 100} tone={stage.key === "harvest" ? "amber" : "leaf"} label={`${crop.name} season progress`} /></div>
                  <p className="mt-2 flex justify-between text-xs text-muted">
                    <span>{tx(`Day ${Math.max(0, stage.dayOfSeason)} of ${crop.duration}`, `दिन ${Math.max(0, stage.dayOfSeason)} / ${crop.duration}`)}</span>
                    <span>{tx("Harvest", "कटाई")} ≈ {shortDate(harvest)}</span>
                  </p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="space-y-5">
          <div className="card card-pad">
            <p className="kicker">{tx("7-day outlook", "7 दिन का मौसम")}</p>
            <div className="no-scrollbar mt-4 flex gap-2 overflow-x-auto">
              {(weather?.days ?? []).map((day) => (
                <div key={day.date} className="min-w-[68px] flex-1 rounded-2xl bg-surface-2 p-3 text-center">
                  <p className="text-xs font-semibold text-muted">{weekday(parseIsoDate(day.date))}</p>
                  <p className="mt-2 font-bold">{Math.round(day.tMax)}°</p>
                  <p className="text-xs text-faint">{Math.round(day.tMin)}°</p>
                  <p className={cx("mt-2 text-[11px] font-semibold", day.rain >= 1 ? "text-sky" : "text-faint")}>{day.rain >= 1 ? `${Math.round(day.rain)} mm` : tx("dry", "सूखा")}</p>
                </div>
              ))}
              {!weather && <p className="text-sm text-muted">{weatherState === "loading" ? tx("Loading…", "लोड हो रहा है…") : tx("Forecast unavailable", "पूर्वानुमान उपलब्ध नहीं")}</p>}
            </div>
          </div>
          {scans[0] ? (
            <button className="card card-pad flex w-full items-center gap-4 text-left" onClick={() => navigate("scan")}>
              <img src={scans[0].thumb} alt="" className="h-16 w-16 rounded-2xl object-cover" />
              <div className="min-w-0">
                <p className="stat-label">{tx("Latest scan", "पिछला स्कैन")} · {scans[0].crop}</p>
                <p className="truncate font-semibold">{scans[0].title}</p>
                <p className="text-xs text-muted">{scans[0].source} · {scans[0].confidence}% {tx("confidence", "भरोसा")}</p>
              </div>
            </button>
          ) : (
            <button className="card card-pad flex w-full items-center gap-4 text-left" onClick={() => { setOpen(true); }}>
              <IconTile tone="accent" size="lg"><Bot size={24} /></IconTile>
              <div>
                <p className="font-semibold">{t("nav.assistant")}</p>
                <p className="text-sm text-muted">{tx("Speak in Hindi, Marathi, Tamil and 7 more languages — no typing needed.", "हिंदी, मराठी, तमिल और 7 और भाषाओं में बोलें — टाइप करने की ज़रूरत नहीं।")}</p>
              </div>
            </button>
          )}
          <div className="card card-pad flex items-center gap-4">
            <IconTile tone="amber"><ThermometerSun size={20} /></IconTile>
            <p className="text-sm text-muted">{weather
              ? tx(
                `Highs of ${Math.round(Math.max(...weather.days.map((day) => day.tMax)))}°C this week. ${Math.max(...weather.days.map((day) => day.tMax)) >= 38 ? "Irrigate in the early morning and avoid midday spraying." : "Comfortable for most field work."}`,
                `इस हफ्ते अधिकतम ${Math.round(Math.max(...weather.days.map((day) => day.tMax)))}°C। ${Math.max(...weather.days.map((day) => day.tMax)) >= 38 ? "सुबह जल्दी सिंचाई करें और दोपहर में छिड़काव न करें।" : "ज़्यादातर खेत के काम के लिए मौसम ठीक है।"}`,
              )
              : tx("Weather guidance appears once the forecast loads.", "पूर्वानुमान आने पर मौसम की सलाह दिखेगी।")}</p>
          </div>
        </div>
      </section>
    </div>
  );
}
