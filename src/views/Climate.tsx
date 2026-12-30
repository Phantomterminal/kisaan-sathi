import { AlertTriangle, CloudRain, Cloudy, CloudFog, CloudLightning, CloudSun, Crosshair, Droplets, RefreshCw, Snowflake, SprayCan, Sun, Wind } from "lucide-react";
import { Area, Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useGpsLocator } from "../components/location";
import { AiInsight, Badge, cx, EmptyState, IconTile, Meter, PageHeader, Spinner, type Tone } from "../components/ui";
import { parseIsoDate, round, timeAgo, weekday, hourLabel } from "../lib/format";
import { useFarm } from "../lib/store";
import { conditionLabelHi, conditionLabel, fungalRisk, sprayWindows, weatherAlerts, type Condition } from "../lib/weather";

const conditionIcon: Record<Condition, typeof Sun> = { clear: Sun, partly: CloudSun, cloudy: Cloudy, fog: CloudFog, drizzle: CloudRain, rain: CloudRain, storm: CloudLightning, snow: Snowflake };
const tooltipStyle = { background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 14, color: "var(--ink)" };

export function Climate() {
  const { weather, weatherState, weatherError, refreshWeather, place, profile, normals, tx, settings } = useFarm();
  const hindi = settings.ui === "hi" || settings.ui === "mr";
  const condition = (key: keyof typeof conditionLabel) => (hindi ? conditionLabelHi[key] : conditionLabel[key]);
  const gps = useGpsLocator();

  const header = (
    <PageHeader
      route="climate"
      subtitle={tx("Forecasts for your exact field coordinates, turned into decisions: when to spray, when disease pressure rises, and what the season usually brings.", "आपके खेत की सटीक जगह का पूर्वानुमान, फ़ैसलों में बदला हुआ: कब छिड़काव करें, कब रोग का खतरा बढ़ता है, और मौसम आमतौर पर कैसा रहता है।")}
      actions={<>
        <button className="btn-primary" onClick={gps.locate} disabled={gps.busy}>{gps.busy ? <Spinner /> : <Crosshair size={15} />} {profile.gps ? tx("Update GPS", "जीपीएस अपडेट करें") : tx("Use precise GPS", "सटीक जीपीएस लें")}</button>
        <button className="btn-ghost" onClick={refreshWeather} disabled={weatherState === "loading"}>{weatherState === "loading" ? <Spinner /> : <RefreshCw size={15} />} {tx("Refresh", "रीफ़्रेश")}</button>
      </>}
    />
  );

  if (!weather) {
    return (
      <>
        {header}
        {gps.message && <p className="mb-4 rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted" role="status">{gps.message}</p>}
        {weatherState === "loading" ? <div className="card card-pad flex items-center gap-2 text-muted"><Spinner /> {tx(`Loading the forecast for ${place?.label ?? profile.district}…`, `${place?.label ?? profile.district} का पूर्वानुमान आ रहा है…`)}</div> : <EmptyState icon={<CloudRain size={22} />} title={tx("Forecast unavailable", "पूर्वानुमान उपलब्ध नहीं")} detail={weatherError} action={<button className="btn-primary" onClick={refreshWeather}>{tx("Try again", "फिर कोशिश करें")}</button>} />}
      </>
    );
  }

  const hours = weather.hours.slice(0, 48);
  const windows = sprayWindows(weather.hours);
  const risk = fungalRisk(weather.hours);
  const alerts = weatherAlerts(weather);
  const CurrentIcon = conditionIcon[weather.current.condition];
  const precision = place?.precision === "gps" ? { tone: "leaf" as Tone, text: `GPS · ${weather.lat.toFixed(3)}, ${weather.lon.toFixed(3)}` } : place?.precision === "district" ? { tone: "sky" as Tone, text: tx("District centre — use GPS for your exact field", "ज़िले का केंद्र — सटीक खेत के लिए जीपीएस लें") } : { tone: "amber" as Tone, text: tx("Approximate (state centre) — use GPS for accuracy", "अनुमानित (राज्य का केंद्र) — सटीकता के लिए जीपीएस लें") };
  const hourly = hours.map((hour) => ({ time: hour.time, temp: round(hour.temp), rain: hour.rainProb }));
  const thisMonth = new Date().getMonth();

  return (
    <>
      {header}
      {gps.message && <p className="mb-4 rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted" role="status">{gps.message}</p>}

      <section className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1fr_1.4fr]">
        <div className="card relative overflow-hidden p-6 sm:p-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="kicker">{place?.label ?? profile.district}</p>
            <Badge tone={precision.tone}>{precision.text}</Badge>
          </div>
          <div className="mt-5 flex items-center gap-5">
            <CurrentIcon size={64} className="text-amber" strokeWidth={1.5} />
            <div>
              <p className="text-6xl font-bold tracking-tighter">{Math.round(weather.current.temp)}°</p>
              <p className="text-muted">{condition(weather.current.condition)}</p>
            </div>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 text-sm">
            <div className="rounded-2xl bg-surface-2 p-3"><Droplets size={15} className="text-sky" /><b className="mt-1 block">{Math.round(weather.current.rh)}%</b><span className="text-xs text-muted">{tx("Humidity", "नमी")}</span></div>
            <div className="rounded-2xl bg-surface-2 p-3"><Wind size={15} className="text-leaf" /><b className="mt-1 block">{Math.round(weather.current.wind)} km/h</b><span className="text-xs text-muted">{tx("Wind", "हवा")}</span></div>
            <div className="rounded-2xl bg-surface-2 p-3"><Sun size={15} className="text-amber" /><b className="mt-1 block">{round(weather.days[0]?.et0 ?? 0)} mm</b><span className="text-xs text-muted">{tx("ET₀ today", "आज वाष्पीकरण")}</span></div>
          </div>
          <p className="mt-4 text-xs text-faint">{weather.source} · {tx("updated", "अपडेट")} {timeAgo(weather.fetchedAt)}</p>
        </div>

        <div className="card card-pad">
          <div className="flex items-center justify-between"><div><p className="kicker">{tx("Next 48 hours", "अगले 48 घंटे")}</p><h2 className="mt-1 text-xl font-bold">{tx("Temperature & rain chance", "तापमान और बारिश की संभावना")}</h2></div></div>
          <div className="mt-4 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={hourly} margin={{ top: 6, right: 0, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="tempFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity={0.35} /><stop offset="1" stopColor="var(--accent)" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--line-strong)" />
                <XAxis dataKey="time" interval={5} tickFormatter={(time: number) => hourLabel(time)} tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <YAxis yAxisId="t" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} unit="°" />
                <YAxis yAxisId="p" orientation="right" domain={[0, 100]} hide />
                <Tooltip contentStyle={tooltipStyle} cursor={{ stroke: "var(--line-strong)" }} labelFormatter={(time) => new Date(Number(time)).toLocaleString("en-IN", { weekday: "short", hour: "numeric" })} />
                <Bar yAxisId="p" dataKey="rain" name="Rain chance %" fill="var(--sky)" opacity={0.55} radius={[3, 3, 0, 0]} />
                <Area yAxisId="t" dataKey="temp" name="Temp °C" type="monotone" stroke="var(--accent)" strokeWidth={2.5} fill="url(#tempFill)" />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>
      </section>

      <section className="mt-5 grid gap-5 [&>*]:min-w-0 md:grid-cols-3">
        <div className="card card-pad md:col-span-2">
          <div className="flex items-center gap-3"><IconTile tone="leaf"><SprayCan size={20} /></IconTile><div><p className="font-semibold">{tx("Spray windows", "छिड़काव का सही समय")}</p><p className="text-xs text-muted">{tx("Daylight, wind 2–15 km/h, 12–32°C, no rain for 4 hours", "दिन का समय, हवा 2–15 किमी/घं, 12–32°C, 4 घंटे बारिश नहीं")}</p></div></div>
          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            {windows.length ? windows.slice(0, 6).map((window) => (
              <div key={window.start} className="flex items-center justify-between rounded-2xl bg-leaf-soft px-4 py-3">
                <span className="font-semibold">{new Date(window.start).toLocaleString("en-IN", { weekday: "short", hour: "numeric" })} – {hourLabel(window.end)}</span>
                <Badge tone="leaf">{window.hours} h</Badge>
              </div>
            )) : <p className="text-sm text-muted">{tx("No safe window in the next 48 hours — wind, heat or rain will reduce spray effectiveness. Check again tomorrow.", "अगले 48 घंटे में सुरक्षित समय नहीं — हवा, गर्मी या बारिश से दवा का असर घटेगा। कल फिर देखें।")}</p>}
          </div>
        </div>
        <div className="card card-pad">
          <div className="flex items-center gap-3"><IconTile tone={risk.level === "high" ? "danger" : risk.level === "moderate" ? "amber" : "leaf"}><AlertTriangle size={20} /></IconTile><div><p className="font-semibold">{tx("Fungal disease risk", "फफूंद रोग का खतरा")}</p><p className="text-xs text-muted">{tx("Leaf-wetness hours (RH ≥ 85%, 15–30°C)", "पत्ती गीली रहने के घंटे (नमी ≥ 85%, 15–30°C)")}</p></div></div>
          <p className="mt-4 text-3xl font-bold capitalize">{tx(risk.level, ({ low: "कम", moderate: "मध्यम", high: "ज़्यादा" } as Record<string, string>)[risk.level] ?? risk.level)}</p>
          <div className="mt-3"><Meter value={(risk.humidHours / 24) * 100} tone={risk.level === "high" ? "danger" : risk.level === "moderate" ? "amber" : "leaf"} label="Fungal risk" /></div>
          <p className="mt-2 text-xs text-muted">{tx(`${risk.humidHours} risky hours in the next 48 h`, `अगले 48 घंटे में ${risk.humidHours} जोखिम वाले घंटे`)}</p>
        </div>
      </section>

      <section className="mt-5 card card-pad">
        <p className="kicker">{tx("7-day forecast", "7 दिन का पूर्वानुमान")}</p>
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {weather.days.map((day) => {
            const Icon = conditionIcon[day.condition];
            return (
              <div key={day.date} className="rounded-2xl bg-surface-2 p-4">
                <p className="text-sm font-semibold">{weekday(parseIsoDate(day.date))}</p>
                <Icon size={22} className="mt-2 text-amber" />
                <p className="mt-2 text-lg font-bold">{Math.round(day.tMax)}° <span className="text-sm font-medium text-faint">{Math.round(day.tMin)}°</span></p>
                <p className="text-xs text-muted">{condition(day.condition)}</p>
                <p className={cx("mt-2 text-xs font-semibold", day.rain >= 1 ? "text-sky" : "text-faint")}>{round(day.rain)} mm · {Math.round(day.rainProb)}%</p>
                <p className="text-xs text-faint">{tx("Wind", "हवा")} {Math.round(day.windMax)} km/h</p>
              </div>
            );
          })}
        </div>
        {alerts.length > 0 && (
          <div className="mt-4 space-y-2">
            {alerts.map((alert) => <p key={alert.id} className={cx("rounded-2xl px-4 py-3 text-sm", `tone-${alert.tone}`)}><b>{alert.title}.</b> <span className="text-ink/80">{alert.detail}</span></p>)}
          </div>
        )}
      </section>

      <section className="mt-5 card card-pad">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><p className="kicker">{tx("Seasonal climate", "मौसमी जलवायु")}</p><h2 className="mt-1 text-xl font-bold">{tx("What a normal year looks like here", "यहां सामान्य साल कैसा रहता है")}</h2></div>
          <Badge tone="sky">{normals ? normals.source === "NASA POWER" ? tx("NASA POWER · 30-year normals", "NASA POWER · 30 साल का औसत") : tx("Regional estimate", "क्षेत्रीय अनुमान") : tx("Loading…", "लोड हो रहा है…")}</Badge>
        </div>
        {normals ? (
          <div className="mt-4 h-60">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={normals.months.map((month) => ({ ...month, current: month.month === thisMonth }))} margin={{ top: 6, right: 0, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--line-strong)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <YAxis yAxisId="r" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(value: number) => `${value} mm`} width={64} />
                <YAxis yAxisId="t" orientation="right" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} unit="°" />
                <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "var(--surface-2)" }} />
                <Bar yAxisId="r" dataKey="rain" name="Rainfall (mm)" fill="var(--sky)" radius={[6, 6, 0, 0]} />
                <Line yAxisId="t" dataKey="temp" name="Mean temp (°C)" stroke="var(--accent)" strokeWidth={2.5} dot={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        ) : <p className="mt-4 flex items-center gap-2 text-muted"><Spinner /> Loading climate normals…</p>}
      </section>

      <div className="mt-5">
        <AiInsight
          topic="climate"
          data={() => ({ location: place?.label, current: weather.current, days: weather.days, sprayWindows: windows.map((window) => ({ start: new Date(window.start).toISOString(), hours: window.hours })), fungalRisk: risk, crops: profile.crops.map((crop) => crop.name) })}
          fallback={() => [
            windows[0] ? tx(`Spray on ${new Date(windows[0].start).toLocaleString("en-IN", { weekday: "long", hour: "numeric" })} — the calmest dry window.`, `${new Date(windows[0].start).toLocaleString("hi-IN", { weekday: "long", hour: "numeric" })} को छिड़काव करें — सबसे शांत और सूखा समय।`) : tx("Postpone spraying; conditions over the next 2 days are not suitable.", "छिड़काव टालें; अगले 2 दिन मौसम ठीक नहीं है।"),
            risk.level !== "low" ? tx(`Fungal risk is ${risk.level}: scout lower leaves and keep a protective fungicide ready.`, `फफूंद का खतरा ${risk.level === "high" ? "ज़्यादा" : "मध्यम"} है: नीचे की पत्तियां देखें और बचाव वाली फफूंदनाशी तैयार रखें।`) : tx("Fungal risk is low — routine scouting is enough.", "फफूंद का खतरा कम है — सामान्य निगरानी काफ़ी है।"),
            ...alerts.slice(0, 3).map((alert) => `${alert.title}: ${alert.detail}`),
          ]}
        />
      </div>
    </>
  );
}
