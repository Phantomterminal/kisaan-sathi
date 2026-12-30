import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { readStore, writeStore } from "../lib/format";
import { translator, type BazaarLang, type Translate } from "./i18n";
import type { Buyer, BuyerType, CartItem, Listing } from "./types";

export type BazaarRoute =
  | { page: "home" }
  | { page: "product"; id: string }
  | { page: "farmer"; id: string }
  | { page: "cart" }
  | { page: "checkout" }
  | { page: "orders" }
  | { page: "offers" }
  | { page: "order"; id: string };

export function parseBazaarHash(hash = window.location.hash): BazaarRoute {
  const parts = hash.replace(/^#\/?bazaar\/?/, "").split("/").filter(Boolean);
  switch (parts[0]) {
    case "p": return parts[1] ? { page: "product", id: decodeURIComponent(parts[1]) } : { page: "home" };
    case "f": return parts[1] ? { page: "farmer", id: decodeURIComponent(parts[1]) } : { page: "home" };
    case "cart": return { page: "cart" };
    case "checkout": return { page: "checkout" };
    case "orders": return { page: "orders" };
    case "offers": return { page: "offers" };
    case "o": return parts[1] ? { page: "order", id: decodeURIComponent(parts[1]) } : { page: "orders" };
    default: return { page: "home" };
  }
}

export const isBazaarHash = (hash = window.location.hash) => /^#\/?bazaar(\/|$)/.test(hash);

export function bazaarHref(route: BazaarRoute) {
  switch (route.page) {
    case "home": return "#/bazaar";
    case "product": return `#/bazaar/p/${encodeURIComponent(route.id)}`;
    case "farmer": return `#/bazaar/f/${encodeURIComponent(route.id)}`;
    case "order": return `#/bazaar/o/${encodeURIComponent(route.id)}`;
    default: return `#/bazaar/${route.page}`;
  }
}

/** A basket line. `offerId` + `agreedPrice` lock it to a negotiated deal (quantity can't change). */
export type CartLine = CartItem & { listing: Listing; agreedPrice?: number };

type BazaarValue = {
  route: BazaarRoute;
  go: (route: BazaarRoute) => void;
  buyer: Buyer;
  setBuyer: (buyer: Buyer) => void;
  cart: CartLine[];
  addToCart: (listing: Listing, qty: number, deal?: { offerId: string; price: number }) => void;
  setQty: (listingId: string, qty: number) => void;
  clearCart: () => void;
  cartCount: number;
  /** Household (retail, farms within 20 km) or wholesale (10 quintal+, every farm). */
  buyerMode: BuyerType;
  setBuyerMode: (mode: BuyerType) => void;
  /** Bazaar display language, and `t` to translate an English string into it. */
  lang: BazaarLang;
  setLang: (lang: BazaarLang) => void;
  t: Translate;
};

const BazaarContext = createContext<BazaarValue | null>(null);

export function useBazaar() {
  const value = useContext(BazaarContext);
  if (!value) throw new Error("useBazaar must be used inside <BazaarProvider>");
  return value;
}

const BUYER_KEY = "kisaansathi:bazaar:buyer";
const CART_KEY = "kisaansathi:bazaar:cart";
const MODE_KEY = "kisaansathi:bazaar:buyer-mode";
const LANG_KEY = "kisaansathi:bazaar:lang";
const SETTINGS_KEY = "kisaansathi:settings";

const isBazaarLang = (value: unknown): value is BazaarLang => value === "en" || value === "hi";

/** The buyer's last choice, else the farmer app's language, else the browser's, else English. */
function initialLang(): BazaarLang {
  try {
    const saved = localStorage.getItem(LANG_KEY);
    if (isBazaarLang(saved)) return saved;
  } catch {
    // Storage unavailable: fall through to the other hints.
  }
  try {
    const settings = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "null") as { ui?: unknown } | null;
    if (settings?.ui) return settings.ui === "hi" ? "hi" : "en";
  } catch {
    // Unreadable settings are treated as unset.
  }
  try {
    return navigator.language.toLowerCase().startsWith("hi") ? "hi" : "en";
  } catch {
    return "en";
  }
}

export function BazaarProvider({ children }: { children: ReactNode }) {
  const [route, setRoute] = useState<BazaarRoute>(() => parseBazaarHash());
  const [buyer, setBuyerState] = useState<Buyer>(() => readStore<Buyer>(BUYER_KEY, { name: "", phone: "", address: "", pincode: "", location: { lat: 22.97, lon: 78.65 }, place: "" }));
  const [cart, setCart] = useState<CartLine[]>(() => readStore<CartLine[]>(CART_KEY, []));
  const [buyerMode, setBuyerModeState] = useState<BuyerType>(() => readStore<BuyerType>(MODE_KEY, "retail"));
  const setBuyerMode = useCallback((mode: BuyerType) => {
    setBuyerModeState(mode);
    writeStore(MODE_KEY, mode);
  }, []);
  const [lang, setLangState] = useState<BazaarLang>(initialLang);
  const setLang = useCallback((next: BazaarLang) => {
    setLangState(next);
    try {
      localStorage.setItem(LANG_KEY, next);
    } catch {
      // The choice still applies for this visit.
    }
  }, []);
  const t = useMemo(() => translator(lang), [lang]);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  useEffect(() => {
    const onHash = () => {
      setRoute(parseBazaarHash());
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => writeStore(CART_KEY, cart), [cart]);

  const go = useCallback((next: BazaarRoute) => {
    window.location.hash = bazaarHref(next);
  }, []);
  const setBuyer = useCallback((next: Buyer) => {
    setBuyerState(next);
    writeStore(BUYER_KEY, next);
  }, []);
  const addToCart = useCallback((listing: Listing, qty: number, deal?: { offerId: string; price: number }) => {
    setCart((current) => {
      if (deal) return [...current.filter((line) => line.listingId !== listing.id), { listingId: listing.id, qty, listing, offerId: deal.offerId, agreedPrice: deal.price }];
      const existing = current.find((line) => line.listingId === listing.id && !line.offerId);
      if (existing) return current.map((line) => (line.listingId === listing.id ? { ...line, qty: Math.min(listing.available, line.qty + qty), listing } : line));
      return [...current, { listingId: listing.id, qty: Math.min(listing.available, qty), listing }];
    });
  }, []);
  const setQty = useCallback((listingId: string, qty: number) => {
    setCart((current) => (qty <= 0
      ? current.filter((line) => line.listingId !== listingId)
      : current.map((line) => (line.listingId === listingId && !line.offerId ? { ...line, qty: Math.min(line.listing.available, qty) } : line))));
  }, []);

  const value = useMemo<BazaarValue>(() => ({
    route, go, buyer, setBuyer, cart, addToCart, setQty, clearCart: () => setCart([]), cartCount: cart.length, buyerMode, setBuyerMode, lang, setLang, t,
  }), [route, go, buyer, setBuyer, cart, addToCart, setQty, buyerMode, setBuyerMode, lang, setLang, t]);
  return <BazaarContext.Provider value={value}>{children}</BazaarContext.Provider>;
}
