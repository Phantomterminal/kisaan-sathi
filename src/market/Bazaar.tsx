import { motion } from "framer-motion";
import {
  ArrowLeft, BadgeCheck, Bike, Camera, CheckCircle2, ChevronRight, Clock, Crosshair, Handshake, Landmark, Leaf, MapPin, Minus, Package, Phone, Plus,
  ReceiptText, Search, ShieldCheck, ShoppingBag, ShoppingCart, Sprout, Star, Store, Trash2, Truck, UserRound, Wallet,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Badge, cx, IconTile, Logo, Modal, Spinner } from "../components/ui";
import { AccountButton, SignInPrompt } from "./Account";
import { BazaarAuthProvider, useBazaarAuth } from "./auth";
import { shrinkPhoto } from "./photo";
import { aiStatus } from "../lib/api";
import { cropByName } from "../lib/crops";
import { loadMarket } from "../lib/market";
import { parseIsoDate, rupees } from "../lib/format";
import { payForOrder } from "../lib/payments";
import { localeOf, qtyLabel, unitLabel, type BazaarLang, type Translate } from "./i18n";
import { COMMISSION, deliveryFee, distanceKm, FREE_DELIVERY_ABOVE, market, RETAIL_RADIUS_KM, straightKm, useMarketKind } from "./api";
import { FarmsMap } from "./FarmsMap";
import { buyerType, priceSteps, roundPrice, unitPrice, wholesaleQty } from "./pricing";
import { placeFromGps, placeFromPincode, placeFromSearch, type BuyerPlace } from "./location";
import { MapPicker } from "./MapPicker";
import { BazaarProvider, useBazaar, type BazaarRoute, type CartLine } from "./state";
import { TrackMap } from "./TrackMap";
import { CropImage } from "./CropImage";
import type { Category, DeliveryMode, Farmer, Listing, Logistics, Offer, OrganicClaim, Order, OrderStatus, PaymentMethod, Quote, SaleUnit, WholesaleKind } from "./types";

/** Per-unit price of a basket line: the negotiated price when locked to a deal, else the quantity slab. */
const linePrice = (line: CartLine) => line.agreedPrice ?? unitPrice(line.listing, line.qty);

const CATEGORIES: { id: Category | "all"; label: string; emoji: string }[] = [
  { id: "all", label: "All", emoji: "🧺" }, { id: "vegetables", label: "Vegetables", emoji: "🥬" }, { id: "fruits", label: "Fruits", emoji: "🍐" },
  { id: "grains", label: "Grains & atta", emoji: "🌾" }, { id: "pulses", label: "Pulses & nuts", emoji: "🫘" }, { id: "spices", label: "Spices", emoji: "🟡" },
  { id: "oils", label: "Oils", emoji: "🫗" }, { id: "dairy", label: "Dairy", emoji: "🧈" },
];

/** Language-aware text helpers for components: `t` translates, `u` names a unit, `q` writes a quantity. */
function useText() {
  const { t, lang } = useBazaar();
  return { t, lang, u: (unit: SaleUnit) => unitLabel(unit, lang), q: (qty: number, unit: SaleUnit) => qtyLabel(qty, unit, lang) };
}

function organicBadge(claim: OrganicClaim, t: Translate, lang: BazaarLang): { label: string; tone: string; detail: string } {
  const date = (iso: string) => new Date(iso).toLocaleDateString(localeOf(lang), { day: "numeric", month: "short" });
  switch (claim.type) {
    case "npop": return { label: t("Certified organic"), tone: "tone-leaf", detail: t("NPOP / India Organic · cert {id} · valid till {date}", { id: claim.certificateId, date: date(claim.validTill) }) };
    case "pgs-organic": return { label: t("PGS-India Organic"), tone: "tone-leaf", detail: t("Peer-certified (PGS-India) · {id} · valid till {date}", { id: claim.certificateId, date: date(claim.validTill) }) };
    case "pgs-green": return { label: t("PGS Green · in conversion"), tone: "tone-sky", detail: t("Converting to organic (PGS-India Green) · {id}", { id: claim.certificateId }) };
    case "natural": return { label: t("Natural farming"), tone: "tone-amber", detail: t("Self-declared, not certified — {note}", { note: claim.note }) };
    case "conventional": return { label: t("Conventional"), tone: "tone-accent", detail: t("Grown conventionally; sold direct by the farmer.") };
  }
}

function freshness(date: string, t: Translate, lang: BazaarLang) {
  // Compare calendar days in local time ("2026-10-10" means that day here, not UTC midnight).
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const days = Math.max(0, Math.round((today.getTime() - parseIsoDate(date).getTime()) / 86400000));
  if (days === 0) return t("Harvested today");
  if (days === 1) return t("Harvested yesterday");
  if (days < 30) return t("Harvested {n} days ago", { n: days });
  return t("Harvest of {month}", { month: new Date(date).toLocaleDateString(localeOf(lang), { month: "short", year: "numeric" }) });
}

const step = (minQty: number) => (minQty < 1 ? 0.25 : minQty >= 5 ? minQty : 1);

/** What the farmer would get selling to the mandi vs here, and what a shop would charge. Only for crops with a known mandi price. */
/**
 * What the farmer would get at the mandi vs here, and (for retail packs) what a shop would charge.
 * `mandiPerQuintal` is the live Agmarknet modal price when available, else the MSP / typical rate.
 */
function fairPrice(listing: Listing, mandiPerQuintal: number) {
  if (!listing.crop || (listing.unit !== "kg" && listing.unit !== "quintal")) return null;
  const crop = cropByName(listing.crop);
  if (crop.name !== listing.crop) return null;
  const mandi = listing.unit === "quintal" ? mandiPerQuintal : mandiPerQuintal / 100;
  const retail = listing.unit === "kg" ? mandi * (crop.group === "vegetable" ? 2.4 : 1.7) : null;
  const farmerGets = listing.price * (1 - COMMISSION);
  return { mandi, retail, farmerGets, pay: listing.price, farmerUp: Math.round((farmerGets / mandi - 1) * 100), buyerSaves: retail ? Math.round((1 - listing.price / retail) * 100) : null };
}

/** Built-in demo farms (ids "f-…"); real sellers get "fs-…" ids. */
const isSample = (farmer: Farmer) => /^f-/.test(farmer.id);

function SetLocationCard() {
  const { t } = useBazaar();
  const [open, setOpen] = useState(false);
  return (
    <section className="card card-pad flex flex-wrap items-center gap-3 border-accent">
      <MapPin size={20} className="text-accent" />
      <p className="min-w-0 flex-1 text-sm"><b>{t("Set your delivery location")}</b> {t("to see the farms nearest you and exact delivery charges.")}</p>
      <button className="btn-primary" onClick={() => setOpen(true)}>{t("Set location")}</button>
      {open && <LocationPicker onClose={() => setOpen(false)} />}
    </section>
  );
}

function Link({ to, children, className, label }: { to: BazaarRoute; children: ReactNode; className?: string; label?: string }) {
  const { go } = useBazaar();
  return <button className={className} onClick={() => go(to)} aria-label={label}>{children}</button>;
}

function ProductTile({ listing, size = "md" }: { listing: Listing; size?: "md" | "lg" }) {
  const hue = { vegetables: "from-leaf-soft", fruits: "from-amber-soft", grains: "from-amber-soft", pulses: "from-accent-soft", spices: "from-amber-soft", oils: "from-amber-soft", dairy: "from-sky-soft", other: "from-surface-3" }[listing.category];
  return (
    <div className={cx("flex items-center justify-center overflow-hidden rounded-2xl bg-linear-to-br to-surface-2", hue, size === "lg" ? "aspect-[4/3]" : "aspect-square")} aria-hidden>
      <CropImage listing={listing} className="h-full w-full" />
    </div>
  );
}

function KycList({ farmer }: { farmer: Farmer }) {
  const { t } = useBazaar();
  const checks = [
    { ok: farmer.kyc.aadhaar, label: t("Aadhaar e-KYC") },
    { ok: farmer.kyc.bank, label: t("Bank account verified") },
    { ok: farmer.kyc.landRecord, label: farmer.fpo ? t("Land record / FPO member") : t("Land record matched") },
  ];
  return (
    <ul className="space-y-1.5 text-sm">
      {checks.map((check) => (
        <li key={check.label} className={cx("flex items-center gap-2", check.ok ? "text-ink" : "text-faint")}>
          {check.ok ? <CheckCircle2 size={15} className="text-leaf" /> : <Clock size={15} />} {check.label}{!check.ok && ` — ${t("pending")}`}
        </li>
      ))}
    </ul>
  );
}

function Stars({ value, count }: { value: number; count?: number }) {
  return <span className="inline-flex items-center gap-1 text-xs font-semibold"><Star size={13} className="fill-amber text-amber" /> {value.toFixed(1)}{count != null && <span className="font-normal text-muted">({count})</span>}</span>;
}

function QtyStepper({ value, min, max, stepBy, onChange, label }: { value: number; min: number; max: number; stepBy: number; onChange: (value: number) => void; label: string }) {
  const { t } = useBazaar();
  return (
    <div className="inline-flex items-center rounded-full border border-line bg-surface-2" role="group" aria-label={label}>
      <button className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-3" onClick={() => onChange(Math.round((value - stepBy) * 100) / 100)} disabled={value - stepBy < min - 1e-9} aria-label={t("Less {label}", { label })}><Minus size={15} /></button>
      <span className="min-w-12 text-center text-sm font-bold">{value}</span>
      <button className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-surface-3" onClick={() => onChange(Math.round((value + stepBy) * 100) / 100)} disabled={value + stepBy > max + 1e-9} aria-label={t("More {label}", { label })}><Plus size={15} /></button>
    </div>
  );
}

/**
 * The quick-commerce "ADD" control: a flat button that becomes an inline
 * +/- stepper once the item is in the basket, so a buyer never leaves the grid
 * to change quantity. Wholesale keeps its own route — those orders are
 * negotiated, not tapped.
 */
function AddControl({ listing, wholesale }: { listing: Listing; wholesale: boolean }) {
  const { cart, addToCart, setQty, t } = useBazaar();
  const line = cart.find((entry) => entry.listingId === listing.id);
  const stepBy = step(listing.minQty);
  const soldOut = listing.available < listing.minQty;

  if (wholesale) {
    return (
      <Link to={{ page: "product", id: listing.id }} className="inline-flex h-8 items-center gap-0.5 rounded-lg border-2 border-accent bg-accent-soft px-3 text-xs font-extrabold uppercase tracking-wide text-accent" label={t("Buy {name} in bulk", { name: listing.name })}>
        {t("Bulk")} <ChevronRight size={13} />
      </Link>
    );
  }
  if (soldOut) return <span className="inline-flex h-8 items-center rounded-lg bg-surface-3 px-3 text-[11px] font-bold text-faint">{t("Sold out")}</span>;
  if (!line) {
    return (
      <button
        className="inline-flex h-8 min-w-[68px] items-center justify-center rounded-lg border-2 border-leaf bg-leaf-soft px-3 text-xs font-extrabold uppercase tracking-wide text-leaf transition active:scale-95"
        onClick={() => addToCart(listing, listing.minQty)}
        aria-label={t("Add {name} to cart", { name: listing.name })}
      >
        {t("Add")}
      </button>
    );
  }
  return (
    <div className="inline-flex h-8 min-w-[68px] items-center justify-between rounded-lg bg-leaf text-white" role="group" aria-label={t("{name} quantity", { name: listing.name })}>
      <button className="flex h-8 w-7 items-center justify-center rounded-l-lg active:bg-black/10" onClick={() => setQty(listing.id, Math.round((line.qty - stepBy) * 100) / 100)} aria-label={t("Less {label}", { label: listing.name })}><Minus size={13} /></button>
      <span className="px-0.5 text-xs font-extrabold tabular-nums">{Number.isInteger(line.qty) ? line.qty : line.qty.toFixed(2).replace(/0$/, "")}</span>
      <button className="flex h-8 w-7 items-center justify-center rounded-r-lg active:bg-black/10 disabled:opacity-40" disabled={line.qty + stepBy > listing.available + 1e-9} onClick={() => setQty(listing.id, Math.round((line.qty + stepBy) * 100) / 100)} aria-label={t("More {label}", { label: listing.name })}><Plus size={13} /></button>
    </div>
  );
}

/** A dense catalogue tile: picture, freshness, who grew it, price, ADD. */
function ProductCard({ listing, price, distanceKm, wholesale }: { listing: Listing; price: number; distanceKm: number | null; wholesale: boolean }) {
  const { t, lang, u, q } = useText();
  const badge = organicBadge(listing.organic, t, lang);
  const bulk = listing.slabs.length ? [...listing.slabs].sort((a, b) => a.price - b.price)[0] : null;
  return (
    <article className="flex flex-col rounded-2xl border border-line bg-surface p-2.5 transition hover:border-line-strong">
      <Link to={{ page: "product", id: listing.id }} className="text-left" label={listing.name}>
        <div className="relative">
          <ProductTile listing={listing} />
          <span className="absolute left-1.5 top-1.5 rounded-md bg-bg/85 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-leaf backdrop-blur-sm">
            {freshness(listing.harvestedOn, t, lang)}
          </span>
          {listing.organic.type !== "conventional" && (
            <span className={cx("absolute right-1.5 top-1.5 rounded-md px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide", badge.tone)}>{badge.label}</span>
          )}
        </div>
        <p className="mt-2 line-clamp-2 text-[13px] font-semibold leading-tight">{listing.name}</p>
        <p className="mt-0.5 text-[11px] text-muted">
          {wholesale ? `${q(wholesaleQty(listing.unit) ?? listing.minQty, listing.unit)}+` : t("min {qty}", { qty: q(listing.minQty, listing.unit) })}
        </p>
        <p className="mt-1 flex items-center gap-1 truncate text-[11px] text-muted">
          <Sprout size={10} className="shrink-0 text-leaf" />
          <span className="truncate">{listing.farmer.name}</span>
          {distanceKm != null && <span className="shrink-0 font-semibold text-ink">· {distanceKm < 1 ? "<1" : Math.round(distanceKm)} {t("km")}</span>}
        </p>
      </Link>
      <div className="mt-2 flex items-end justify-between gap-2 pt-1">
        <div className="min-w-0">
          <p className="text-[15px] font-extrabold leading-none">{rupees(price)}<span className="text-[10px] font-medium text-muted">/{u(listing.unit)}</span></p>
          {bulk && !wholesale && <p className="mt-0.5 truncate text-[10px] font-semibold text-leaf">{t("{price} at {qty}+", { price: rupees(bulk.price), qty: q(bulk.minQty, listing.unit) })}</p>}
        </div>
        <AddControl listing={listing} wholesale={wholesale} />
      </div>
    </article>
  );
}

// ---------- Home ----------

type Sort = "near" | "price" | "fresh";

function Home() {
  const { buyer, buyerMode, setBuyerMode, go, t } = useBazaar();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState<Category | "all">("all");
  const [organicOnly, setOrganicOnly] = useState(false);
  const [pickupOnly, setPickupOnly] = useState(false);
  const [sort, setSort] = useState<Sort>("near");
  const [view, setView] = useState<"list" | "map">("list");
  const [listings, setListings] = useState<Listing[] | null>(null);
  const wholesale = buyerMode === "wholesale";
  const located = Boolean(buyer.place);

  useEffect(() => {
    let cancelled = false;
    if (!wholesale && !located) {
      setListings([]);
      return;
    }
    setListings(null);
    const timer = window.setTimeout(() => {
      void market.listings({ near: located ? buyer.location : undefined, q: query, organicOnly, buyerType: buyerMode })
        .then((result) => !cancelled && setListings(result))
        .catch(() => !cancelled && setListings([]));
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [buyer.location, located, query, organicOnly, buyerMode, wholesale]);

  const km = (listing: Listing) => (located ? straightKm(listing.farmer.location, buyer.location) : null);
  const priceFor = (listing: Listing) => unitPrice(listing, wholesale ? wholesaleQty(listing.unit) ?? listing.minQty : listing.minQty);
  const all = listings ?? [];
  const categories = CATEGORIES.filter((item) => item.id === "all" || all.some((listing) => listing.category === item.id))
    .map((item) => ({ ...item, count: item.id === "all" ? all.length : all.filter((listing) => listing.category === item.id).length }));
  const visible = all
    .filter((listing) => category === "all" || listing.category === category)
    .filter((listing) => !pickupOnly || listing.pickupAvailable)
    .sort((a, b) => sort === "price" ? priceFor(a) - priceFor(b) : sort === "fresh" ? b.harvestedOn.localeCompare(a.harvestedOn) : (km(a) ?? 0) - (km(b) ?? 0));
  const farms = useMemo(() => {
    const byId = new Map<string, { farmer: Farmer; products: number }>();
    for (const listing of all) {
      const entry = byId.get(listing.farmer.id) ?? { farmer: listing.farmer, products: 0 };
      byId.set(listing.farmer.id, { ...entry, products: entry.products + 1 });
    }
    return [...byId.values()].sort((a, b) => (located ? straightKm(a.farmer.location, buyer.location) - straightKm(b.farmer.location, buyer.location) : 0));
  }, [all, located, buyer.location]);
  const openFarm = useCallback((farmerId: string) => go({ page: "farmer", id: farmerId }), [go]);

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-line bg-linear-to-br from-leaf-soft to-surface-2 px-4 py-3.5 sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold tracking-tight sm:text-lg">{wholesale ? t("Buy in bulk, straight from the farm.") : t("Fresh from farms near you.")}</h1>
            <p className="mt-0.5 text-xs text-muted">
              {wholesale
                ? t("Every verified farm in India · 10 quintal minimum · negotiable")
                : t("Within {km} km · picked within days · farmers keep {pct}%", { km: RETAIL_RADIUS_KM, pct: Math.round((1 - COMMISSION) * 100) })}
            </p>
          </div>
          <div className="inline-flex shrink-0 rounded-full border border-line bg-surface p-1" role="radiogroup" aria-label={t("Buyer type")}>
            {([["retail", "Household"], ["wholesale", "Wholesale · 10 qtl+"]] as const).map(([mode, label]) => (
              <button key={mode} role="radio" aria-checked={buyerMode === mode} onClick={() => setBuyerMode(mode)} className={cx("relative rounded-full px-3 py-1.5 text-xs font-bold transition", buyerMode === mode ? "text-accent-ink" : "text-muted hover:text-ink")}>
                {buyerMode === mode && <motion.span layoutId="buyer-mode-knob" className="absolute inset-0 -z-0 rounded-full bg-accent" transition={{ type: "spring", stiffness: 420, damping: 32 }} />}
                <span className="relative">{t(label)}</span>
              </button>
            ))}
          </div>
        </div>
      </section>

      {!located && !wholesale ? <SetLocationCard /> : (
        <>
          <div className="sticky top-[60px] z-30 -mx-4 bg-bg/95 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6">
            <label className="relative block">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-faint" />
              <input className="input h-12 w-full rounded-xl border-line-strong pl-11 text-[15px]" placeholder={t("Search \"tomato\", a farmer or a village…")} value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("Search the bazaar")} />
            </label>
          </div>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
            <div className="no-scrollbar flex flex-1 flex-wrap items-center gap-2">
              <select className="input h-10 w-auto rounded-full text-xs font-semibold" value={sort} onChange={(event) => setSort(event.target.value as Sort)} aria-label={t("Sort")}>
                <option value="near">{t("Nearest first")}</option>
                <option value="price">{t("Lowest price")}</option>
                <option value="fresh">{t("Freshest harvest")}</option>
              </select>
              <button className={cx("chip h-10 text-xs", organicOnly && "!border-leaf !text-leaf")} aria-pressed={organicOnly} onClick={() => setOrganicOnly(!organicOnly)}><Leaf size={13} /> {t("Organic")}</button>
              <button className={cx("chip h-10 text-xs", pickupOnly && "!border-accent !text-accent")} aria-pressed={pickupOnly} onClick={() => setPickupOnly(!pickupOnly)}><Store size={13} /> {t("Farm pickup")}</button>
              <div className="ml-auto inline-flex rounded-full border border-line bg-surface-2 p-1" role="radiogroup" aria-label={t("View")}>
                {(["list", "map"] as const).map((mode) => <button key={mode} role="radio" aria-checked={view === mode} onClick={() => setView(mode)} className={cx("rounded-full px-3 py-1.5 text-xs font-semibold", view === mode ? "bg-accent text-accent-ink" : "text-muted")}>{mode === "list" ? t("List") : t("Map")}</button>)}
              </div>
            </div>
          </div>

          {categories.length > 1 && (
            <div className="no-scrollbar -mx-1 flex gap-3 overflow-x-auto px-1 pb-1" role="tablist" aria-label={t("Categories")}>
              {categories.map((item) => (
                <button key={item.id} role="tab" aria-selected={category === item.id} onClick={() => setCategory(item.id)} className="group flex w-[68px] shrink-0 flex-col items-center gap-1.5">
                  <span className={cx("flex h-16 w-16 items-center justify-center rounded-2xl border-2 text-3xl transition", category === item.id ? "border-accent bg-accent-soft" : "border-transparent bg-surface-2 group-hover:bg-surface-3")} aria-hidden>{item.emoji}</span>
                  <span className={cx("line-clamp-2 text-center text-[11px] font-semibold leading-tight", category === item.id ? "text-accent" : "text-muted")}>{t(item.label)}</span>
                </button>
              ))}
            </div>
          )}

          {view === "map" && (located || farms.length > 0) && <FarmsMap t={t} center={located ? buyer.location : farms[0]?.farmer.location ?? buyer.location} farms={farms} radiusKm={wholesale ? null : RETAIL_RADIUS_KM} onOpen={openFarm} />}

          {view === "list" && farms.length > 0 && (
            <section>
              <h2 className="text-lg font-bold">{wholesale ? t("Farms selling in bulk") : t("Farms near you")}</h2>
              <div className="no-scrollbar -mx-1 mt-3 flex gap-3 overflow-x-auto px-1 pb-1">
                {farms.map(({ farmer, products }) => (
                  <Link key={farmer.id} to={{ page: "farmer", id: farmer.id }} className="card w-60 shrink-0 p-4 text-left transition hover:border-line-strong" label={t("Farm of {name}", { name: farmer.name })}>
                    <div className="flex items-center gap-3">
                      <span className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-leaf-soft text-sm font-bold text-leaf">{farmer.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{farmer.name}</p>
                        <p className="truncate text-xs text-muted">{farmer.village}, {farmer.district}</p>
                      </div>
                    </div>
                    <div className="mt-3 flex items-center justify-between text-xs">
                      {farmer.ratingCount > 0 ? <Stars value={farmer.rating} count={farmer.ratingCount} /> : <span className="font-semibold text-sky">{t("New seller")}</span>}
                      <span className="text-muted">{t(products === 1 ? "{n} product" : "{n} products", { n: products })}{located ? ` · ${Math.round(straightKm(farmer.location, buyer.location))} ${t("km")}` : ""}</span>
                    </div>
                    {farmer.kyc.aadhaar && farmer.kyc.bank && <p className="mt-2 flex items-center gap-1 text-[11px] font-semibold text-leaf"><BadgeCheck size={13} /> {t("KYC verified")}{isSample(farmer) ? ` · ${t("sample farm")}` : ""}</p>}
                  </Link>
                ))}
              </div>
            </section>
          )}

          <section>
            {listings === null ? <p className="mt-4 flex items-center gap-2 text-muted"><Spinner /> {t("Finding farms…")}</p> : !visible.length ? (
              <div className="card card-pad flex flex-col items-center gap-3 py-12 text-center">
                <Sprout size={34} className="text-faint" />
                <p className="text-lg font-semibold">{all.length ? t("Nothing matches these filters") : wholesale ? t("No bulk lots listed yet") : t("No farms within {km} km have listed yet", { km: RETAIL_RADIUS_KM })}</p>
                <p className="max-w-md text-sm text-muted">{all.length ? t("Try another category or clear the filters.") : wholesale ? t("Farmers listing 10 quintal or more will appear here.") : t("Kisaan Bazaar only shows household buyers farms close enough to deliver fresh. Try wholesale for bulk orders from anywhere, or check back soon.")}</p>
                {!all.length && !wholesale && <button className="btn-soft" onClick={() => setBuyerMode("wholesale")}>{t("Switch to wholesale")}</button>}
              </div>
            ) : view === "list" && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
                {visible.map((listing) => (
                  <ProductCard key={listing.id} listing={listing} price={priceFor(listing)} distanceKm={km(listing)} wholesale={wholesale} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}

// ---------- Product ----------

function FairPriceCard({ listing }: { listing: Listing }) {
  const { t } = useBazaar();
  const [mandi, setMandi] = useState<{ price: number; live: boolean; note: string } | null>(null);
  useEffect(() => {
    if (!listing.crop) return;
    let cancelled = false;
    const reference = cropByName(listing.crop).price;
    setMandi({ price: reference, live: false, note: "" });
    void loadMarket(listing.farmer.stateCode, listing.farmer.district, listing.crop)
      .then((view) => !cancelled && setMandi({ price: view.current, live: view.source === "live", note: view.quotes[0] ? `${view.quotes[0].market}, ${view.quotes[0].arrival}` : "" }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [listing.crop, listing.farmer.stateCode, listing.farmer.district]);
  const fair = mandi ? fairPrice(listing, mandi.price) : null;
  if (!fair || !mandi) return null;
  const unit = listing.unit === "quintal" ? t("qtl") : t("kg");
  const bars = [
    { label: t("Mandi pays the farmer"), value: fair.mandi, tone: "bg-surface-3" },
    { label: t("Farmer gets here"), value: fair.farmerGets, tone: "bg-leaf" },
    { label: t("You pay here"), value: fair.pay, tone: "bg-accent" },
    ...(fair.retail ? [{ label: t("Typical shop price"), value: fair.retail, tone: "bg-surface-3" }] : []),
  ];
  const max = Math.max(...bars.map((bar) => bar.value));
  return (
    <section className="card card-pad">
      <p className="kicker">{t("Fair price, in the open")}</p>
      <h2 className="mt-1 text-lg font-bold">{t("Farmer earns {pct} vs the mandi", { pct: fair.farmerUp > 0 ? `+${fair.farmerUp}%` : `${fair.farmerUp}%` })}{fair.buyerSaves != null ? ` · ${fair.buyerSaves > 0 ? t("you save {pct}%", { pct: fair.buyerSaves }) : t("you save on freshness")}` : ""}</h2>
      <ul className="mt-4 space-y-2.5">
        {bars.map((bar) => (
          <li key={bar.label} className="text-sm">
            <div className="flex justify-between"><span className="text-muted">{bar.label}</span><b>₹{bar.value >= 100 ? Math.round(bar.value).toLocaleString("en-IN") : bar.value.toFixed(1)}/{unit}</b></div>
            <div className="mt-1 h-2 rounded-full bg-surface-2"><motion.div className={cx("h-2 rounded-full", bar.tone)} initial={{ width: 0 }} animate={{ width: `${(bar.value / max) * 100}%` }} transition={{ duration: 0.6 }} /></div>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-faint">
        {mandi.live
          ? `${t("Mandi price: live Agmarknet (data.gov.in) modal rate")}${mandi.note ? ` — ${mandi.note}` : ""}.`
          : ["Tomato", "Onion", "Potato", "Chilli", "Brinjal", "Okra"].includes(listing.crop ?? "")
            ? t("Mandi price: typical modal rate (live Agmarknet data unavailable right now).")
            : t("Mandi price: government MSP (live Agmarknet data unavailable right now).")}
        {fair.retail ? ` ${t("Shop price is a typical city retail markup.")}` : ""} {t("Kisaan Bazaar keeps {pct}% to run payments and delivery.", { pct: Math.round(COMMISSION * 100) })}
      </p>
    </section>
  );
}

function FarmerCard({ farmer }: { farmer: Farmer }) {
  const { buyer, t, lang } = useBazaar();
  return (
    <section className="card card-pad">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-leaf-soft font-bold text-leaf">{farmer.name.split(" ").map((part) => part[0]).slice(0, 2).join("")}</span>
          <div>
            <p className="font-bold">{farmer.name} {isSample(farmer) && <span className="ml-1 rounded-full bg-surface-3 px-2 py-0.5 text-[10px] font-semibold uppercase text-muted">{t("Sample farm")}</span>}</p>
            <p className="text-xs text-muted">{farmer.village}, {farmer.district}{buyer.place ? ` · ${t("{km} km away", { km: Math.round(distanceKm(farmer.location, buyer.location)) })}` : ""}</p>
          </div>
        </div>
        {farmer.ratingCount > 0 ? <Stars value={farmer.rating} count={farmer.ratingCount} /> : <Badge tone="sky">{t("New seller")}</Badge>}
      </div>
      {farmer.story && <p className="mt-3 text-sm text-muted">{farmer.story}</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div><p className="stat-label mb-2">{t("Verified identity")}</p><KycList farmer={farmer} /></div>
        <div className="space-y-1.5 text-sm">
          <p className="stat-label mb-2">{t("On Kisaan Bazaar")}</p>
          {farmer.fpo && <p className="flex items-center gap-2"><Landmark size={14} className="text-sky" /> {farmer.fpo}</p>}
          <p className="flex items-center gap-2"><Sprout size={14} className="text-leaf" /> {t("Selling since {date}", { date: new Date(farmer.memberSince).toLocaleDateString(localeOf(lang), { month: "short", year: "numeric" }) })}</p>
        </div>
      </div>
      <Link to={{ page: "farmer", id: farmer.id }} className="btn-soft mt-4 w-full">{t("See everything from this farm")} <ChevronRight size={15} /></Link>
    </section>
  );
}

/** Quantity slabs, with the buyer's current slab highlighted. */
function PriceSlabs({ listing, qty }: { listing: Listing; qty: number }) {
  const { t, u, q } = useText();
  const steps = priceSteps(listing);
  const wholesaleAt = wholesaleQty(listing.unit);
  const current = unitPrice(listing, qty);
  if (steps.length < 2 && wholesaleAt == null) return null;
  return (
    <div className="mt-4 rounded-2xl border border-line p-3">
      <p className="stat-label">{t("Buy more, pay less")}</p>
      <ul className="mt-2 space-y-1 text-sm">
        {steps.map((step, index) => {
          const next = steps[index + 1];
          const wholesale = wholesaleAt != null && step.minQty >= wholesaleAt;
          return (
            <li key={step.minQty} className={cx("flex items-center justify-between rounded-xl px-3 py-1.5", step.price === current ? "bg-accent-soft font-semibold" : "")}>
              <span>{q(step.minQty, listing.unit)}{next ? `–${q(Math.max(step.minQty, next.minQty - (listing.unit === "quintal" ? 1 : 0.25)), listing.unit)}` : "+"}{wholesale && <span className="ml-2 rounded-full bg-leaf-soft px-2 py-0.5 text-[10px] font-bold uppercase text-leaf">{t("Wholesale")}</span>}</span>
              <span>{rupees(step.price)}/{u(listing.unit)}</span>
            </li>
          );
        })}
      </ul>
      {wholesaleAt != null && <p className="mt-2 text-[11px] text-muted">{listing.negotiable
        ? t("Orders of 10 quintal ({qty}) or more are wholesale: lowest price, truck delivery or farm pickup, and you can make an offer.", { qty: q(wholesaleAt, listing.unit) })
        : t("Orders of 10 quintal ({qty}) or more are wholesale: lowest price, truck delivery or farm pickup.", { qty: q(wholesaleAt, listing.unit) })}</p>}
    </div>
  );
}

function OfferModal({ listing, qty, onClose }: { listing: Listing; qty: number; onClose: () => void }) {
  const { buyer, setBuyer, go } = useBazaar();
  const { t, u, q } = useText();
  const ask = unitPrice(listing, qty);
  const [price, setPrice] = useState(String(roundPrice(ask * 0.93)));
  const [phone, setPhone] = useState(buyer.phone);
  const [name, setName] = useState(buyer.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offer, setOffer] = useState<Offer | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const cleanPhone = phone.replace(/\D/g, "").slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError(t("Enter a valid 10-digit mobile number so we can reach you about this deal."));
      return;
    }
    const nextBuyer = { ...buyer, phone: cleanPhone, name: name.trim() };
    setBuyer(nextBuyer);
    setBusy(true);
    try {
      setOffer(offer
        ? await market.respondToOffer(offer.id, { accept: false, price: Number(price) })
        : await market.makeOffer({ listingId: listing.id, qty, price: Number(price), buyer: nextBuyer }));
    } catch (problem) {
      setError(t(problem instanceof Error ? problem.message : String(problem)));
    } finally {
      setBusy(false);
    }
  }

  async function accept() {
    if (!offer) return;
    setBusy(true);
    try {
      setOffer(await market.respondToOffer(offer.id, { accept: true }));
    } catch (problem) {
      setError(t(problem instanceof Error ? problem.message : String(problem)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open onClose={onClose} title={t("Make an offer · {name}", { name: listing.name })}>
      <p className="text-sm text-muted">{t("{qty} at the wholesale price of", { qty: q(qty, listing.unit) })} <b className="text-ink">{rupees(ask)}/{u(listing.unit)}</b> = {rupees(ask * qty)}. {t("Kisaan Bazaar negotiates for the farmer — they always get at least their fixed minimum.")}</p>
      {offer && (
        <ol className="mt-4 space-y-2" aria-label={t("Negotiation")}>
          {offer.rounds.map((round, index) => (
            <li key={index} className={cx("flex", round.by === "buyer" ? "justify-end" : "justify-start")}>
              <span className={cx("max-w-[85%] rounded-2xl px-3 py-2 text-sm", round.by === "buyer" ? "bg-accent text-accent-ink" : "bg-surface-2")}>
                <b>{round.by === "buyer" ? t("You") : t("Kisaan Bazaar")}: {rupees(round.price)}/{u(listing.unit)}</b>{round.note ? <span className="block text-xs opacity-80">{t(round.note)}</span> : null}
              </span>
            </li>
          ))}
        </ol>
      )}
      {offer?.status === "accepted" ? (
        <div className="mt-4 space-y-3">
          <p className="rounded-xl bg-leaf-soft px-3 py-2 text-sm font-semibold text-leaf" role="status">{t("Deal agreed at {price}/{unit} — {total} total. Valid for 24 hours.", { price: rupees(offer.currentPrice), unit: u(listing.unit), total: rupees(offer.currentPrice * offer.qty) })}</p>
          <button className="btn-primary w-full" onClick={() => { onClose(); go({ page: "offers" }); }}>{t("Go to my offers to check out")}</button>
        </div>
      ) : offer?.status === "countered" ? (
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <button type="button" className="btn-primary w-full" onClick={() => void accept()} disabled={busy}>{t("Accept {price}/{unit}", { price: rupees(offer.currentPrice), unit: u(listing.unit) })}</button>
          <div className="flex gap-2">
            <label className="field flex-1"><span>{t("Or counter (₹ per {unit})", { unit: u(listing.unit) })}</span><input className="input" type="number" min="1" value={price} onChange={(event) => setPrice(event.target.value)} aria-label={t("Your counter price")} /></label>
            <button className="btn-ghost self-end" disabled={busy}>{busy ? <Spinner /> : null} {t("Counter")}</button>
          </div>
        </form>
      ) : !offer ? (
        <form className="mt-4 space-y-3" onSubmit={submit}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field"><span>{t("Your name / business")}</span><input className="input" value={name} onChange={(event) => setName(event.target.value)} required /></label>
            <label className="field"><span>{t("Mobile number")}</span><input className="input" inputMode="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required aria-label={t("Offer mobile number")} /></label>
          </div>
          <label className="field"><span>{t("Your price (₹ per {unit})", { unit: u(listing.unit) })}</span><input className="input text-lg font-bold" type="number" min="1" value={price} onChange={(event) => setPrice(event.target.value)} aria-label={t("Your offer price")} /></label>
          <button className="btn-primary w-full" disabled={busy}>{busy ? <Spinner /> : null} {t("Send offer")}</button>
        </form>
      ) : <p className="mt-4 text-sm text-muted">{t("This offer is {status}.", { status: t(offer.status) })}</p>}
      {error && <p role="alert" className="mt-3 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </Modal>
  );
}

function Product({ id }: { id: string }) {
  const { addToCart, buyer, go, buyerMode } = useBazaar();
  const { t, lang, u, q } = useText();
  const [listing, setListing] = useState<Listing | null | undefined>(undefined);
  const [qty, setQty] = useState(1);
  const [offering, setOffering] = useState(false);
  useEffect(() => {
    void market.listing(id).then((result) => {
      setListing(result);
      if (result) {
        const bulk = wholesaleQty(result.unit);
        setQty(buyerMode === "wholesale" && bulk != null && bulk <= result.available ? bulk : result.minQty);
      }
    });
    // Start quantity is chosen once per product.
  }, [id]);
  if (listing === undefined) return <p className="flex items-center gap-2 text-muted"><Spinner /> {t("Loading…")}</p>;
  if (!listing) return <p className="text-muted">{t("This product is no longer listed.")}</p>;
  const badge = organicBadge(listing.organic, t, lang);
  const km = distanceKm(listing.farmer.location, buyer.location);
  const price = unitPrice(listing, qty);
  const type = buyerType(qty, listing.unit);
  const wholesaleAt = wholesaleQty(listing.unit);
  const outOfRange = Boolean(buyer.place) && straightKm(listing.farmer.location, buyer.location) > RETAIL_RADIUS_KM;
  const quick = [...new Set([listing.minQty, ...listing.slabs.map((slab) => slab.minQty), ...(wholesaleAt != null ? [wholesaleAt] : [])])].filter((value) => value <= listing.available).sort((a, b) => a - b).slice(0, 4);
  return (
    <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1fr_1fr]">
      <div className="space-y-5">
        <ProductTile listing={listing} size="lg" />
        <FairPriceCard listing={listing} />
      </div>
      <div className="space-y-5">
        <section className="card card-pad">
          <span className={cx("inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide", badge.tone)}>{badge.label}</span>
          <h1 className="mt-3 text-3xl font-bold tracking-tight">{listing.name}</h1>
          {listing.localName && <p className="text-muted">{listing.localName}{listing.variety ? ` · ${listing.variety}` : ""}</p>}
          <p className="mt-3 flex flex-wrap items-baseline gap-2 text-3xl font-bold">
            {rupees(price)}<span className="text-base font-normal text-muted"> / {u(listing.unit)}</span>
            {price < listing.price && <span className="text-base font-normal text-faint line-through">{rupees(listing.price)}</span>}
            <span className={cx("rounded-full px-2.5 py-1 text-[11px] font-bold uppercase", type === "wholesale" ? "tone-leaf" : "tone-sky")}>{type === "wholesale" ? t("Wholesale buyer") : t("Retail")}</span>
          </p>
          <ul className="mt-4 space-y-1.5 text-sm text-muted">
            <li className="flex items-center gap-2"><Clock size={15} className="text-accent" /> {freshness(listing.harvestedOn, t, lang)}</li>
            <li className="flex items-start gap-2"><ShieldCheck size={15} className="mt-0.5 shrink-0 text-leaf" /> {badge.detail}</li>
            <li className="flex items-center gap-2"><Truck size={15} className="text-sky" /> {buyer.place ? t("{km} km from {place} · ", { km: Math.round(km), place: buyer.place.split(",")[0] }) : t("Set your location for exact delivery · ")}{type === "wholesale" ? t("truck delivery {fee}", { fee: rupees(deliveryFee(price * qty, km, "home", true)) }) : t("delivery {fee}, free above {min}", { fee: rupees(deliveryFee(price * qty, km, "home")), min: rupees(FREE_DELIVERY_ABOVE) })}{listing.pickupAvailable ? ` · ${t("farm pickup free")}` : ""}</li>
            <li className="flex items-center gap-2"><Package size={15} /> {t("{qty} left · minimum {min}", { qty: q(listing.available, listing.unit), min: q(listing.minQty, listing.unit) })}</li>
          </ul>
          {listing.description && <p className="mt-4 text-sm">{listing.description}</p>}
          {outOfRange && type === "retail" && <p className="mt-4 rounded-xl bg-amber-soft px-3 py-2 text-sm text-amber">{t("This farm is more than {km} km from you, so it can only supply wholesale orders ({qty} or more), delivered by truck.", { km: RETAIL_RADIUS_KM, qty: q(wholesaleAt ?? 0, listing.unit) })}</p>}
          <PriceSlabs listing={listing} qty={qty} />
          <div className="mt-4 flex flex-wrap gap-2" aria-label={t("Quick quantities")}>
            {quick.map((value) => (
              <button key={value} type="button" className={cx("chip", qty === value && "!border-accent !text-accent")} onClick={() => setQty(value)}>{q(value, listing.unit)}{wholesaleAt != null && value >= wholesaleAt ? ` · ${t("wholesale")}` : ""}</button>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 rounded-full border border-line bg-surface-2 px-3">
              <input className="w-24 bg-transparent py-2 text-center font-bold outline-none" type="number" min={listing.minQty} max={listing.available} step="any" value={qty} onChange={(event) => setQty(Math.min(listing.available, Math.max(0, Number(event.target.value) || 0)))} aria-label={t("quantity")} />
              <span className="text-sm text-muted">{u(listing.unit)}</span>
            </label>
            <button className="btn-primary flex-1" onClick={() => { addToCart(listing, qty); go({ page: "cart" }); }} disabled={listing.available < listing.minQty || qty < listing.minQty || (outOfRange && type === "retail")}>
              <ShoppingCart size={16} /> {t("Add {qty} · {price}", { qty: q(qty, listing.unit), price: rupees(qty * price) })}
            </button>
          </div>
          {listing.negotiable && wholesaleAt != null && (
            type === "wholesale"
              ? <button className="btn-ghost mt-3 w-full" onClick={() => setOffering(true)}><Handshake size={16} /> {t("Make an offer for {qty}", { qty: q(qty, listing.unit) })}</button>
              : <p className="mt-3 text-xs text-muted">{t("Buying {qty} or more? You get the wholesale price and can make an offer.", { qty: q(wholesaleAt, listing.unit) })}</p>
          )}
        </section>
        <FarmerCard farmer={listing.farmer} />
      </div>
      {offering && <OfferModal listing={listing} qty={qty} onClose={() => setOffering(false)} />}
    </div>
  );
}

function Offers() {
  const { buyer, addToCart, go } = useBazaar();
  const { t, u, q } = useText();
  const [offers, setOffers] = useState<Offer[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const load = () => (buyer.phone ? market.offers(buyer.phone).then(setOffers) : Promise.resolve(setOffers([])));
  useEffect(() => {
    void load();
    // Reload when the buyer's phone changes.
  }, [buyer.phone]);

  async function checkout(offer: Offer) {
    setBusy(offer.id);
    const listing = await market.listing(offer.listingId);
    setBusy(null);
    if (!listing) return;
    addToCart(listing, offer.qty, { offerId: offer.id, price: offer.currentPrice });
    go({ page: "cart" });
  }
  async function act(offer: Offer, action: "accept" | "decline") {
    setBusy(offer.id);
    try {
      if (action === "accept") await market.respondToOffer(offer.id, { accept: true });
      else await market.declineOffer(offer.id);
      await load();
    } finally {
      setBusy(null);
    }
  }

  const tone: Record<Offer["status"], string> = { accepted: "tone-leaf", countered: "tone-amber", declined: "tone-danger", expired: "tone-danger", ordered: "tone-sky" };
  return (
    <section className="card card-pad">
      <h1 className="text-2xl font-bold">{t("Your wholesale offers")}</h1>
      <p className="text-sm text-muted">{t("Offers on 10 quintal or more. Kisaan Bazaar answers instantly; agreed prices are held for 24 hours.")}</p>
      {!offers ? <p className="mt-4 flex items-center gap-2 text-muted"><Spinner /> {t("Loading…")}</p> : !offers.length ? <p className="mt-4 text-muted">{t("No offers yet. Open a product, choose 10 quintal or more and tap “Make an offer”.")}</p> : (
        <ul className="mt-4 divide-y divide-line">
          {offers.map((offer) => (
            <li key={offer.id} className="flex flex-wrap items-center gap-3 py-3">
              <span className="text-2xl" aria-hidden>{offer.emoji ?? "🧺"}</span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{offer.listingName} · {q(offer.qty, offer.unit)}</p>
                <p className="text-xs text-muted">{t("Asked {price}", { price: rupees(offer.askPrice) })} → {offer.status === "accepted" || offer.status === "ordered" ? t("agreed") : t("on the table")} <b className="text-ink">{rupees(offer.currentPrice)}/{u(offer.unit)}</b> · {offer.farmerName}</p>
              </div>
              <span className={cx("rounded-full px-2.5 py-1 text-[11px] font-bold uppercase", tone[offer.status])}>{t(offer.status)}</span>
              {offer.status === "accepted" && <button className="btn-primary" onClick={() => void checkout(offer)} disabled={busy === offer.id}>{t("Check out · {total}", { total: rupees(offer.currentPrice * offer.qty) })}</button>}
              {offer.status === "countered" && (
                <>
                  <button className="btn-primary" onClick={() => void act(offer, "accept")} disabled={busy === offer.id}>{t("Accept {price}", { price: rupees(offer.currentPrice) })}</button>
                  <button className="btn-ghost" onClick={() => void act(offer, "decline")} disabled={busy === offer.id}>{t("Decline")}</button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function FarmerPage({ id }: { id: string }) {
  const { t, u } = useText();
  const [data, setData] = useState<{ farmer: Farmer; listings: Listing[] } | null | undefined>(undefined);
  useEffect(() => {
    void market.farmer(id).then(setData);
  }, [id]);
  if (data === undefined) return <p className="flex items-center gap-2 text-muted"><Spinner /> {t("Loading…")}</p>;
  if (!data) return <p className="text-muted">{t("Farm not found.")}</p>;
  return (
    <div className="space-y-5">
      <FarmerCard farmer={data.farmer} />
      <h2 className="text-lg font-bold">{t("From this farm")}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {data.listings.map((listing) => (
          <Link key={listing.id} to={{ page: "product", id: listing.id }} className="card p-3 text-left" label={listing.name}>
            <ProductTile listing={listing} />
            <p className="mt-3 font-semibold">{listing.name}</p>
            <p className="text-sm font-bold">{rupees(listing.price)}<span className="text-xs font-normal text-muted">/{u(listing.unit)}</span></p>
          </Link>
        ))}
      </div>
    </div>
  );
}

// ---------- Cart & checkout ----------

function useQuote(mode: DeliveryMode) {
  const { cart, buyer } = useBazaar();
  const [quote, setQuote] = useState<Quote | null>(null);
  const key = JSON.stringify([cart.map((line) => [line.listingId, line.qty, line.offerId]), buyer.location, mode]);
  useEffect(() => {
    let cancelled = false;
    void market.quote(cart.map(({ listingId, qty, offerId }) => ({ listingId, qty, offerId })), buyer, mode).then((result) => !cancelled && setQuote(result));
    return () => {
      cancelled = true;
    };
    // `key` captures cart, location and mode.
  }, [key]);
  return quote;
}

function Bill({ quote, mode }: { quote: Quote | null; mode: DeliveryMode }) {
  const { t } = useBazaar();
  if (!quote) return <p className="flex items-center gap-2 text-sm text-muted"><Spinner /> {t("Calculating…")}</p>;
  return (
    <dl className="space-y-2 text-sm">
      <div className="flex justify-between"><dt className="text-muted">{t("Items")}</dt><dd>{rupees(quote.subtotal)}</dd></div>
      <div className="flex justify-between"><dt className="text-muted">{mode === "pickup" ? t("Farm pickup") : t("Delivery · {km} km", { km: quote.distanceKm })}</dt><dd>{quote.deliveryFee ? rupees(quote.deliveryFee) : <span className="text-leaf">{t("Free")}</span>}</dd></div>
      <div className="flex justify-between border-t border-line pt-2 text-base font-bold"><dt>{t("Total")}</dt><dd>{rupees(quote.total)}</dd></div>
      <div className="flex items-center justify-between rounded-xl bg-leaf-soft px-3 py-2 text-xs text-leaf"><dt className="flex items-center gap-1.5"><Sprout size={13} /> {t("Goes to the farmers")}</dt><dd className="font-bold">{rupees(quote.farmerPayout)}</dd></div>
    </dl>
  );
}

function Cart() {
  const { cart, setQty, go } = useBazaar();
  const { t, u, q } = useText();
  const quote = useQuote("home");
  if (!cart.length) {
    return (
      <div className="card card-pad flex flex-col items-center gap-3 py-14 text-center">
        <ShoppingBag size={36} className="text-faint" />
        <p className="text-lg font-semibold">{t("Your basket is empty")}</p>
        <Link to={{ page: "home" }} className="btn-primary">{t("Browse fresh produce")}</Link>
      </div>
    );
  }
  const farms = [...new Set(cart.map((line) => line.listing.farmer.name))];
  return (
    <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
      <section className="card card-pad">
        <h1 className="text-2xl font-bold">{t("Your basket")}</h1>
        <p className="text-sm text-muted">{t(farms.length > 1 ? "From {n} farms: {names}" : "From {n} farm: {names}", { n: farms.length, names: farms.join(", ") })}</p>
        <ul className="mt-4 divide-y divide-line">
          {cart.map((line) => (
            <li key={line.listingId} className="flex flex-wrap items-center gap-3 py-3">
              <CropImage listing={line.listing} className="h-12 w-12 rounded-xl" />
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold">{line.listing.name}</p>
                <p className="truncate text-xs text-muted">{rupees(line.listing.price)}/{u(line.listing.unit)} · {line.listing.farmer.name}</p>
              </div>
              <div className="flex w-full items-center justify-end gap-3 sm:w-auto">
                {line.offerId
                  ? <span className="rounded-full bg-leaf-soft px-3 py-1.5 text-xs font-bold text-leaf">{t("Deal · {qty} @ {price}", { qty: q(line.qty, line.listing.unit), price: rupees(line.agreedPrice ?? 0) })}</span>
                  : <QtyStepper value={line.qty} min={0} max={line.listing.available} stepBy={step(line.listing.minQty)} onChange={(qty) => setQty(line.listingId, qty < line.listing.minQty ? 0 : qty)} label={t("{name} quantity", { name: line.listing.name })} />}
                <p className="w-24 text-right font-bold">{rupees(line.qty * linePrice(line))}</p>
                <button className="icon-btn h-8 w-8 hover:text-danger" onClick={() => setQty(line.listingId, 0)} aria-label={t("Remove {name}", { name: line.listing.name })}><Trash2 size={14} /></button>
              </div>
            </li>
          ))}
        </ul>
        {quote?.unavailable.length ? (
          <ul className="mt-2 space-y-1 rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">
            {quote.unavailable.map((id) => <li key={id}>{cart.find((line) => line.listingId === id)?.listing.name}: {t(quote.reasons?.[id] ?? "No longer available.")}</li>)}
          </ul>
        ) : null}
      </section>
      <aside className="card card-pad h-fit space-y-4">
        <Bill quote={quote} mode="home" />
        {quote && quote.subtotal < FREE_DELIVERY_ABOVE && <p className="text-xs text-muted">{t("Add {amount} more for free delivery.", { amount: rupees(FREE_DELIVERY_ABOVE - quote.subtotal) })}</p>}
        <button className="btn-primary w-full" onClick={() => go({ page: "checkout" })} disabled={!quote || quote.unavailable.length > 0}>{t("Checkout")} <ChevronRight size={15} /></button>
      </aside>
    </div>
  );
}

function slots() {
  const now = new Date();
  const list: string[] = [];
  if (now.getHours() < 15) list.push("Today, 5–8 pm");
  list.push("Tomorrow, 7–10 am", "Tomorrow, 5–8 pm");
  return list;
}

function Checkout() {
  const { cart, buyer, setBuyer, clearCart, go } = useBazaar();
  const { rememberBuyer } = useBazaarAuth();
  const { t, q } = useText();
  const [mode, setMode] = useState<DeliveryMode>("home");
  const [logistics, setLogistics] = useState<Logistics>("partner");
  const [slot, setSlot] = useState(slots()[0]);
  const [payment, setPayment] = useState<PaymentMethod>("upi-on-delivery");
  const [form, setForm] = useState(buyer);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [locating, setLocating] = useState(false);
  const [canPrepay, setCanPrepay] = useState(false);
  const quote = useQuote(mode);
  const wholesale = cart.some((line) => buyerType(line.qty, line.listing.unit) === "wholesale");
  useEffect(() => {
    void aiStatus().then((status) => setCanPrepay(Boolean(status.payments)));
  }, []);
  // The quote (delivery fee, total, prepaid amount) must use the delivery point being edited here, not a stale one.
  useEffect(() => {
    if (form.location.lat !== buyer.location.lat || form.location.lon !== buyer.location.lon) setBuyer({ ...buyer, location: form.location, place: form.place, pincode: form.pincode });
    // Only a moved delivery point should trigger this.
  }, [form.location.lat, form.location.lon]);

  if (!cart.length) return <Cart />;

  async function useGps() {
    setLocating(true);
    try {
      const found = await placeFromGps();
      setForm((current) => ({ ...current, location: { lat: found.lat, lon: found.lon }, place: found.place, pincode: found.pincode || current.pincode }));
    } catch (problem) {
      setError(t(problem instanceof Error ? problem.message : "Could not read your location."));
    } finally {
      setLocating(false);
    }
  }

  /** A typed pincode moves the delivery point there, so distance and delivery fee stay true. */
  async function lookupPincode() {
    if (!/^[1-9]\d{5}$/.test(form.pincode) || form.pincode === buyer.pincode) return;
    setLocating(true);
    try {
      const found = await placeFromPincode(form.pincode);
      if (found) {
        setForm((current) => ({ ...current, location: { lat: found.lat, lon: found.lon }, place: found.place }));
        setBuyer({ ...buyer, location: { lat: found.lat, lon: found.lon }, place: found.place, pincode: found.pincode });
      }
    } catch {
      // Keep the previous location if the lookup fails.
    } finally {
      setLocating(false);
    }
  }

  async function place(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!/^[6-9]\d{9}$/.test(form.phone.replace(/\D/g, "").slice(-10))) {
      setError(t("Enter a valid 10-digit mobile number — the rider calls this number."));
      return;
    }
    if (mode === "home" && form.address.trim().length < 8) {
      setError(t("Enter your full delivery address."));
      return;
    }
    const buyerDetails = { ...form, phone: form.phone.replace(/\D/g, "").slice(-10), name: form.name.trim(), address: form.address.trim(), ...(wholesale ? { wholesaleKind } : {}) };
    setBuyer(buyerDetails);
    // Signed in? The same details are then waiting on the buyer's other phones.
    rememberBuyer(buyerDetails);
    setBusy(true);
    try {
      let paid: { paymentId: string; proof: string } | undefined;
      if (payment === "prepaid") {
        if (!quote) throw new Error(t("Still calculating the total."));
        paid = await payForOrder(quote.total, `basket-${Date.now()}`, buyerDetails);
      }
      const order = await market.placeOrder({ items: cart.map(({ listingId, qty, offerId }) => ({ listingId, qty, offerId })), buyer: buyerDetails, mode, slot, payment, paymentReference: paid?.paymentId, paymentProof: paid?.proof, ...(wholesale && mode === "home" ? { logistics } : {}) });
      clearCart();
      go({ page: "order", id: order.id });
    } catch (problem) {
      const message = problem instanceof Error ? problem.message : String(problem);
      if (message !== "dismissed") setError(t(message));
    } finally {
      setBusy(false);
    }
  }

  const paymentOptions: { id: PaymentMethod; label: string; detail: string; disabled?: boolean }[] = [
    { id: "upi-on-delivery", label: t("UPI on delivery"), detail: t("Scan the rider's QR when your order arrives") },
    { id: "cod", label: t("Cash on delivery"), detail: t("Pay the rider in cash") },
    { id: "prepaid", label: t("Pay now · UPI / card"), detail: canPrepay ? t("Secure Razorpay checkout") : t("Online payment is not switched on for this server yet"), disabled: !canPrepay },
  ];

  // Wholesale only: who the buyer is, and whose truck carries the load.
  const wholesaleKind: WholesaleKind = form.wholesaleKind ?? "individual";
  const kindOptions: { id: WholesaleKind; label: string; detail: string }[] = [
    { id: "institutional", label: t("Institution"), detail: t("Mandi trader, hotel, processor or FPO") },
    { id: "individual", label: t("Individual"), detail: t("Buying in bulk for yourself or your family") },
  ];
  const truckOptions: { id: Logistics; label: string; detail: string }[] = [
    { id: "partner", label: t("Kisaan Bazaar logistics partner"), detail: t("We book and track the truck for you") },
    { id: "self", label: t("I will arrange my own truck"), detail: t("Send your own vehicle to the farm to collect the load") },
  ];

  return (
    <form className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]" onSubmit={place}>
      <div className="space-y-5">
        <section className="card card-pad space-y-3">
          <h1 className="text-2xl font-bold">{t("Checkout")}</h1>
          <SignInPrompt />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="field"><span>{t("Your name")}</span><input className="input" required value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} autoComplete="name" /></label>
            <label className="field"><span>{t("Mobile number")}</span><input className="input" required inputMode="tel" value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} placeholder="98xxxxxxxx" autoComplete="tel" /></label>
          </div>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Delivery or pickup")}>
            {(["home", "pickup"] as const).map((option) => (
              <button type="button" key={option} role="radio" aria-checked={mode === option} onClick={() => setMode(option)} className={cx("flex-1 rounded-2xl border p-3 text-left text-sm", mode === option ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                <span className="flex items-center gap-2 font-semibold">{option === "home" ? (wholesale ? <Truck size={16} /> : <Bike size={16} />) : <Store size={16} />} {option === "home" ? (wholesale ? t("Truck delivery") : t("Home delivery")) : t("Pick up at the farm")}</span>
                <span className="text-xs text-muted">{option === "home" ? (wholesale ? t("Mini-truck from the farm to your godown or shop") : t("Rider brings it in an insulated crate")) : wholesale ? t("Bring your own vehicle — free") : t("Meet the farmer — free")}</span>
              </button>
            ))}
          </div>
          {wholesale && (
            <>
              <div>
                <p className="field mb-1.5">{t("Buyer type")}</p>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Buyer type")}>
                  {kindOptions.map((option) => (
                    <button type="button" key={option.id} role="radio" aria-checked={wholesaleKind === option.id} onClick={() => setForm({ ...form, wholesaleKind: option.id })} className={cx("flex-1 rounded-2xl border p-3 text-left text-sm", wholesaleKind === option.id ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                      <span className="flex items-center gap-2 font-semibold">{option.id === "institutional" ? <Landmark size={16} /> : <UserRound size={16} />} {option.label}</span>
                      <span className="text-xs text-muted">{option.detail}</span>
                    </button>
                  ))}
                </div>
              </div>
              {mode === "home" && (
                <div>
                  <p className="field mb-1.5">{t("Truck")}</p>
                  <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t("Truck")}>
                    {truckOptions.map((option) => (
                      <button type="button" key={option.id} role="radio" aria-checked={logistics === option.id} onClick={() => setLogistics(option.id)} className={cx("flex-1 rounded-2xl border p-3 text-left text-sm", logistics === option.id ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                        <span className="flex items-center gap-2 font-semibold"><Truck size={16} /> {option.label}</span>
                        <span className="text-xs text-muted">{option.detail}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          {mode === "home" && (
            <>
              <label className="field"><span>{t("Delivery address")}</span><textarea className="input min-h-20" required value={form.address} onChange={(event) => setForm({ ...form, address: event.target.value })} autoComplete="street-address" placeholder={t("House, street, landmark")} /></label>
              <div className="flex flex-wrap items-end gap-2">
                <label className="field"><span>{t("Pincode")}</span><input className="input w-32" value={form.pincode} onChange={(event) => setForm({ ...form, pincode: event.target.value.replace(/\D/g, "").slice(0, 6) })} onBlur={() => void lookupPincode()} inputMode="numeric" autoComplete="postal-code" /></label>
                {form.place && <p className="self-end pb-2 text-xs text-muted"><MapPin size={12} className="inline" /> {form.place}</p>}
                <button type="button" className="btn-ghost" onClick={() => void useGps()} disabled={locating}>{locating ? <Spinner /> : <Crosshair size={15} />} {t("Use my exact location")}</button>
              </div>
              <div>
                <p className="field mb-1.5">{t("Exact delivery point — tap the map or drag the pin")}</p>
                <MapPicker kind="home" label={t("Delivery location map")} className="h-56" value={form.location} onChange={(location) => setForm((current) => ({ ...current, location }))} />
              </div>
            </>
          )}
          <label className="field">
            <span>{mode === "home" ? t("Delivery slot") : t("Pickup slot")}</span>
            <select className="input" value={slot} onChange={(event) => setSlot(event.target.value)}>{slots().map((item) => <option key={item} value={item}>{t(item)}</option>)}</select>
          </label>
        </section>
        <section className="card card-pad">
          <p className="kicker">{t("Payment")}</p>
          <div className="mt-3 space-y-2" role="radiogroup" aria-label={t("Payment method")}>
            {paymentOptions.map((option) => (
              <button type="button" key={option.id} role="radio" aria-checked={payment === option.id} disabled={option.disabled} onClick={() => setPayment(option.id)} className={cx("flex w-full items-center gap-3 rounded-2xl border p-3 text-left text-sm disabled:opacity-50", payment === option.id ? "border-accent bg-accent-soft" : "border-line bg-surface-2")}>
                <Wallet size={17} className="text-accent" />
                <span><span className="block font-semibold">{option.label}</span><span className="text-xs text-muted">{option.detail}</span></span>
              </button>
            ))}
          </div>
        </section>
      </div>
      <aside className="card card-pad h-fit space-y-4">
        <p className="kicker">{t("Order summary")}</p>
        <ul className="space-y-1 text-sm">
          {cart.map((line) => <li key={line.listingId} className="flex justify-between gap-2"><span className="truncate">{line.listing.emoji} {line.listing.name} × {q(line.qty, line.listing.unit)}</span><span>{rupees(line.qty * linePrice(line))}</span></li>)}
        </ul>
        <Bill quote={quote} mode={mode} />
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <button className="btn-primary w-full" disabled={busy || !quote}>{busy ? <Spinner /> : <ReceiptText size={16} />} {payment === "prepaid" ? t("Pay {amount}", { amount: quote ? rupees(quote.total) : "" }) : t("Place order")}</button>
        <p className="text-[11px] text-faint">{t("By ordering you agree to pay the farmer through Kisaan Bazaar. Freshness guarantee: report a problem within 24 hours for a refund.")}</p>
      </aside>
    </form>
  );
}

// ---------- Orders & tracking ----------

const STEPS: { status: OrderStatus; label: string; icon: typeof Package }[] = [
  { status: "placed", label: "Order placed", icon: ReceiptText },
  { status: "confirmed", label: "Farmer confirmed", icon: CheckCircle2 },
  { status: "packed", label: "Harvested & packed", icon: Package },
  { status: "picked-up", label: "Rider picked up", icon: Bike },
  { status: "out-for-delivery", label: "On the way", icon: Truck },
  { status: "delivered", label: "Delivered", icon: ShoppingBag },
];

function Orders() {
  const { buyer, t } = useBazaar();
  const [orders, setOrders] = useState<Order[] | null>(null);
  useEffect(() => {
    if (!buyer.phone) {
      setOrders([]);
      return;
    }
    void market.orders(buyer.phone).then(setOrders);
  }, [buyer.phone]);
  return (
    <section className="card card-pad">
      <h1 className="text-2xl font-bold">{t("Your orders")}</h1>
      <SignInPrompt />
      {!orders ? <p className="mt-4 flex items-center gap-2 text-muted"><Spinner /> {t("Loading…")}</p> : !orders.length ? <p className="mt-4 text-muted">{t("No orders yet.")}</p> : (
        <ul className="mt-4 divide-y divide-line">
          {orders.map((order) => (
            <li key={order.id}>
              <Link to={{ page: "order", id: order.id }} className="flex w-full items-center gap-3 py-3 text-left" label={t("Order {id}", { id: order.id })}>
                <span className="text-2xl" aria-hidden>{order.items[0]?.emoji ?? "🧺"}</span>
                <span className="min-w-0 flex-1">
                  <span className="block font-semibold">{order.id} · {rupees(order.total)}</span>
                  <span className="block truncate text-xs text-muted">{order.items.map((item) => item.name).join(", ")}</span>
                </span>
                <span className={cx("rounded-full px-2.5 py-1 text-[11px] font-bold uppercase", order.status === "delivered" ? "tone-leaf" : "tone-amber")}>{t(STEPS.find((item) => item.status === order.status)?.label ?? order.status)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

const hoursLeft = (iso: string) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / 3600_000));

/**
 * What the buyer must do when the produce changes hands, and where their money
 * is while that happens: photograph the goods, inspect a wholesale load, and
 * see the escrow countdown rather than wondering if the farmer has been paid.
 */
function HandoverPanel({ order, onChange }: { order: Order; onChange: (order: Order) => void }) {
  const { t } = useBazaar();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const collecting = order.delivery.mode === "pickup";
  const arrived = order.status === "packed" || order.status === "delivered";
  const { escrow, inspection, handover } = order;

  async function run(label: string, work: () => Promise<Order>) {
    setBusy(label);
    setError("");
    try {
      onChange(await work());
      return true;
    } catch (failure) {
      setError(t(failure instanceof Error ? failure.message : "That didn't go through."));
      return false;
    } finally {
      setBusy("");
    }
  }

  const takePhoto = async (file: File | undefined) => {
    if (!file) return;
    const photoUrl = await shrinkPhoto(file);
    await run("photo", () => market.recordHandover(order.id, { by: "buyer", photoUrl }));
  };

  // "Report a problem": stops the release until the farmer refunds or the buyer withdraws.
  type Reason = Parameters<typeof market.reportProblem>[1]["reason"];
  const REASONS: [Reason, string][] = [
    ["not-received", "Didn't receive it"],
    ["quality", "Poor quality"],
    ["quantity", "Less than ordered"],
    ["wrong-item", "Wrong item"],
    ["other", "Something else"],
  ];
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<Reason>("quality");
  const [note, setNote] = useState("");
  const { dispute } = order;
  const reasonLabel = (value: Reason) => t(REASONS.find(([key]) => key === value)?.[1] ?? "Something else");

  if (order.status === "cancelled") {
    // Unconfirmed orders expire after 24 h; say so instead of silently showing nothing.
    if (!order.timeline.some((entry) => entry.reason === "expired")) return null;
    return (
      <section className="card card-pad text-sm">
        <p className="font-semibold">{t("This order expired")}</p>
        <p className="mt-1 text-muted">{t("The farmer didn't confirm it within 24 h, so it was cancelled and nothing is charged.")}</p>
      </section>
    );
  }

  return (
    <section className="card card-pad space-y-4">
      <div className="flex items-start gap-3">
        <IconTile tone={escrow.status === "released" ? "leaf" : escrow.status === "refunded" ? "danger" : "accent"} size="sm"><ShieldCheck size={16} /></IconTile>
        <div className="min-w-0 flex-1 text-sm">
          <p className="font-semibold">
            {escrow.status === "held" ? t("Your payment is protected") : escrow.status === "released" ? t("Paid to the farmer") : t("Refunded to you")}
          </p>
          <p className="mt-1 text-muted">
            {escrow.status === "refunded"
              ? dispute?.status === "refunded"
                ? t("The farmer refunded you after your complaint.")
                : t("The load did not pass inspection, so the money came back to you.")
              : escrow.status === "released"
                ? t("{amount} was released to the farmer.", { amount: rupees(escrow.amount) })
                : escrow.blockedBy === "inspection"
                  ? t("{amount} stays with Kisaan Bazaar until you confirm the load is what you ordered.", { amount: rupees(escrow.amount) })
                  : escrow.blockedBy === "dispute"
                    ? t("{amount} is on hold while your complaint is open.", { amount: rupees(escrow.amount) })
                    : escrow.releaseDueAt
                    ? t("{amount} goes to the farmer in about {hours} h — time enough to tell us if something is wrong.", { amount: rupees(escrow.amount), hours: hoursLeft(escrow.releaseDueAt) })
                    : t("{amount} is held by Kisaan Bazaar until 24 h after you have the produce.", { amount: rupees(escrow.amount) })}
          </p>
        </div>
      </div>

      {arrived && (
        <div className="rounded-2xl bg-surface-2 p-4">
          <p className="text-sm font-semibold">{collecting ? t("Photograph it before you leave the farm") : t("Photograph what arrived")}</p>
          <p className="mt-1 text-xs text-muted">{t("One photo at handover settles any later disagreement about quality or quantity.")}</p>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            {handover.buyerPhotoUrl
              ? <img src={handover.buyerPhotoUrl} alt={t("The produce at handover")} className="h-16 w-16 rounded-xl object-cover" />
              : <label className="btn-ghost cursor-pointer">
                  <Camera size={15} /> {busy === "photo" ? t("Saving…") : t("Take photo")}
                  <input type="file" accept="image/*" capture="environment" hidden onChange={(event) => void takePhoto(event.target.files?.[0])} />
                </label>}
            {handover.sellerPhotoUrl && (
              <span className="flex items-center gap-2 text-xs text-muted">
                <img src={handover.sellerPhotoUrl} alt={t("The produce as the farmer handed it over")} className="h-16 w-16 rounded-xl object-cover" />
                {t("Farmer's photo")}
              </span>
            )}
          </div>
        </div>
      )}

      {inspection.required && (
        <div className="rounded-2xl bg-surface-2 p-4">
          <p className="text-sm font-semibold">{t("Inspect the load")}</p>
          <p className="mt-1 text-xs text-muted">
            {inspection.status === "pending"
              ? t("Wholesale orders are checked before the farmer is paid. Nothing is released until you confirm.")
              : inspection.status === "passed"
                ? t("You accepted the load. The farmer is paid 24 h later.")
                : t("You rejected the load and your money was refunded.")}
          </p>
          {inspection.status === "pending" && arrived && (
            <div className="mt-3 flex flex-wrap gap-2">
              <button className="btn-primary" disabled={Boolean(busy)} onClick={() => void run("pass", () => market.recordInspection(order.id, { passed: true }))}>
                <CheckCircle2 size={15} /> {t("Load is as ordered")}
              </button>
              <button className="btn-ghost text-danger" disabled={Boolean(busy)} onClick={() => void run("fail", () => market.recordInspection(order.id, { passed: false, note: "Rejected at inspection" }))}>
                {t("Reject the load")}
              </button>
            </div>
          )}
        </div>
      )}

      {dispute?.status === "open" && (
        <div className="rounded-2xl bg-danger-soft p-4 text-sm">
          <p className="font-semibold text-danger">{t("You reported: {reason}", { reason: reasonLabel(dispute.reason) })}</p>
          <p className="mt-1 text-xs text-muted">{t("The money stays on hold. The farmer can refund you, or you can withdraw the complaint once it's sorted.")}</p>
          <button className="btn-ghost mt-3" disabled={Boolean(busy)} onClick={() => void run("withdraw", () => market.withdrawProblem(order.id))}>
            {busy === "withdraw" ? t("Saving…") : t("Withdraw complaint")}
          </button>
        </div>
      )}
      {dispute?.status === "withdrawn" && <p className="text-xs text-muted">{t("You withdrew your complaint. The farmer is paid 24 h later.")}</p>}
      {!dispute && escrow.status === "held" && (
        reporting ? (
          <form
            className="space-y-3 rounded-2xl bg-surface-2 p-4"
            onSubmit={(event) => {
              event.preventDefault();
              void run("report", () => market.reportProblem(order.id, { reason, note: note.trim() || undefined })).then((sent) => sent && setReporting(false));
            }}
          >
            <p className="text-sm font-semibold">{t("Report a problem")}</p>
            <label className="block text-xs font-semibold text-muted">
              {t("What went wrong?")}
              <select className="input mt-1" aria-label="What went wrong?" value={reason} onChange={(event) => setReason(event.target.value as Reason)}>
                {REASONS.map(([key, label]) => <option key={key} value={key}>{t(label)}</option>)}
              </select>
            </label>
            <label className="block text-xs font-semibold text-muted">
              {t("Tell the farmer more (optional)")}
              <textarea className="input mt-1" aria-label="Complaint details" rows={2} maxLength={300} value={note} onChange={(event) => setNote(event.target.value)} />
            </label>
            <p className="text-xs text-muted">{t("The farmer's payment is held until this is sorted out.")}</p>
            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary" disabled={Boolean(busy)}>{busy === "report" ? t("Saving…") : t("Send complaint")}</button>
              <button type="button" className="btn-ghost" onClick={() => setReporting(false)}>{t("Cancel")}</button>
            </div>
          </form>
        ) : (
          <button className="btn-ghost text-danger" onClick={() => setReporting(true)}>{t("Report a problem")}</button>
        )
      )}

      {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
    </section>
  );
}

function OrderTrack({ id }: { id: string }) {
  const { t, q } = useText();
  const [order, setOrder] = useState<Order | null | undefined>(undefined);
  const [rated, setRated] = useState(0);
  useEffect(() => {
    let cancelled = false;
    const load = () => market.order(id).then((result) => !cancelled && setOrder(result));
    void load();
    const timer = window.setInterval(() => void load(), 2000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [id]);
  if (order === undefined) return <p className="flex items-center gap-2 text-muted"><Spinner /> {t("Loading…")}</p>;
  if (!order) return <p className="text-muted">{t("Order not found.")}</p>;
  const steps = order.delivery.mode === "pickup" ? STEPS.slice(0, 3) : STEPS;
  const reached = new Set(order.timeline.map((entry) => entry.status));
  const current = steps.findIndex((item) => item.status === order.status);
  const { from, to, rider } = order.delivery;
  const total = distanceKm(from, to);
  const progress = rider ? Math.min(1, distanceKm(from, rider) / Math.max(0.001, total)) : order.status === "delivered" ? 1 : null;
  const eta = order.delivery.eta ? Math.max(0, Math.round((Date.parse(order.delivery.eta) - Date.now()) / 1000)) : null;

  return (
    <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-[1.4fr_1fr]">
      <div className="space-y-5">
        <section className="card card-pad">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="kicker">{t("Order {id}", { id: order.id })}</p>
              <h1 className="mt-1 text-2xl font-bold">{order.status === "delivered" ? t("Delivered — enjoy your food!") : order.delivery.mode === "pickup" ? (order.status === "packed" ? t("Ready for pickup at the farm") : t("Preparing your order")) : t(STEPS.find((item) => item.status === order.status)?.label ?? order.status)}</h1>
              {eta != null && order.status !== "delivered" && <p className="text-sm text-muted">{t("Arriving in about {time}", { time: eta >= 60 ? t("{n} min", { n: Math.ceil(eta / 60) }) : t("{n} s", { n: eta }) })} · {t(order.delivery.slot)}</p>}
            </div>
            {order.status !== "delivered" && (
              <div className="rounded-2xl bg-accent-soft px-4 py-2 text-center">
                <p className="text-[11px] font-semibold uppercase text-muted">{order.delivery.mode === "pickup" ? t("Pickup code") : t("Delivery OTP")}</p>
                {/* At the farm, the buyer photographs the produce before taking it: the code appears after that photo. */}
                {order.delivery.mode === "pickup" && !order.handover?.buyerPhotoUrl
                  ? <p className="py-1 text-xs font-semibold text-ink">{t("Photograph the produce at the farm to see your code")}</p>
                  : <p className="font-mono text-2xl font-bold tracking-[0.3em]" aria-label={order.delivery.mode === "pickup" ? t("Pickup code") : t("Delivery OTP")}>{order.delivery.otp}</p>}
                {order.delivery.mode === "pickup" && <p className="mt-1 text-[11px] text-muted">{t("Show this at the farm")} · {t(order.delivery.slot)}</p>}
              </div>
            )}
          </div>
          <ol className="mt-5 grid gap-2 sm:grid-cols-6" aria-label={t("Order progress")}>
            {steps.map((item, index) => {
              const Icon = item.icon;
              const done = reached.has(item.status) || index <= current;
              return (
                <li key={item.status} className={cx("flex items-center gap-2 rounded-xl p-2 text-xs font-semibold sm:flex-col sm:text-center", done ? "bg-leaf-soft text-leaf" : "bg-surface-2 text-faint")}>
                  <Icon size={16} /> {t(item.label)}
                </li>
              );
            })}
          </ol>
        </section>
        <HandoverPanel order={order} onChange={setOrder} />
        {order.delivery.mode === "home" && <TrackMap t={t} from={from} to={to} progress={progress} vehicle={order.delivery.vehicle === "truck" ? "🚚" : "🛵"} />}
        {order.delivery.logistics === "self" && order.status !== "delivered" && (
          <section className="card card-pad flex items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-2xl" aria-hidden>🚚</span>
            <p className="flex-1 text-sm font-semibold">{t("You are sending your own truck")}</p>
          </section>
        )}
        {order.delivery.partner && order.delivery.logistics !== "self" && order.status !== "delivered" && (
          <section className="card card-pad flex items-center gap-3">
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-accent-soft text-2xl" aria-hidden>{order.delivery.vehicle === "truck" ? "🚚" : "🛵"}</span>
            <div className="flex-1">
              <p className="font-semibold">{t(order.delivery.partner.name)}</p>
              <p className="text-xs text-muted">{t(order.delivery.partner.vehicle)}</p>
            </div>
            {order.delivery.partner.phone
              ? <a className="btn-ghost" href={`tel:${order.delivery.partner.phone}`}><Phone size={15} /> {t("Call")}</a>
              : <span className="text-xs text-muted">{t("Rider's number is shared at pickup")}</span>}
          </section>
        )}
        <p className="text-xs text-faint">{t("Prototype delivery: rider position is simulated so the full journey plays out in a few minutes")}{order.items.some((item) => !item.listingId.startsWith("l-")) ? ` ${t("once the farmer marks the order packed")}` : ""}.</p>
      </div>
      <aside className="space-y-5">
        <section className="card card-pad space-y-3">
          <p className="kicker">{t("Bill")}</p>
          <ul className="space-y-1 text-sm">
            {order.items.map((item) => <li key={item.listingId} className="flex justify-between gap-2"><span className="truncate">{item.emoji} {item.name} × {q(item.qty, item.unit)}</span><span>{rupees(item.qty * item.price)}</span></li>)}
          </ul>
          <dl className="space-y-1 border-t border-line pt-2 text-sm">
            <div className="flex justify-between"><dt className="text-muted">{t("Delivery")}</dt><dd>{order.deliveryFee ? rupees(order.deliveryFee) : t("Free")}</dd></div>
            <div className="flex justify-between font-bold"><dt>{t("Total")}</dt><dd>{rupees(order.total)}</dd></div>
            <div className="flex justify-between text-xs"><dt className="text-muted">{t("Payment")}</dt><dd>{order.payment.method === "prepaid" ? t("Paid online") : order.payment.method === "cod" ? t("Cash on delivery") : t("UPI on delivery")} · {t(order.payment.status)}</dd></div>
          </dl>
          <p className="flex items-center justify-between rounded-xl bg-leaf-soft px-3 py-2 text-xs text-leaf"><span className="flex items-center gap-1.5"><Sprout size={13} /> {t("Farmers receive")}</span><b>{rupees(order.farmerPayout)}</b></p>
          <p className="flex items-start gap-2 text-xs text-muted"><MapPin size={13} className="mt-0.5 shrink-0" /> {order.delivery.mode === "home" ? order.buyer.address : t("Pickup from {name}'s farm", { name: order.items[0]?.farmerName ?? "" })}</p>
        </section>
        {order.status === "delivered" && (
          <section className="card card-pad">
            <p className="font-semibold">{t("How fresh was it?")}</p>
            <div className="mt-2 flex gap-1" role="radiogroup" aria-label={t("Rate this order")}>
              {[1, 2, 3, 4, 5].map((stars) => (
                <button key={stars} type="button" role="radio" aria-checked={(rated || order.rating || 0) === stars} aria-label={t("{n} stars", { n: stars })} onClick={() => { setRated(stars); void market.rate(order.id, stars); }}>
                  <Star size={28} className={cx(stars <= (rated || order.rating || 0) ? "fill-amber text-amber" : "text-faint")} />
                </button>
              ))}
            </div>
            {(rated || order.rating) ? <p className="mt-2 text-xs text-leaf">{t("Thanks! Your rating goes straight to the farmer.")}</p> : null}
          </section>
        )}
      </aside>
    </div>
  );
}

// ---------- Shell ----------

function LocationPicker({ onClose }: { onClose: () => void }) {
  const { buyer, setBuyer, t } = useBazaar();
  const [pincode, setPincode] = useState(buyer.pincode);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BuyerPlace[]>([]);
  const [busy, setBusy] = useState<"gps" | "pin" | "search" | null>(null);
  const [error, setError] = useState("");
  const choose = (place: BuyerPlace) => {
    setBuyer({ ...buyer, location: { lat: place.lat, lon: place.lon }, place: place.place, pincode: place.pincode || buyer.pincode });
    onClose();
  };
  const run = async (kind: "gps" | "pin" | "search", task: () => Promise<void>) => {
    setBusy(kind);
    setError("");
    try {
      await task();
    } catch (problem) {
      setError(t(problem instanceof Error ? problem.message : "Could not find that place."));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Modal open onClose={onClose} title={t("Where should we deliver?")}>
      <div className="space-y-4">
        <button className="btn-primary w-full" disabled={busy !== null} onClick={() => void run("gps", async () => choose(await placeFromGps()))}>{busy === "gps" ? <Spinner /> : <Crosshair size={16} />} {t("Use my current location")}</button>
        <form className="flex gap-2" onSubmit={(event) => { event.preventDefault(); void run("pin", async () => { const place = await placeFromPincode(pincode); if (!place) throw new Error(t("No place found for that pincode.")); choose(place); }); }}>
          <input className="input" inputMode="numeric" maxLength={6} placeholder={t("6-digit pincode")} value={pincode} onChange={(event) => setPincode(event.target.value.replace(/\D/g, ""))} aria-label={t("Delivery pincode")} />
          <button className="btn-ghost shrink-0" disabled={busy !== null || pincode.length !== 6}>{busy === "pin" ? <Spinner /> : null} {t("Find")}</button>
        </form>
        <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); void run("search", async () => { const found = await placeFromSearch(query); if (!found.length) throw new Error(t("No place found. Try a nearby town.")); setResults(found); }); }}>
          <div className="flex gap-2">
            <input className="input" placeholder={t("Or search a town / city")} value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t("Search a town")} />
            <button className="btn-ghost shrink-0" disabled={busy !== null || query.trim().length < 3}>{busy === "search" ? <Spinner /> : <Search size={15} />}</button>
          </div>
          {results.map((place) => <button key={`${place.lat},${place.lon}`} type="button" className="flex w-full items-center gap-2 rounded-xl bg-surface-2 px-3 py-2 text-left text-sm hover:bg-surface-3" onClick={() => choose(place)}><MapPin size={14} className="text-accent" /> {place.place}{place.pincode ? ` · ${place.pincode}` : ""}</button>)}
        </form>
        {error && <p role="alert" className="rounded-xl bg-danger-soft px-3 py-2 text-sm text-danger">{error}</p>}
        <p className="text-[11px] text-faint">{t("Locations from OpenStreetMap. We use it only to show farms near you and work out delivery.")}</p>
      </div>
    </Modal>
  );
}

function BuyerLocation() {
  const { buyer, t } = useBazaar();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className={cx("chip min-w-0 max-w-full flex-1 gap-1.5 py-1.5 sm:max-w-[420px]", !buyer.place && "!border-accent !text-accent")} onClick={() => setOpen(true)} aria-label={t("Delivery location: {place}", { place: buyer.place || t("not set") })}>
        <MapPin size={14} className="shrink-0 text-accent" />
        <span className="truncate text-xs font-semibold">{buyer.place ? `${t("Deliver to")} · ${buyer.place}` : t("Set location")}</span>
        <ChevronRight size={13} className="ml-auto shrink-0 opacity-60" />
      </button>
      {open && <LocationPicker onClose={() => setOpen(false)} />}
    </>
  );
}

/** Switches the whole bazaar between English and Hindi; the button names the language it will switch to. */
function LanguageToggle() {
  const { lang, setLang, t } = useBazaar();
  return (
    <button className="chip h-8 shrink-0 px-2.5 text-xs font-bold" onClick={() => setLang(lang === "en" ? "hi" : "en")} aria-label={t("Change language")} lang={lang === "en" ? "hi" : "en"}>
      {lang === "en" ? "हिं" : "EN"}
    </button>
  );
}

function Page() {
  const { route } = useBazaar();
  switch (route.page) {
    case "home": return <Home />;
    case "product": return <Product id={route.id} />;
    case "farmer": return <FarmerPage id={route.id} />;
    case "cart": return <Cart />;
    case "checkout": return <Checkout />;
    case "orders": return <Orders />;
    case "order": return <OrderTrack id={route.id} />;
    case "offers": return <Offers />;
  }
}

/**
 * The basket bar every quick-commerce app floats above the catalogue, so the
 * running total is never more than a glance away. Hidden on the basket and
 * checkout screens, where it would be noise.
 */
function CartBar() {
  const { cart, route, t } = useBazaar();
  if (!cart.length || route.page === "cart" || route.page === "checkout") return null;
  const total = cart.reduce((sum, line) => sum + linePrice(line) * line.qty, 0);
  return (
    <motion.div
      initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }}
      transition={{ type: "spring", stiffness: 360, damping: 30 }}
      className="fixed inset-x-0 bottom-0 z-40 px-3 pb-3"
    >
      <Link
        to={{ page: "cart" }}
        className="mx-auto flex max-w-[1200px] items-center gap-3 rounded-2xl bg-leaf px-4 py-3 text-white shadow-card"
        label={t("View basket, {items}, {total}", { items: t(cart.length === 1 ? "{n} item" : "{n} items", { n: cart.length }), total: rupees(total) })}
      >
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/20"><ShoppingBag size={17} /></span>
        <span className="min-w-0 flex-1 text-left leading-tight">
          <span className="block text-sm font-extrabold">{t(cart.length === 1 ? "{n} item" : "{n} items", { n: cart.length })} · {rupees(total)}</span>
          <span className="block text-[11px] opacity-90">{t("Pay the farmer on delivery")}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 text-sm font-extrabold">{t("View basket")} <ChevronRight size={16} /></span>
      </Link>
    </motion.div>
  );
}

function Shell() {
  const { route, cart, cartCount, t } = useBazaar();
  const kind = useMarketKind();
  return (
    <div className={cx("min-h-dvh", cart.length ? "pb-28" : "pb-16")}>
      <header className="sticky top-0 z-40 border-b border-line bg-bg/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1200px] items-center gap-2 px-4 pt-3 sm:px-6">
          {route.page !== "home" && <Link to={{ page: "home" }} className="icon-btn" label={t("Back to the bazaar")}><ArrowLeft size={17} /></Link>}
          <Link to={{ page: "home" }} className="flex min-w-0 flex-1 shrink-0 items-center gap-2" label={t("Kisaan Bazaar home")}>
            <Logo size={32} />
            <span className="text-left leading-none max-[380px]:hidden">
              <span className="block text-[15px] font-extrabold tracking-tight">{t("Kisaan Bazaar")}</span>
              <span className="block text-[10px] font-medium text-muted">{t("by Kisaan Sathi")}</span>
            </span>
          </Link>
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <LanguageToggle />
            <Link to={{ page: "offers" }} className="icon-btn" label={t("Your offers")}><Handshake size={17} /></Link>
            <Link to={{ page: "orders" }} className="icon-btn" label={t("Your orders")}><Package size={17} /></Link>
            <AccountButton />
            <Link to={{ page: "cart" }} className="icon-btn relative" label={t("Basket ({n})", { n: cartCount })}>
              <ShoppingCart size={17} />
              {cartCount > 0 && <span className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold text-accent-ink">{cartCount}</span>}
            </Link>
          </div>
        </div>
        {/* Delivery location sits on its own row under the top bar: a full-width, thumb-reachable target
            instead of a chip squeezed between the logo and the icons. */}
        <div className="mx-auto flex max-w-[1200px] items-center gap-2 px-4 pb-2.5 pt-2 sm:px-6">
          <BuyerLocation />
        </div>
      </header>
      {kind === "demo" && (
        <p className="border-b border-line bg-surface-2 px-4 py-1.5 text-center text-[11px] text-muted">{t("Offline mode — the marketplace server isn't reachable, so this runs on this device only (sample farms + your own listings)")}</p>
      )}
      <main className="mx-auto max-w-[1200px] px-4 pt-6 sm:px-6">
        <Page />
        <footer className="mt-14 flex flex-col gap-2 border-t border-line pt-6 text-xs text-faint sm:flex-row sm:justify-between">
          <span>{t("Kisaan Bazaar · every farmer is identity-verified before they can sell.")}</span>
          <a className="font-semibold text-accent" href="#/today">{t("Are you a farmer? Open Kisaan Sathi →")}</a>
        </footer>
      </main>
      <CartBar />
    </div>
  );
}

/** Keeps the tab title in the buyer's language, and restores the previous title on leaving the bazaar. */
function DocumentTitle() {
  const { t } = useBazaar();
  useEffect(() => {
    const previous = document.title;
    document.title = t("Kisaan Bazaar · fresh from the farm");
    return () => {
      document.title = previous;
    };
  }, [t]);
  return null;
}

export function BazaarApp() {
  return (
    <BazaarProvider>
      <BazaarAuthProvider>
        <DocumentTitle />
        <Shell />
      </BazaarAuthProvider>
    </BazaarProvider>
  );
}
