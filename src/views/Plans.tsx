import { BadgeCheck, Building2, Check, Crown, Gift, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { Badge, cx, IconTile, PageHeader, Spinner } from "../components/ui";
import { shortDate } from "../lib/format";
import { buyPlan, startTrial as startServerTrial, type PlanId } from "../lib/payments";
import { FREE_AI_SCANS_PER_DAY, useFarm } from "../lib/store";

const TRIAL_DAYS = 7;

export function Plans() {
  const { tx, plan, setPlan, isPro, user, ai } = useFarm();
  const [busy, setBusy] = useState<PlanId | null>(null);
  const [message, setMessage] = useState<{ tone: "leaf" | "danger"; text: string } | null>(null);
  const trialKey = `kisaansathi:${user.id}:trial-used`;
  const trialUsed = (() => {
    try {
      return localStorage.getItem(trialKey) === "1";
    } catch {
      return false;
    }
  })();

  const offers: { id: PlanId; price: number; per: string; note: string; best?: boolean }[] = [
    { id: "pro-month", price: 49, per: tx("month", "महीना"), note: tx("Try it for one crop cycle stage", "एक महीने के लिए आज़माएं") },
    { id: "pro-season", price: 149, per: tx("season (4 months)", "सीज़न (4 महीने)"), note: tx("Less than one bag of DAP", "एक बोरी DAP से भी कम"), best: true },
    { id: "pro-year", price: 399, per: tx("year", "साल"), note: tx("Kharif + Rabi + Zaid, ₹33/month", "खरीफ़ + रबी + ज़ायद, ₹33/महीना") },
  ];

  async function buy(id: PlanId) {
    setBusy(id);
    setMessage(null);
    try {
      const purchase = await buyPlan(id, { name: user.name, email: user.email });
      setPlan({ tier: "pro", until: purchase.until, paymentId: purchase.paymentId, token: purchase.token });
      setMessage({ tone: "leaf", text: tx(`Payment received. Pro is active until ${shortDate(new Date(purchase.until))}.`, `भुगतान मिल गया। प्रो ${shortDate(new Date(purchase.until))} तक चालू है।`) });
    } catch (error) {
      const text = error instanceof Error ? error.message : String(error);
      if (text !== "dismissed") setMessage({ tone: "danger", text });
    } finally {
      setBusy(null);
    }
  }

  async function startTrial() {
    try {
      localStorage.setItem(trialKey, "1");
    } catch {
      // Storage off: the trial still starts for this session.
    }
    try {
      const trial = await startServerTrial(user.email || user.name);
      setPlan({ tier: "pro", until: trial.until, token: trial.token });
    } catch (error) {
      // No server (offline / phone without a backend): unlock the app's own limits; the server keeps its own.
      if (error instanceof Error && /already started/.test(error.message)) {
        setMessage({ tone: "danger", text: error.message });
        return;
      }
      setPlan({ tier: "pro", until: Date.now() + TRIAL_DAYS * 86400000 });
    }
    setMessage({ tone: "leaf", text: tx(`Your ${TRIAL_DAYS}-day free trial has started.`, `आपका ${TRIAL_DAYS} दिन का मुफ़्त ट्रायल शुरू हो गया।`) });
  }

  const free = [
    tx("Weather, spray windows and irrigation planner", "मौसम, छिड़काव समय और सिंचाई योजना"),
    tx("Fertiliser schedule with dated reminders", "तारीख वाले रिमाइंडर के साथ खाद का शेड्यूल"),
    tx("Live mandi prices and price alerts", "मंडी के ताज़ा भाव और भाव अलर्ट"),
    tx("Scheme matcher and crop insurance calculator", "योजना मिलान और फसल बीमा कैलकुलेटर"),
    tx(`${FREE_AI_SCANS_PER_DAY} AI photo scans a day`, `रोज़ ${FREE_AI_SCANS_PER_DAY} AI फोटो स्कैन`),
    tx("Voice assistant in 10 languages", "10 भाषाओं में आवाज़ सहायक"),
  ];
  const pro = [
    tx("Unlimited AI photo scans and AI advice", "असीमित AI फोटो स्कैन और AI सलाह"),
    tx("Best available AI model first", "सबसे अच्छा AI मॉडल पहले"),
    tx("Printable farm report for bank / KCC loans", "बैंक / KCC लोन के लिए प्रिंट करने लायक खेत रिपोर्ट"),
    tx("Supports free access for farmers who can't pay", "जो किसान भुगतान नहीं कर सकते, उनकी मुफ़्त सेवा में मदद"),
  ];

  return (
    <>
      <PageHeader route="plans" subtitle={tx("Everything a farmer needs every day stays free. Pro removes the AI limits — for less than a cup of chai a week.", "किसान की रोज़ की हर ज़रूरत मुफ़्त रहेगी। प्रो से AI की सीमा हट जाती है — हफ्ते में एक कप चाय से भी कम में।")} />

      {isPro && (
        <p className="mb-5 flex items-center gap-2 rounded-2xl bg-leaf-soft px-4 py-3 text-sm font-semibold text-leaf" role="status">
          <BadgeCheck size={18} /> {tx("Kisaan Sathi Pro is active", "किसान साथी प्रो चालू है")}{plan.until ? ` · ${tx("until", "तक")} ${shortDate(new Date(plan.until))}` : ""}
        </p>
      )}
      {message && <p className={cx("mb-5 rounded-2xl px-4 py-3 text-sm", message.tone === "leaf" ? "bg-leaf-soft text-leaf" : "bg-danger-soft text-danger")} role="status">{message.text}</p>}

      <section className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1fr_1.6fr]">
        <div className="card card-pad">
          <p className="kicker">{tx("Free", "मुफ़्त")}</p>
          <p className="mt-2 text-4xl font-bold">₹0</p>
          <p className="text-sm text-muted">{tx("Forever, for every farmer", "हमेशा, हर किसान के लिए")}</p>
          <ul className="mt-5 space-y-2.5 text-sm">
            {free.map((item) => <li key={item} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-leaf" />{item}</li>)}
          </ul>
        </div>

        <div className="card card-pad border-accent">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="kicker flex items-center gap-2"><Crown size={14} /> {tx("Kisaan Sathi Pro", "किसान साथी प्रो")}</p>
            {!isPro && !trialUsed && <button className="btn-soft" onClick={() => void startTrial()}><Gift size={15} /> {tx(`Try free for ${TRIAL_DAYS} days`, `${TRIAL_DAYS} दिन मुफ़्त आज़माएं`)}</button>}
          </div>
          <ul className="mt-4 grid gap-2.5 text-sm sm:grid-cols-2">
            {pro.map((item) => <li key={item} className="flex gap-2"><Check size={16} className="mt-0.5 shrink-0 text-accent" />{item}</li>)}
          </ul>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {offers.map((offer) => (
              <div key={offer.id} className={cx("flex flex-col rounded-2xl border p-4", offer.best ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                {offer.best && <Badge tone="accent" className="mb-2 self-start">{tx("Most popular", "सबसे लोकप्रिय")}</Badge>}
                <p className="text-3xl font-bold">₹{offer.price}</p>
                <p className="text-xs text-muted">/ {offer.per}</p>
                <p className="mt-2 flex-1 text-xs text-muted">{offer.note}</p>
                <button className={cx("mt-3 w-full", offer.best ? "btn-primary" : "btn-ghost")} onClick={() => void buy(offer.id)} disabled={busy !== null || ai.payments === false}>
                  {busy === offer.id ? <Spinner /> : null} {tx("Pay with UPI / card", "UPI / कार्ड से भुगतान")}
                </button>
              </div>
            ))}
          </div>
          <p className="mt-4 flex items-start gap-2 text-xs text-faint">
            <ShieldCheck size={14} className="mt-0.5 shrink-0" />
            {ai.payments === false
              ? tx("Online payment is not switched on for this server yet (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET). The free trial works.", "इस सर्वर पर ऑनलाइन भुगतान अभी चालू नहीं है (RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET)। मुफ़्त ट्रायल चलता है।")
              : tx("Secure checkout by Razorpay: UPI, RuPay, cards and net banking. We never see your card or UPI PIN.", "Razorpay से सुरक्षित भुगतान: UPI, RuPay, कार्ड और नेट बैंकिंग। हम आपका कार्ड या UPI PIN कभी नहीं देखते।")}
          </p>
        </div>
      </section>

      <section className="mt-5 card card-pad">
        <div className="flex flex-wrap items-start gap-4">
          <IconTile tone="sky" size="lg"><Building2 size={24} /></IconTile>
          <div className="min-w-0 flex-1">
            <p className="kicker flex flex-wrap items-center gap-2">{tx("For FPOs, input dealers, KVKs and banks", "FPO, खाद-बीज विक्रेता, KVK और बैंकों के लिए")} <Badge tone="sky">{tx("Pilot programme", "पायलट कार्यक्रम")}</Badge></p>
            <h2 className="mt-1 text-xl font-bold">{tx("Kisaan Sathi for organisations", "संस्थाओं के लिए किसान साथी")}</h2>
            <p className="mt-2 max-w-3xl text-sm text-muted">
              {tx(
                "Give Pro to every member farmer at ₹20 per farmer per season, with a dashboard of disease outbreaks, sowing progress and input demand across your villages — so you stock the right fertiliser before the rush and send advisories in the farmer's language.",
                "हर सदस्य किसान को ₹20 प्रति किसान प्रति सीज़न में प्रो दें, साथ में गांवों में रोग प्रकोप, बुवाई की प्रगति और खाद-बीज की मांग का डैशबोर्ड — ताकि भीड़ से पहले सही खाद का स्टॉक रहे और किसान की भाषा में सलाह भेजी जा सके।",
              )}
            </p>
          </div>
        </div>
      </section>
    </>
  );
}
