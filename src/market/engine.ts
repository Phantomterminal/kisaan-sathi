// Kisaan Bazaar engine: every marketplace rule in one place, independent of
// where data lives. The browser demo runs it on localStorage; the server
// (server/market-api.ts) runs it on Firestore or a JSON file. Keep this file
// free of browser and Node APIs so it works in both.
import { buyerType, negotiate, negotiationFloor, unitPrice, validatePricing, wholesaleQty } from "./pricing.ts";
import { SEED_LISTINGS } from "./seed.ts";
import type {
  Buyer, CartItem, DeliveryMode, Escrow, Farmer, Handover, Inspection, Listing, ListingQuery, MarketApi, Offer, Order, OrderStatus, Quote, SellerProfile,
} from "./types.ts";

/** Document store: one JSON document per (collection, id). */
export interface MarketStore {
  list<T>(collection: string): Promise<T[]>;
  get<T>(collection: string, id: string): Promise<T | null>;
  put<T>(collection: string, id: string, doc: T): Promise<void>;
  remove(collection: string, id: string): Promise<void>;
}

/** Retail buyers see farms within this straight-line distance; wholesale buyers see all. */
export const RETAIL_RADIUS_KM = 20;

/** Straight-line distance in km (used for the visibility radius). */
export function straightKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  return distanceKm(a, b) / 1.3;
}

/** Commission Kisaan Bazaar keeps from the farmer's sale (the buyer pays no platform fee). */
export const COMMISSION = 0.08;
/** The buyer's money is released to the farmer a day after the goods arrive. */
export const ESCROW_HOLD_HOURS = 24;
export const FREE_DELIVERY_ABOVE = 499;
/** A farmer-managed order nobody confirmed in this time is cancelled and its stock goes back on sale. */
export const ORDER_EXPIRY_HOURS = 24;
/** Open pay-later (cash / UPI on delivery) orders one mobile number may hold, so nobody can lock up a farm's stock for free. */
export const UNPAID_ORDER_LIMIT = 3;
export const DISPUTE_REASONS = ["not-received", "quality", "quantity", "wrong-item", "other"] as const;

/** Unguessable ids and codes. getRandomValues exists in browsers (even on plain http) and in Node. */
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomCode(length: number) {
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (value) => CODE_ALPHABET[value % CODE_ALPHABET.length]).join("");
}
function randomDigits(length: number) {
  return Array.from(crypto.getRandomValues(new Uint32Array(length)), (value) => String(value % 10)).join("");
}

/** Orders for listings a real farmer manages (sample listings, "l-…", run on a demo timer instead). */
const isManaged = (order: Pick<Order, "items">) => order.items.some((item) => !item.listingId.startsWith("l-"));
const expiryOf = (order: Order) => Date.parse(order.createdAt) + ORDER_EXPIRY_HOURS * 3600_000;
const hasExpired = (order: Order, now: number) => order.status === "placed" && isManaged(order) && now >= expiryOf(order);

export class MarketError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function distanceKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLon = (b.lon - a.lon) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2;
  // Road distance is ~1.3× the straight line in rural India.
  return 2 * 6371 * Math.asin(Math.sqrt(h)) * 1.3;
}

/** Two-wheeler delivery for household orders; a mini-truck for wholesale loads. Farm pickup is free. */
export function deliveryFee(subtotal: number, km: number, mode: DeliveryMode, wholesale = false) {
  if (mode === "pickup") return 0;
  if (wholesale) return Math.round(700 + km * 20);
  if (subtotal >= FREE_DELIVERY_ABOVE && km <= 40) return 0;
  return Math.min(120, Math.round(25 + Math.max(0, km - 3) * 1.5));
}

const C = { listings: "listings", sellers: "sellers", orders: "orders", offers: "offers", sold: "sold" } as const;

/** Demo/prototype pacing: how long each step takes, in seconds. */
const AUTO_STEPS: [OrderStatus, number][] = [["placed", 0], ["confirmed", 8], ["packed", 25], ["picked-up", 45], ["out-for-delivery", 60]];
const RIDE_SECONDS = 120;
const AFTER_PACKED: [OrderStatus, number][] = [["picked-up", 20], ["out-for-delivery", 35]];

const verifiedSeller = (seller: SellerProfile) => seller.kyc.aadhaar.status === "verified" && seller.kyc.bank.status === "verified";

export function farmerFromSeller(seller: SellerProfile, rating?: { sum: number; count: number }): Farmer {
  return {
    id: seller.farmerId,
    name: seller.name,
    village: seller.village,
    district: seller.district,
    stateCode: seller.stateCode,
    location: seller.location,
    fpo: seller.fpo,
    story: seller.story,
    kyc: {
      aadhaar: seller.kyc.aadhaar.status === "verified",
      bank: seller.kyc.bank.status === "verified",
      landRecord: seller.kyc.landRecord.status === "verified",
      verifiedAt: verifiedSeller(seller) ? seller.createdAt.slice(0, 10) : null,
    },
    rating: rating?.count ? Math.round((rating.sum / rating.count) * 10) / 10 : 0,
    ratingCount: rating?.count ?? 0,
    memberSince: seller.createdAt.slice(0, 10),
  };
}

/**
 * Decides where the buyer's money stands.
 *
 * Held from the moment the order is placed. The clock to release only starts
 * when the buyer actually has the goods, and for a wholesale load it will not
 * start at all until the buyer has inspected it — a farmer should not be paid
 * for a truck of produce the buyer has rejected. A failed inspection refunds.
 */
export function settleEscrow(order: Order, now = Date.now()): Escrow {
  // Orders written before escrow existed have no record; treat them as held
  // from when they were placed so nothing reads as undefined downstream.
  const escrow: Escrow = order.escrow ?? { status: "held", amount: order.farmerPayout, heldAt: order.createdAt, releaseDueAt: null };
  if (escrow.status !== "held") return escrow;
  if (order.status === "cancelled") return { ...escrow, status: "refunded", releasedAt: new Date(now).toISOString() };
  if (order.inspection?.status === "failed") {
    return { ...escrow, status: "refunded", blockedBy: undefined, releasedAt: new Date(now).toISOString() };
  }
  if (order.dispute?.status === "refunded") {
    return { ...escrow, status: "refunded", blockedBy: undefined, releasedAt: order.dispute.closedAt ?? new Date(now).toISOString() };
  }
  // An admin hold freezes the payout until an admin lifts it.
  if (order.adminHold) return { ...escrow, releaseDueAt: null, blockedBy: "admin" };
  // A reported problem holds the money until the farmer refunds or the buyer withdraws.
  if (order.dispute?.status === "open") return { ...escrow, releaseDueAt: null, blockedBy: "dispute" };
  const delivered = order.timeline.find((entry) => entry.status === "delivered");
  if (!delivered) return { ...escrow, releaseDueAt: null };
  // Wholesale money waits for a passed inspection, however long that takes.
  if (order.inspection?.required && order.inspection.status !== "passed") {
    return { ...escrow, releaseDueAt: null, blockedBy: "inspection" };
  }
  const received = order.inspection?.required && order.inspection.at ? Date.parse(order.inspection.at) : Date.parse(delivered.at);
  // A withdrawn complaint restarts the 24 h clock from the withdrawal.
  const withdrawn = order.dispute?.status === "withdrawn" && order.dispute.closedAt ? Date.parse(order.dispute.closedAt) : 0;
  const from = Math.max(received, withdrawn);
  const dueAt = from + ESCROW_HOLD_HOURS * 3600_000;
  if (now >= dueAt) {
    return { ...escrow, status: "released", releaseDueAt: new Date(dueAt).toISOString(), releasedAt: new Date(dueAt).toISOString(), blockedBy: undefined };
  }
  return { ...escrow, releaseDueAt: new Date(dueAt).toISOString(), blockedBy: undefined };
}

/** Moves an order along its timeline. Orders from farmer-managed listings wait for the farmer to pack them. */
function advance(stored: Order, now = Date.now()): Order {
  // Never confirmed by the farmer: it expires (the stock is put back by expireStale).
  const order: Order = hasExpired(stored, now)
    ? { ...stored, status: "cancelled", timeline: [...stored.timeline, { status: "cancelled", at: new Date(expiryOf(stored)).toISOString(), reason: "expired" }] }
    : stored;
  if (order.status === "cancelled" || order.status === "delivered") {
    // The timeline is final, but held money still has to settle: the 24 h clock,
    // the wholesale inspection and a cancellation refund all happen after this point.
    const inspection = order.inspection ?? { required: order.buyerType === "wholesale", status: "pending" as const };
    return { ...order, inspection, handover: order.handover ?? {}, escrow: settleEscrow({ ...order, inspection }, now) };
  }
  const managed = isManaged(order);
  const timeline = [...order.timeline];
  const reached = new Set(timeline.map((entry) => entry.status));
  const push = (status: OrderStatus, at: number) => {
    if (!reached.has(status) && now >= at) {
      timeline.push({ status, at: new Date(at).toISOString() });
      reached.add(status);
    }
  };
  let rideStart: number | null = null;
  if (!managed) {
    const start = Date.parse(order.createdAt);
    const steps = order.delivery.mode === "pickup" ? AUTO_STEPS.slice(0, 3) : AUTO_STEPS;
    for (const [status, seconds] of steps) push(status, start + seconds * 1000);
    if (order.delivery.mode === "home") rideStart = start + AUTO_STEPS[4][1] * 1000;
  } else if (order.packedAt && order.delivery.mode === "home") {
    const packed = Date.parse(order.packedAt);
    for (const [status, seconds] of AFTER_PACKED) push(status, packed + seconds * 1000);
    rideStart = packed + AFTER_PACKED[1][1] * 1000;
  }
  let rider: Order["delivery"]["rider"];
  let eta: string | undefined;
  if (rideStart != null) {
    const ride = order.delivery.vehicle === "truck" ? RIDE_SECONDS * 1.5 : RIDE_SECONDS;
    eta = new Date(rideStart + ride * 1000).toISOString();
    if (now >= rideStart) {
      const progress = Math.min(1, (now - rideStart) / (ride * 1000));
      const { from, to } = order.delivery;
      rider = { lat: from.lat + (to.lat - from.lat) * progress, lon: from.lon + (to.lon - from.lon) * progress };
      if (progress >= 1) push("delivered", rideStart + ride * 1000);
    }
  }
  const status = timeline[timeline.length - 1].status;
  const payment = status === "delivered" && order.payment.method !== "prepaid" ? { ...order.payment, status: "paid" as const } : order.payment;
  return {
    ...order,
    status,
    timeline,
    payment,
    escrow: settleEscrow({ ...order, status, timeline, payment }, now),
    handover: order.handover ?? {},
    inspection: order.inspection ?? { required: order.buyerType === "wholesale", status: "pending" },
    delivery: { ...order.delivery, rider: status === "delivered" ? undefined : rider, eta: status === "delivered" ? undefined : eta },
  };
}

/** An order as it stands now (timeline, expiry and escrow worked out), for the admin console. */
export const orderNow = (order: Order, now = Date.now()) => advance(order, now);

export type EngineOptions = {
  /** Include the built-in sample farms (for offline demos). Off for the live marketplace. */
  sampleFarms?: boolean;
  /** Open pay-later orders per mobile number (default UNPAID_ORDER_LIMIT). */
  unpaidLimit?: number;
};

export function createEngine(store: MarketStore, kind: "demo" | "live" = "demo", options: EngineOptions = {}): MarketApi {
  async function soldOf(id: string) {
    return (await store.get<{ qty: number }>(C.sold, id))?.qty ?? 0;
  }

  /** Puts an order's quantities back on sale (cancelled or expired before it left the farm). */
  async function restoreStock(order: Order) {
    for (const item of order.items) {
      if (item.listingId.startsWith("l-")) {
        await store.put(C.sold, item.listingId, { id: item.listingId, qty: Math.max(0, (await soldOf(item.listingId)) - item.qty) });
        continue;
      }
      const listing = await store.get<Listing>(C.listings, item.listingId);
      if (listing) await store.put(C.listings, listing.id, { ...listing, available: listing.available + item.qty });
    }
  }

  /**
   * Saves the expiry of orders nobody confirmed in time and returns their stock.
   * Runs where all orders are loaded anyway, so no scheduler is needed. The order
   * is re-read just before the write, so two overlapping requests rarely both restore.
   */
  async function expireStale(orders: Order[], now = Date.now()) {
    const result: Order[] = [];
    for (const order of orders) {
      if (!hasExpired(order, now)) {
        result.push(order);
        continue;
      }
      const latest = await store.get<Order>(C.orders, order.id);
      if (!latest || !hasExpired(latest, now)) {
        result.push(latest ?? order);
        continue;
      }
      result.push(await saveOrder(advance(latest, now)));
      await restoreStock(latest);
    }
    return result;
  }

  /** Every listing a buyer can see: sample farms plus listings from KYC-verified sellers. */
  async function allListings(includeInactive = false): Promise<Listing[]> {
    // Expire first, so the stock read below already includes anything put back.
    const orders = await expireStale(await store.list<Order>(C.orders));
    const [stored, sellers, soldDocs] = await Promise.all([store.list<Listing>(C.listings), store.list<SellerProfile>(C.sellers), store.list<{ id: string; qty: number }>(C.sold)]);
    const sold = new Map(soldDocs.map((doc) => [doc.id, doc.qty]));
    const byId = new Map(sellers.map((seller) => [seller.farmerId, seller]));
    // Farmer ratings come only from buyers' ratings on delivered orders (rate() only accepts those);
    // cancelled orders never count, so a seller can't rate their own cancelled test orders.
    const ratings = new Map<string, { sum: number; count: number }>();
    for (const order of orders) {
      if (!order.rating || order.status === "cancelled") continue;
      for (const farmerId of new Set(order.items.map((item) => item.farmerId))) {
        const entry = ratings.get(farmerId) ?? { sum: 0, count: 0 };
        ratings.set(farmerId, { sum: entry.sum + order.rating, count: entry.count + 1 });
      }
    }
    const seed = options.sampleFarms ? SEED_LISTINGS.map((listing) => ({ ...listing, available: Math.max(0, listing.available - (sold.get(listing.id) ?? 0)) })) : [];
    const own = stored
      .filter((listing) => includeInactive || listing.active)
      .flatMap((listing) => {
        const seller = byId.get(listing.farmerId);
        if (!seller || (!includeInactive && !verifiedSeller(seller))) return [];
        return [{ ...listing, farmer: farmerFromSeller(seller, ratings.get(seller.farmerId)) }];
      });
    return [...own, ...seed];
  }

  async function findListing(id: string) {
    return (await allListings(true)).find((listing) => listing.id === id) ?? null;
  }

  async function loadOffer(id: string) {
    const offer = await store.get<Offer>(C.offers, id);
    if (!offer) throw new MarketError(404, "Offer not found.");
    if (offer.status === "countered" && Date.parse(offer.expiresAt) < Date.now()) return { ...offer, status: "expired" as const };
    return offer;
  }

  /** Price per unit for a cart line: the negotiated price when an accepted offer covers it, else the slab price. */
  async function linePrice(item: CartItem, listing: Listing) {
    if (item.offerId) {
      const offer = await store.get<Offer>(C.offers, item.offerId);
      if (offer && offer.status === "accepted" && offer.listingId === listing.id && offer.qty === item.qty) return offer.currentPrice;
    }
    return unitPrice(listing, item.qty);
  }

  async function quote(items: CartItem[], buyer: Buyer, mode: DeliveryMode): Promise<Quote & { lines: { item: CartItem; listing: Listing; price: number }[]; wholesale: boolean }> {
    const listings = await allListings(true);
    const lines: { item: CartItem; listing: Listing; price: number }[] = [];
    const unavailable: string[] = [];
    const reasons: Record<string, string> = {};
    // Stock is checked against everything the basket asks of a listing, not line by line,
    // or two lines of the same produce could each pass and together oversell it.
    const wanted = new Map<string, number>();
    for (const item of items) wanted.set(item.listingId, (wanted.get(item.listingId) ?? 0) + item.qty);
    const dealsUsed = new Set<string>();
    for (const item of items) {
      const listing = listings.find((entry) => entry.id === item.listingId);
      const total = wanted.get(item.listingId) ?? item.qty;
      if (!listing || !listing.active || item.qty < listing.minQty - 1e-9 || listing.available < total) {
        unavailable.push(item.listingId);
        reasons[item.listingId] = !listing || !listing.active ? "No longer listed." : listing.available < total ? `Only ${listing.available} ${listing.unit} left.` : `Minimum order is ${listing.minQty} ${listing.unit}.`;
        continue;
      }
      if (item.offerId) {
        if (dealsUsed.has(item.offerId)) {
          unavailable.push(item.listingId);
          reasons[item.listingId] = "This deal is already in your basket.";
          continue;
        }
        dealsUsed.add(item.offerId);
      }
      // Retail orders must come from a farm within the radius; beyond it only wholesale loads are delivered.
      if (buyerType(item.qty, listing.unit) === "retail" && straightKm(listing.farmer.location, buyer.location) > RETAIL_RADIUS_KM) {
        unavailable.push(item.listingId);
        reasons[item.listingId] = `This farm is more than ${RETAIL_RADIUS_KM} km away — it can only supply wholesale orders of 10 quintal or more.`;
        continue;
      }
      lines.push({ item, listing, price: await linePrice(item, listing) });
    }
    const subtotal = Math.round(lines.reduce((sum, line) => sum + line.item.qty * line.price, 0));
    const km = lines.length ? Math.max(...lines.map(({ listing }) => distanceKm(listing.farmer.location, buyer.location))) : 0;
    const wholesale = lines.some(({ item, listing }) => buyerType(item.qty, listing.unit) === "wholesale");
    const fee = deliveryFee(subtotal, km, mode, wholesale);
    return { subtotal, deliveryFee: fee, platformFee: 0, total: subtotal + fee, farmerPayout: Math.round(subtotal * (1 - COMMISSION)), distanceKm: Math.round(km * 10) / 10, unavailable, reasons, lines, wholesale };
  }

  async function saveOrder(order: Order) {
    await store.put(C.orders, order.id, order);
    return order;
  }

  return {
    kind,

    async listings(query: ListingQuery) {
      const text = query.q?.trim().toLowerCase();
      const wholesale = query.buyerType === "wholesale";
      return (await allListings())
        // Visibility: wholesale sees every lot that can fill 10 quintal; retail sees farms within the radius.
        .filter((listing) => (wholesale
          ? (wholesaleQty(listing.unit) ?? Infinity) <= listing.available
          : Boolean(query.near) && straightKm(listing.farmer.location, query.near!) <= RETAIL_RADIUS_KM))
        .filter((listing) => !query.category || query.category === "all" || listing.category === query.category)
        .filter((listing) => !query.organicOnly || ["npop", "pgs-organic", "pgs-green"].includes(listing.organic.type))
        .filter((listing) => !text || [listing.name, listing.localName ?? "", listing.crop ?? "", listing.farmer.name, listing.farmer.village].some((value) => value.toLowerCase().includes(text)))
        .sort((a, b) => (query.near ? distanceKm(a.farmer.location, query.near) - distanceKm(b.farmer.location, query.near) : 0));
    },

    listing: (id) => findListing(id),

    async farmer(id) {
      const listings = (await allListings()).filter((entry) => entry.farmerId === id);
      if (listings.length) return { farmer: listings[0].farmer, listings };
      const seller = await store.get<SellerProfile>(C.sellers, id);
      return seller ? { farmer: farmerFromSeller(seller), listings: [] } : null;
    },

    async quote(items, buyer, mode) {
      const { lines: _lines, wholesale: _wholesale, ...result } = await quote(items, buyer, mode);
      return result;
    },

    async placeOrder({ items, buyer, mode, slot, payment, paymentReference, logistics }) {
      if (!items.length) throw new MarketError(400, "Your basket is empty.");
      if (!/^[6-9]\d{9}$/.test(buyer.phone)) throw new MarketError(400, "A valid 10-digit mobile number is needed for delivery.");
      const result = await quote(items, buyer, mode);
      if (result.unavailable.length) throw new MarketError(409, Object.values(result.reasons ?? {})[0] ?? "Some items just sold out or changed. Please review your basket.");
      // Pay-later orders reserve a real farmer's stock without any money moving, so one number may only hold a few at once.
      if (payment !== "prepaid" && isManaged({ items: result.lines.map(({ listing }) => ({ listingId: listing.id })) as Order["items"] })) {
        const limit = options.unpaidLimit ?? UNPAID_ORDER_LIMIT;
        const open = (await store.list<Order>(C.orders))
          .filter((entry) => entry.buyer.phone === buyer.phone && entry.payment.method !== "prepaid" && isManaged(entry))
          .map((entry) => advance(entry))
          .filter((entry) => entry.status !== "delivered" && entry.status !== "cancelled");
        if (open.length >= limit) {
          throw new MarketError(429, `This mobile number already has ${open.length} pay-later orders on the way. Pay online for this one, or wait until one is delivered.`);
        }
      }
      const origin = result.lines.map(({ listing }) => listing.farmer.location).sort((a, b) => distanceKm(b, buyer.location) - distanceKm(a, buyer.location))[0];
      const now = new Date().toISOString();
      const order: Order = {
        id: `KB-${randomCode(8)}`,
        createdAt: now,
        buyer,
        items: result.lines.map(({ item, listing, price }) => ({ listingId: listing.id, name: listing.name, emoji: listing.emoji, farmerId: listing.farmerId, farmerName: listing.farmer.name, qty: item.qty, unit: listing.unit, price, offerId: item.offerId })),
        buyerType: result.wholesale ? "wholesale" : "retail",
        subtotal: result.subtotal,
        deliveryFee: result.deliveryFee,
        platformFee: 0,
        total: result.total,
        farmerPayout: result.farmerPayout,
        payment: { method: payment, status: payment === "prepaid" ? "paid" : "pending", reference: paymentReference },
        delivery: {
          mode, slot, from: origin, to: buyer.location, distanceKm: result.distanceKm,
          // Six random digits: the farm asks for it at pickup, the rider at the door.
          otp: randomDigits(6),
          vehicle: result.wholesale ? "truck" : "two-wheeler",
          // Only a wholesale buyer can send their own truck; retail always goes by partner.
          logistics: result.wholesale ? (logistics ?? "partner") : "partner",
          partner: mode === "home"
            ? result.wholesale
              ? { name: "Kisaan Bazaar logistics partner", phone: "", vehicle: "Mini-truck · up to 1.5 t" }
              : { name: "Kisaan Bazaar rider", phone: "", vehicle: "Electric scooter · insulated crate" }
            : undefined,
        },
        status: "placed",
        timeline: [{ status: "placed", at: now }],
        escrow: { status: "held", amount: result.farmerPayout, heldAt: now, releaseDueAt: null },
        handover: {},
        // A wholesale load is inspected before the money moves; a bag of tomatoes is not.
        inspection: { required: result.wholesale, status: "pending" },
      };
      // Reserve stock and close the offers used.
      for (const { item, listing } of result.lines) {
        if (listing.id.startsWith("l-")) await store.put(C.sold, listing.id, { id: listing.id, qty: (await soldOf(listing.id)) + item.qty });
        else {
          const stored = await store.get<Listing>(C.listings, listing.id);
          if (stored) await store.put(C.listings, listing.id, { ...stored, available: Math.max(0, stored.available - item.qty) });
        }
        if (item.offerId) {
          const offer = await store.get<Offer>(C.offers, item.offerId);
          if (offer) await store.put(C.offers, offer.id, { ...offer, status: "ordered" });
        }
      }
      return saveOrder(order);
    },

    async recordHandover(orderId, { by, photoUrl }) {
      const order = await store.get<Order>(C.orders, orderId);
      if (!order) throw new MarketError(404, "Order not found.");
      if (!photoUrl) throw new MarketError(400, "A photo is needed to record the handover.");
      if (order.status === "cancelled") throw new MarketError(409, "This order was cancelled.");
      const at = new Date().toISOString();
      const handover: Handover = by === "seller"
        ? { ...order.handover, sellerPhotoUrl: photoUrl, sellerAt: at }
        : { ...order.handover, buyerPhotoUrl: photoUrl, buyerAt: at };
      return saveOrder(advance({ ...order, handover }));
    },

    async recordInspection(orderId, { passed, note }) {
      const stored = await store.get<Order>(C.orders, orderId);
      if (!stored) throw new MarketError(404, "Order not found.");
      // Bring the timeline up to date first: a home delivery reaches "delivered" by time, not by a write.
      const order = advance(stored);
      if (!order.inspection.required) throw new MarketError(409, "Only wholesale loads are inspected.");
      // Same rule as the buyer app: the load is checked once it is packed (ready at the farm) or delivered, never before it exists.
      if (order.status !== "packed" && order.status !== "delivered") throw new MarketError(409, "The load can be inspected once it is packed or delivered.");
      if (order.inspection.status !== "pending") throw new MarketError(409, "This load has already been inspected.");
      const inspection: Inspection = { ...order.inspection, status: passed ? "passed" : "failed", at: new Date().toISOString(), note };
      return saveOrder(advance({ ...order, inspection }));
    },

    async orders(phone) {
      return (await store.list<Order>(C.orders)).filter((order) => order.buyer.phone === phone).map((order) => advance(order)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async order(id) {
      const order = await store.get<Order>(C.orders, id);
      return order ? advance(order) : null;
    },

    async rate(orderId, stars) {
      const order = await store.get<Order>(C.orders, orderId);
      if (!order) throw new MarketError(404, "Order not found.");
      // Only produce that actually arrived can be rated. Re-rating replaces the earlier stars,
      // so each order is still one vote (the buyer app lets you change your mind).
      if (advance(order).status !== "delivered") throw new MarketError(409, "You can rate an order once it has been delivered.");
      await saveOrder({ ...order, rating: Math.max(1, Math.min(5, Math.round(stars))) });
    },

    async makeOffer({ listingId, qty, price, buyer, note }) {
      const listing = await findListing(listingId);
      if (!listing || !listing.active) throw new MarketError(404, "This listing is no longer available.");
      const threshold = wholesaleQty(listing.unit);
      if (!listing.negotiable || threshold == null) throw new MarketError(400, "This product has a fixed price.");
      if (qty < threshold) throw new MarketError(400, `Price offers are for wholesale orders of 10 quintal or more (${threshold} ${listing.unit}).`);
      if (qty > listing.available) throw new MarketError(409, `Only ${listing.available} ${listing.unit} available.`);
      if (!(price > 0)) throw new MarketError(400, "Enter your price per unit.");
      const ask = unitPrice(listing, qty);
      const answer = negotiate(ask, negotiationFloor(listing), price, 1);
      const now = new Date();
      const offer: Offer = {
        id: `OF-${randomCode(8)}`,
        createdAt: now.toISOString(),
        expiresAt: new Date(now.getTime() + 24 * 3600000).toISOString(),
        listingId, listingName: listing.name, emoji: listing.emoji, farmerId: listing.farmerId, farmerName: listing.farmer.name,
        buyer, qty, unit: listing.unit, askPrice: ask,
        status: answer.decision === "accept" ? "accepted" : "countered",
        currentPrice: answer.price,
        rounds: [{ by: "buyer", price, at: now.toISOString(), note }, { by: "bazaar", price: answer.price, at: now.toISOString(), note: answer.note }],
      };
      await store.put(C.offers, offer.id, offer);
      return offer;
    },

    async respondToOffer(offerId, response) {
      const offer = await loadOffer(offerId);
      if (offer.status !== "countered") throw new MarketError(409, offer.status === "expired" ? "This offer has expired. Make a new one." : "This offer is already closed.");
      const now = new Date().toISOString();
      if (response.accept) {
        const accepted: Offer = { ...offer, status: "accepted", rounds: [...offer.rounds, { by: "buyer", price: offer.currentPrice, at: now, note: "Accepted" }] };
        await store.put(C.offers, offer.id, accepted);
        return accepted;
      }
      const listing = await findListing(offer.listingId);
      if (!listing) throw new MarketError(404, "This listing is no longer available.");
      const round = offer.rounds.filter((entry) => entry.by === "buyer").length + 1;
      const answer = negotiate(offer.askPrice, negotiationFloor(listing), response.price, round);
      const next: Offer = {
        ...offer,
        status: answer.decision === "accept" ? "accepted" : "countered",
        currentPrice: answer.price,
        rounds: [...offer.rounds, { by: "buyer", price: response.price, at: now }, { by: "bazaar", price: answer.price, at: now, note: answer.note }],
      };
      await store.put(C.offers, offer.id, next);
      return next;
    },

    async declineOffer(offerId) {
      const offer = await loadOffer(offerId);
      const declined: Offer = { ...offer, status: "declined" };
      await store.put(C.offers, offer.id, declined);
      return declined;
    },

    async offers(phone) {
      const now = Date.now();
      return (await store.list<Offer>(C.offers))
        .filter((offer) => offer.buyer.phone === phone)
        .map((offer) => (offer.status === "countered" && Date.parse(offer.expiresAt) < now ? { ...offer, status: "expired" as const } : offer))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async sellerOffers(farmerId) {
      const now = Date.now();
      return (await store.list<Offer>(C.offers))
        .filter((offer) => offer.farmerId === farmerId)
        .map((offer) => (offer.status === "countered" && Date.parse(offer.expiresAt) < now ? { ...offer, status: "expired" as const } : offer))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async insights(farmerId) {
      const seller = await store.get<SellerProfile>(C.sellers, farmerId);
      const radiusKm = 150;
      const since = Date.now() - 30 * 86400000;
      const listings = await allListings(true);
      const byId = new Map(listings.map((listing) => [listing.id, listing]));
      const orders = (await store.list<Order>(C.orders)).filter((order) => order.status !== "cancelled" && Date.parse(order.createdAt) >= since);
      const nearby = seller ? orders.filter((order) => distanceKm(order.delivery.from, seller.location) <= radiusKm) : orders;
      const totals = new Map<string, { crop: string; unit: Order["items"][number]["unit"]; qty: number; orders: number; value: number }>();
      for (const order of nearby) {
        for (const item of order.items) {
          const crop = byId.get(item.listingId)?.crop ?? item.name;
          const key = `${crop}|${item.unit}`;
          const entry = totals.get(key) ?? { crop, unit: item.unit, qty: 0, orders: 0, value: 0 };
          entry.qty += item.qty;
          entry.orders += 1;
          entry.value += item.qty * item.price;
          totals.set(key, entry);
        }
      }
      return {
        radiusKm,
        buyers: new Set(nearby.map((order) => order.buyer.phone)).size,
        orders: nearby.length,
        topCrops: [...totals.values()].sort((a, b) => b.orders - a.orders || b.qty - a.qty).slice(0, 6).map(({ value, ...entry }) => ({ ...entry, avgPrice: Math.round(value / Math.max(entry.qty, 1e-9)) })),
      };
    },

    seller: (farmerId) => store.get<SellerProfile>(C.sellers, farmerId),

    async saveSeller(profile) {
      if (!profile.name.trim()) throw new MarketError(400, "Enter your name.");
      if (!/^[6-9]\d{9}$/.test(profile.phone)) throw new MarketError(400, "Enter a valid 10-digit mobile number.");
      await store.put(C.sellers, profile.farmerId, profile);
      return profile;
    },

    async sellerListings(farmerId) {
      return (await allListings(true)).filter((listing) => listing.farmerId === farmerId);
    },

    async saveListing(listing) {
      const seller = await store.get<SellerProfile>(C.sellers, listing.farmerId);
      if (!seller) throw new MarketError(403, "Complete your seller profile first.");
      if (!verifiedSeller(seller)) throw new MarketError(403, "Verify your Aadhaar and bank account before listing produce.");
      if (listing.id.startsWith("l-")) throw new MarketError(400, "Invalid listing id.");
      // Listing ids are public, so a seller may only overwrite their own (same answer as a missing one).
      const existing = await store.get<Listing>(C.listings, listing.id);
      if (existing && existing.farmerId !== listing.farmerId) throw new MarketError(404, "Listing not found.");
      const problem = validatePricing(listing);
      if (problem) throw new MarketError(400, problem);
      if (!(listing.available > 0)) throw new MarketError(400, "Enter how much you have to sell.");
      if (!listing.name.trim()) throw new MarketError(400, "Name your produce.");
      const saved: Listing = { ...listing, farmer: farmerFromSeller(seller), slabs: [...listing.slabs].sort((a, b) => a.minQty - b.minQty) };
      await store.put(C.listings, saved.id, saved);
      return saved;
    },

    async deleteListing(farmerId, listingId) {
      const listing = await store.get<Listing>(C.listings, listingId);
      if (!listing || listing.farmerId !== farmerId) throw new MarketError(404, "Listing not found.");
      await store.remove(C.listings, listingId);
    },

    async sellerOrders(farmerId) {
      return (await store.list<Order>(C.orders))
        .filter((order) => order.items.some((item) => item.farmerId === farmerId))
        .map((order) => advance(order))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    },

    async updateOrderStatus(farmerId, orderId, status, code) {
      const stored = await store.get<Order>(C.orders, orderId);
      if (!stored || !stored.items.some((item) => item.farmerId === farmerId)) throw new MarketError(404, "Order not found.");
      const order = advance(stored);
      const allowed: Record<string, OrderStatus[]> = { confirmed: ["placed"], packed: ["placed", "confirmed"], cancelled: ["placed", "confirmed"], delivered: ["packed"] };
      if (!allowed[status].includes(order.status)) throw new MarketError(409, `Can't mark a ${order.status} order as ${status}.`);
      if (status === "delivered" && order.delivery.mode !== "pickup") throw new MarketError(409, "Home deliveries are completed by the rider.");
      // Collection is proven by the code on the buyer's phone, so a farm can't close (and get paid for) an order nobody collected.
      if (status === "delivered") {
        // Both sides photograph the produce at handover, so a later quality/quantity complaint has evidence.
        if (!order.handover?.sellerPhotoUrl) throw new MarketError(400, "Take the handover photo of the produce first.");
        if (!order.handover?.buyerPhotoUrl) throw new MarketError(400, "The buyer has to photograph the produce on their phone first; their pickup code appears after that.");
        if (!code?.trim()) throw new MarketError(400, "Ask the buyer for the pickup code on their order.");
        if (code.trim() !== order.delivery.otp) throw new MarketError(400, "That pickup code doesn't match. Check it on the buyer's order screen.");
      }
      const now = new Date().toISOString();
      const timeline = [...order.timeline];
      if (status === "packed" && order.status === "placed") timeline.push({ status: "confirmed", at: now });
      timeline.push({ status, at: now });
      // advance() settles the escrow for the new status (cancelled → refunded, pickup handed over → 24 h clock).
      const saved = await saveOrder(advance({ ...order, status, timeline, packedAt: status === "packed" ? now : order.packedAt }));
      if (status === "cancelled") await restoreStock(order);
      return saved;
    },

    async reportProblem(orderId, { reason, note, photoUrl }) {
      const stored = await store.get<Order>(C.orders, orderId);
      if (!stored) throw new MarketError(404, "Order not found.");
      const order = advance(stored);
      if (!DISPUTE_REASONS.includes(reason)) throw new MarketError(400, "Choose what went wrong.");
      if (order.status === "cancelled") throw new MarketError(409, "This order was cancelled.");
      if (order.dispute) throw new MarketError(409, order.dispute.status === "open" ? "You have already reported a problem with this order." : "A problem was already reported for this order.");
      if (order.escrow.status !== "held") throw new MarketError(409, "The payment for this order is already settled, so it can't be held for a complaint.");
      return saveOrder(advance({ ...order, dispute: { status: "open", reason, note, photoUrl, at: new Date().toISOString() } }));
    },

    async withdrawProblem(orderId) {
      const stored = await store.get<Order>(C.orders, orderId);
      if (!stored) throw new MarketError(404, "Order not found.");
      const order = advance(stored);
      if (order.dispute?.status !== "open") throw new MarketError(409, "There is no open complaint on this order.");
      return saveOrder(advance({ ...order, dispute: { ...order.dispute, status: "withdrawn", closedAt: new Date().toISOString() } }));
    },

    async refundBuyer(farmerId, orderId) {
      const stored = await store.get<Order>(C.orders, orderId);
      if (!stored || !stored.items.some((item) => item.farmerId === farmerId)) throw new MarketError(404, "Order not found.");
      const order = advance(stored);
      if (order.dispute?.status !== "open") throw new MarketError(409, "There is no open complaint on this order.");
      return saveOrder(advance({ ...order, dispute: { ...order.dispute, status: "refunded", closedAt: new Date().toISOString() } }));
    },
  };
}
