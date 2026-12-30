import { Award, CheckCircle2, CircleDashed, Clock, ExternalLink, ShieldCheck, ThumbsDown, ThumbsUp, XCircle } from "lucide-react";
import { useState } from "react";
import { AiInsight, Badge, cx, Field, PageHeader, Segmented, type Tone } from "../components/ui";
import { CROP_NAMES, CROPS, cropByName, LEVEL_HI, type Season } from "../lib/crops";
import { compactRupees, rupees } from "../lib/format";
import { stateName } from "../lib/geo";
import { estimatedSumInsured, PERSONAL_COVER, rankPlans, RISKS, seasonsFor, type Availability, type Priority, type Risk } from "../lib/insurance";
import { useFarm } from "../lib/store";

const availabilityMeta: Record<Availability, { label: string; labelHi: string; tone: Tone; icon: typeof CheckCircle2 }> = {
  available: { label: "Available to you", labelHi: "आपके लिए उपलब्ध", tone: "leaf", icon: CheckCircle2 },
  check: { label: "Check availability", labelHi: "उपलब्धता जांचें", tone: "amber", icon: CircleDashed },
  unavailable: { label: "Not for you", labelHi: "आपके लिए नहीं", tone: "danger", icon: XCircle },
};
const speedLabel = { 1: ["Slow", "धीमा"], 2: ["After harvest", "कटाई के बाद"], 3: ["Fast", "तेज़"] } as const;
const seasonHi: Record<string, string> = { Kharif: "खरीफ", Rabi: "रबी", Zaid: "ज़ायद" };

export function Insurance() {
  const { profile, totalAcres, tx } = useFarm();
  const speed = (value: 1 | 2 | 3) => tx(speedLabel[value][0], speedLabel[value][1]);
  const farmNames = profile.crops.map((crop) => crop.name);
  const [cropName, setCropName] = useState(farmNames[0] ?? "Wheat");
  const farmCrop = profile.crops.find((crop) => crop.name === cropName);
  const [acres, setAcres] = useState(farmCrop?.acres ?? 2);
  const seasons = seasonsFor(cropName);
  const [seasonPick, setSeason] = useState<Season>(seasons[0] ?? "Kharif");
  const season = seasons.includes(seasonPick) ? seasonPick : seasons[0] ?? "Kharif";
  const [loanee, setLoanee] = useState(profile.scheme.hasKcc);
  const [risks, setRisks] = useState<Risk[]>(["drought", "flood", "pests"]);
  const [priority, setPriority] = useState<Priority>("cost");
  const crop = cropByName(cropName);
  const input = { stateCode: profile.stateCode, crop, season, acres, loanee, risks, priority };
  const ranked = rankPlans(input);
  const best = ranked.find((entry) => entry.quote.available === "available") ?? ranked[0];
  const sumInsured = estimatedSumInsured(crop, acres);
  const riskLabel = (risk: Risk) => {
    const entry = RISKS.find((item) => item.id === risk);
    return entry ? tx(entry.label, entry.labelHi) : risk;
  };
  const cropLabel = (name: string) => tx(name, CROPS.find((entry) => entry.name === name)?.hi ?? name);

  function pickCrop(name: string) {
    setCropName(name);
    const match = profile.crops.find((entry) => entry.name === name);
    if (match) setAcres(match.acres);
  }

  return (
    <>
      <PageHeader route="insurance" subtitle={tx("Compare every crop insurance option open to you — premium, payout, what is covered and how fast claims pay — and see which one fits your farm best.", "आपके लिए हर फसल बीमा विकल्प की तुलना करें — प्रीमियम, भुगतान, क्या कवर है और दावा कितनी जल्दी मिलता है — और देखें कौन सा आपके खेत के लिए सबसे अच्छा है।")} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[360px_1fr]">
        <section className="card card-pad h-fit space-y-4 lg:sticky lg:top-36" aria-label="Your crop">
          <p className="kicker">{tx("Your crop", "आपकी फसल")}</p>
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted">{stateName(profile.stateCode)} · {tx(`${totalAcres} acres on the farm`, `खेत में ${totalAcres} एकड़`)}</p>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tx("Crop", "फसल")}><select className="input" value={cropName} onChange={(event) => pickCrop(event.target.value)}>{[...new Set([...farmNames, ...CROP_NAMES])].map((name) => <option key={name} value={name}>{cropLabel(name)}</option>)}</select></Field>
            <Field label={tx("Acres to insure", "बीमा के लिए एकड़")}><input className="input" type="number" min="0.1" step="0.1" value={acres} onChange={(event) => setAcres(Math.max(0.1, Number(event.target.value) || 0.1))} /></Field>
          </div>
          <Field group label={tx("Season", "मौसम")}><Segmented size="sm" label="Insurance season" value={season} onChange={setSeason} options={(seasons.length ? seasons : ["Kharif" as Season]).map((value) => ({ value, label: tx(value, seasonHi[value] ?? value) }))} /></Field>
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
            {tx("I have a crop loan / KCC", "मेरे पास फसल ऋण / KCC है")}
            <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={loanee} onChange={(event) => setLoanee(event.target.checked)} />
          </label>
          <div>
            <p className="field">{tx("Risks you worry about", "किन जोखिमों की चिंता है")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {RISKS.map((risk) => {
                const active = risks.includes(risk.id);
                return (
                  <button key={risk.id} aria-pressed={active} onClick={() => setRisks(active ? risks.filter((id) => id !== risk.id) : [...risks, risk.id])} className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition", active ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface-2 text-muted hover:text-ink")}>
                    {tx(risk.label, risk.labelHi)}
                  </button>
                );
              })}
            </div>
          </div>
          <Field group label={tx("What matters most", "सबसे ज़रूरी क्या है")}><Segmented size="sm" label="Priority" value={priority} onChange={setPriority} options={[{ value: "cost", label: tx("Low cost", "कम खर्च") }, { value: "speed", label: tx("Fast claim", "जल्दी दावा") }, { value: "cover", label: tx("Widest cover", "सबसे ज़्यादा कवर") }]} /></Field>
          <p className="text-xs text-faint">{tx(`Estimated sum insured ${rupees(sumInsured)} (${compactRupees(sumInsured / acres)}/acre). The district committee fixes the exact figure each season.`, `अनुमानित बीमा राशि ${rupees(sumInsured)} (${compactRupees(sumInsured / acres)}/एकड़)। सटीक राशि ज़िला समिति हर मौसम में तय करती है।`)}</p>
        </section>

        <div className="space-y-5">
          {best && (
            <section className="card card-pad border-accent/50 bg-accent-soft" aria-label="Best plan for you">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <Badge tone="accent"><Award size={12} /> {tx("Best for you", "आपके लिए सबसे अच्छा")}</Badge>
                  <h2 className="mt-2 text-2xl font-bold tracking-tight">{best.plan.name}</h2>
                  <p className="text-sm text-muted">{best.plan.short}</p>
                </div>
                <a href={best.plan.url} target="_blank" rel="noopener noreferrer" className="btn-primary">{tx("Enrol", "नामांकन करें")} <ExternalLink size={14} /></a>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl bg-surface p-3"><dt className="text-[11px] uppercase text-faint">{tx("Your premium", "आपका प्रीमियम")}</dt><dd className="text-xl font-bold">{best.quote.premium > 0 ? rupees(best.quote.premium) : tx("Free", "मुफ़्त")}</dd></div>
                <div className="rounded-2xl bg-surface p-3"><dt className="text-[11px] uppercase text-faint">{tx("Max payout", "अधिकतम भुगतान")}</dt><dd className="text-xl font-bold text-leaf">{compactRupees(best.quote.maxPayout)}</dd></div>
                <div className="rounded-2xl bg-surface p-3"><dt className="text-[11px] uppercase text-faint">{tx("Your risks covered", "आपके जोखिम कवर")}</dt><dd className="text-xl font-bold">{Math.round(best.coverShare * 100)}%</dd></div>
                <div className="rounded-2xl bg-surface p-3"><dt className="text-[11px] uppercase text-faint">{tx("Claims", "दावा")}</dt><dd className="text-xl font-bold">{speed(best.plan.claimSpeed)}</dd></div>
              </dl>
              <p className="mt-3 text-sm">{best.quote.availabilityNote}{best.missing.length ? tx(` Not covered: ${best.missing.map(riskLabel).join(", ").toLowerCase()}.`, ` कवर नहीं: ${best.missing.map(riskLabel).join(", ")}।`) : tx(" Covers every risk you picked.", " आपके चुने हर जोखिम को कवर करता है।")}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-muted"><Clock size={12} /> {best.plan.deadline}</p>
            </section>
          )}

          <section className="card card-pad">
            <p className="kicker">{tx("Side-by-side", "आमने-सामने")}</p>
            <h2 className="mt-1 text-xl font-bold">{tx(`Compare all plans for ${crop.name}`, `${crop.hi} के सभी प्लान की तुलना`)}</h2>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[720px] text-sm">
                <thead><tr className="text-left text-xs uppercase tracking-wider text-faint"><th className="pb-2 font-semibold">{tx("Plan", "प्लान")}</th><th className="pb-2 font-semibold">{tx("For you", "आपके लिए")}</th><th className="pb-2 font-semibold">{tx("Premium", "प्रीमियम")}</th><th className="pb-2 font-semibold">{tx("Max payout", "अधिकतम भुगतान")}</th><th className="pb-2 font-semibold">{tx("Your risks", "आपके जोखिम")}</th><th className="pb-2 font-semibold">{tx("Claims", "दावा")}</th><th className="pb-2 text-right font-semibold">{tx("Score", "स्कोर")}</th></tr></thead>
                <tbody>
                  {ranked.map(({ plan, quote, coverShare, score }) => {
                    const meta = availabilityMeta[quote.available];
                    return (
                      <tr key={plan.id} className={cx("border-t border-line", quote.available === "unavailable" && "opacity-60")}>
                        <td className="py-3"><p className="font-semibold">{plan.name} {plan === best?.plan && <Badge tone="accent" className="ml-1">{tx("best", "सबसे अच्छा")}</Badge>}</p><p className="text-xs text-muted">{tx(plan.kind, LEVEL_HI[plan.kind] ?? plan.kind)} · {plan.provider}</p></td>
                        <td className="py-3"><Badge tone={meta.tone}>{tx(meta.label, meta.labelHi)}</Badge></td>
                        <td className="py-3 font-semibold">{quote.premium > 0 ? rupees(quote.premium) : tx("Free", "मुफ़्त")}</td>
                        <td className="py-3">{quote.maxPayout > 0 ? compactRupees(quote.maxPayout) : "—"}</td>
                        <td className="py-3">{Math.round(coverShare * 100)}%</td>
                        <td className="py-3">{speed(plan.claimSpeed)}</td>
                        <td className="py-3 text-right text-base font-bold">{score}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="mt-3 text-xs text-faint">{tx("Premium is the farmer's share only — under PMFBY and RWBCIS the central and state governments pay the rest. Score weighs your risks, cost, payout and claim speed.", "प्रीमियम केवल किसान का हिस्सा है — PMFBY और RWBCIS में बाकी केंद्र और राज्य सरकार देती हैं। स्कोर आपके जोखिम, खर्च, भुगतान और दावे की गति को तौलता है।")}</p>
          </section>

          <section aria-label="All insurance plans" className="space-y-4">
            <p className="kicker">{tx("All plans · pros & cons", "सभी प्लान · फ़ायदे और कमियां")}</p>
            {ranked.map(({ plan, quote, missing }) => {
              const meta = availabilityMeta[quote.available];
              const Icon = meta.icon;
              return (
                <article key={plan.id} className={cx("card card-pad", quote.available === "unavailable" && "opacity-75")} data-testid={`plan-${plan.id}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap gap-1.5"><Badge tone={meta.tone}><Icon size={12} /> {tx(meta.label, meta.labelHi)}</Badge><Badge tone="sky">{tx(plan.kind, LEVEL_HI[plan.kind] ?? plan.kind)}</Badge></div>
                      <h3 className="mt-2 text-xl font-bold tracking-tight">{plan.name}</h3>
                      <p className="text-sm text-muted">{plan.short} · {plan.provider}</p>
                    </div>
                    <a href={plan.url} target="_blank" rel="noopener noreferrer" className="btn-ghost">{tx("Official site", "आधिकारिक साइट")} <ExternalLink size={14} /></a>
                  </div>
                  <p className="mt-3 text-sm"><b>{tx("How claims work:", "दावा कैसे मिलता है:")}</b> <span className="text-muted">{plan.claimBasis}</span></p>
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <div className="rounded-2xl bg-leaf-soft/60 p-4">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-leaf"><ThumbsUp size={14} /> {tx("Pros", "फ़ायदे")}</p>
                      <ul className="mt-2 space-y-1.5 text-sm">{plan.pros.map((item) => <li key={item} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-leaf" />{item}</li>)}</ul>
                    </div>
                    <div className="rounded-2xl bg-danger-soft/60 p-4">
                      <p className="flex items-center gap-1.5 text-sm font-semibold text-danger"><ThumbsDown size={14} /> {tx("Cons", "कमियां")}</p>
                      <ul className="mt-2 space-y-1.5 text-sm">{plan.cons.map((item) => <li key={item} className="flex gap-2"><span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-danger" />{item}</li>)}</ul>
                    </div>
                  </div>
                  <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
                    <p className="rounded-xl bg-surface-2 px-3 py-2"><b>{tx("For your farm:", "आपके खेत के लिए:")}</b> {quote.premium > 0 ? tx(`${rupees(quote.premium)} premium`, `${rupees(quote.premium)} प्रीमियम`) : tx("no premium", "कोई प्रीमियम नहीं")}{quote.maxPayout > 0 ? tx(`, up to ${compactRupees(quote.maxPayout)}`, `, ${compactRupees(quote.maxPayout)} तक`) : ""}. {quote.availabilityNote}</p>
                    <p className="rounded-xl bg-surface-2 px-3 py-2"><b>{tx("Deadline:", "अंतिम तिथि:")}</b> {plan.deadline}</p>
                  </div>
                  {missing.length > 0 && quote.available !== "unavailable" && <p className="mt-2 text-xs text-amber">{tx("Does not cover:", "कवर नहीं करता:")} {missing.map(riskLabel).join(", ")}.</p>}
                  <p className="mt-2 text-xs text-muted"><b>{tx("How to enrol:", "नामांकन कैसे करें:")}</b> {plan.enrol}</p>
                </article>
              );
            })}
          </section>

          <section className="card card-pad">
            <div className="flex items-center gap-2"><ShieldCheck size={18} className="text-accent" /><h2 className="text-lg font-bold">{tx("Also protect your family", "अपने परिवार को भी सुरक्षित करें")}</h2></div>
            <ul className="mt-3 grid gap-3 sm:grid-cols-3">
              {PERSONAL_COVER.map((cover) => (
                <li key={cover.name} className="rounded-2xl bg-surface-2 p-4 text-sm">
                  <p className="font-semibold">{cover.name}</p>
                  <p className="mt-1 text-muted">{cover.detail}</p>
                  <a href={cover.url} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-accent">{tx("Details", "विवरण")} <ExternalLink size={11} /></a>
                </li>
              ))}
            </ul>
          </section>

          <p className="text-xs text-faint">{tx("Premium rates follow PMFBY / RWBCIS guidelines; state scheme amounts are as published by the state. Schemes and dates change — confirm at your bank, Common Service Centre or the official portal before you decide.", "प्रीमियम दरें PMFBY / RWBCIS दिशानिर्देशों के अनुसार हैं; राज्य योजनाओं की राशि राज्य द्वारा प्रकाशित है। योजनाएं और तारीखें बदलती हैं — फ़ैसले से पहले अपने बैंक, कॉमन सर्विस सेंटर या आधिकारिक पोर्टल पर पुष्टि करें।")}</p>
          <AiInsight
            topic="insurance"
            data={() => ({ state: stateName(profile.stateCode), crop: crop.name, season, acres, cropLoan: loanee, risksWorriedAbout: risks, priority, estimatedSumInsured: Math.round(sumInsured), plans: ranked.map(({ plan, quote, score, missing }) => ({ plan: plan.name, availability: quote.available, note: quote.availabilityNote, farmerPremium: Math.round(quote.premium), maxPayout: Math.round(quote.maxPayout), notCovered: missing, claimBasis: plan.claimBasis, deadline: plan.deadline, score })) })}
            fallback={() => [
              best ? `Take ${best.plan.name} first: ${best.quote.premium > 0 ? `about ${rupees(best.quote.premium)} premium` : "no premium"} for up to ${compactRupees(best.quote.maxPayout)} of cover.` : "",
              best?.missing.length ? `It does not cover ${best.missing.map(riskLabel).join(", ").toLowerCase()} — keep savings or a second plan for those.` : "",
              `Enrol before the cut-off: ${best?.plan.deadline ?? "check with your bank"}.`,
              tx("Report any local loss (hail, flooding, landslide) within 72 hours on the Crop Insurance app or helpline 14447.", "किसी भी स्थानीय नुकसान (ओले, जलभराव, भूस्खलन) की सूचना 72 घंटे में Crop Insurance ऐप या हेल्पलाइन 14447 पर दें।"),
              tx("Keep your land record, Aadhaar, bank passbook and sowing certificate ready.", "ज़मीन का रिकॉर्ड, आधार, बैंक पासबुक और बुवाई प्रमाणपत्र तैयार रखें।"),
            ].filter(Boolean)}
          />
        </div>
      </div>
    </>
  );
}
