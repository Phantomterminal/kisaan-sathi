import { ArrowDownRight, ArrowUpRight, BellPlus, BellRing, Scale, Trash2, Truck } from "lucide-react";
import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { AiInsight, Badge, cx, Field, IconTile, PageHeader, Spinner } from "../components/ui";
import { CROP_NAMES, cropByName } from "../lib/crops";
import { compactRupees, round, rupees } from "../lib/format";
import { districtsOf, stateName } from "../lib/geo";
import { defaultSaleCosts, loadMarket, netPerQuintal, type MarketView, type SaleCosts } from "../lib/market";
import { useFarm } from "../lib/store";

export function Market() {
  const { profile, priceAlerts, setPriceAlerts, tx } = useFarm();
  const farmNames = profile.crops.map((crop) => crop.name);
  const [cropName, setCropName] = useState(farmNames[0] ?? "Wheat");
  const [district, setDistrict] = useState(profile.district);
  const [view, setView] = useState<MarketView | null>(null);
  const [loading, setLoading] = useState(true);
  const [costs, setCosts] = useState<SaleCosts>(defaultSaleCosts);
  const [distances, setDistances] = useState<Record<string, number>>({});
  const farmCrop = profile.crops.find((crop) => crop.name === cropName);
  const [quantity, setQuantity] = useState(() => round((farmCrop?.acres ?? 1) * cropByName(cropName).baseYield, 0));
  const [target, setTarget] = useState("");

  useEffect(() => setDistrict(profile.district), [profile.district]);
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadMarket(profile.stateCode, district, cropName).then((result) => {
      if (cancelled) return;
      setView(result);
      setDistances({});
      setLoading(false);
      setTarget(String(Math.round((result.current * 1.08) / 10) * 10));
    });
    const match = profile.crops.find((crop) => crop.name === cropName);
    setQuantity(round((match?.acres ?? 1) * cropByName(cropName).baseYield, 0));
    return () => {
      cancelled = true;
    };
  }, [profile.stateCode, district, cropName, profile.crops]);

  const quotes = (view?.quotes ?? []).map((quote) => ({ ...quote, distanceKm: distances[quote.market] ?? quote.distanceKm }));
  const ranked = quotes.map((quote) => ({ quote, net: netPerQuintal(quote, costs) })).sort((a, b) => b.net - a.net);
  const best = ranked[0];
  const change = view ? ((view.current - view.average) / view.average) * 100 : 0;
  const cropAlerts = priceAlerts.filter((alert) => alert.crop === cropName);

  return (
    <>
      <PageHeader route="market" subtitle={tx("Real-time Agmarknet arrivals where available, a seasonal price model, and the net amount you actually take home from each mandi.", "जहां उपलब्ध हो वहां Agmarknet के ताज़ा भाव, मौसमी भाव का अनुमान, और हर मंडी से आपकी असली कमाई।")} />

      <section className="card card-pad mb-5 grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <Field label={tx("Crop", "फसल")}><select className="input" value={cropName} onChange={(event) => setCropName(event.target.value)}>{[...farmNames, ...CROP_NAMES.filter((name) => !farmNames.includes(name))].map((name) => <option key={name}>{name}</option>)}</select></Field>
        <Field label={`${tx("District", "ज़िला")} · ${stateName(profile.stateCode)}`}><select className="input" value={district} onChange={(event) => setDistrict(event.target.value)}>{districtsOf(profile.stateCode).map((name) => <option key={name}>{name}</option>)}</select></Field>
        <div className="flex items-center gap-2">{loading ? <span className="chip"><Spinner /> {tx("Loading", "लोड हो रहा है")}</span> : view && <Badge tone={view.source === "live" ? "leaf" : "amber"}>{view.source === "live" ? tx("Live Agmarknet", "Agmarknet ताज़ा") : tx("Estimate", "अनुमान")}</Badge>}</div>
      </section>

      {view && (
        <>
          <section className="grid gap-5 [&>*]:min-w-0 sm:grid-cols-2 xl:grid-cols-4">
            <div className="card card-pad">
              <p className="stat-label">{tx(`Price near ${district}`, `${district} के पास भाव`)}</p>
              <p className="mt-2 text-4xl font-bold tracking-tight">{rupees(view.current)}</p>
              <p className="text-sm text-muted">{tx("per quintal", "प्रति क्विंटल")} · {view.quotes[0]?.arrival}</p>
            </div>
            <div className="card card-pad">
              <p className="stat-label">{tx("vs 12-month average", "12 महीने के औसत से")}</p>
              <p className={cx("mt-2 flex items-center gap-1 text-4xl font-bold tracking-tight", change >= 0 ? "text-leaf" : "text-danger")}>{change >= 0 ? <ArrowUpRight size={28} /> : <ArrowDownRight size={28} />}{Math.abs(round(change))}%</p>
              <p className="text-sm text-muted">{tx("Average", "औसत")} {rupees(view.average)}</p>
            </div>
            <div className="card card-pad">
              <p className="stat-label">{tx("Next month (model)", "अगला महीना (अनुमान)")}</p>
              <p className="mt-2 text-4xl font-bold tracking-tight">{rupees(view.nextMonth)}</p>
              <p className="text-sm text-muted">{view.nextMonth >= view.current ? "+" : ""}{round(((view.nextMonth - view.current) / view.current) * 100)}% {tx("expected", "संभावित")}</p>
            </div>
            <div className={cx("card card-pad", view.signal === "sell" ? "border-leaf/40" : "border-amber/40")}>
              <p className="stat-label">{tx("Market signal", "बाज़ार का संकेत")}</p>
              <p className={cx("mt-2 text-4xl font-bold tracking-tight", view.signal === "sell" ? "text-leaf" : "text-amber")}>{view.signal === "sell" ? tx("SELL NOW", "अभी बेचें") : tx("HOLD", "रुकें")}</p>
              <p className="text-sm text-muted">{view.reason}</p>
            </div>
          </section>

          <div className="mt-5 grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
            <section className="card card-pad">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div><p className="kicker">{tx("Price trend", "भाव का रुझान")}</p><h2 className="mt-1 text-xl font-bold">{tx(view.crop.name, view.crop.hi)} · {tx("₹ per quintal", "₹ प्रति क्विंटल")}</h2></div>
                <span className="chip">{tx("Dashed point = next-month projection", "डैश वाला बिंदु = अगले महीने का अनुमान")}</span>
              </div>
              <div className="mt-4 h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={view.history.map((point) => ({ ...point, actual: point.projected ? undefined : point.price, projection: point.projected || point === view.history[11] ? point.price : undefined }))} margin={{ top: 8, right: 8, left: -6, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--line-strong)" />
                    <XAxis dataKey="label" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                    <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 11 }} tickFormatter={(value: number) => compactRupees(value)} domain={["auto", "auto"]} width={64} />
                    <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 14, color: "var(--ink)" }} formatter={(value) => rupees(Number(value))} />
                    <ReferenceLine y={view.average} stroke="var(--amber)" strokeDasharray="4 6" label={{ value: "avg", fill: "var(--amber)", fontSize: 11, position: "insideTopLeft" }} />
                    <Line dataKey="actual" name="Price" stroke="var(--leaf)" strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
                    <Line dataKey="projection" name="Projection" stroke="var(--accent)" strokeWidth={2.5} strokeDasharray="6 6" dot={{ r: 4 }} />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <p className="mt-3 text-xs text-faint">{view.sourceNote} {tx("Trend is modelled from seasonal patterns anchored to today's price.", "रुझान आज के भाव पर आधारित मौसमी पैटर्न से बनाया गया है।")}</p>
            </section>

            <section className="card card-pad">
              <div className="flex items-center gap-3"><IconTile tone="amber" size="sm"><Scale size={16} /></IconTile><div><p className="font-semibold">{tx("Your harvest value", "आपकी फसल की कीमत")}</p><p className="text-xs text-muted">{tx("At the best net price after costs", "खर्च घटाकर सबसे अच्छे भाव पर")}</p></div></div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                <Field label={tx("Quantity (quintal)", "मात्रा (क्विंटल)")}><input className="input" type="number" min="1" value={quantity} onChange={(event) => setQuantity(Math.max(0, Number(event.target.value) || 0))} /></Field>
                <div className="rounded-2xl bg-surface-2 p-3"><p className="text-xs text-muted">{tx("Take-home", "हाथ में आएगा")}</p><p className="text-2xl font-bold text-leaf">{best ? compactRupees(best.net * quantity) : "—"}</p><p className="truncate text-[11px] text-faint">{best?.quote.market}</p></div>
              </div>
              <div className="mt-5 border-t border-line pt-4">
                <p className="flex items-center gap-2 font-semibold"><BellRing size={15} className="text-accent" /> {tx("Price alerts", "भाव अलर्ट")}</p>
                <form className="mt-3 flex gap-2" onSubmit={(event) => { event.preventDefault(); const value = Number(target); if (value > 0) setPriceAlerts([...priceAlerts, { id: `${Date.now()}`, crop: cropName, target: value }]); }}>
                  <input className="input" type="number" min="1" value={target} onChange={(event) => setTarget(event.target.value)} aria-label="Target price per quintal" />
                  <button className="btn-primary shrink-0"><BellPlus size={15} /> {tx("Alert me", "अलर्ट लगाएं")}</button>
                </form>
                <ul className="mt-3 space-y-2">
                  {cropAlerts.map((alert) => (
                    <li key={alert.id} className="flex items-center justify-between rounded-xl bg-surface-2 px-3 py-2 text-sm">
                      <span>{alert.crop} ≥ {rupees(alert.target)} {view.current >= alert.target ? <Badge tone="leaf" className="ml-1">{tx("reached", "पहुंचा")}</Badge> : <span className="text-xs text-faint">· {tx(`${rupees(alert.target - view.current)} to go`, `${rupees(alert.target - view.current)} बाकी`)}</span>}</span>
                      <button className="text-muted hover:text-danger" onClick={() => setPriceAlerts(priceAlerts.filter((entry) => entry.id !== alert.id))} aria-label={`Delete alert ${alert.crop} ${alert.target}`}><Trash2 size={14} /></button>
                    </li>
                  ))}
                  {!cropAlerts.length && <li className="text-xs text-faint">{tx("You'll see a notification in the bell when the price reaches your target.", "भाव आपके लक्ष्य तक पहुंचते ही घंटी में सूचना दिखेगी।")}</li>}
                </ul>
              </div>
            </section>
          </div>

          <section className="mt-5 card card-pad">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div><p className="kicker">{tx("Compare mandis", "मंडियों की तुलना")}</p><h2 className="mt-1 text-xl font-bold">{tx("Where you take home the most", "कहां सबसे ज़्यादा कमाई होगी")}</h2></div>
              <div className="flex flex-wrap gap-2 text-xs">
                <label className="chip">{tx("Transport ₹/qtl/km", "भाड़ा ₹/क्विं/किमी")} <input className="w-14 bg-transparent font-bold text-ink outline-none" type="number" step="0.1" min="0" value={costs.transportPerQtlKm} onChange={(event) => setCosts({ ...costs, transportPerQtlKm: Math.max(0, Number(event.target.value)) })} /></label>
                <label className="chip">{tx("Commission %", "कमीशन %")} <input className="w-10 bg-transparent font-bold text-ink outline-none" type="number" step="0.5" min="0" value={costs.commissionPct} onChange={(event) => setCosts({ ...costs, commissionPct: Math.max(0, Number(event.target.value)) })} /></label>
                <label className="chip">{tx("Handling ₹/qtl", "हम्माली ₹/क्विं")} <input className="w-12 bg-transparent font-bold text-ink outline-none" type="number" min="0" value={costs.handlingPerQtl} onChange={(event) => setCosts({ ...costs, handlingPerQtl: Math.max(0, Number(event.target.value)) })} /></label>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wider text-faint"><th className="pb-2 font-semibold">{tx("Mandi", "मंडी")}</th><th className="pb-2 font-semibold">{tx("Modal price", "मॉडल भाव")}</th><th className="pb-2 font-semibold">{tx("Distance (km)", "दूरी (किमी)")}</th><th className="pb-2 text-right font-semibold">{tx("Net / qtl", "शुद्ध / क्विं")}</th></tr></thead>
                <tbody>
                  {ranked.map(({ quote, net }, index) => (
                    <tr key={`${quote.market}-${index}`} className="border-t border-line">
                      <td className="py-3"><p className="font-semibold">{quote.market} {index === 0 && <Badge tone="leaf" className="ml-1">{tx("best", "सबसे अच्छा")}</Badge>}</p><p className="text-xs text-muted">{quote.district} · {quote.variety || "FAQ"} · {rupees(quote.min)}–{rupees(quote.max)}</p></td>
                      <td className="py-3 font-semibold">{rupees(quote.price)}</td>
                      <td className="py-3"><span className="inline-flex items-center gap-1"><Truck size={13} className="text-faint" /><input className="input w-20 py-1" type="number" min="0" value={quote.distanceKm} onChange={(event) => setDistances({ ...distances, [quote.market]: Math.max(0, Number(event.target.value)) })} aria-label={`Distance to ${quote.market}`} /></span></td>
                      <td className={cx("py-3 text-right text-base font-bold", index === 0 ? "text-leaf" : "")}>{rupees(net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <div className="mt-5">
            <AiInsight
              topic="market"
              data={() => ({ crop: view.crop.name, district, priceNow: view.current, average12m: view.average, nextMonthModel: view.nextMonth, signal: view.signal, source: view.source, markets: ranked.map(({ quote, net }) => ({ market: quote.market, price: quote.price, distanceKm: quote.distanceKm, netPerQtl: Math.round(net) })), quantityQtl: quantity })}
              fallback={() => [
                `${view.signal === "sell" ? tx("Sell now", "अभी बेचें") : tx("Hold for now", "अभी रुकें")}: ${view.reason}`,
                best ? tx(`${best.quote.market} gives the best take-home of ${rupees(best.net)}/qtl after transport and fees.`, `भाड़ा और खर्च घटाकर ${best.quote.market} में सबसे ज़्यादा ${rupees(best.net)}/क्विंटल मिलेगा।`) : "",
                view.source === "estimate" ? tx("These are estimates — confirm today's rate with the mandi or on e-NAM before you load the truck.", "ये अनुमान हैं — गाड़ी लादने से पहले मंडी या e-NAM पर आज का भाव पक्का करें।") : tx("Rates are from today's Agmarknet arrivals; quality grade changes the final price.", "भाव आज की Agmarknet आवक से हैं; गुणवत्ता के हिसाब से अंतिम भाव बदलता है।"),
                tx("Clean, dry, graded produce usually fetches 5–10% more.", "साफ़, सूखी, छंटी हुई उपज को आमतौर पर 5–10% ज़्यादा भाव मिलता है।"),
              ].filter(Boolean)}
            />
          </div>
        </>
      )}
    </>
  );
}
