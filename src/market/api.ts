// Which marketplace backend the app talks to:
//   • VITE_MARKET_API_URL set        → that gateway (docs/MARKETPLACE_API.md)
//   • our server has /api/market     → the built-in backend (server/market-api.ts: Firestore or a JSON file)
//   • neither (offline, phone build)  → the same engine on this device's storage, so the demo never breaks
import { useEffect, useState } from "react";
import { API_BASE } from "../lib/api";
import { readStore, writeStore } from "../lib/format";
import { createEngine, type MarketStore } from "./engine";
import type { MarketApi, SellerProfile } from "./types";

export { COMMISSION, deliveryFee, distanceKm, FREE_DELIVERY_ABOVE, RETAIL_RADIUS_KM, straightKm } from "./engine";

/** Browser storage as a document store (one localStorage entry per collection). */
const localStore: MarketStore = {
  async list<T>(collection: string) {
    return Object.values(readStore<Record<string, T>>(`kisaansathi:bazaar:v2:${collection}`, {}));
  },
  async get<T>(collection: string, id: string) {
    return readStore<Record<string, T>>(`kisaansathi:bazaar:v2:${collection}`, {})[id] ?? null;
  },
  async put<T>(collection: string, id: string, doc: T) {
    const key = `kisaansathi:bazaar:v2:${collection}`;
    writeStore(key, { ...readStore<Record<string, T>>(key, {}), [id]: doc });
  },
  async remove(collection: string, id: string) {
    const key = `kisaansathi:bazaar:v2:${collection}`;
    const all = readStore<Record<string, unknown>>(key, {});
    delete all[id];
    writeStore(key, all);
  },
};

export const demoMarket = createEngine(localStore, "demo");

/** Seller write key, issued by the server when a seller profile is first created. */
const sellerKeyStore = "kisaansathi:bazaar:seller-keys";
const sellerKey = (farmerId: string) => readStore<Record<string, string>>(sellerKeyStore, {})[farmerId];
const rememberSellerKey = (farmerId: string, key: string) => writeStore(sellerKeyStore, { ...readStore<Record<string, string>>(sellerKeyStore, {}), [farmerId]: key });

/** Random per-device key proving which orders and offers this buyer placed (sent as `x-buyer-key`). */
const BUYER_KEY_STORE = "kisaansathi:bazaar:buyer-key";

export function buyerKey() {
  const stored = readStore<string>(BUYER_KEY_STORE, "");
  if (stored.length >= 20) return stored;
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  const key = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  writeStore(BUYER_KEY_STORE, key);
  return key;
}

/**
 * Adopts the buyer key that belongs to a signed-in account, so the orders and
 * offers made on one device are readable after signing in on another. The
 * server only ever sees the hash of this key (server/market-api.ts).
 */
export function setBuyerKey(key: string) {
  if (key.length < 20 || key.length > 128) return false;
  writeStore(BUYER_KEY_STORE, key);
  return true;
}

/**
 * Drops the buyer key this device holds; the next call makes a fresh one. Used on
 * sign-out, so a signed-out shared phone can no longer open the account's orders,
 * addresses or delivery OTPs.
 */
export function forgetBuyerKey() {
  writeStore(BUYER_KEY_STORE, "");
}

function liveMarket(base: string): MarketApi {
  const call = async <T>(path: string, init: RequestInit & { farmerId?: string } = {}): Promise<T> => {
    const { farmerId, ...rest } = init;
    const key = farmerId ? sellerKey(farmerId) : undefined;
    const response = await fetch(`${base}${path}`, {
      ...rest,
      headers: { "Content-Type": "application/json", "x-buyer-key": buyerKey(), ...(key ? { "x-seller-key": key } : {}), ...(rest.headers ?? {}) },
      signal: AbortSignal.timeout(15000),
    });
    if (response.status === 204) return undefined as T;
    const data = (await response.json().catch(() => ({}))) as T & { error?: string };
    if (!response.ok) throw new Error(data.error ?? `Marketplace error ${response.status}`);
    return data;
  };
  const post = (body: unknown) => ({ method: "POST", body: JSON.stringify(body) });
  const id = encodeURIComponent;
  return {
    kind: "live",
    listings: (query) => {
      const params = new URLSearchParams();
      if (query.near) {
        params.set("lat", String(query.near.lat));
        params.set("lon", String(query.near.lon));
      }
      if (query.q) params.set("q", query.q);
      if (query.category && query.category !== "all") params.set("category", query.category);
      if (query.organicOnly) params.set("organic", "1");
      if (query.buyerType) params.set("buyer", query.buyerType);
      return call<{ listings: import("./types").Listing[] }>(`/listings?${params}`).then((data) => data.listings);
    },
    listing: (listingId) => call<import("./types").Listing>(`/listings/${id(listingId)}`).catch(() => null),
    farmer: (farmerId) => call<{ farmer: import("./types").Farmer; listings: import("./types").Listing[] }>(`/farmers/${id(farmerId)}`).catch(() => null),
    quote: (items, buyer, mode) => call("/quote", post({ items, buyer, mode })),
    placeOrder: (input) => call("/orders", post(input)),
    orders: (phone) => call<{ orders: import("./types").Order[] }>(`/orders?phone=${id(phone)}`).then((data) => data.orders),
    order: (orderId) => call<import("./types").Order>(`/orders/${id(orderId)}`).catch(() => null),
    rate: (orderId, stars) => call(`/orders/${id(orderId)}/rating`, post({ stars })),
    makeOffer: (input) => call("/offers", post(input)),
    respondToOffer: (offerId, response) => call(`/offers/${id(offerId)}/respond`, post(response)),
    declineOffer: (offerId) => call(`/offers/${id(offerId)}/decline`, post({})),
    offers: (phone) => call<{ offers: import("./types").Offer[] }>(`/offers?phone=${id(phone)}`).then((data) => data.offers),
    // No key on this device means no profile was ever created here: skip the request (and its 404).
    seller: (farmerId) => (sellerKey(farmerId) ? call<SellerProfile>(`/sellers/${id(farmerId)}`, { farmerId }).catch(() => null) : Promise.resolve(null)),
    saveSeller: async (profile) => {
      const result = await call<SellerProfile & { sellerKey?: string }>(`/sellers/${id(profile.farmerId)}`, { ...post(profile), method: "PUT", farmerId: profile.farmerId });
      if (result.sellerKey) rememberSellerKey(profile.farmerId, result.sellerKey);
      const { sellerKey: _key, ...saved } = result;
      return saved;
    },
    sellerListings: (farmerId) => call<{ listings: import("./types").Listing[] }>(`/sellers/${id(farmerId)}/listings`, { farmerId }).then((data) => data.listings),
    saveListing: (listing) => call(`/sellers/${id(listing.farmerId)}/listings/${id(listing.id)}`, { ...post(listing), method: "PUT", farmerId: listing.farmerId }),
    deleteListing: (farmerId, listingId) => call(`/sellers/${id(farmerId)}/listings/${id(listingId)}`, { method: "DELETE", farmerId }),
    sellerOrders: (farmerId) => call<{ orders: import("./types").Order[] }>(`/sellers/${id(farmerId)}/orders`, { farmerId }).then((data) => data.orders),
    updateOrderStatus: (farmerId, orderId, status, code) => call(`/sellers/${id(farmerId)}/orders/${id(orderId)}/status`, { ...post({ status, code }), farmerId }),
    reportProblem: (orderId, input) => call<{ order: import("./types").Order }>(`/orders/${id(orderId)}/dispute`, post(input)).then((data) => data.order),
    withdrawProblem: (orderId) => call<{ order: import("./types").Order }>(`/orders/${id(orderId)}/dispute/withdraw`, post({})).then((data) => data.order),
    refundBuyer: (farmerId, orderId) => call<import("./types").Order>(`/sellers/${id(farmerId)}/orders/${id(orderId)}/refund`, { ...post({}), farmerId }),
    sellerOffers: (farmerId) => call<{ offers: import("./types").Offer[] }>(`/sellers/${id(farmerId)}/offers`, { farmerId }).then((data) => data.offers),
    recordHandover: (orderId, input) => call<{ order: import("./types").Order }>(`/orders/${id(orderId)}/handover`, { ...post(input), farmerId: input.by === "seller" ? input.farmerId : undefined }).then((data) => data.order),
    recordInspection: (orderId, input) => call<{ order: import("./types").Order }>(`/orders/${id(orderId)}/inspection`, post(input)).then((data) => data.order),
    insights: (farmerId) => call(`/sellers/${id(farmerId)}/insights`, { farmerId }),
  };
}

let resolved: Promise<MarketApi> | null = null;
let current: MarketApi | null = null;

/** Picks the backend once: configured gateway → our server → this device. */
export function resolveMarket(): Promise<MarketApi> {
  resolved ??= (async () => {
    const configured = (import.meta.env.VITE_MARKET_API_URL ?? "").trim().replace(/\/$/, "");
    if (configured) return liveMarket(configured);
    try {
      const response = await fetch(`${API_BASE}/api/status`, { signal: AbortSignal.timeout(4000) });
      const status = (await response.json()) as { market?: boolean };
      if (status.market) return liveMarket(`${API_BASE}/api/market`);
    } catch {
      // No server reachable: run on this device.
    }
    return demoMarket;
  })().then((api) => (current = api));
  return resolved;
}

/** Same interface as MarketApi; every call waits for the backend choice. */
export const market: MarketApi = new Proxy({} as MarketApi, {
  get(_target, property: keyof MarketApi) {
    if (property === "kind") return current?.kind ?? "demo";
    return (...args: unknown[]) => resolveMarket().then((api) => (api[property] as (...inner: unknown[]) => unknown)(...args));
  },
});

/** "live" once the shared backend answers, "demo" when running on this device only. */
export function useMarketKind() {
  const [kind, setKind] = useState<"demo" | "live" | "pending">(current?.kind ?? "pending");
  useEffect(() => {
    void resolveMarket().then((api) => setKind(api.kind));
  }, []);
  return kind;
}
