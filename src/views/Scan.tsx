import { AnimatePresence, motion } from "framer-motion";
import { Bot, Camera, CameraOff, FlaskConical, ImageUp, Leaf, ShieldCheck, Sprout, Trash2, Zap } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { useBot } from "../components/bot";
import { Badge, cx, EmptyState, Field, IconTile, Meter, PageHeader, Segmented, Spinner, type Tone } from "../components/ui";
import { CROP_NAMES } from "../lib/crops";
import { round, timeAgo } from "../lib/format";
import { voiceLanguage } from "../lib/i18n";
import { FREE_AI_SCANS_PER_DAY, useFarm } from "../lib/store";
import { sprayPlan, type Product } from "../lib/treatments";
import { analysePhoto, AUTO_CROP, sampleImage, type ScanMode, type ScanResult } from "../lib/vision";

const severityTone: Record<ScanResult["severity"], Tone> = { none: "leaf", low: "sky", moderate: "amber", high: "danger" };
const samples = [
  { kind: "blight" as const, label: "Spotted leaf", hi: "धब्बेदार पत्ती", mode: "disease" as ScanMode },
  { kind: "yellowing" as const, label: "Yellowing leaf", hi: "पीली पत्ती", mode: "disease" as ScanMode },
  { kind: "healthy" as const, label: "Healthy leaf", hi: "स्वस्थ पत्ती", mode: "disease" as ScanMode },
  { kind: "weeds" as const, label: "Weedy patch", hi: "खरपतवार वाली जगह", mode: "weed" as ScanMode },
];

function LiveCamera({ onCapture, onClose }: { onCapture: (blob: Blob) => void; onClose: () => void }) {
  const { tx } = useFarm();
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let stream: MediaStream | null = null;
    if (!navigator.mediaDevices?.getUserMedia) {
      setError(tx("Live camera isn't available here. Use “Upload photo” — on phones it opens the camera.", "यहां लाइव कैमरा उपलब्ध नहीं है। “फोटो अपलोड करें” दबाएं — फ़ोन पर यह कैमरा खोलता है।"));
      return;
    }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false })
      .then((media) => {
        stream = media;
        if (video.current) {
          video.current.srcObject = media;
          video.current.play().catch(() => undefined); // interrupted when the camera is closed mid-start
        }
      })
      .catch((reason: Error) => setError(reason.name === "NotAllowedError" ? tx("Camera permission was denied. Allow it in browser settings or upload a photo.", "कैमरे की अनुमति नहीं मिली। ब्राउज़र सेटिंग में अनुमति दें या फोटो अपलोड करें।") : tx("No camera could be opened. Upload a photo instead.", "कैमरा नहीं खुला। फोटो अपलोड करें।")));
    return () => stream?.getTracks().forEach((track) => track.stop());
    // Opens the camera once; the error text language is fixed at that moment.
  }, []);
  function capture() {
    const element = video.current;
    if (!element || !element.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = element.videoWidth;
    canvas.height = element.videoHeight;
    canvas.getContext("2d")?.drawImage(element, 0, 0);
    canvas.toBlob((blob) => blob && onCapture(blob), "image/jpeg", 0.9);
  }
  return (
    <div className="relative overflow-hidden rounded-[18px] bg-black">
      {error ? (
        <div className="flex aspect-[4/3] flex-col items-center justify-center gap-3 p-6 text-center text-sm text-white/80"><CameraOff size={28} />{error}</div>
      ) : (
        <video ref={video} playsInline muted className="aspect-[4/3] w-full object-cover" aria-label="Live camera preview" />
      )}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-center gap-3 bg-gradient-to-t from-black/70 to-transparent p-4">
        <button className="btn-ghost border-white/30 text-white hover:bg-white/10" onClick={onClose}>{tx("Close", "बंद करें")}</button>
        {!error && <button className="inline-flex h-14 w-14 items-center justify-center rounded-full border-4 border-white bg-accent" onClick={capture} aria-label="Capture photo"><Camera size={20} className="text-accent-ink" /></button>}
      </div>
    </div>
  );
}

function ProductRow({ product, active, onSelect }: { product: Product; active: boolean; onSelect: () => void }) {
  return (
    <button onClick={onSelect} className={cx("w-full rounded-2xl border p-3 text-left transition", active ? "border-accent bg-accent-soft" : "border-line bg-surface-2 hover:border-line-strong")}>
      <div className="flex items-start justify-between gap-3">
        <p className="font-semibold">{product.name}</p>
        <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs font-bold">{product.doseText}</span>
      </div>
      <p className="mt-1 text-xs text-muted">{product.note}</p>
    </button>
  );
}

function Treatment({ result }: { result: ScanResult }) {
  const { profile, tx } = useFarm();
  const [tab, setTab] = useState<"organic" | "chemical">(result.organic.length ? "organic" : "chemical");
  const products = tab === "organic" ? result.organic : result.chemical;
  const [selected, setSelected] = useState(0);
  const cropAcres = profile.crops.find((crop) => crop.name === result.crop)?.acres ?? 1;
  const [acres, setAcres] = useState(cropAcres);
  const [water, setWater] = useState(result.mode === "weed" ? 150 : 200);
  useEffect(() => setSelected(0), [tab]);
  const product = products[selected];
  const plan = product?.dose ? sprayPlan(product.dose, acres, water) : null;
  if (!result.organic.length && !result.chemical.length) return null;
  return (
    <div className="mt-5 border-t border-line pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="kicker">{tx("Treatment logic", "इलाज")}</p>
        <Segmented size="sm" label="Treatment type" value={tab} onChange={setTab} options={[{ value: "organic", label: <span className="inline-flex items-center gap-1"><Leaf size={12} /> {tx("Organic", "जैविक")}</span> }, { value: "chemical", label: <span className="inline-flex items-center gap-1"><FlaskConical size={12} /> {tx("Chemical", "रासायनिक")}</span> }]} />
      </div>
      <div className="mt-3 space-y-2">
        {products.length ? products.map((item, index) => <ProductRow key={item.name} product={item} active={index === selected} onSelect={() => setSelected(index)} />) : <p className="text-sm text-muted">{tx(`No ${tab} option listed for this condition.`, `इस समस्या के लिए कोई ${tab === "organic" ? "जैविक" : "रासायनिक"} उपाय नहीं है।`)}</p>}
      </div>
      {product && (
        <div className="mt-4 rounded-2xl bg-surface-2 p-4">
          <p className="text-sm font-semibold">{tx("Spray calculator · 16 L knapsack", "छिड़काव कैलकुलेटर · 16 लीटर टंकी")}</p>
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Field label={tx("Area (acres)", "रकबा (एकड़)")}><input className="input" type="number" min="0.1" step="0.1" value={acres} onChange={(event) => setAcres(Math.max(0.1, Number(event.target.value) || 0.1))} /></Field>
            <Field label={tx("Water per acre (L)", "पानी प्रति एकड़ (लीटर)")}><input className="input" type="number" min="50" step="10" value={water} onChange={(event) => setWater(Math.max(50, Number(event.target.value) || 50))} /></Field>
          </div>
          {plan ? (
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-surface p-3"><p className="text-lg font-bold">{round(plan.total, 1)} {product.dose!.unit}</p><p className="text-[11px] text-muted">{tx("total product", "कुल दवा")}</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-lg font-bold">{plan.tanks}</p><p className="text-[11px] text-muted">{tx("tank loads", "टंकी")}</p></div>
              <div className="rounded-xl bg-surface p-3"><p className="text-lg font-bold">{round(plan.perTank, 1)} {product.dose!.unit}</p><p className="text-[11px] text-muted">{tx("per tank", "प्रति टंकी")}</p></div>
            </div>
          ) : <p className="mt-3 text-xs text-muted">{tx("This option is a field practice — no product quantity to calculate.", "यह खेत में करने का तरीका है — इसमें दवा की मात्रा नहीं है।")}</p>}
          <p className="mt-3 flex items-start gap-1.5 text-[11px] text-faint"><ShieldCheck size={12} className="mt-0.5 shrink-0" /> {tx("Read the product label, wear gloves and a mask, and respect the pre-harvest interval.", "दवा का लेबल पढ़ें, दस्ताने और मास्क पहनें, और कटाई से पहले की तय अवधि का पालन करें।")}</p>
        </div>
      )}
    </div>
  );
}

export function Scan() {
  const { profile, settings, addScan, scans, clearScans, isPro, aiScansToday, countAiScan, ai, navigate, tx } = useFarm();
  const aiAllowed = isPro || aiScansToday < FREE_AI_SCANS_PER_DAY;
  const { setOpen, send } = useBot();
  const [mode, setMode] = useState<ScanMode>("disease");
  // Default to auto-detect: pre-selecting the farm's first crop made every scan come back as that crop.
  const [crop, setCrop] = useState(AUTO_CROP);
  const [camera, setCamera] = useState(false);
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(scans[0] ?? null);
  const resultPanel = useRef<HTMLElement>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const request = useRef(0);

  useEffect(() => () => {
    if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
  }, [preview]);

  async function analyse(blob: Blob, scanMode = mode) {
    const id = ++request.current;
    setCamera(false);
    setError("");
    setBusy(true);
    setResult(null);
    setPreview(URL.createObjectURL(blob));
    // On phones and narrow windows the result panel sits below the upload box: bring it into view.
    requestAnimationFrame(() => {
      const panel = resultPanel.current;
      if (panel && panel.getBoundingClientRect().top > window.innerHeight * 0.6) panel.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    try {
      const scan = await analysePhoto(blob, scanMode, crop, voiceLanguage(settings.voice).name, aiAllowed);
      if (id !== request.current) return;
      if (scan.source.endsWith("vision")) countAiScan();
      setResult(scan);
      addScan(scan);
    } catch {
      if (id === request.current) setError("This file could not be read as an image. Try a JPG or PNG photo.");
    } finally {
      if (id === request.current) setBusy(false);
    }
  }

  function acceptFile(file?: File | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file (JPG, PNG or WebP).");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      setError("That photo is larger than 15 MB. Please choose a smaller one.");
      return;
    }
    void analyse(file);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    acceptFile(event.dataTransfer.files[0]);
  }

  return (
    <>
      <PageHeader route="scan" subtitle={tx("Point your camera at a leaf or a weedy patch. AI vision identifies the problem; the treatment logic turns it into an exact spray plan.", "पत्ती या खरपतवार वाली जगह की फोटो लें। AI समस्या पहचानता है और ठीक-ठीक छिड़काव की योजना बताता है।")} />
      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1fr_1.1fr]">
        <section className="card card-pad space-y-5">
          <div className="flex flex-wrap items-end gap-3">
            <Segmented label="Scan mode" value={mode} onChange={setMode} options={[{ value: "disease", label: tx("Disease & pests", "रोग और कीट") }, { value: "weed", label: tx("Weed ID", "खरपतवार पहचान") }]} />
            <Field label="Crop in the photo">
              <select className="input py-2" value={crop} onChange={(event) => setCrop(event.target.value)}>
                <option value={AUTO_CROP}>{tx("Not sure — detect from photo", "पता नहीं — फोटो से पहचानें")}</option>
                {profile.crops.length > 0 && (
                  <optgroup label={tx("My crops", "मेरी फसलें")}>{[...new Set(profile.crops.map((entry) => entry.name))].map((name) => <option key={`mine-${name}`} value={name}>{name}</option>)}</optgroup>
                )}
                <optgroup label={tx("All crops", "सभी फसलें")}>{CROP_NAMES.map((name) => <option key={name}>{name}</option>)}</optgroup>
              </select>
            </Field>
          </div>

          {camera ? (
            <LiveCamera onCapture={(blob) => void analyse(blob)} onClose={() => setCamera(false)} />
          ) : (
            <div
              role="button"
              tabIndex={0}
              aria-label="Upload or drop a crop photo"
              onClick={() => fileInput.current?.click()}
              onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && fileInput.current?.click()}
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cx("flex aspect-[4/3] cursor-pointer flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed text-center transition", dragging ? "border-accent bg-accent-soft" : "border-line-strong bg-surface-2 hover:border-accent")}
            >
              <IconTile tone="accent" size="lg"><ImageUp size={26} /></IconTile>
              <p className="text-lg font-semibold">{tx("Drop a photo or tap to upload", "फोटो डालें या अपलोड के लिए दबाएं")}</p>
              <p className="max-w-xs text-sm text-muted">{tx("One leaf, in daylight, filling the frame works best.", "दिन की रोशनी में एक पत्ती, पूरी फ्रेम में — सबसे अच्छा नतीजा।")}</p>
            </div>
          )}
          <input ref={fileInput} type="file" accept="image/*" capture="environment" hidden onChange={(event) => { acceptFile(event.target.files?.[0]); event.target.value = ""; }} data-testid="scan-file" />

          <div className="flex flex-wrap gap-2">
            <button className="btn-primary" onClick={() => setCamera(true)} disabled={camera}><Camera size={16} /> {tx("Live camera", "लाइव कैमरा")}</button>
            <button className="btn-ghost" onClick={() => fileInput.current?.click()}><ImageUp size={16} /> {tx("Upload photo", "फोटो अपलोड करें")}</button>
          </div>

          <div>
            <p className="stat-label">{tx("Try a sample", "नमूना आज़माएं")}</p>
            <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {samples.map((sample) => (
                <button key={sample.kind} className="chip justify-center py-2 hover:text-ink" onClick={async () => { setMode(sample.mode); void analyse(await sampleImage(sample.kind), sample.mode); }}>
                  {tx(sample.label, sample.hi)}
                </button>
              ))}
            </div>
          </div>
          {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
          {ai.available && !isPro && (
            <p className={cx("flex flex-wrap items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs", aiAllowed ? "bg-surface-2 text-muted" : "bg-amber-soft text-amber")}>
              <span>{aiAllowed
                ? tx(`${FREE_AI_SCANS_PER_DAY - aiScansToday} of ${FREE_AI_SCANS_PER_DAY} free AI scans left today`, `आज ${FREE_AI_SCANS_PER_DAY} में से ${FREE_AI_SCANS_PER_DAY - aiScansToday} मुफ़्त AI स्कैन बचे हैं`)
                : tx("Free AI scans used up for today — scans now use the on-device check.", "आज के मुफ़्त AI स्कैन खत्म — अब ऑन-डिवाइस जांच होगी।")}</span>
              <button className="font-semibold text-accent" onClick={() => navigate("plans")}>{tx("Unlimited with Pro →", "प्रो में असीमित →")}</button>
            </p>
          )}
        </section>

        <section ref={resultPanel} className="card card-pad scroll-mt-28" aria-live="polite">
          {busy ? (
            <div className="flex flex-col items-center gap-4 py-6">
              <div className="scan-sweep relative overflow-hidden rounded-[18px]">
                {preview && <img src={preview} alt="Photo being analysed" className="max-h-72 rounded-[18px] object-cover" />}
              </div>
              <p className="flex items-center gap-2 text-muted"><Spinner /> {mode === "weed" ? tx("Analysing weeds…", "खरपतवार की जांच हो रही है…") : tx("Analysing crop health…", "फसल की सेहत जांची जा रही है…")}</p>
            </div>
          ) : result ? (
            <AnimatePresence mode="wait">
              <motion.div key={result.id} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
                <div className="flex gap-4">
                  <img src={result.thumb} alt="Scanned crop" className="h-24 w-24 shrink-0 rounded-2xl object-cover sm:h-28 sm:w-28" />
                  <div className="min-w-0">
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={severityTone[result.severity]}>{result.healthy ? tx("Healthy", "स्वस्थ") : tx(`${result.severity} severity`, ({ none: "कोई नहीं", low: "हल्का", moderate: "मध्यम", high: "गंभीर" } as const)[result.severity])}</Badge>
                      <Badge tone="sky">{result.source}</Badge>
                      {result.weedType && <Badge tone="amber">{result.weedType}</Badge>}
                    </div>
                    <h2 className="mt-2 text-2xl font-bold leading-tight tracking-tight">{result.title}</h2>
                    <p className="text-sm text-muted">{result.localName} · {result.subject}</p>
                  </div>
                </div>
                <div className="mt-4">
                  <div className="mb-1.5 flex justify-between text-xs text-muted"><span>{tx("Confidence", "भरोसा")}</span><b className="text-ink">{result.confidence}%</b></div>
                  <Meter value={result.confidence} tone={result.confidence >= 75 ? "leaf" : result.confidence >= 50 ? "amber" : "danger"} label="Diagnosis confidence" />
                </div>
                <dl className="mt-4 space-y-3 text-sm">
                  <div><dt className="stat-label">{tx("What we see", "क्या दिख रहा है")}</dt><dd className="mt-1 leading-relaxed">{result.symptoms}</dd></div>
                  <div><dt className="stat-label">{tx("Likely cause", "संभावित कारण")}</dt><dd className="mt-1 leading-relaxed text-muted">{result.cause}</dd></div>
                </dl>
                {result.note && <p className="mt-3 flex items-start gap-1.5 rounded-xl bg-surface-2 px-3 py-2 text-xs text-muted"><Zap size={12} className="mt-0.5 shrink-0 text-amber" /> {result.note}</p>}
                <Treatment key={result.id} result={result} />
                {result.prevention.length > 0 && (
                  <div className="mt-5">
                    <p className="stat-label">{tx("Prevent it next time", "अगली बार कैसे बचें")}</p>
                    <ul className="mt-2 space-y-1.5 text-sm">{result.prevention.map((item) => <li key={item} className="flex gap-2"><Sprout size={14} className="mt-0.5 shrink-0 text-leaf" />{item}</li>)}</ul>
                  </div>
                )}
                <button className="btn-soft mt-5 w-full" onClick={() => { setOpen(true); void send(`My ${result.crop} scan shows "${result.title}" (${result.severity} severity). What should I do this week?`); }}>
                  <Bot size={16} /> {tx("Ask Kisaan Sathi Bot about this", "इस बारे में किसान साथी से पूछें")}
                </button>
              </motion.div>
            </AnimatePresence>
          ) : (
            <EmptyState icon={<Leaf size={22} />} title={tx("No scan yet", "अभी कोई स्कैन नहीं")} detail={tx("Take or upload a photo, or try one of the samples, to see the diagnosis and treatment plan here.", "फोटो लें या अपलोड करें, या कोई नमूना आज़माएं — रोग और इलाज यहां दिखेगा।")} />
          )}
        </section>
      </div>

      <section className="mt-5 card card-pad">
        <div className="flex items-center justify-between">
          <div><p className="kicker">{tx("History", "इतिहास")}</p><h2 className="mt-1 text-xl font-bold">{tx("Recent scans", "पिछले स्कैन")}</h2></div>
          {scans.length > 0 && <button className="btn-ghost" onClick={() => { clearScans(); setResult(null); }}><Trash2 size={15} /> {tx("Clear", "मिटाएं")}</button>}
        </div>
        {scans.length ? (
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
            {scans.map((scan) => (
              <button key={scan.id} onClick={() => setResult(scan)} className={cx("overflow-hidden rounded-2xl border text-left", result?.id === scan.id ? "border-accent" : "border-line")}>
                <img src={scan.thumb} alt="" className="aspect-square w-full object-cover" />
                <div className="p-2.5">
                  <p className="truncate text-sm font-semibold">{scan.title}</p>
                  <p className="text-[11px] text-muted">{scan.crop} · {timeAgo(scan.time)}</p>
                </div>
              </button>
            ))}
          </div>
        ) : <p className="mt-3 text-sm text-muted">{tx("Your scans are saved on this device so you can track a problem over time.", "आपके स्कैन इसी फ़ोन में सहेजे जाते हैं, ताकि समस्या पर नज़र रख सकें।")}</p>}
      </section>
    </>
  );
}
