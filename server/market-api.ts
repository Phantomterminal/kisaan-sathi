// Kisaan Bazaar backend: the HTTP API in docs/MARKETPLACE_API.md, served at /api/market.
// Storage, in order of preference:
//   1. Firebase Firestore (FIREBASE_PROJECT_ID + FIREBASE_SERVICE_ACCOUNT, server-only) - collections kb_*;
//   2. a JSON file (MARKET_DATA_FILE, default .data/market.json) — fine for one server or a LAN demo;
//   3. memory — on serverless hosts without Firebase (data resets when the function cold-starts).
// Sellers get a secret key when they first save their profile; every seller write must send it.
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createEngine, MarketError, UNPAID_ORDER_LIMIT, type MarketStore } from "../src/market/engine.ts";
import type { Buyer, CartItem, Category, DisputeReason, Order, PaymentMethod, SellerProfile } from "../src/market/types.ts";
import { clientIp } from "./client-ip.ts";
import { firebaseServerConfigured, firestoreGet, firestoreList, firestoreRemove, firestoreSet } from "./firebase.ts";
import { readPaymentProof } from "./payment-proof.ts";
import { amount, cleanListing, cleanSeller, photo, text } from "./market-validate.ts";

const env = (key: string) => process.env[key]?.trim() || "";

// ---------- Stores ----------

function firestoreStore(): MarketStore {
  return {
    list: <T>(collection: string) => firestoreList<T>(collection),
    get: <T>(collection: string, id: string) => firestoreGet<T>(collection, id),
    put: <T>(collection: string, id: string, doc: T) => firestoreSet<T>(collection, id, doc),
    remove: (collection: string, id: string) => firestoreRemove(collection, id),
  };
}

function fileStore(file: string): MarketStore {
  let cache: Record<string, Record<string, unknown>> | null = null;
  const load = () => {
    if (!cache) {
      try {
        cache = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>) : {};
      } catch {
        cache = {};
      }
    }
    return cache;
  };
  const save = () => {
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, JSON.stringify(cache));
    } catch {
      // Read-only filesystem (serverless): keep serving from memory.
    }
  };
  return {
    async list<T>(collection: string) {
      return Object.values(load()[collection] ?? {}) as T[];
    },
    async get<T>(collection: string, id: string) {
      return ((load()[collection] ?? {})[id] as T | undefined) ?? null;
    },
    async put<T>(collection: string, id: string, doc: T) {
      const all = load();
      all[collection] = { ...(all[collection] ?? {}), [id]: doc };
      save();
    },
    async remove(collection: string, id: string) {
      const all = load();
      if (all[collection]) delete all[collection][id];
      save();
    },
  };
}

type StoreKind = "firestore" | "file" | "memory";
let cached: { store: MarketStore; kind: StoreKind } | null = null;

export function marketStore(): { store: MarketStore; kind: StoreKind } {
  if (cached) return cached;
  if (firebaseServerConfigured()) cached = { store: firestoreStore(), kind: "firestore" };
  else if (process.env.VERCEL) cached = { store: fileStore("/tmp/kisaansathi-market.json"), kind: "memory" };
  else cached = { store: fileStore(env("MARKET_DATA_FILE") || ".data/market.json"), kind: "file" };
  return cached;
}

export const marketEnabled = () => env("KISAANSATHI_MARKET").toLowerCase() !== "off";

// ---------- Seller keys ----------

const hash = (key: string) => createHash("sha256").update(key).digest("hex");

async function checkSellerKey(store: MarketStore, farmerId: string, req: IncomingMessage) {
  const record = await store.get<{ hash: string }>("seller-keys", farmerId);
  if (!record) return false;
  const header = req.headers["x-seller-key"];
  const key = Array.isArray(header) ? header[0] : header;
  if (!key) return false;
  const given = Buffer.from(hash(key));
  const expected = Buffer.from(record.hash);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

// ---------- Buyer keys ----------
// The buyer app keeps a random key per device and sends it as `x-buyer-key`.
// Orders and offers remember the hash of the key that created them, so only
// that device can read them (addresses, delivery OTP) or act on them
// (inspection, rating, accepting a counter-offer). A phone number alone is not enough.

function headerKey(req: IncomingMessage, name: string) {
  const header = req.headers[name];
  const key = Array.isArray(header) ? header[0] : header;
  return key && key.length >= 20 && key.length <= 128 ? key : null;
}

function requireBuyerKey(req: IncomingMessage) {
  const key = headerKey(req, "x-buyer-key");
  if (!key) throw new MarketError(401, "This device has no buyer key. Reload the page and try again.");
  return key;
}

async function rememberOwner(store: MarketStore, kind: "order" | "offer", id: string, key: string) {
  await store.put("buyer-keys", `${kind}:${id}`, { hash: hash(key) });
}

async function ownsRecord(store: MarketStore, kind: "order" | "offer", id: string, req: IncomingMessage) {
  const key = headerKey(req, "x-buyer-key");
  const record = key ? await store.get<{ hash: string }>("buyer-keys", `${kind}:${id}`) : null;
  if (!key || !record) return false;
  const given = Buffer.from(hash(key));
  const expected = Buffer.from(record.hash);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

async function requireOwner(store: MarketStore, kind: "order" | "offer", id: string, req: IncomingMessage) {
  if (!(await ownsRecord(store, kind, id, req))) throw new MarketError(404, kind === "order" ? "Order not found." : "Offer not found.");
}

// ---------- HTTP ----------

function send(res: ServerResponse, status: number, payload?: unknown) {
  res.statusCode = status;
  res.setHeader("Cache-Control", "no-store");
  if (payload === undefined) {
    res.end();
    return;
  }
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 2 * 1024 * 1024) {
        reject(new MarketError(413, "Request is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new MarketError(400, "Request body must be JSON."));
      }
    });
    req.on("error", reject);
  });
}

const num = (value: string | null) => {
  if (value == null || value === "") return undefined;
  const number = Number(value);
  return Number.isFinite(number) ? number : undefined;
};

/** Buyers never see the farmer's lowest acceptable price; it would give away the negotiation. */
function publicListing<T extends { floorPrice?: number }>(listing: T) {
  const { floorPrice: _secret, ...rest } = listing;
  return rest;
}

/** Basket lines: only ids and quantities are trusted; prices always come from the stored listing. */
function cartItems(value: unknown): CartItem[] {
  if (!Array.isArray(value) || value.length > 50) throw new MarketError(400, "The basket is not valid.");
  return value.map((raw) => {
    const item = (raw ?? {}) as Record<string, unknown>;
    return { listingId: text(item.listingId, 64, "Item"), qty: amount(item.qty, "Quantity", { min: 0.01, max: 1e6 }), offerId: text(item.offerId, 64) || undefined } as CartItem;
  });
}

function buyerOf(value: unknown): Buyer {
  const raw = (value ?? {}) as Record<string, unknown>;
  const where = (raw.location ?? {}) as Record<string, unknown>;
  return {
    name: text(raw.name, 80, "Name"),
    phone: text(raw.phone, 10, "Mobile number"),
    address: text(raw.address, 300, "Address"),
    pincode: text(raw.pincode, 6, "Pincode"),
    place: text(raw.place, 120, "Place") || undefined,
    wholesaleKind: raw.wholesaleKind === "institutional" || raw.wholesaleKind === "individual" ? raw.wholesaleKind : undefined,
    location: { lat: amount(where.lat, "Latitude", { min: -90, max: 90 }), lon: amount(where.lon, "Longitude", { min: -180, max: 180 }) },
  } as Buyer;
}

// ---------- Pay-later orders per connection ----------
// The engine caps open pay-later orders per mobile number, but numbers aren't
// verified, so the same cap also applies per connection. It is looser (a venue's
// Wi-Fi puts many real buyers behind one IP).

const UNPAID_PER_IP = () => Number(env("MARKET_UNPAID_IP_LIMIT")) || 10;
const unpaidKey = (req: IncomingMessage) => hash(`unpaid:${clientIp(req)}`);
const isOpenPayLater = (order: Order | null) =>
  Boolean(order && order.payment.method !== "prepaid" && order.status !== "delivered" && order.status !== "cancelled" && order.items.some((item) => !item.listingId.startsWith("l-")));

async function openPayLaterIds(store: MarketStore, engine: ReturnType<typeof createEngine>, req: IncomingMessage) {
  const doc = await store.get<{ orders: string[] }>("unpaid-by-ip", unpaidKey(req));
  const open: string[] = [];
  for (const id of doc?.orders ?? []) if (isOpenPayLater(await engine.order(id))) open.push(id);
  return open;
}

const DISPUTE_REASON_VALUES: DisputeReason[] = ["not-received", "quality", "quantity", "wrong-item", "other"];

/** Handles /api/market/*; `path` is the part after /api/market. */
export async function marketApi(req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams) {
  const { store } = marketStore();
  const engine = createEngine(store, "live", {
    sampleFarms: env("MARKET_SAMPLE_FARMS").toLowerCase() === "on",
    unpaidLimit: Number(env("MARKET_UNPAID_LIMIT")) || UNPAID_ORDER_LIMIT,
  });
  const method = req.method ?? "GET";
  const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
  try {
    // Buyer side
    if (method === "GET" && parts[0] === "listings" && parts.length === 1) {
      const lat = num(query.get("lat"));
      const lon = num(query.get("lon"));
      const listings = await engine.listings({
        near: lat != null && lon != null ? { lat, lon } : undefined,
        q: query.get("q") ?? undefined,
        category: (query.get("category") as Category | null) ?? "all",
        organicOnly: query.get("organic") === "1",
        buyerType: query.get("buyer") === "wholesale" ? "wholesale" : "retail",
      });
      return send(res, 200, { listings: listings.map(publicListing) });
    }
    if (method === "GET" && parts[0] === "listings" && parts.length === 2) {
      const listing = await engine.listing(parts[1]);
      return listing ? send(res, 200, publicListing(listing)) : send(res, 404, { error: "Listing not found." });
    }
    if (method === "GET" && parts[0] === "farmers" && parts.length === 2) {
      const farmer = await engine.farmer(parts[1]);
      return farmer ? send(res, 200, { ...farmer, listings: farmer.listings.map(publicListing) }) : send(res, 404, { error: "Farm not found." });
    }
    if (method === "POST" && path === "/quote") {
      const body = await readBody(req);
      return send(res, 200, await engine.quote(cartItems(body.items), buyerOf(body.buyer), body.mode === "pickup" ? "pickup" : "home"));
    }
    if (method === "POST" && path === "/orders") {
      const key = requireBuyerKey(req);
      const body = await readBody(req);
      const items = cartItems(body.items);
      const buyer = buyerOf(body.buyer);
      const mode = body.mode === "pickup" ? "pickup" : "home";
      const payment = (["upi-on-delivery", "cod", "prepaid"].includes(String(body.payment)) ? body.payment : "cod") as PaymentMethod;
      // A negotiated price belongs to the device that negotiated it.
      for (const item of items) {
        if (item.offerId && !(await ownsRecord(store, "offer", item.offerId, req))) throw new MarketError(409, "That negotiated deal belongs to another buyer. Make your own offer.");
      }
      const openFromHere = payment === "prepaid" ? [] : await openPayLaterIds(store, engine, req);
      if (openFromHere.length >= UNPAID_PER_IP()) {
        throw new MarketError(429, "Too many pay-later orders are waiting from this connection. Pay online, or wait until one is delivered.");
      }
      let paymentReference: string | undefined;
      if (payment === "prepaid") {
        // Never trust "prepaid" from the browser: it needs a server-issued proof for exactly this basket's total, used once.
        const proof = readPaymentProof(body.paymentProof);
        if (!proof) throw new MarketError(402, "Payment could not be confirmed. Please pay again.");
        const quote = await engine.quote(items, buyer, mode);
        if (Math.round(quote.total * 100) !== proof.amountPaise) throw new MarketError(409, "The amount paid doesn't match this basket. You'll get a refund; please pay again.");
        if (await store.get("payments", proof.paymentId)) throw new MarketError(409, "This payment was already used for another order.");
        await store.put("payments", proof.paymentId, { razorpayOrderId: proof.orderId, at: new Date().toISOString() });
        paymentReference = proof.paymentId;
      }
      const order = await engine.placeOrder({ items, buyer, mode, slot: text(body.slot, 80, "Slot"), payment, paymentReference });
      await rememberOwner(store, "order", order.id, key);
      if (isOpenPayLater(order)) await store.put("unpaid-by-ip", unpaidKey(req), { orders: [...openFromHere, order.id] });
      return send(res, 201, order);
    }
    if (method === "GET" && path === "/orders") {
      const all = await engine.orders(query.get("phone") ?? "");
      const mine = [];
      for (const order of all) if (await ownsRecord(store, "order", order.id, req)) mine.push(order);
      return send(res, 200, { orders: mine });
    }
    if (method === "GET" && parts[0] === "orders" && parts.length === 2) {
      await requireOwner(store, "order", parts[1], req);
      const order = await engine.order(parts[1]);
      return order ? send(res, 200, order) : send(res, 404, { error: "Order not found." });
    }
    // Photo evidence at handover, from the farmer (seller key) or the buyer (buyer key).
    if (method === "POST" && parts[0] === "orders" && parts[2] === "handover") {
      const body = await readBody(req);
      const by = body.by === "seller" ? "seller" : "buyer";
      if (by === "buyer") await requireOwner(store, "order", parts[1], req);
      else {
        const farmerId = text(body.farmerId, 64, "Farmer");
        const order = await engine.order(parts[1]);
        if (!farmerId || !order?.items.some((item) => item.farmerId === farmerId) || !(await checkSellerKey(store, farmerId, req))) throw new MarketError(404, "Order not found.");
      }
      return send(res, 200, { order: await engine.recordHandover(parts[1], { by, photoUrl: photo(body.photoUrl) }) });
    }
    // Wholesale buyer's verdict after checking the load.
    if (method === "POST" && parts[0] === "orders" && parts[2] === "inspection") {
      await requireOwner(store, "order", parts[1], req);
      const body = await readBody(req);
      return send(res, 200, { order: await engine.recordInspection(parts[1], { passed: body.passed === true, note: text(body.note, 300, "Note") || undefined }) });
    }
    // "Report a problem": holds the money while the complaint is open.
    if (method === "POST" && parts[0] === "orders" && parts[2] === "dispute" && parts.length === 3) {
      await requireOwner(store, "order", parts[1], req);
      const body = await readBody(req);
      const reason = DISPUTE_REASON_VALUES.find((value) => value === body.reason);
      if (!reason) throw new MarketError(400, "Choose what went wrong.");
      const photoUrl = body.photoUrl == null || body.photoUrl === "" ? undefined : photo(body.photoUrl);
      return send(res, 200, { order: await engine.reportProblem(parts[1], { reason, note: text(body.note, 300, "Note") || undefined, photoUrl }) });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "dispute" && parts[3] === "withdraw" && parts.length === 4) {
      await requireOwner(store, "order", parts[1], req);
      return send(res, 200, { order: await engine.withdrawProblem(parts[1]) });
    }
    if (method === "POST" && parts[0] === "orders" && parts[2] === "rating") {
      await requireOwner(store, "order", parts[1], req);
      const stars = amount((await readBody(req)).stars, "Rating", { min: 1, max: 5 });
      await engine.rate(parts[1], Math.round(stars));
      return send(res, 204);
    }
    if (method === "POST" && path === "/offers") {
      const key = requireBuyerKey(req);
      const body = await readBody(req);
      const offer = await engine.makeOffer({ listingId: text(body.listingId, 64, "Listing"), qty: amount(body.qty, "Quantity", { min: 0.01 }), price: amount(body.price, "Price", { min: 0.01 }), buyer: buyerOf(body.buyer), note: text(body.note, 300, "Note") || undefined });
      await rememberOwner(store, "offer", offer.id, key);
      return send(res, 201, offer);
    }
    if (method === "GET" && path === "/offers") {
      const all = await engine.offers(query.get("phone") ?? "");
      const mine = [];
      for (const offer of all) if (await ownsRecord(store, "offer", offer.id, req)) mine.push(offer);
      return send(res, 200, { offers: mine });
    }
    if (method === "POST" && parts[0] === "offers" && parts[2] === "respond") {
      await requireOwner(store, "offer", parts[1], req);
      const body = await readBody(req);
      return send(res, 200, await engine.respondToOffer(parts[1], body.accept === true ? { accept: true } : { accept: false, price: amount(body.price, "Price", { min: 0.01 }) }));
    }
    if (method === "POST" && parts[0] === "offers" && parts[2] === "decline") {
      await requireOwner(store, "offer", parts[1], req);
      return send(res, 200, await engine.declineOffer(parts[1]));
    }

    // Seller side: /sellers/:farmerId/...
    if (parts[0] === "sellers" && parts[1]) {
      const farmerId = parts[1];
      const exists = Boolean(await store.get("sellers", farmerId));
      if (method === "PUT" && parts.length === 2) {
        // First save creates the seller and issues their key; later saves need it.
        if (exists && !(await checkSellerKey(store, farmerId, req))) return send(res, 403, { error: "This seller profile belongs to another device. Sign in again." });
        if (!/^[\w-]{1,64}$/.test(farmerId)) return send(res, 400, { error: "Invalid seller id." });
        const previous = exists ? await store.get<SellerProfile>("sellers", farmerId) : null;
        const saved = await engine.saveSeller(cleanSeller(await readBody(req), farmerId, previous?.createdAt));
        if (!exists) {
          const key = randomBytes(24).toString("base64url");
          await store.put("seller-keys", farmerId, { hash: hash(key) });
          return send(res, 201, { ...saved, sellerKey: key });
        }
        return send(res, 200, saved);
      }
      if (!exists) return send(res, 404, { error: "Seller not found." });
      if (!(await checkSellerKey(store, farmerId, req))) return send(res, 403, { error: "Not allowed for this seller." });
      if (method === "GET" && parts.length === 2) return send(res, 200, await engine.seller(farmerId));
      if (method === "GET" && parts[2] === "listings" && parts.length === 3) return send(res, 200, { listings: await engine.sellerListings(farmerId) });
      if (method === "PUT" && parts[2] === "listings" && parts[3]) {
        return send(res, 200, await engine.saveListing(cleanListing(await readBody(req), parts[3], farmerId)));
      }
      if (method === "DELETE" && parts[2] === "listings" && parts[3]) {
        await engine.deleteListing(farmerId, parts[3]);
        return send(res, 204);
      }
      if (method === "GET" && parts[2] === "orders" && parts.length === 3) return send(res, 200, { orders: await engine.sellerOrders(farmerId) });
      if (method === "GET" && parts[2] === "offers" && parts.length === 3) return send(res, 200, { offers: await engine.sellerOffers(farmerId) });
      if (method === "GET" && parts[2] === "insights" && parts.length === 3) return send(res, 200, await engine.insights(farmerId));
      if (method === "POST" && parts[2] === "orders" && parts[4] === "status") {
        const body = await readBody(req);
        const status = ["confirmed", "packed", "delivered", "cancelled"].includes(String(body.status)) ? (body.status as "confirmed" | "packed" | "delivered" | "cancelled") : null;
        if (!status) return send(res, 400, { error: "Unknown order status." });
        return send(res, 200, await engine.updateOrderStatus(farmerId, parts[3], status, text(body.code, 12, "Pickup code") || undefined));
      }
      // The farmer settles an open complaint by refunding the buyer.
      if (method === "POST" && parts[2] === "orders" && parts[4] === "refund" && parts.length === 5) {
        return send(res, 200, await engine.refundBuyer(farmerId, parts[3]));
      }
    }
    return send(res, 404, { error: "Not found" });
  } catch (error) {
    if (error instanceof MarketError) return send(res, error.status, { error: error.message });
    console.error("[market-api]", error);
    return send(res, 500, { error: "The marketplace is having trouble right now. Please try again." });
  }
}
