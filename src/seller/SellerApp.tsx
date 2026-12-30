import { motion } from "framer-motion";
import {
  ArrowDownRight, ArrowUpRight, BadgeCheck, Banknote, BarChart3, Camera, CheckCircle2, ClipboardList, Handshake, IndianRupee, LayoutDashboard, LogOut,
  Moon, Package, Pencil, Plus, ShieldCheck, Sparkles, Store, Sun, Trash2, TrendingUp, Truck, UserRound, Warehouse,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ModeSwitch } from "../components/mode";
import { Badge, cx, IconTile, Logo, Spinner, type Tone } from "../components/ui";
import { addDays, compactRupees, isoDate, readStore, rupees, shortDate, writeStore } from "../lib/format";
import { stateName } from "../lib/geo";
import { loadMarket } from "../lib/market";
import { useFarm } from "../lib/store";
import { COMMISSION, market, useMarketKind } from "../market/api";
import { CropImage } from "../market/CropImage";
import type { Listing, MarketInsights, Offer, Order, OrderStatus, SellerProfile } from "../market/types";
import { emptyKyc, Kyc, ListingEditor, useSellerId } from "../views/Sell";
import { shrinkPhoto } from "../market/photo";

type Tab = "dashboard" | "orders" | "listings" | "deals" | "payouts" | "insights" | "profile";

const NAV: { tab: Tab; en: string; hi: string; icon: typeof Store }[] = [
  { tab: "dashboard", en: "Dashboard", hi: "डैशबोर्ड", icon: LayoutDashboard },
  { tab: "orders", en: "Orders", hi: "ऑर्डर", icon: ClipboardList },
  { tab: "listings", en: "Listings", hi: "लिस्टिंग", icon: Warehouse },
  { tab: "deals", en: "Deals", hi: "सौदे", icon: Handshake },
  { tab: "payouts", en: "Payouts", hi: "भुगतान", icon: Banknote },
  { tab: "insights", en: "Insights", hi: "बाज़ार समझ", icon: BarChart3 },
  { tab: "profile", en: "Profile & KYC", hi: "प्रोफ़ाइल व KYC", icon: UserRound },
];

/** Value of this seller's items in an order, and what they receive after commission. */
function share(order: Order, farmerId: string) {
  const gross = order.items.filter((item) => item.farmerId === farmerId).reduce((sum, item) => sum + item.qty * item.price, 0);
  return { gross, net: gross * (1 - COMMISSION) };
}

/** Payouts settle the day after delivery (prototype of a T+1 bank transfer). */
function payoutState(order: Order): "paid" | "settling" | "on-delivery" | "cancelled" {
  if (order.status === "cancelled") return "cancelled";
  if (order.status !== "delivered") return "on-delivery";
  const delivered = order.timeline.find((entry) => entry.status === "delivered")?.at ?? order.createdAt;
  return Date.now() - Date.parse(delivered) > 86400000 ? "paid" : "settling";
}

function Kpi({ label, value, hint, tone = "accent", icon, trend }: { label: string; value: string; hint?: string; tone?: Tone; icon: ReactNode; trend?: number | null }) {
  return (
    <div className="card card-pad">
      <div className="flex items-start justify-between">
        <IconTile tone={tone} size="sm">{icon}</IconTile>
        {trend != null && Number.isFinite(trend) && (
          <span className={cx("inline-flex items-center gap-0.5 text-xs font-bold", trend >= 0 ? "text-leaf" : "text-danger")}>{trend >= 0 ? <ArrowUpRight size={13} /> : <ArrowDownRight size={13} />}{Math.abs(Math.round(trend))}%</span>
        )}
      </div>
      <p className="stat-label mt-3">{label}</p>
      <p className="mt-1 text-2xl font-bold tracking-tight">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}

/** Polls the seller's orders, listings and offers — only once the seller profile exists (no 404 noise during onboarding). */
function useSellerData(farmerId: string, enabled: boolean) {
  const [orders, setOrders] = useState<Order[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [offers, setOffers] = useState<Offer[]>([]);
  const [loaded, setLoaded] = useState(false);
  const reload = useCallback(async () => {
    if (!enabled) {
      setLoaded(true);
      return;
    }
    const [nextOrders, nextListings, nextOffers] = await Promise.all([
      market.sellerOrders(farmerId).catch(() => []),
      market.sellerListings(farmerId).catch(() => []),
      market.sellerOffers(farmerId).catch(() => []),
    ]);
    setOrders(nextOrders);
    setListings(nextListings);
    setOffers(nextOffers);
    setLoaded(true);
  }, [farmerId, enabled]);
  useEffect(() => {
    void reload();
    const timer = window.setInterval(() => void reload(), 6000);
    return () => window.clearInterval(timer);
  }, [reload]);
  return { orders, listings, offers, loaded, reload };
}

function OrderActions({ order, farmerId, onChange }: { order: Order; farmerId: string; onChange: () => void }) {
  const { tx } = useFarm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // The buyer shows this code on their phone at the farm; without it a pickup can't be closed.
  const [pickupCode, setPickupCode] = useState("");
  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await action();
      onChange();
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : String(problem));
    } finally {
      setBusy(false);
    }
  };
  const update = (status: "confirmed" | "packed" | "delivered" | "cancelled") =>
    run(() => market.updateOrderStatus(farmerId, order.id, status, status === "delivered" ? pickupCode.trim() : undefined));
  const DISPUTE_LABEL: Record<NonNullable<Order["dispute"]>["reason"], [string, string]> = {
    "not-received": ["Not received", "मिला नहीं"],
    quality: ["Poor quality", "खराब गुणवत्ता"],
    quantity: ["Less quantity", "मात्रा कम"],
    "wrong-item": ["Wrong item", "गलत सामान"],
    other: ["Other problem", "दूसरी समस्या"],
  };
  // The note's rule: the farmer photographs the goods as they hand them over.
  const handoverPhoto = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    try {
      await market.recordHandover(order.id, { by: "seller", farmerId, photoUrl: await shrinkPhoto(file) });
      onChange();
    } finally {
      setBusy(false);
    }
  };
  const awaitingHandover = order.status === "packed" || order.status === "picked-up";

  return (
    <div className="mt-3 flex flex-wrap gap-1.5">
      {order.status === "placed" && <button className="btn-primary px-3 py-1.5 text-xs" onClick={() => void update("confirmed")} disabled={busy}><CheckCircle2 size={13} /> {tx("Confirm", "पुष्टि करें")}</button>}
      {(order.status === "placed" || order.status === "confirmed") && <button className="btn-soft px-3 py-1.5 text-xs" onClick={() => void update("packed")} disabled={busy}><Package size={13} /> {tx("Mark packed", "पैक हो गया")}</button>}
      {order.status === "packed" && order.delivery.mode === "pickup" && (
        <span className="inline-flex items-center gap-1.5">
          <input
            className="input h-8 w-28 px-2 py-1 font-mono text-xs tracking-widest"
            inputMode="numeric"
            maxLength={6}
            aria-label="Pickup code"
            placeholder={tx("Pickup code", "पिकअप कोड")}
            value={pickupCode}
            onChange={(event) => setPickupCode(event.target.value.replace(/\D/g, ""))}
          />
          <button className="btn-soft px-3 py-1.5 text-xs" onClick={() => void update("delivered")} disabled={busy || !pickupCode.trim() || !order.handover?.sellerPhotoUrl}><Truck size={13} /> {tx("Buyer collected", "खरीदार ले गया")}</button>
          {/* Both photos settle any later fight about quality or quantity. */}
          {!order.handover?.sellerPhotoUrl && <span className="text-[11px] text-amber">{tx("Take the handover photo first", "पहले सौंपते समय फ़ोटो लें")}</span>}
          {order.handover?.sellerPhotoUrl && !order.handover?.buyerPhotoUrl && <span className="text-[11px] text-muted">{tx("The buyer photographs it too, then shows you the code", "खरीदार भी फ़ोटो लेगा, फिर कोड दिखाएगा")}</span>}
        </span>
      )}
      {order.dispute?.status === "open" && (
        <span className="inline-flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-danger-soft px-2.5 py-1 text-[11px] font-semibold text-danger">
            {tx("Buyer reported", "खरीदार की शिकायत")}: {tx(...DISPUTE_LABEL[order.dispute.reason])}
          </span>
          {order.dispute.note && <span className="text-[11px] text-muted">“{order.dispute.note}”</span>}
          <button className="btn-ghost px-3 py-1.5 text-xs text-danger" onClick={() => void run(() => market.refundBuyer(farmerId, order.id))} disabled={busy}>{tx("Refund buyer", "खरीदार को पैसे लौटाएँ")}</button>
        </span>
      )}
      {(order.status === "placed" || order.status === "confirmed") && <button className="btn-ghost px-3 py-1.5 text-xs text-danger" onClick={() => void update("cancelled")} disabled={busy}>{tx("Cancel", "रद्द करें")}</button>}
      {awaitingHandover && !order.handover?.sellerPhotoUrl && (
        <label className="btn-soft cursor-pointer px-3 py-1.5 text-xs">
          <Camera size={13} /> {tx("Photo at handover", "सौंपते समय फ़ोटो")}
          <input type="file" accept="image/*" capture="environment" hidden disabled={busy} onChange={(event) => void handoverPhoto(event.target.files?.[0])} />
        </label>
      )}
      {order.handover?.sellerPhotoUrl && <span className="inline-flex items-center gap-1 rounded-full bg-leaf-soft px-2.5 py-1 text-[11px] font-semibold text-leaf"><Camera size={11} /> {tx("Handover photo saved", "फ़ोटो सहेजी गई")}</span>}
      {order.escrow && order.status !== "cancelled" && (
        <span className="inline-flex items-center gap-1 rounded-full bg-surface-2 px-2.5 py-1 text-[11px] font-semibold text-muted">
          {order.escrow.status === "released"
            ? tx("Paid out", "भुगतान हो गया")
            : order.escrow.status === "refunded"
              ? tx("Refunded to buyer", "खरीदार को वापस")
              : order.escrow.blockedBy === "inspection"
                ? tx("Awaiting buyer inspection", "खरीदार की जांच बाकी")
                : order.escrow.blockedBy === "dispute"
                  ? tx("On hold: buyer complaint", "रोका गया: खरीदार की शिकायत")
                  : order.escrow.releaseDueAt
                    ? tx("Payout after 24 h", "24 घंटे बाद भुगतान")
                    : tx("Held safely", "सुरक्षित रखा")}
        </span>
      )}
      {error && <p role="alert" className="w-full text-xs text-danger">{error}</p>}
    </div>
  );
}

function OrderCard({ order, farmerId, onChange }: { order: Order; farmerId: string; onChange: () => void }) {
  const { tx } = useFarm();
  const mine = order.items.filter((item) => item.farmerId === farmerId);
  const { net } = share(order, farmerId);
  return (
    <article className="rounded-2xl border border-line bg-surface-2 p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="font-semibold">{order.id}</p>
        <Badge tone={order.buyerType === "wholesale" ? "leaf" : "sky"}>{order.buyerType}</Badge>
      </div>
      <p className="mt-1 text-xs text-muted">{order.buyer.name || tx("Buyer", "खरीदार")} · {shortDate(new Date(order.createdAt))}</p>
      <ul className="mt-2 space-y-0.5">{mine.map((item) => <li key={item.listingId}>{item.emoji} {item.name} × {item.qty} {item.unit}</li>)}</ul>
      <p className="mt-2 text-xs">{order.delivery.mode === "pickup" ? tx("Farm pickup", "खेत से पिकअप") : order.delivery.vehicle === "truck" ? tx("Truck pickup", "ट्रक पिकअप") : tx("Rider pickup", "राइडर पिकअप")} · {order.delivery.slot}</p>
      <p className="mt-1 font-bold text-leaf">{tx("You receive", "आपको मिलेगा")} {rupees(net)}</p>
      <OrderActions order={order} farmerId={farmerId} onChange={onChange} />
    </article>
  );
}

const BOARD: { title: [string, string]; statuses: OrderStatus[]; tone: Tone }[] = [
  { title: ["New", "नए"], statuses: ["placed"], tone: "amber" },
  { title: ["Confirmed", "पुष्टि"], statuses: ["confirmed"], tone: "sky" },
  { title: ["Ready", "तैयार"], statuses: ["packed"], tone: "accent" },
  { title: ["On the way", "रास्ते में"], statuses: ["picked-up", "out-for-delivery"], tone: "sky" },
  { title: ["Done", "पूरे"], statuses: ["delivered"], tone: "leaf" },
];

function OrdersBoard({ orders, farmerId, onChange }: { orders: Order[]; farmerId: string; onChange: () => void }) {
  const { tx } = useFarm();
  return (
    <div className="no-scrollbar -mx-4 flex gap-3 overflow-x-auto px-4 pb-2 lg:mx-0 lg:grid lg:grid-cols-5 lg:overflow-visible lg:px-0">
      {BOARD.map((column) => {
        const items = orders.filter((order) => column.statuses.includes(order.status));
        return (
          <section key={column.title[0]} className="w-72 shrink-0 lg:w-auto" aria-label={column.title[0]}>
            <p className="mb-2 flex items-center justify-between text-sm font-bold">{tx(...column.title)} <Badge tone={column.tone}>{items.length}</Badge></p>
            <div className="space-y-2">
              {items.map((order) => <OrderCard key={order.id} order={order} farmerId={farmerId} onChange={onChange} />)}
              {!items.length && <p className="rounded-2xl border border-dashed border-line p-4 text-center text-xs text-faint">{tx("Nothing here", "कुछ नहीं")}</p>}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** Live mandi modal price (per listing unit) for each crop the seller lists. */
function useMandiChecks(seller: SellerProfile, listings: Listing[]) {
  const [checks, setChecks] = useState<Record<string, { mandi: number; live: boolean }>>({});
  const crops = useMemo(() => [...new Set(listings.filter((listing) => listing.crop && listing.active).map((listing) => listing.crop!))], [listings]);
  useEffect(() => {
    let cancelled = false;
    void Promise.all(crops.map(async (crop) => {
      const view = await loadMarket(seller.stateCode, seller.district, crop).catch(() => null);
      return view ? [crop, { mandi: view.current, live: view.source === "live" }] as const : null;
    })).then((results) => {
      if (!cancelled) setChecks(Object.fromEntries(results.filter((entry): entry is NonNullable<typeof entry> => Boolean(entry))));
    });
    return () => {
      cancelled = true;
    };
  }, [crops, seller.stateCode, seller.district]);
  return checks;
}

const perUnit = (perQuintal: number, unit: Listing["unit"]) => (unit === "quintal" ? perQuintal : unit === "kg" ? perQuintal / 100 : null);

function Dashboard({ seller, data, go }: { seller: SellerProfile; data: ReturnType<typeof useSellerData>; go: (tab: Tab) => void }) {
  const { tx } = useFarm();
  const { orders, listings, offers, reload } = data;
  const mandi = useMandiChecks(seller, listings);
  const live = orders.filter((order) => order.status !== "cancelled");
  const today = isoDate(new Date());
  const sum = (list: Order[]) => list.reduce((total, order) => total + share(order, seller.farmerId).gross, 0);
  const inRange = (from: number, to: number) => live.filter((order) => {
    const age = (Date.now() - Date.parse(order.createdAt)) / 86400000;
    return age >= from && age < to;
  });
  const week = sum(inRange(0, 7));
  const lastWeek = sum(inRange(7, 14));
  const pending = live.filter((order) => payoutState(order) !== "paid").reduce((total, order) => total + share(order, seller.farmerId).net, 0);
  const toPack = orders.filter((order) => order.status === "placed" || order.status === "confirmed");
  const closed = offers.filter((offer) => offer.status === "accepted" || offer.status === "ordered");
  const avgDiscount = closed.length ? closed.reduce((total, offer) => total + (1 - offer.currentPrice / offer.askPrice), 0) / closed.length : null;
  const chart = Array.from({ length: 14 }, (_, index) => {
    const day = isoDate(addDays(new Date(), index - 13));
    return { day: shortDate(new Date(`${day}T12:00:00`)), sales: Math.round(sum(live.filter((order) => isoDate(new Date(order.createdAt)) === day))) };
  });
  const lowStock = listings.filter((listing) => listing.active && listing.available < Math.max(listing.minQty * 3, 1));

  return (
    <div className="space-y-5">
      <section className="card relative overflow-hidden p-6">
        <div className="absolute -right-16 -top-16 h-56 w-56 rounded-full bg-accent/15 blur-3xl" aria-hidden />
        <p className="kicker relative">{tx("Your shop today", "आज आपकी दुकान")}</p>
        <h1 className="relative mt-1 text-3xl font-bold tracking-tight">{tx(`Namaste, ${seller.name.split(" ")[0]}`, `नमस्ते, ${seller.name.split(" ")[0]} जी`)}</h1>
        <p className="relative mt-1 text-sm text-muted">{seller.village}, {seller.district} · {stateName(seller.stateCode)} <span className="ml-1 inline-flex items-center gap-1 text-leaf"><BadgeCheck size={14} /> {tx("Verified seller", "सत्यापित विक्रेता")}</span></p>
        <div className="relative mt-4 flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => go("listings")}><Plus size={15} /> {tx("List produce", "उपज बेचें")}</button>
          {toPack.length > 0 && <button className="btn-soft" onClick={() => go("orders")}><Package size={15} /> {tx(`${toPack.length} to pack`, `${toPack.length} पैक करने हैं`)}</button>}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tx("Sales today", "आज की बिक्री")} value={rupees(sum(live.filter((order) => isoDate(new Date(order.createdAt)) === today)))} icon={<IndianRupee size={15} />} />
        <Kpi label={tx("This week", "इस हफ्ते")} value={compactRupees(week)} hint={tx(`Last week ${compactRupees(lastWeek)}`, `पिछला हफ्ता ${compactRupees(lastWeek)}`)} icon={<TrendingUp size={15} />} tone="leaf" trend={lastWeek > 0 ? ((week - lastWeek) / lastWeek) * 100 : null} />
        <Kpi label={tx("To receive", "मिलना बाकी")} value={compactRupees(pending)} hint={tx(`to bank ${seller.kyc.bank.maskedAccount ?? ""}`, `बैंक ${seller.kyc.bank.maskedAccount ?? ""} में`)} icon={<Banknote size={15} />} tone="sky" />
        <Kpi label={tx("Live listings", "चालू लिस्टिंग")} value={String(listings.filter((listing) => listing.active).length)} hint={avgDiscount != null ? tx(`Deals close ${Math.round(avgDiscount * 100)}% below list`, `सौदे लिस्ट से ${Math.round(avgDiscount * 100)}% कम पर`) : tx("No negotiated deals yet", "अभी कोई मोलभाव सौदा नहीं")} icon={<Warehouse size={15} />} tone="amber" />
      </section>

      <section className="card card-pad">
        <div className="flex items-center justify-between"><div><p className="kicker">{tx("Sales", "बिक्री")}</p><h2 className="mt-1 text-lg font-bold">{tx("Last 14 days", "पिछले 14 दिन")}</h2></div><p className="text-sm font-bold">{compactRupees(chart.reduce((total, point) => total + point.sales, 0))}</p></div>
        <div className="mt-3 h-48">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chart} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <defs><linearGradient id="sales-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--accent)" stopOpacity={0.45} /><stop offset="1" stopColor="var(--accent)" stopOpacity={0} /></linearGradient></defs>
              <CartesianGrid strokeDasharray="3 5" vertical={false} stroke="var(--line-strong)" />
              <XAxis dataKey="day" tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 10 }} interval={2} />
              <YAxis tickLine={false} axisLine={false} tick={{ fill: "var(--muted)", fontSize: 10 }} tickFormatter={(value: number) => compactRupees(value)} width={56} />
              <Tooltip contentStyle={{ background: "var(--surface)", border: "1px solid var(--line-strong)", borderRadius: 14, color: "var(--ink)" }} formatter={(value) => rupees(Number(value))} />
              <Area dataKey="sales" stroke="var(--accent)" strokeWidth={2.5} fill="url(#sales-fill)" />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </section>

      <div className="grid gap-5 [&>*]:min-w-0 lg:grid-cols-2">
        <section className="card card-pad">
          <p className="kicker">{tx("Do next", "अगला काम")}</p>
          <ul className="mt-3 space-y-2">
            {toPack.slice(0, 3).map((order) => (
              <li key={order.id} className="rounded-2xl bg-surface-2 p-3 text-sm">
                <p className="font-semibold">{order.status === "placed" ? tx("Confirm", "पुष्टि करें") : tx("Pack", "पैक करें")} {order.id} · {order.items.filter((item) => item.farmerId === seller.farmerId).map((item) => `${item.name} × ${item.qty} ${item.unit}`).join(", ")}</p>
                <OrderActions order={order} farmerId={seller.farmerId} onChange={() => void reload()} />
              </li>
            ))}
            {lowStock.map((listing) => <li key={listing.id} className="rounded-2xl bg-amber-soft p-3 text-sm text-amber">{tx(`Low stock: ${listing.name} — ${listing.available} ${listing.unit} left`, `कम स्टॉक: ${listing.name} — ${listing.available} ${listing.unit} बचा`)}</li>)}
            {!toPack.length && !lowStock.length && <li className="text-sm text-muted">{tx("All caught up. New orders appear here instantly.", "सब काम पूरे। नए ऑर्डर यहां तुरंत दिखेंगे।")}</li>}
          </ul>
        </section>
        <section className="card card-pad">
          <p className="kicker">{tx("Your price vs today's mandi", "आपका भाव बनाम आज की मंडी")}</p>
          <ul className="mt-3 space-y-2">
            {listings.filter((listing) => listing.active && listing.crop && mandi[listing.crop]).map((listing) => {
              const check = mandi[listing.crop!];
              const ref = perUnit(check.mandi, listing.unit);
              if (ref == null) return null;
              const diff = ((listing.price - ref) / ref) * 100;
              return (
                <li key={listing.id} className="flex items-center justify-between gap-3 rounded-2xl bg-surface-2 p-3 text-sm">
                  <span className="min-w-0"><b>{listing.name}</b><span className="block text-xs text-muted">{tx("You", "आप")} {rupees(listing.price)}/{listing.unit} · {tx("mandi", "मंडी")} {rupees(ref)} {check.live ? tx("(live Agmarknet)", "(Agmarknet ताज़ा)") : tx("(estimate)", "(अनुमान)")}</span></span>
                  <Badge tone={diff > 25 ? "amber" : "leaf"}>{diff >= 0 ? "+" : ""}{Math.round(diff)}%</Badge>
                </li>
              );
            })}
            {!listings.some((listing) => listing.active && listing.crop) && <li className="text-sm text-muted">{tx("List a crop to compare your price with the mandi.", "मंडी से भाव मिलाने के लिए फसल लिस्ट करें।")}</li>}
          </ul>
          <p className="mt-2 text-[11px] text-faint">{tx("Direct buyers usually pay more than the mandi; prices far above it sell slower.", "सीधे खरीदार आमतौर पर मंडी से ज़्यादा देते हैं; बहुत ऊंचा भाव धीरे बिकता है।")}</p>
        </section>
      </div>
    </div>
  );
}

function Listings({ seller, data }: { seller: SellerProfile; data: ReturnType<typeof useSellerData> }) {
  const { tx } = useFarm();
  const [editing, setEditing] = useState<Listing | "new" | null>(null);
  if (editing) return <ListingEditor seller={seller} initial={editing === "new" ? null : editing} onDone={() => { setEditing(null); void data.reload(); }} />;
  return (
    <section className="space-y-3">
      <button className="btn-primary" onClick={() => setEditing("new")}><Plus size={16} /> {tx("List produce", "उपज बेचें")}</button>
      {!data.listings.length && <p className="text-sm text-muted">{tx("No listings yet. Add your first crop — buyers within your area see it immediately.", "अभी कोई लिस्टिंग नहीं। पहली फसल जोड़ें — आस-पास के खरीदार इसे तुरंत देखेंगे।")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {data.listings.map((listing) => {
          const sold = Math.max(0, 1 - listing.available / Math.max(listing.available, 1));
          return (
            <article key={listing.id} className={cx("card card-pad", !listing.active && "opacity-60")}>
              <div className="flex items-start gap-3">
                <CropImage listing={listing} className="h-16 w-16 rounded-2xl" />
                <div className="min-w-0 flex-1">
                  <p className="font-bold">{listing.name}</p>
                  <p className="text-xs text-muted">{rupees(listing.price)}/{listing.unit} · {tx("range", "सीमा")} {rupees(listing.floorPrice)}–{rupees(listing.price)}</p>
                  <p className="text-xs text-muted">{listing.available} {listing.unit} {tx("in stock", "स्टॉक में")}{listing.slabs.length ? ` · ${listing.slabs.length} ${tx("bulk slabs", "थोक स्लैब")}` : ""}{listing.negotiable ? ` · ${tx("negotiable", "मोलभाव")}` : ""}</p>
                </div>
              </div>
              <div className="mt-3 h-1.5 rounded-full bg-surface-3"><div className="h-1.5 rounded-full bg-accent" style={{ width: `${Math.round((1 - sold) * 100)}%` }} /></div>
              <div className="mt-3 flex items-center gap-2">
                <label className="mr-auto flex items-center gap-2 text-xs"><input type="checkbox" className="h-4 w-4 accent-[var(--accent)]" checked={listing.active} onChange={async (event) => { await market.saveListing({ ...listing, active: event.target.checked }); void data.reload(); }} /> {tx("Live", "चालू")}</label>
                <button className="icon-btn h-9 w-9" onClick={() => setEditing(listing)} aria-label={`Edit ${listing.name}`}><Pencil size={14} /></button>
                <button className="icon-btn h-9 w-9 hover:text-danger" onClick={async () => { await market.deleteListing(seller.farmerId, listing.id); void data.reload(); }} aria-label={`Delete ${listing.name}`}><Trash2 size={14} /></button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Deals({ offers }: { offers: Offer[] }) {
  const { tx } = useFarm();
  if (!offers.length) return <p className="card card-pad text-sm text-muted">{tx("No wholesale negotiations yet. When a trader makes an offer on 10 quintal or more, Kisaan Bazaar negotiates for you and every round shows up here.", "अभी कोई थोक मोलभाव नहीं। जब कोई व्यापारी 10 क्विंटल या ज़्यादा पर ऑफ़र देगा, Kisaan Bazaar आपकी ओर से मोलभाव करेगा और हर दौर यहां दिखेगा।")}</p>;
  const tone: Record<Offer["status"], Tone> = { accepted: "leaf", ordered: "leaf", countered: "amber", declined: "danger", expired: "danger" };
  return (
    <ul className="space-y-3">
      {offers.map((offer) => (
        <li key={offer.id} className="card card-pad">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold">{offer.emoji} {offer.listingName} · {offer.qty} {offer.unit}</p>
            <Badge tone={tone[offer.status]}>{offer.status}</Badge>
          </div>
          <p className="mt-1 text-xs text-muted">{offer.buyer.name || tx("Trader", "व्यापारी")} · {shortDate(new Date(offer.createdAt))} · {tx("asked", "मांग")} {rupees(offer.askPrice)}/{offer.unit}</p>
          <ol className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
            {offer.rounds.map((round, index) => (
              <li key={index} className={cx("rounded-full px-2.5 py-1 font-semibold", round.by === "buyer" ? "bg-surface-2" : "bg-accent-soft text-accent")}>{round.by === "buyer" ? tx("Buyer", "खरीदार") : "Kisaan Bazaar"} {rupees(round.price)}</li>
            ))}
          </ol>
          {(offer.status === "accepted" || offer.status === "ordered") && <p className="mt-2 text-sm">{tx("Closed at", "सौदा")} <b>{rupees(offer.currentPrice)}/{offer.unit}</b> — {tx("never below your minimum", "आपके न्यूनतम भाव से कभी कम नहीं")} · {tx("you receive", "आपको मिलेगा")} <b className="text-leaf">{rupees(offer.currentPrice * offer.qty * (1 - COMMISSION))}</b></p>}
        </li>
      ))}
    </ul>
  );
}

function Payouts({ seller, orders }: { seller: SellerProfile; orders: Order[] }) {
  const { tx } = useFarm();
  const rows = orders.filter((order) => order.status !== "cancelled");
  const totals = rows.reduce((acc, order) => {
    const { gross, net } = share(order, seller.farmerId);
    const state = payoutState(order);
    return { gross: acc.gross + gross, commission: acc.commission + (gross - net), paid: acc.paid + (state === "paid" ? net : 0), pending: acc.pending + (state === "paid" ? 0 : net) };
  }, { gross: 0, commission: 0, paid: 0, pending: 0 });
  const label = { paid: tx(`Paid to ${seller.kyc.bank.maskedAccount}`, `${seller.kyc.bank.maskedAccount} में भेजा`), settling: tx("Settles tomorrow", "कल खाते में"), "on-delivery": tx("After delivery", "डिलीवरी के बाद"), cancelled: "" };
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label={tx("Total sales", "कुल बिक्री")} value={compactRupees(totals.gross)} icon={<IndianRupee size={15} />} />
        <Kpi label={tx("Commission (8%)", "कमीशन (8%)")} value={compactRupees(totals.commission)} icon={<Store size={15} />} tone="amber" />
        <Kpi label={tx("Paid to you", "आपको मिला")} value={compactRupees(totals.paid)} icon={<CheckCircle2 size={15} />} tone="leaf" />
        <Kpi label={tx("Coming", "आने वाला")} value={compactRupees(totals.pending)} icon={<Banknote size={15} />} tone="sky" />
      </section>
      <section className="card card-pad overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead><tr className="text-left text-xs uppercase tracking-wider text-faint"><th className="pb-2">{tx("Order", "ऑर्डर")}</th><th className="pb-2">{tx("Date", "तारीख")}</th><th className="pb-2">{tx("Sale", "बिक्री")}</th><th className="pb-2">{tx("Commission", "कमीशन")}</th><th className="pb-2">{tx("You get", "आपको")}</th><th className="pb-2">{tx("Status", "स्थिति")}</th></tr></thead>
          <tbody>
            {rows.map((order) => {
              const { gross, net } = share(order, seller.farmerId);
              const state = payoutState(order);
              return (
                <tr key={order.id} className="border-t border-line">
                  <td className="py-2.5 font-semibold">{order.id}</td>
                  <td className="py-2.5">{shortDate(new Date(order.createdAt))}</td>
                  <td className="py-2.5">{rupees(gross)}</td>
                  <td className="py-2.5 text-muted">−{rupees(gross - net)}</td>
                  <td className="py-2.5 font-bold text-leaf">{rupees(net)}</td>
                  <td className="py-2.5"><Badge tone={state === "paid" ? "leaf" : state === "settling" ? "sky" : "amber"}>{label[state]}</Badge></td>
                </tr>
              );
            })}
            {!rows.length && <tr><td colSpan={6} className="py-4 text-center text-muted">{tx("No sales yet.", "अभी कोई बिक्री नहीं।")}</td></tr>}
          </tbody>
        </table>
        <p className="mt-3 text-[11px] text-faint">{tx("Prototype settlement: payouts are shown as transferred the day after delivery. In production the payment partner sends them by IMPS/NEFT to your verified account.", "प्रोटोटाइप: डिलीवरी के अगले दिन भुगतान भेजा दिखाया जाता है। असल में भुगतान पार्टनर IMPS/NEFT से आपके सत्यापित खाते में भेजता है।")}</p>
      </section>
    </div>
  );
}

function Insights({ seller }: { seller: SellerProfile }) {
  const { tx } = useFarm();
  const [insights, setInsights] = useState<MarketInsights | null>(null);
  useEffect(() => {
    void market.insights(seller.farmerId).then(setInsights).catch(() => setInsights(null));
  }, [seller.farmerId]);
  if (!insights) return <p className="flex items-center gap-2 text-muted"><Spinner /> {tx("Reading the market…", "बाज़ार पढ़ रहे हैं…")}</p>;
  return (
    <div className="space-y-5">
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Kpi label={tx(`Orders within ${insights.radiusKm} km`, `${insights.radiusKm} किमी में ऑर्डर`)} value={String(insights.orders)} hint={tx("last 30 days on Kisaan Bazaar", "Kisaan Bazaar पर पिछले 30 दिन")} icon={<ClipboardList size={15} />} />
        <Kpi label={tx("Active buyers nearby", "आस-पास सक्रिय खरीदार")} value={String(insights.buyers)} icon={<UserRound size={15} />} tone="sky" />
        <Kpi label={tx("Most wanted", "सबसे ज़्यादा मांग")} value={insights.topCrops[0]?.crop ?? "—"} icon={<Sparkles size={15} />} tone="leaf" />
      </section>
      <section className="card card-pad">
        <p className="kicker">{tx("What buyers near you are buying", "आपके पास खरीदार क्या खरीद रहे हैं")}</p>
        <ul className="mt-3 space-y-2">
          {insights.topCrops.map((crop, index) => (
            <li key={`${crop.crop}-${crop.unit}`} className="flex items-center gap-3 text-sm">
              <span className="w-5 text-faint">{index + 1}</span>
              <span className="min-w-0 flex-1"><b>{crop.crop}</b><span className="block text-xs text-muted">{crop.orders} {tx("orders", "ऑर्डर")} · {Math.round(crop.qty * 10) / 10} {crop.unit} · {tx("avg", "औसत")} {rupees(crop.avgPrice)}/{crop.unit}</span></span>
              <div className="h-2 w-28 rounded-full bg-surface-2"><div className="h-2 rounded-full bg-accent" style={{ width: `${(crop.orders / Math.max(1, insights.topCrops[0].orders)) * 100}%` }} /></div>
            </li>
          ))}
          {!insights.topCrops.length && <li className="text-sm text-muted">{tx("No sales near you yet — be the first to list.", "अभी आस-पास कोई बिक्री नहीं — सबसे पहले लिस्ट करें।")}</li>}
        </ul>
        <p className="mt-3 text-[11px] text-faint">{tx("Computed from real orders on Kisaan Bazaar.", "Kisaan Bazaar के असली ऑर्डर से गिना गया।")}</p>
      </section>
    </div>
  );
}

export function SellerApp() {
  const { profile, place, settings, updateSettings, switchMode, tx, user, signOut } = useFarm();
  const farmerId = useSellerId();
  const kind = useMarketKind();
  const [seller, setSeller] = useState<SellerProfile | null | undefined>(undefined);
  const [tab, setTabState] = useState<Tab>(() => readStore<Tab>("kisaansathi:seller-tab", "dashboard"));
  const data = useSellerData(farmerId, Boolean(seller));
  const setTab = (next: Tab) => {
    setTabState(next);
    writeStore("kisaansathi:seller-tab", next);
    window.scrollTo({ top: 0 });
  };

  useEffect(() => {
    document.documentElement.dataset.mode = "seller";
    return () => {
      delete document.documentElement.dataset.mode;
    };
  }, []);
  useEffect(() => {
    void market.seller(farmerId).then(setSeller).catch(() => setSeller(null));
  }, [farmerId]);

  const verified = seller?.kyc.aadhaar.status === "verified" && seller?.kyc.bank.status === "verified";
  const draft: SellerProfile = seller ?? {
    farmerId, name: profile.name || user.name, phone: "", village: "", district: profile.district, stateCode: profile.stateCode,
    location: profile.gps ? { lat: profile.gps.lat, lon: profile.gps.lon } : place ? { lat: place.lat, lon: place.lon } : { lat: 22.72, lon: 75.86 },
    kyc: emptyKyc, createdAt: "",
  };
  const pendingOrders = data.orders.filter((order) => order.status === "placed").length;

  return (
    <div className="min-h-dvh pb-28 lg:pb-10">
      <header className="sticky top-0 z-40 border-b border-line bg-bg/85 backdrop-blur-xl">
        <div className="mx-auto flex max-w-[1320px] items-center gap-2 px-4 py-3 sm:px-6">
          <span className="flex items-center gap-2.5">
            <Logo size={36} />
            <span className="leading-none max-[480px]:hidden"><span className="block text-lg font-extrabold tracking-tight">Kisaan Bazaar</span><span className="block text-[11px] font-semibold text-accent">{tx("Seller Studio", "विक्रेता स्टूडियो")}</span></span>
          </span>
          <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
            <ModeSwitch />
            <button className="icon-btn w-auto px-3 text-xs font-bold" onClick={() => updateSettings({ ui: settings.ui === "en" ? "hi" : "en" })} aria-label="Switch app language">{settings.ui === "en" ? "हिं" : "EN"}</button>
            <button className="icon-btn max-sm:hidden" onClick={() => updateSettings({ theme: settings.theme === "dark" ? "light" : "dark" })} aria-label={settings.theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}>{settings.theme === "dark" ? <Sun size={17} /> : <Moon size={17} />}</button>
            <button className="icon-btn max-sm:hidden" onClick={signOut} aria-label={tx("Sign out", "साइन आउट")}><LogOut size={16} /></button>
          </div>
        </div>
      </header>
      {kind === "demo" && <p className="border-b border-line bg-amber-soft px-4 py-1.5 text-center text-[11px] text-amber">{tx("Offline: the marketplace server isn't reachable — changes stay on this device.", "ऑफ़लाइन: मार्केट सर्वर से संपर्क नहीं — बदलाव इसी फ़ोन पर रहेंगे।")}</p>}

      {seller === undefined ? (
        <p className="flex items-center justify-center gap-2 py-20 text-muted"><Spinner /> {tx("Opening your shop…", "आपकी दुकान खुल रही है…")}</p>
      ) : !verified ? (
        <main className="mx-auto max-w-3xl px-4 pt-6">
          <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }}>
            <p className="kicker">{tx("Set up your shop", "अपनी दुकान शुरू करें")}</p>
            <h1 className="mt-2 text-3xl font-bold tracking-tight">{tx("Sell straight to buyers — keep 92%", "सीधे खरीदार को बेचें — 92% आपका")}</h1>
            <p className="mt-2 text-muted">{tx("Verify once, then list your crop with your own price range. Kisaan Bazaar finds buyers, collects payment and arranges pickup.", "एक बार सत्यापन करें, फिर अपनी भाव-सीमा के साथ फसल लिस्ट करें। Kisaan Bazaar खरीदार ढूंढता है, भुगतान लेता है और पिकअप करवाता है।")}</p>
            <div className="mt-4 flex items-start gap-3 rounded-2xl bg-surface-2 p-4 text-sm"><IconTile tone="accent" size="sm"><ShieldCheck size={16} /></IconTile><p>{tx("Aadhaar e-KYC and a bank account in your name are required before buyers can see your produce.", "खरीदार आपकी उपज देख सकें, इससे पहले आधार e-KYC और आपके नाम का बैंक खाता ज़रूरी है।")}</p></div>
            <div className="mt-5"><Kyc seller={draft} onSaved={(saved) => setSeller({ ...saved, createdAt: saved.createdAt || new Date().toISOString() })} /></div>
          </motion.div>
        </main>
      ) : (
        <div className="mx-auto flex max-w-[1320px] gap-6 px-4 pt-6 sm:px-6">
          <nav className="sticky top-24 hidden h-fit w-56 shrink-0 space-y-1 lg:block" aria-label="Seller sections">
            {NAV.map(({ tab: target, en, hi, icon: Icon }) => (
              <button key={target} onClick={() => setTab(target)} aria-current={tab === target ? "page" : undefined} className={cx("flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold transition", tab === target ? "bg-accent text-accent-ink" : "text-muted hover:bg-surface-2 hover:text-ink")}>
                <Icon size={17} /> {tx(en, hi)}
                {target === "orders" && pendingOrders > 0 && <span className="ml-auto rounded-full bg-danger px-2 text-[11px] text-white">{pendingOrders}</span>}
              </button>
            ))}
            <button className="mt-4 flex w-full items-center gap-3 rounded-2xl px-4 py-2.5 text-sm font-semibold text-muted hover:bg-surface-2" onClick={() => switchMode("farmer")}>← {tx("Back to farming tools", "खेती के औज़ार पर लौटें")}</button>
          </nav>
          <main className="min-w-0 flex-1">
            <div className="no-scrollbar -mx-4 mb-4 flex gap-2 overflow-x-auto px-4 lg:hidden" role="tablist" aria-label="All seller sections">
              {NAV.map(({ tab: target, en, hi }) => (
                <button key={target} role="tab" aria-selected={tab === target} onClick={() => setTab(target)} className={cx("shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold", tab === target ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface-2 text-muted")}>{tx(en, hi)}</button>
              ))}
            </div>
            <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
              {tab !== "dashboard" && <h1 className="mb-4 text-2xl font-bold tracking-tight">{tx(NAV.find((item) => item.tab === tab)!.en, NAV.find((item) => item.tab === tab)!.hi)}</h1>}
              {tab === "dashboard" && <Dashboard seller={seller!} data={data} go={setTab} />}
              {tab === "orders" && <OrdersBoard orders={data.orders} farmerId={farmerId} onChange={() => void data.reload()} />}
              {tab === "listings" && <Listings seller={seller!} data={data} />}
              {tab === "deals" && <Deals offers={data.offers} />}
              {tab === "payouts" && <Payouts seller={seller!} orders={data.orders} />}
              {tab === "insights" && <Insights seller={seller!} />}
              {tab === "profile" && <Kyc seller={seller!} onSaved={(saved) => setSeller(saved)} />}
            </motion.div>
          </main>
        </div>
      )}

      {verified && (
        <nav className="fixed inset-x-3 bottom-3 z-40 grid grid-cols-5 rounded-[22px] border border-line bg-surface/95 p-1.5 shadow-card backdrop-blur-xl lg:hidden" aria-label="Seller quick sections">
          {NAV.filter((item) => ["dashboard", "orders", "listings", "deals", "payouts"].includes(item.tab)).map(({ tab: target, en, hi, icon: Icon }) => (
            <button key={target} onClick={() => setTab(target)} aria-current={tab === target ? "page" : undefined} className={cx("relative flex flex-col items-center gap-1 rounded-2xl py-2 text-[11px] font-semibold", tab === target ? "bg-accent text-accent-ink" : "text-muted")}>
              <Icon size={19} /> {tx(en, hi)}
              {target === "orders" && pendingOrders > 0 && <span className="absolute right-3 top-1 h-2 w-2 rounded-full bg-danger" />}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
