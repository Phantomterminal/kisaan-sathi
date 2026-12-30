import { CheckCircle2, CircleDashed, ExternalLink, FileCheck2, XCircle } from "lucide-react";
import { useState } from "react";
import { AiInsight, Badge, cx, Field, PageHeader, Segmented, type Tone } from "../components/ui";
import { cropByName, LEVEL_HI } from "../lib/crops";
import { stateName } from "../lib/geo";
import { INTERESTS, matchSchemes, type Verdict } from "../lib/schemes";
import { useFarm, type SchemeAnswers } from "../lib/store";

const verdictMeta: Record<Verdict, { label: string; tone: Tone; icon: typeof CheckCircle2 }> = {
  eligible: { label: "Likely eligible", tone: "leaf", icon: CheckCircle2 },
  check: { label: "Check details", tone: "amber", icon: CircleDashed },
  "not-eligible": { label: "Not eligible", tone: "danger", icon: XCircle },
};

function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl bg-surface-2 px-3 py-2.5 text-sm">
      {label}
      <input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export function Schemes() {
  const { profile, updateProfile, totalAcres, tx } = useFarm();
  const verdictLabel = (verdict: Verdict) => tx(verdictMeta[verdict].label, { eligible: "पात्र हो सकते हैं", check: "जानकारी जांचें", "not-eligible": "पात्र नहीं" }[verdict]);
  const answers = profile.scheme;
  const [show, setShow] = useState<"all" | "eligible">("all");
  const [docs, setDocs] = useState<Record<string, boolean>>({});
  const [expanded, setExpanded] = useState<string | null>(null);
  const set = (patch: Partial<SchemeAnswers>) => updateProfile({ scheme: { ...answers, ...patch } });
  const matches = matchSchemes({
    ...answers, stateCode: profile.stateCode, acres: totalAcres, method: profile.method,
    growsHorticulture: profile.crops.some((crop) => cropByName(crop.name).group === "vegetable"),
  });
  const visible = show === "eligible" ? matches.filter((match) => match.verdict === "eligible") : matches;
  const eligibleCount = matches.filter((match) => match.verdict === "eligible").length;

  return (
    <>
      <PageHeader route="schemes" subtitle={tx("Answer a few questions once. Kisaan Sathi checks central and state schemes against your farm and tells you exactly what to keep ready.", "एक बार कुछ सवालों के जवाब दें। किसान साथी केंद्र और राज्य की योजनाएं आपके खेत से मिलाकर बताता है कि कौन से कागज़ तैयार रखने हैं।")} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[360px_1fr]">
        <section className="card card-pad h-fit space-y-4 lg:sticky lg:top-36">
          <p className="kicker">{tx("About you", "आपके बारे में")}</p>
          <p className="rounded-xl bg-surface-2 px-3 py-2 text-sm text-muted">{stateName(profile.stateCode)} · {totalAcres} {tx("acres", "एकड़")} ({(totalAcres * 0.4047).toFixed(2)} ha) {tx("from My Farm", "'मेरा खेत' से")}</p>
          <Field group label={tx("Land", "ज़मीन")}><Segmented size="sm" label="Land ownership" value={answers.ownership} onChange={(ownership) => set({ ownership })} options={[{ value: "owner", label: tx("Own land", "अपनी ज़मीन") }, { value: "tenant", label: tx("Tenant", "किराएदार") }, { value: "landless", label: tx("Sharecropper", "बटाईदार") }]} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={tx("Age", "उम्र")}><input className="input" type="number" min="18" max="100" value={answers.age} onChange={(event) => set({ age: Math.max(18, Math.min(100, Number(event.target.value) || 18)) })} /></Field>
            <Field label={tx("Category", "वर्ग")}><select className="input" value={answers.socialCategory} onChange={(event) => set({ socialCategory: event.target.value as SchemeAnswers["socialCategory"] })}><option value="general">{tx("General", "सामान्य")}</option><option value="obc">OBC</option><option value="sc">SC</option><option value="st">ST</option></select></Field>
          </div>
          <div className="space-y-2">
            <Toggle label={tx("Woman farmer", "महिला किसान")} checked={answers.woman} onChange={(woman) => set({ woman })} />
            <Toggle label={tx("Pay income tax", "आयकर देते हैं")} checked={answers.incomeTaxPayer} onChange={(incomeTaxPayer) => set({ incomeTaxPayer })} />
            <Toggle label={tx("Government employee / pensioner", "सरकारी कर्मचारी / पेंशनभोगी")} checked={answers.govtEmployee} onChange={(govtEmployee) => set({ govtEmployee })} />
            <Toggle label={tx("Already have a Kisan Credit Card", "पहले से किसान क्रेडिट कार्ड है")} checked={answers.hasKcc} onChange={(hasKcc) => set({ hasKcc })} />
          </div>
          <div>
            <p className="field">{tx("What do you need?", "आपको क्या चाहिए?")}</p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {INTERESTS.map((interest) => {
                const active = answers.interests.includes(interest.id);
                return (
                  <button key={interest.id} aria-pressed={active} onClick={() => set({ interests: active ? answers.interests.filter((id) => id !== interest.id) : [...answers.interests, interest.id] })} className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition", active ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface-2 text-muted hover:text-ink")}>
                    {tx(interest.label, interest.labelHi)}
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-lg font-semibold"><span className="text-accent">{eligibleCount}</span> {tx(`schemes you likely qualify for · ${matches.length} checked`, `योजनाओं के आप पात्र हो सकते हैं · ${matches.length} जांची गईं`)}</p>
            <Segmented size="sm" label="Filter schemes" value={show} onChange={setShow} options={[{ value: "all", label: tx("All", "सभी") }, { value: "eligible", label: tx("Eligible only", "केवल पात्र") }]} />
          </div>
          {visible.map(({ scheme, verdict, reasons }) => {
            const meta = verdictMeta[verdict];
            const Icon = meta.icon;
            const isOpen = expanded === scheme.id;
            const ready = scheme.documents.filter((doc) => docs[`${scheme.id}:${doc}`]).length;
            return (
              <article key={scheme.id} className={cx("card card-pad", verdict === "not-eligible" && "opacity-70")}>
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap gap-1.5"><Badge tone={meta.tone}><Icon size={12} /> {verdictLabel(verdict)}</Badge><Badge tone="sky">{tx(scheme.level, LEVEL_HI[scheme.level] ?? scheme.level)}</Badge></div>
                    <h3 className="mt-2 text-xl font-bold tracking-tight">{scheme.name}</h3>
                    <p className="text-sm text-muted">{scheme.short}</p>
                  </div>
                  <a href={scheme.url} target="_blank" rel="noopener noreferrer" className="btn-ghost">{tx("Official portal", "आधिकारिक पोर्टल")} <ExternalLink size={14} /></a>
                </div>
                <p className="mt-3 leading-relaxed">{scheme.benefit}</p>
                <ul className="mt-3 flex flex-wrap gap-2">{reasons.map((reason) => <li key={reason} className="chip">{reason}</li>)}</ul>
                <button className="mt-4 text-sm font-semibold text-accent" onClick={() => setExpanded(isOpen ? null : scheme.id)} aria-expanded={isOpen}>
                  {tx(`${isOpen ? "Hide" : "Show"} documents & how to apply (${ready}/${scheme.documents.length} ready)`, `कागज़ात और आवेदन का तरीका ${isOpen ? "छिपाएं" : "देखें"} (${ready}/${scheme.documents.length} तैयार)`)}
                </button>
                {isOpen && (
                  <div className="mt-3 grid gap-4 rounded-2xl bg-surface-2 p-4 sm:grid-cols-2">
                    <div>
                      <p className="stat-label">{tx("Keep ready", "तैयार रखें")}</p>
                      <ul className="mt-2 space-y-1.5">
                        {scheme.documents.map((doc) => {
                          const key = `${scheme.id}:${doc}`;
                          return <li key={doc}><label className="flex items-center gap-2 text-sm"><input type="checkbox" className="accent-[var(--accent)]" checked={Boolean(docs[key])} onChange={(event) => setDocs({ ...docs, [key]: event.target.checked })} />{doc}</label></li>;
                        })}
                      </ul>
                    </div>
                    <div>
                      <p className="stat-label">{tx("How to apply", "आवेदन कैसे करें")}</p>
                      <p className="mt-2 flex gap-2 text-sm"><FileCheck2 size={15} className="mt-0.5 shrink-0 text-leaf" />{scheme.apply}</p>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
          <p className="text-xs text-faint">{tx("Eligibility shown here is a guide based on published rules. Benefits and windows change — always confirm on the official portal or at your Common Service Centre.", "यहां दिखाई पात्रता प्रकाशित नियमों पर आधारित मार्गदर्शन है। लाभ और समय-सीमा बदलती रहती है — हमेशा आधिकारिक पोर्टल या जन सेवा केंद्र पर पुष्टि करें।")}</p>
          <AiInsight
            topic="schemes"
            data={() => ({ state: stateName(profile.stateCode), acres: totalAcres, answers, matches: matches.map((match) => ({ scheme: match.scheme.name, verdict: match.verdict, reasons: match.reasons })) })}
            fallback={() => matches.filter((match) => match.verdict === "eligible").slice(0, 4).map((match, index) => `${index + 1}. ${match.scheme.name}: ${match.scheme.apply}`)}
          />
        </div>
      </div>
    </>
  );
}
