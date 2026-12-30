import {
  BadgeCheck, Banknote, Camera, CheckCircle2, Clock, Crosshair, Eye, EyeOff, FileUp, IndianRupee, Landmark, Leaf, Package, Pencil, Plus, ShieldCheck,
  Store, Trash2, Truck, UserRound,
} from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Badge, cx, Field, IconTile, PageHeader, Segmented, Spinner } from "../components/ui";
import { CROPS, cropByName, type CropGroup } from "../lib/crops";
import { isoDate, readStore, rupees, shortDate, writeStore } from "../lib/format";
import { loadMarket } from "../lib/market";
import { currentPosition, stateName } from "../lib/geo";
import { useFarm } from "../lib/store";
import { COMMISSION, market, useMarketKind } from "../market/api";
import { aadhaarProblem, IFSC_PATTERN, kycReference, lookupIfsc, maskAadhaar, maskAccount, namesMatch } from "../market/kyc";
import { bandPosition, mspPerUnit, priceBand, roundPrice, validatePricing, wholesaleQty } from "../market/pricing";
import { CropImage } from "../market/CropImage";
import { MapPicker } from "../market/MapPicker";
import type { Category, Listing, OrganicClaim, Order, PriceSlab, SaleUnit, SellerKyc, SellerProfile } from "../market/types";
import { shrinkPhoto } from "../market/photo";

const EMOJI: Record<string, string> = {
  Wheat: "🌾", Paddy: "🌾", Maize: "🌽", Soybean: "🫘", Cotton: "☁️", Chickpea: "🫘", Mustard: "🌼", "Pigeon pea": "🫘", Moong: "🫛", Groundnut: "🥜",
  Sugarcane: "🎋", Tomato: "🍅", Onion: "🧅", Potato: "🥔", "Pearl millet": "🌾", Sorghum: "🌾", Chilli: "🌶️", Brinjal: "🍆", Okra: "🫛",
};
const CATEGORY: Record<CropGroup, Category> = { vegetable: "vegetables", cereal: "grains", millet: "grains", pulse: "pulses", oilseed: "other", fibre: "other", cane: "other" };
const UNITS: SaleUnit[] = ["kg", "quintal", "dozen", "bunch", "litre", "piece"];

/** One seller id per device and farmer account; the server ties it to a secret key. */
export function useSellerId() {
  const { user } = useFarm();
  const key = `kisaansathi:${user.id}:seller-id`;
  const [id] = useState(() => {
    const existing = readStore<string | null>(key, null);
    if (existing) return existing;
    const created = `fs-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    writeStore(key, created);
    return created;
  });
  return id;
}

export const emptyKyc: SellerKyc = { aadhaar: { status: "none" }, bank: { status: "none" }, landRecord: { status: "none" } };

function Step({ n, title, done, children }: { n: number; title: string; done: boolean; children: ReactNode }) {
  return (
    <section className={cx("card card-pad", done && "border-leaf/40")}>
      <p className="flex items-center gap-2 font-bold">
        <span className={cx("inline-flex h-7 w-7 items-center justify-center rounded-full text-sm", done ? "bg-leaf text-white" : "bg-surface-3")}>{done ? <CheckCircle2 size={16} /> : n}</span>
        {title}
      </p>
      <div className="mt-4">{children}</div>
    </section>
  );
}

/** Seller onboarding: profile, Aadhaar e-KYC, bank account, land record, optional organic certificate. */
export function Kyc({ seller, onSaved }: { seller: SellerProfile; onSaved: (seller: SellerProfile) => void }) {
  const { tx } = useFarm();
  const [draft, setDraft] = useState(seller);
  const [aadhaar, setAadhaar] = useState("");
  const [consent, setConsent] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [otp, setOtp] = useState("");
  /**
   * Stands in for the OTP UIDAI would SMS to the Aadhaar-linked mobile.
   * Real e-KYC can only be done by a UIDAI-registered AUA/KUA; until that
   * licence is in place the code is generated here and shown on screen, so the
   * step is visibly a simulation rather than a fixed password.
   */
  const [demoOtp, setDemoOtp] = useState("");
  const [bank, setBank] = useState({ holder: seller.kyc.bank.holder ?? seller.name, account: "", confirm: "", ifsc: seller.kyc.bank.ifsc ?? "" });
  const [ifscInfo, setIfscInfo] = useState<{ bank: string; branch: string; city: string } | null>(null);
  const [showAccount, setShowAccount] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setIfscInfo(null);
    if (IFSC_PATTERN.test(bank.ifsc)) void lookupIfsc(bank.ifsc).then(setIfscInfo);
  }, [bank.ifsc]);

  async function save(next: SellerProfile) {
    setBusy(true);
    setError("");
    try {
      const saved = await market.saveSeller({ ...next, createdAt: next.createdAt || new Date().toISOString() });
      setDraft(saved);
      onSaved(saved);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  }

  function verifyAadhaar(event: FormEvent) {
    event.preventDefault();
    const problem = aadhaarProblem(aadhaar);
    if (problem) return setError(problem);
    if (!consent) return setError(tx("Please give consent for e-KYC.", "कृपया e-KYC के लिए सहमति दें।"));
    if (!otpSent) {
      setDemoOtp(String(Math.floor(100000 + Math.random() * 900000)));
      setOtpSent(true);
      setError("");
      return;
    }
    if (otp !== demoOtp) return setError(tx("That OTP doesn't match.", "OTP सही नहीं है।"));
    void save({ ...draft, kyc: { ...draft.kyc, aadhaar: { status: "verified", masked: maskAadhaar(aadhaar), reference: kycReference() } } });
    setAadhaar("");
    setOtp("");
  }

  function verifyBank(event: FormEvent) {
    event.preventDefault();
    if (!/^\d{9,18}$/.test(bank.account)) return setError(tx("Account numbers have 9–18 digits.", "खाता संख्या 9–18 अंकों की होती है।"));
    if (bank.account !== bank.confirm) return setError(tx("The two account numbers don't match.", "दोनों खाता संख्या मेल नहीं खातीं।"));
    if (!IFSC_PATTERN.test(bank.ifsc)) return setError(tx("Enter a valid IFSC, e.g. SBIN0001234.", "सही IFSC डालें, जैसे SBIN0001234।"));
    if (!ifscInfo) return setError(tx("We couldn't find that IFSC. Check it on your passbook.", "यह IFSC नहीं मिला। पासबुक में देखें।"));
    if (!namesMatch(bank.holder, draft.name)) return setError(tx("The account holder name must match your name for payouts.", "भुगतान के लिए खाताधारक का नाम आपके नाम से मेल खाना चाहिए।"));
    void save({ ...draft, kyc: { ...draft.kyc, bank: { status: "verified", holder: bank.holder.trim(), maskedAccount: maskAccount(bank.account), ifsc: bank.ifsc, bankName: ifscInfo.bank, branch: `${ifscInfo.branch}, ${ifscInfo.city}` } } });
    setBank({ ...bank, account: "", confirm: "" });
  }

  const k = draft.kyc;
  return (
    <div className="space-y-4">
      <Step n={1} title={tx("Seller profile", "विक्रेता प्रोफ़ाइल")} done={Boolean(seller.createdAt && seller.phone)}>
        <form className="grid gap-3 sm:grid-cols-2" onSubmit={(event) => { event.preventDefault(); void save(draft); }}>
          <Field label={tx("Full name (as on Aadhaar)", "पूरा नाम (आधार के अनुसार)")}><input className="input" required value={draft.name} onChange={(event) => setDraft({ ...draft, name: event.target.value })} /></Field>
          <Field label={tx("Mobile number", "मोबाइल नंबर")}><input className="input" required inputMode="tel" value={draft.phone} onChange={(event) => setDraft({ ...draft, phone: event.target.value.replace(/\D/g, "").slice(-10) })} aria-label="Seller mobile number" /></Field>
          <Field label={tx("Village", "गांव")}><input className="input" required value={draft.village} onChange={(event) => setDraft({ ...draft, village: event.target.value })} /></Field>
          <Field label={tx("FPO / group (optional)", "FPO / समूह (वैकल्पिक)")}><input className="input" value={draft.fpo ?? ""} onChange={(event) => setDraft({ ...draft, fpo: event.target.value || undefined })} /></Field>
          <Field label={tx("Tell buyers about your farm (optional)", "खरीदारों को अपने खेत के बारे में बताएं (वैकल्पिक)")}><textarea className="input min-h-16 sm:col-span-2" value={draft.story ?? ""} onChange={(event) => setDraft({ ...draft, story: event.target.value || undefined })} /></Field>
          <div className="text-xs text-muted sm:col-span-2">
            <p className="field mb-1.5">{tx("Exact farm location — tap the map or drag the pin", "खेत की सटीक जगह — नक्शे पर टैप करें या पिन खिसकाएं")}</p>
            <MapPicker kind="farm" label="Farm location map" value={draft.location} onChange={(location) => setDraft((current) => ({ ...current, location }))} />
            <p className="mt-1.5">{draft.district}, {stateName(draft.stateCode)} · {draft.location.lat.toFixed(5)}, {draft.location.lon.toFixed(5)}</p>
            <button type="button" className="mt-1 inline-flex items-center gap-1 font-semibold text-accent" onClick={async () => {
              try {
                const position = await currentPosition();
                setDraft((current) => ({ ...current, location: { lat: position.lat, lon: position.lon } }));
              } catch (problem) {
                setError(problem instanceof Error ? problem.message : "Could not read GPS.");
              }
            }}><Crosshair size={12} /> {tx("Use GPS for my exact farm location", "खेत की सटीक जीपीएस लोकेशन लें")}</button>
            <p className="mt-1">{tx("Household buyers within 20 km of this point see your produce; wholesale buyers see it from anywhere.", "इस जगह से 20 किमी के घरेलू खरीदार आपकी उपज देखेंगे; थोक खरीदार कहीं से भी।")}</p>
          </div>
          <button className="btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : null} {tx("Save profile", "प्रोफ़ाइल सहेजें")}</button>
        </form>
      </Step>

      <Step n={2} title={tx("Aadhaar e-KYC", "आधार e-KYC")} done={k.aadhaar.status === "verified"}>
        {k.aadhaar.status === "verified" ? (
          <p className="flex items-center gap-2 text-sm text-leaf"><BadgeCheck size={16} /> {tx("Verified", "सत्यापित")} · {k.aadhaar.masked} · {k.aadhaar.reference}</p>
        ) : !seller.createdAt ? <p className="text-sm text-muted">{tx("Save your profile first.", "पहले प्रोफ़ाइल सहेजें।")}</p> : (
          <form className="space-y-3" onSubmit={verifyAadhaar}>
            <Field label={tx("Aadhaar number", "आधार नंबर")}><input className="input font-mono tracking-widest" inputMode="numeric" autoComplete="off" maxLength={14} value={aadhaar} onChange={(event) => setAadhaar(event.target.value.replace(/[^\d ]/g, ""))} aria-label="Aadhaar number" /></Field>
            <label className="flex items-start gap-2 text-xs text-muted"><input type="checkbox" className="mt-0.5 h-4 w-4 accent-[var(--accent)]" checked={consent} onChange={(event) => setConsent(event.target.checked)} /> {tx("I consent to Aadhaar-based e-KYC to verify my identity for selling on Kisaan Bazaar. Only a masked number is stored.", "मैं Kisaan Bazaar पर बिक्री के लिए पहचान सत्यापन हेतु आधार e-KYC की सहमति देता/देती हूँ। केवल छिपा हुआ नंबर रखा जाता है।")}</label>
            {otpSent && (
              <>
                <div className="rounded-xl bg-amber-soft px-3 py-2 text-xs text-amber">
                  <p className="font-bold uppercase tracking-wide">{tx("Simulated verification", "नकली सत्यापन")}</p>
                  <p className="mt-1">
                    {tx("Not connected to UIDAI. Your code for this attempt is ", "UIDAI से नहीं जुड़ा। इस बार आपका कोड ")}
                    <b className="font-mono text-sm tracking-widest" data-testid="demo-otp">{demoOtp}</b>
                    {tx(".", " है।")}
                  </p>
                  <p className="mt-1 opacity-90">
                    {tx("Real Aadhaar e-KYC may only be performed by a UIDAI-registered AUA/KUA. We have applied but do not hold that licence yet, so no Aadhaar number is ever sent anywhere — only the last 4 digits are stored.",
                        "असली आधार e-KYC केवल UIDAI-पंजीकृत AUA/KUA ही कर सकता है। हमारे पास यह लाइसेंस अभी नहीं है, इसलिए आधार नंबर कहीं नहीं भेजा जाता — केवल आखिरी 4 अंक सहेजे जाते हैं।")}
                  </p>
                </div>
                <Field label="OTP"><input className="input w-40 font-mono tracking-widest" inputMode="numeric" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} aria-label="Aadhaar OTP" /></Field>
              </>
            )}
            <button className="btn-primary" disabled={busy}>{busy ? <Spinner /> : <ShieldCheck size={15} />} {otpSent ? tx("Verify OTP", "OTP सत्यापित करें") : tx("Send OTP", "OTP भेजें")}</button>
          </form>
        )}
      </Step>

      <Step n={3} title={tx("Bank account for payouts", "भुगतान के लिए बैंक खाता")} done={k.bank.status === "verified"}>
        {k.bank.status === "verified" ? (
          <p className="flex items-center gap-2 text-sm text-leaf"><BadgeCheck size={16} /> {k.bank.holder} · {k.bank.bankName} · {k.bank.maskedAccount} · {k.bank.ifsc}</p>
        ) : k.aadhaar.status !== "verified" ? <p className="text-sm text-muted">{tx("Complete Aadhaar e-KYC first.", "पहले आधार e-KYC पूरा करें।")}</p> : (
          <form className="grid gap-3 sm:grid-cols-2" onSubmit={verifyBank}>
            <Field label={tx("Account holder name", "खाताधारक का नाम")}><input className="input" value={bank.holder} onChange={(event) => setBank({ ...bank, holder: event.target.value })} /></Field>
            <Field label="IFSC" hint={ifscInfo ? `${ifscInfo.bank} · ${ifscInfo.branch}, ${ifscInfo.city}` : bank.ifsc.length === 11 ? tx("Looking up…", "खोज रहे हैं…") : undefined}>
              <input className="input font-mono uppercase" maxLength={11} value={bank.ifsc} onChange={(event) => setBank({ ...bank, ifsc: event.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "") })} aria-label="IFSC" />
            </Field>
            <Field label={tx("Account number", "खाता संख्या")}>
              <span className="relative block">
                <input className="input pr-10 font-mono" inputMode="numeric" autoComplete="off" type={showAccount ? "text" : "password"} value={bank.account} onChange={(event) => setBank({ ...bank, account: event.target.value.replace(/\D/g, "") })} aria-label="Account number" />
                <button type="button" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-muted" onClick={() => setShowAccount(!showAccount)} aria-label={showAccount ? "Hide account number" : "Show account number"}>{showAccount ? <EyeOff size={15} /> : <Eye size={15} />}</button>
              </span>
            </Field>
            <Field label={tx("Re-enter account number", "खाता संख्या दोबारा")}><input className="input font-mono" inputMode="numeric" autoComplete="off" value={bank.confirm} onChange={(event) => setBank({ ...bank, confirm: event.target.value.replace(/\D/g, "") })} aria-label="Confirm account number" /></Field>
            <p className="text-xs text-muted sm:col-span-2">{tx("Prototype verification checks the IFSC with the RBI bank directory and matches the holder name. Production sends ₹1 (penny drop) through the payment partner.", "प्रोटोटाइप IFSC को RBI बैंक सूची से जांचता है और नाम मिलाता है। असल में भुगतान पार्टनर ₹1 भेजकर (पेनी ड्रॉप) जांचता है।")}</p>
            <button className="btn-primary sm:col-span-2" disabled={busy}>{busy ? <Spinner /> : <Landmark size={15} />} {tx("Verify bank account", "बैंक खाता सत्यापित करें")}</button>
          </form>
        )}
      </Step>

      <Step n={4} title={tx("Land record or FPO letter", "भू-अभिलेख या FPO पत्र")} done={k.landRecord.status !== "none"}>
        {k.landRecord.status !== "none" ? (
          <p className="flex items-center gap-2 text-sm">{k.landRecord.status === "verified" ? <BadgeCheck size={16} className="text-leaf" /> : <Clock size={16} className="text-amber" />} {k.landRecord.fileName} · {k.landRecord.status === "verified" ? tx("verified", "सत्यापित") : tx("under review — you can sell meanwhile", "जांच जारी — तब तक बेच सकते हैं")}</p>
        ) : (
          <label className={cx("flex cursor-pointer items-center gap-3 rounded-2xl border-2 border-dashed border-line-strong p-4 text-sm", k.bank.status !== "verified" && "pointer-events-none opacity-50")}>
            <FileUp size={20} className="text-accent" />
            <span>{tx("Upload khatauni / 7-12 / patta / FPO membership letter (photo or PDF)", "खतौनी / 7-12 / पट्टा / FPO सदस्यता पत्र अपलोड करें (फोटो या PDF)")}</span>
            <input type="file" accept="image/*,application/pdf" hidden onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void save({ ...draft, kyc: { ...draft.kyc, landRecord: { status: "pending", kind: "other", fileName: file.name } } });
            }} aria-label="Land record file" />
          </label>
        )}
      </Step>

      <Step n={5} title={tx("Organic certificate (optional)", "जैविक प्रमाणपत्र (वैकल्पिक)")} done={Boolean(k.organic && k.organic.type !== "conventional")}>
        <OrganicEditor value={k.organic} onSave={(organic) => void save({ ...draft, kyc: { ...draft.kyc, organic } })} disabled={busy || !seller.createdAt} />
      </Step>
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </div>
  );
}

export function OrganicEditor({ value, onSave, disabled }: { value?: OrganicClaim; onSave: (claim: OrganicClaim) => void; disabled?: boolean }) {
  const { tx } = useFarm();
  const [type, setType] = useState<OrganicClaim["type"]>(value?.type ?? "conventional");
  const [certificateId, setCertificateId] = useState(value && "certificateId" in value ? value.certificateId : "");
  const [validTill, setValidTill] = useState(value && "validTill" in value ? value.validTill : "");
  const [note, setNote] = useState(value?.type === "natural" ? value.note : "");
  const certified = type === "npop" || type === "pgs-organic" || type === "pgs-green";
  return (
    <form className="grid gap-3 sm:grid-cols-3" onSubmit={(event) => {
      event.preventDefault();
      onSave(certified ? { type, certificateId: certificateId.trim(), validTill } : type === "natural" ? { type, note: note.trim() || "Natural farming, not certified." } : { type: "conventional" });
    }}>
      <Field label={tx("Farming type", "खेती का प्रकार")}>
        <select className="input" value={type} onChange={(event) => setType(event.target.value as OrganicClaim["type"])}>
          <option value="conventional">{tx("Conventional", "सामान्य")}</option>
          <option value="natural">{tx("Natural farming (not certified)", "प्राकृतिक खेती (प्रमाणित नहीं)")}</option>
          <option value="pgs-green">PGS-India Green</option>
          <option value="pgs-organic">PGS-India Organic</option>
          <option value="npop">NPOP / India Organic</option>
        </select>
      </Field>
      {certified && <Field label={tx("Certificate number", "प्रमाणपत्र संख्या")}><input className="input" required value={certificateId} onChange={(event) => setCertificateId(event.target.value)} /></Field>}
      {certified && <Field label={tx("Valid till", "वैधता")}><input className="input" type="date" required value={validTill} onChange={(event) => setValidTill(event.target.value)} /></Field>}
      {type === "natural" && <Field label={tx("What you do", "आप क्या करते हैं")}><input className="input sm:col-span-2" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Jeevamrut, no chemical sprays…" /></Field>}
      <button className="btn-ghost self-end" disabled={disabled}>{tx("Save", "सहेजें")}</button>
    </form>
  );
}

/** Shrinks a photo to 640 px JPEG so listings stay light. */
async function photoToDataUrl(file: File) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL("image/jpeg", 0.8);
}

/** Bulk discounts off the list price, never below the crop's MSP (`msp`, per unit) when it has one. */
function suggestedSlabs(price: number, unit: SaleUnit, msp: number | null = null): PriceSlab[] {
  const wholesale = wholesaleQty(unit);
  if (wholesale == null) return [];
  const bulk = unit === "kg" ? 25 : unit === "quintal" ? 5 : 15;
  const atLeastMsp = (value: number) => (msp != null ? Math.max(roundPrice(value), Math.ceil(msp)) : roundPrice(value));
  return [{ minQty: bulk, price: atLeastMsp(price * 0.94) }, { minQty: wholesale, price: atLeastMsp(price * 0.88) }];
}

/** Phone photos are several MB; keep a 720 px JPEG (~80 KB) so listings stay light. */
export function ListingEditor({ seller, initial, onDone }: { seller: SellerProfile; initial: Listing | null; onDone: () => void }) {
  const { tx, profile } = useFarm();
  const firstCrop = profile.crops[0]?.name ?? "Wheat";
  const [listing, setListing] = useState<Listing>(() => initial ?? {
    id: `ls-${Date.now().toString(36)}`, farmerId: seller.farmerId, farmer: undefined as unknown as Listing["farmer"],
    name: cropByName(firstCrop).name, localName: cropByName(firstCrop).hi, crop: firstCrop, category: CATEGORY[cropByName(firstCrop).group],
    price: Math.round(cropByName(firstCrop).price * 1.12), unit: "quintal", minQty: 1, available: 20, slabs: [], floorPrice: cropByName(firstCrop).price,
    negotiable: true, active: true, harvestedOn: isoDate(new Date()), organic: seller.kyc.organic ?? { type: "conventional" },
    photoUrls: [], emoji: EMOJI[firstCrop] ?? "🧺", deliveryRadiusKm: 40, pickupAvailable: true, description: "",
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<Listing>) => setListing((current) => ({ ...current, ...patch }));
  const crop = listing.crop ? cropByName(listing.crop) : null;
  // Today's Agmarknet rate in the seller's state (₹/quintal), when the live feed has one for this crop.
  const [liveMandi, setLiveMandi] = useState<{ perQuintal: number; note: string } | null>(null);
  useEffect(() => {
    setLiveMandi(null);
    if (!crop) return;
    let current = true;
    loadMarket(seller.stateCode, seller.district, crop.name)
      .then((view) => current && view.source === "live" && view.current > 0 && setLiveMandi({ perQuintal: view.current, note: view.sourceNote }))
      .catch(() => undefined);
    return () => { current = false; };
  }, [crop?.name, seller.stateCode, seller.district]); // eslint-disable-line react-hooks/exhaustive-deps
  const perUnit = (perQuintal: number) => (listing.unit === "quintal" ? perQuintal : listing.unit === "kg" ? perQuintal / 100 : null);
  // Minimum Support Price for this crop in this unit (null when the crop has no MSP).
  const msp = mspPerUnit(listing.crop, listing.unit);
  // The rate the band is built around: the live mandi when known, else the crop's reference price
  // (which for MSP crops is the MSP itself, so the band then runs MSP → MSP + 10%).
  const mandiPerUnit = crop ? perUnit(liveMandi?.perQuintal ?? crop.price) : null;
  const liveBelowMsp = liveMandi != null && mandiPerUnit != null && msp != null && mandiPerUnit < msp;

  function pickCrop(name: string) {
    const next = cropByName(name);
    const unit: SaleUnit = next.group === "vegetable" ? "kg" : "quintal";
    const price = unit === "quintal" ? Math.round(next.price * 1.12) : roundPrice((next.price / 100) * 1.5);
    const nextMsp = mspPerUnit(name, unit);
    const floorPrice = nextMsp != null ? Math.max(roundPrice(price * 0.84), Math.ceil(nextMsp)) : roundPrice(price * 0.84);
    set({ crop: name, name: next.name, localName: next.hi, category: CATEGORY[next.group], emoji: EMOJI[name] ?? "🧺", unit, price, minQty: unit === "kg" ? 1 : 1, slabs: suggestedSlabs(price, unit, nextMsp), floorPrice });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const problem = validatePricing(listing);
    if (problem) return setError(problem);
    setBusy(true);
    setError("");
    try {
      await market.saveListing(listing);
      onDone();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusy(false);
    }
  }

  const unitLabel = listing.unit;
  return (
    <form className="card card-pad space-y-4" onSubmit={save} aria-label="Listing editor">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-xl font-bold">{initial ? tx("Edit listing", "लिस्टिंग बदलें") : tx("New listing", "नई लिस्टिंग")}</h2>
        <button type="button" className="btn-ghost" onClick={onDone}>{tx("Cancel", "रद्द करें")}</button>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={tx("Crop", "फसल")}>
          <select className="input" value={listing.crop ?? ""} onChange={(event) => pickCrop(event.target.value)} aria-label="Listing crop">
            {CROPS.map((entry) => <option key={entry.name} value={entry.name}>{entry.name} · {entry.hi}</option>)}
          </select>
        </Field>
        <Field label={tx("Name buyers see", "खरीदार को दिखने वाला नाम")}><input className="input" required value={listing.name} onChange={(event) => set({ name: event.target.value })} aria-label="Listing name" /></Field>
        <Field label={tx("Sold per", "किस इकाई में")}>
          <select className="input" value={listing.unit} onChange={(event) => set({ unit: event.target.value as SaleUnit, slabs: suggestedSlabs(listing.price, event.target.value as SaleUnit, mspPerUnit(listing.crop, event.target.value as SaleUnit)) })} aria-label="Sale unit">
            {UNITS.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
          </select>
        </Field>
        <Field label={tx(`Available (${unitLabel})`, `उपलब्ध (${unitLabel})`)}><input className="input" type="number" min="0" step="any" value={listing.available} onChange={(event) => set({ available: Math.max(0, Number(event.target.value)) })} aria-label="Available quantity" /></Field>
        <Field label={tx(`Minimum order (${unitLabel})`, `न्यूनतम ऑर्डर (${unitLabel})`)}><input className="input" type="number" min="0.25" step="any" value={listing.minQty} onChange={(event) => set({ minQty: Math.max(0.25, Number(event.target.value)) })} aria-label="Minimum order" /></Field>
        <Field label={tx("Crop photo (optional)", "फसल की फोटो (वैकल्पिक)")} hint={tx("No photo? Buyers see a standard picture of the crop.", "फोटो नहीं? खरीदारों को फसल की सामान्य तस्वीर दिखेगी।")}>
          <div className="flex items-center gap-3">
            <CropImage listing={listing} className="h-14 w-14 shrink-0 rounded-xl" />
            <input className="text-sm" type="file" accept="image/*" capture="environment" aria-label="Crop photo" onChange={async (event) => {
              const file = event.target.files?.[0];
              if (file) set({ photoUrls: [await shrinkPhoto(file)] });
            }} />
            {listing.photoUrls[0] && <button type="button" className="text-sm font-semibold text-danger" onClick={() => set({ photoUrls: [] })}>{tx("Remove", "हटाएं")}</button>}
          </div>
        </Field>
        <Field label={tx("Harvested on", "कटाई की तारीख")}><input className="input" type="date" value={listing.harvestedOn} onChange={(event) => event.target.value && set({ harvestedOn: event.target.value })} /></Field>
      </div>

      <div className="rounded-2xl bg-surface-2 p-4">
        <p className="flex items-center gap-2 font-semibold"><IndianRupee size={16} className="text-accent" /> {tx("Your selling range", "आपकी बिक्री सीमा")}</p>
        {mandiPerUnit != null && liveMandi && (
          <p className="mt-1 text-xs text-muted">
            {tx(`Today's mandi rate for ${crop?.name} in ${stateName(seller.stateCode)}: ${rupees(mandiPerUnit)}/${unitLabel} (${liveMandi.note}). Direct buyers usually pay more than the mandi.`,
                `${stateName(seller.stateCode)} में ${crop?.hi} का आज का मंडी भाव: ${rupees(mandiPerUnit)}/${unitLabel}। सीधे खरीदार आमतौर पर मंडी से ज़्यादा देते हैं।`)}
          </p>
        )}
        {/* Without a live rate, MSP crops show only their MSP below (the reference price is the MSP). */}
        {mandiPerUnit != null && !liveMandi && msp == null && (
          <p className="mt-1 text-xs text-muted">{tx(`Typical mandi price for ${crop?.name}: about ${rupees(mandiPerUnit)}/${unitLabel}. Direct buyers usually pay more than the mandi.`, `${crop?.hi} का सामान्य मंडी भाव लगभग ${rupees(mandiPerUnit)}/${unitLabel}। सीधे खरीदार आमतौर पर मंडी से ज़्यादा देते हैं।`)}</p>
        )}
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Field label={tx(`List price (₹/${unitLabel})`, `बिक्री भाव (₹/${unitLabel})`)} hint={tx("What small buyers pay", "छोटे खरीदार यह देंगे")}><input className="input text-lg font-bold" type="number" min="1" value={listing.price} onChange={(event) => set({ price: Number(event.target.value) })} aria-label="List price" /></Field>
          <Field label={tx(`Lowest you'll accept (₹/${unitLabel})`, `न्यूनतम स्वीकार्य भाव (₹/${unitLabel})`)} hint={tx("Kisaan Bazaar never sells below this", "Kisaan Bazaar इससे कम में कभी नहीं बेचेगा")}><input className="input text-lg font-bold" type="number" min="1" value={listing.floorPrice} onChange={(event) => set({ floorPrice: Number(event.target.value) })} aria-label="Floor price" /></Field>
        </div>
        {msp != null && (
          <p className="mt-2 text-xs font-semibold text-leaf">
            {tx(`MSP (Minimum Support Price) for ${crop?.name}: ${rupees(msp)}/${unitLabel}. The suggested range never goes below it, and Kisaan Bazaar won't agree a deal below it.`,
                `${crop?.hi} का MSP (न्यूनतम समर्थन मूल्य): ${rupees(msp)}/${unitLabel}। सुझाई गई सीमा इससे नीचे नहीं जाती, और Kisaan Bazaar इससे कम का सौदा नहीं करेगा।`)}
          </p>
        )}
        {liveBelowMsp && (
          <p className="mt-1 text-xs text-amber">
            {tx(`The mandi is paying below MSP today. Sell here at MSP or more, or at a government procurement centre — not below MSP.`,
                `आज मंडी में भाव MSP से कम है। यहाँ MSP या उससे ज़्यादा पर बेचें, या सरकारी खरीद केंद्र पर — MSP से कम पर नहीं।`)}
          </p>
        )}
        {msp != null && (listing.price < msp || listing.floorPrice < msp) && (
          <div role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-xs text-danger">
            <p className="font-semibold">
              {listing.price < msp
                ? tx(`Your price is below MSP (${rupees(msp)}/${unitLabel}). The government buys ${crop?.name} at MSP — you can get at least that.`,
                     `आपका भाव MSP (${rupees(msp)}/${unitLabel}) से कम है। सरकार ${crop?.hi} MSP पर खरीदती है — आपको कम से कम इतना मिल सकता है।`)
                : tx(`Your lowest price is below MSP (${rupees(msp)}/${unitLabel}). Deals will still stop at MSP.`,
                     `आपका न्यूनतम भाव MSP (${rupees(msp)}/${unitLabel}) से कम है। सौदा फिर भी MSP से नीचे नहीं होगा।`)}
            </p>
            <button type="button" className="mt-1 font-bold underline" onClick={() => set({ price: Math.max(listing.price, Math.ceil(msp)), floorPrice: Math.max(listing.floorPrice, Math.ceil(msp)) })}>
              {tx("Set to MSP", "MSP पर सेट करें")}
            </button>
          </div>
        )}
        {mandiPerUnit != null && (() => {
          // Price around the reference rate, ±10% — but never a suggestion below MSP.
          // Outside the band is allowed (the farmer may know their produce is better), but it is said plainly.
          const band = priceBand(mandiPerUnit, msp);
          const where = bandPosition(listing.price, mandiPerUnit, msp);
          if (where === "below-msp") return null; // the MSP warning above says it
          return (
            <p className={cx("mt-2 text-xs", where === "within" ? "text-muted" : "text-amber")}>
              {where === "within"
                ? tx(`Within the usual range for this crop (${rupees(band.min)}–${rupees(band.max)}/${unitLabel}).`,
                     `इस फसल की सामान्य सीमा में (${rupees(band.min)}–${rupees(band.max)}/${unitLabel})।`)
                : where === "above"
                  ? tx(`Above the usual range (${rupees(band.min)}–${rupees(band.max)}/${unitLabel}). Buyers may skip it unless your quality is clearly better.`,
                       `सामान्य सीमा (${rupees(band.min)}–${rupees(band.max)}/${unitLabel}) से ऊपर। गुणवत्ता बेहतर न हो तो खरीदार छोड़ सकते हैं।`)
                  : tx(`Below the usual range (${rupees(band.min)}–${rupees(band.max)}/${unitLabel}). You could ask more for this crop.`,
                       `सामान्य सीमा (${rupees(band.min)}–${rupees(band.max)}/${unitLabel}) से नीचे। आप इससे ज़्यादा मांग सकते हैं।`)}
            </p>
          );
        })()}
        <p className="mt-4 stat-label">{tx("Bulk prices (quantity slabs)", "थोक भाव (मात्रा के हिसाब से)")}</p>
        <ul className="mt-2 space-y-2">
          {listing.slabs.map((slab, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2 text-sm">
              {tx("From", "से")}
              <input className="input w-24 py-1.5" type="number" min="0" step="any" value={slab.minQty} onChange={(event) => set({ slabs: listing.slabs.map((entry, at) => (at === index ? { ...entry, minQty: Number(event.target.value) } : entry)) })} aria-label={`Slab ${index + 1} quantity`} />
              {unitLabel} → ₹
              <input className="input w-28 py-1.5" type="number" min="1" value={slab.price} onChange={(event) => set({ slabs: listing.slabs.map((entry, at) => (at === index ? { ...entry, price: Number(event.target.value) } : entry)) })} aria-label={`Slab ${index + 1} price`} />
              /{unitLabel}
              {wholesaleQty(listing.unit) != null && slab.minQty >= (wholesaleQty(listing.unit) ?? Infinity) && <Badge tone="leaf">{tx("wholesale", "थोक")}</Badge>}
              <button type="button" className="icon-btn h-8 w-8 hover:text-danger" onClick={() => set({ slabs: listing.slabs.filter((_, at) => at !== index) })} aria-label={`Remove slab ${index + 1}`}><Trash2 size={13} /></button>
            </li>
          ))}
        </ul>
        <div className="mt-2 flex flex-wrap gap-2">
          <button type="button" className="chip" onClick={() => set({ slabs: [...listing.slabs, { minQty: (listing.slabs.at(-1)?.minQty ?? listing.minQty) * 2, price: roundPrice((listing.slabs.at(-1)?.price ?? listing.price) * 0.95) }] })}><Plus size={12} /> {tx("Add slab", "स्लैब जोड़ें")}</button>
          <button type="button" className="chip" onClick={() => set({ slabs: suggestedSlabs(listing.price, listing.unit, msp) })}>{tx("Suggest slabs", "स्लैब सुझाएं")}</button>
        </div>
        <label className="mt-3 flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={listing.negotiable} onChange={(event) => set({ negotiable: event.target.checked })} /> {tx("Let Kisaan Bazaar negotiate with wholesale buyers (10 quintal+) — never below my lowest price", "Kisaan Bazaar को थोक खरीदारों (10 क्विंटल+) से मोलभाव करने दें — मेरे न्यूनतम भाव से कम कभी नहीं")}</label>
        <p className="mt-2 text-xs text-muted">{tx(`You receive ${Math.round((1 - COMMISSION) * 100)}% of the sale price; Kisaan Bazaar keeps ${Math.round(COMMISSION * 100)}% for payments, buyers and delivery.`, `आपको बिक्री मूल्य का ${Math.round((1 - COMMISSION) * 100)}% मिलेगा; ${Math.round(COMMISSION * 100)}% भुगतान, खरीदार और डिलीवरी के लिए Kisaan Bazaar रखता है।`)}</p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx("Description", "विवरण")}><textarea className="input min-h-20" value={listing.description ?? ""} onChange={(event) => set({ description: event.target.value })} placeholder={tx("Grade, packing, quality…", "ग्रेड, पैकिंग, गुणवत्ता…")} /></Field>
        <div className="space-y-3">
          <label className="flex cursor-pointer items-center gap-3 rounded-2xl border border-dashed border-line-strong p-3 text-sm">
            {listing.photoUrls[0] ? <img src={listing.photoUrls[0]} alt="" className="h-14 w-14 rounded-xl object-cover" /> : <Camera size={20} className="text-accent" />}
            {tx("Add a real photo of the produce", "उपज की असली फोटो जोड़ें")}
            <input type="file" accept="image/*" capture="environment" hidden onChange={async (event) => { const file = event.target.files?.[0]; if (file) set({ photoUrls: [await photoToDataUrl(file)] }); }} aria-label="Produce photo" />
          </label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={listing.pickupAvailable} onChange={(event) => set({ pickupAvailable: event.target.checked })} /> {tx("Buyers can pick up at my farm", "खरीदार मेरे खेत से ले जा सकते हैं")}</label>
          <p className="flex items-center gap-2 text-xs text-muted"><Leaf size={13} className="text-leaf" /> {tx("Farming type from your KYC:", "KYC से खेती का प्रकार:")} {listing.organic.type}</p>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
      <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : <Store size={16} />} {initial ? tx("Save changes", "बदलाव सहेजें") : tx("Publish on Kisaan Bazaar", "Kisaan Bazaar पर प्रकाशित करें")}</button>
    </form>
  );
}

export function SellerOrders({ seller }: { seller: SellerProfile }) {
  const { tx } = useFarm();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Pickup orders close only with the 6-digit code from the buyer's order screen.
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [problem, setProblem] = useState<{ id: string; message: string } | null>(null);
  const load = () => market.sellerOrders(seller.farmerId).then(setOrders).catch(() => setOrders([]));
  useEffect(() => {
    void load();
    const timer = window.setInterval(() => void load(), 5000);
    return () => window.clearInterval(timer);
    // Poll for new orders while this screen is open.
  }, [seller.farmerId]);

  async function update(order: Order, status: "confirmed" | "packed" | "delivered" | "cancelled") {
    setBusy(order.id);
    setProblem(null);
    try {
      await market.updateOrderStatus(seller.farmerId, order.id, status, status === "delivered" ? codes[order.id]?.trim() : undefined);
      await load();
    } catch (failure) {
      setProblem({ id: order.id, message: failure instanceof Error ? failure.message : tx("That didn't go through. Try again.", "यह नहीं हो पाया। फिर कोशिश करें।") });
    } finally {
      setBusy(null);
    }
  }

  if (!orders) return <p className="flex items-center gap-2 text-muted"><Spinner /> {tx("Loading orders…", "ऑर्डर आ रहे हैं…")}</p>;
  if (!orders.length) return <p className="text-sm text-muted">{tx("No orders yet. Buyers near you will see your listings on Kisaan Bazaar.", "अभी कोई ऑर्डर नहीं। आस-पास के खरीदार आपकी लिस्टिंग Kisaan Bazaar पर देखेंगे।")}</p>;
  return (
    <ul className="space-y-3">
      {orders.map((order) => {
        const mine = order.items.filter((item) => item.farmerId === seller.farmerId);
        const value = mine.reduce((sum, item) => sum + item.qty * item.price, 0);
        return (
          <li key={order.id} className="rounded-2xl border border-line bg-surface-2 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{order.id} · {order.buyer.name || tx("Buyer", "खरीदार")} <Badge tone={order.buyerType === "wholesale" ? "leaf" : "sky"}>{order.buyerType}</Badge></p>
              <Badge tone={order.status === "delivered" ? "leaf" : order.status === "cancelled" ? "danger" : "amber"}>{order.status}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted">{mine.map((item) => `${item.emoji ?? ""} ${item.name} × ${item.qty} ${item.unit} @ ${rupees(item.price)}`).join(", ")}</p>
            <p className="mt-1 text-sm">{tx("You receive", "आपको मिलेगा")} <b className="text-leaf">{rupees(value * (1 - COMMISSION))}</b> · {order.delivery.mode === "pickup" ? tx(`Farm pickup · ${order.delivery.slot}`, `खेत से पिकअप · ${order.delivery.slot}`) : tx(`${order.delivery.vehicle === "truck" ? "Truck" : "Rider"} pickup · ${order.delivery.slot}`, `${order.delivery.vehicle === "truck" ? "ट्रक" : "राइडर"} पिकअप · ${order.delivery.slot}`)}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {order.status === "placed" && <button className="btn-primary" onClick={() => void update(order, "confirmed")} disabled={busy === order.id}><CheckCircle2 size={15} /> {tx("Confirm", "पुष्टि करें")}</button>}
              {(order.status === "placed" || order.status === "confirmed") && <button className="btn-soft" onClick={() => void update(order, "packed")} disabled={busy === order.id}><Package size={15} /> {tx("Mark packed", "पैक हो गया")}</button>}
              {order.status === "packed" && order.delivery.mode === "pickup" && (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <input
                    className="input h-10 w-32 font-mono tracking-widest"
                    inputMode="numeric"
                    maxLength={6}
                    aria-label="Pickup code"
                    placeholder={tx("Pickup code", "पिकअप कोड")}
                    value={codes[order.id] ?? ""}
                    onChange={(event) => setCodes({ ...codes, [order.id]: event.target.value.replace(/\D/g, "") })}
                  />
                  <button className="btn-soft" onClick={() => void update(order, "delivered")} disabled={busy === order.id || !codes[order.id]?.trim()}><Truck size={15} /> {tx("Buyer collected", "खरीदार ले गया")}</button>
                </span>
              )}
              {(order.status === "placed" || order.status === "confirmed") && <button className="btn-ghost text-danger" onClick={() => void update(order, "cancelled")} disabled={busy === order.id}>{tx("Cancel", "रद्द करें")}</button>}
            </div>
            {problem?.id === order.id && <p role="alert" className="mt-2 text-sm text-danger">{problem.message}</p>}
          </li>
        );
      })}
    </ul>
  );
}

export function Sell() {
  const { profile, place, tx, user } = useFarm();
  const farmerId = useSellerId();
  const kind = useMarketKind();
  const [seller, setSeller] = useState<SellerProfile | null | undefined>(undefined);
  const [listings, setListings] = useState<Listing[]>([]);
  const [tab, setTab] = useState<"listings" | "orders" | "kyc">("listings");
  const [editing, setEditing] = useState<Listing | "new" | null>(null);

  const loadListings = () => market.sellerListings(farmerId).then(setListings).catch(() => setListings([]));
  useEffect(() => {
    void market.seller(farmerId).then((result) => {
      setSeller(result);
      if (result) void loadListings();
    });
    // farmerId is stable per device.
  }, [farmerId]);

  if (seller === undefined) return <p className="flex items-center gap-2 text-muted"><Spinner /> {tx("Loading…", "लोड हो रहा है…")}</p>;
  const draft: SellerProfile = seller ?? {
    farmerId, name: profile.name || user.name, phone: "", village: "", district: profile.district, stateCode: profile.stateCode,
    location: profile.gps ? { lat: profile.gps.lat, lon: profile.gps.lon } : place ? { lat: place.lat, lon: place.lon } : { lat: 22.72, lon: 75.86 },
    kyc: emptyKyc, createdAt: "",
  };
  const verified = seller?.kyc.aadhaar.status === "verified" && seller?.kyc.bank.status === "verified";
  const onSaved = (saved: SellerProfile) => setSeller({ ...saved, createdAt: saved.createdAt || new Date().toISOString() });

  return (
    <>
      <PageHeader route="sell" subtitle={tx("Sell straight to households, hotels and traders near you. You set your price range; Kisaan Bazaar finds buyers, collects payment and arranges pickup.", "आस-पास के घरों, होटलों और व्यापारियों को सीधे बेचें। भाव की सीमा आप तय करें; Kisaan Bazaar खरीदार ढूंढता है, भुगतान लेता है और पिकअप करवाता है।")} actions={<a className="btn-ghost" href="#/bazaar"><Store size={15} /> {tx("See the buyer app", "खरीदार ऐप देखें")}</a>} />
      {kind === "demo" && <p className="mb-4 rounded-xl bg-amber-soft px-3 py-2 text-xs text-amber">{tx("Offline mode: the marketplace server isn't reachable, so listings stay on this device until it is.", "ऑफ़लाइन: मार्केट सर्वर से संपर्क नहीं, इसलिए लिस्टिंग अभी इसी फ़ोन पर हैं।")}</p>}

      {!verified ? (
        <>
          <div className="mb-4 flex items-start gap-3 rounded-2xl bg-surface-2 p-4 text-sm">
            <IconTile tone="accent" size="sm"><ShieldCheck size={16} /></IconTile>
            <p>{tx("Every seller is verified before their produce is shown to buyers: Aadhaar e-KYC and a bank account in your name are required; a land record or FPO letter adds a trust badge.", "हर विक्रेता का सत्यापन होता है: आधार e-KYC और आपके नाम का बैंक खाता ज़रूरी है; भू-अभिलेख या FPO पत्र से भरोसे का बैज मिलता है।")}</p>
          </div>
          <Kyc seller={draft} onSaved={(saved) => onSaved(saved)} />
        </>
      ) : (
        <>
          <section className="grid gap-3 sm:grid-cols-3">
            <div className="card card-pad"><p className="stat-label">{tx("Seller", "विक्रेता")}</p><p className="mt-1 flex items-center gap-2 font-bold"><UserRound size={16} /> {seller!.name} <BadgeCheck size={16} className="text-leaf" /></p><p className="text-xs text-muted">{seller!.village}, {seller!.district}</p></div>
            <div className="card card-pad"><p className="stat-label">{tx("Live listings", "चालू लिस्टिंग")}</p><p className="mt-1 text-2xl font-bold">{listings.filter((listing) => listing.active).length}</p></div>
            <div className="card card-pad"><p className="stat-label">{tx("Payouts to", "भुगतान खाता")}</p><p className="mt-1 flex items-center gap-2 font-bold"><Banknote size={16} /> {seller!.kyc.bank.bankName}</p><p className="text-xs text-muted">{seller!.kyc.bank.maskedAccount}</p></div>
          </section>
          <div className="my-5"><Segmented label="Seller sections" value={tab} onChange={setTab} options={[{ value: "listings", label: tx("Listings", "लिस्टिंग") }, { value: "orders", label: tx("Orders", "ऑर्डर") }, { value: "kyc", label: tx("KYC & profile", "KYC और प्रोफ़ाइल") }]} /></div>
          {tab === "kyc" && <Kyc seller={seller!} onSaved={onSaved} />}
          {tab === "orders" && <SellerOrders seller={seller!} />}
          {tab === "listings" && (editing ? (
            <ListingEditor seller={seller!} initial={editing === "new" ? null : editing} onDone={() => { setEditing(null); void loadListings(); }} />
          ) : (
            <section className="space-y-3">
              <button className="btn-primary" onClick={() => setEditing("new")}><Plus size={16} /> {tx("List produce", "उपज बेचें")}</button>
              {!listings.length && <p className="text-sm text-muted">{tx("No listings yet.", "अभी कोई लिस्टिंग नहीं।")}</p>}
              {listings.map((listing) => (
                <article key={listing.id} className={cx("flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface-2 p-4", !listing.active && "opacity-60")}>
                  <CropImage listing={listing} className="h-14 w-14 rounded-xl" />
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{listing.name}</p>
                    <p className="text-xs text-muted">{rupees(listing.price)}/{listing.unit} · {tx("range", "सीमा")} {rupees(listing.floorPrice)}–{rupees(listing.price)} · {listing.available} {listing.unit} {tx("left", "बचा")}{listing.slabs.length ? ` · ${listing.slabs.length} ${tx("bulk slabs", "थोक स्लैब")}` : ""}</p>
                  </div>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={listing.active} onChange={async (event) => { await market.saveListing({ ...listing, active: event.target.checked }); void loadListings(); }} /> {tx("Live", "चालू")}</label>
                  <button className="icon-btn h-9 w-9" onClick={() => setEditing(listing)} aria-label={`Edit ${listing.name}`}><Pencil size={14} /></button>
                  <button className="icon-btn h-9 w-9 hover:text-danger" onClick={async () => { await market.deleteListing(seller!.farmerId, listing.id); void loadListings(); }} aria-label={`Delete ${listing.name}`}><Trash2 size={14} /></button>
                </article>
              ))}
              <p className="text-xs text-faint">{tx(`Last updated ${shortDate(new Date())}`, `अंतिम अपडेट ${shortDate(new Date())}`)}</p>
            </section>
          ))}
        </>
      )}
    </>
  );
}
