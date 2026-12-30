// Kisaan Bazaar pricing rules, shared by the buyer screens, the seller
// screens and the demo backend (the live gateway must apply the same rules).
//   • Retail buyer: under 10 quintal of a crop. Wholesale buyer: 10 quintal or more,
//     who automatically gets the farmer's lowest (wholesale) slab.
//   • The farmer sets a list price, quantity slabs and a floor price (their selling range).
//   • Wholesale buyers can negotiate; Kisaan Bazaar answers, never below the farmer's floor.
// Platform margin on negotiated deals is intentionally not implemented yet.
import { CROPS } from "../lib/crops.ts";
import type { BuyerType, Listing, PriceSlab, SaleUnit } from "./types.ts";

/** 10 quintal = 1,000 kg. */
export const WHOLESALE_MIN_KG = 1000;

const KG_PER_UNIT: Partial<Record<SaleUnit, number>> = { kg: 1, g: 0.001, quintal: 100, litre: 0.92 };

/** Weight of `qty` units in kg, or null for count-based units (dozen, bunch, piece). */
export function toKg(qty: number, unit: SaleUnit) {
  const factor = KG_PER_UNIT[unit];
  return factor == null ? null : qty * factor;
}

/** Quantity (in the listing's unit) that makes a buyer wholesale, or null if the unit can't reach it. */
export function wholesaleQty(unit: SaleUnit) {
  const factor = KG_PER_UNIT[unit];
  return factor == null ? null : Math.ceil(WHOLESALE_MIN_KG / factor);
}

export function buyerType(qty: number, unit: SaleUnit): BuyerType {
  const kg = toKg(qty, unit);
  return kg != null && kg >= WHOLESALE_MIN_KG ? "wholesale" : "retail";
}

/** All price steps including the list price, ascending by quantity. */
export function priceSteps(listing: Pick<Listing, "price" | "minQty" | "slabs">): PriceSlab[] {
  return [{ minQty: listing.minQty, price: listing.price }, ...listing.slabs.filter((slab) => slab.minQty > listing.minQty)]
    .sort((a, b) => a.minQty - b.minQty);
}

/** Per-unit price for an order of `qty`: the slab for the largest threshold reached. Wholesale orders always get the lowest slab. */
export function unitPrice(listing: Pick<Listing, "price" | "minQty" | "slabs" | "unit">, qty: number) {
  const steps = priceSteps(listing);
  if (buyerType(qty, listing.unit) === "wholesale") return Math.min(...steps.map((step) => step.price));
  return steps.filter((step) => qty >= step.minQty).at(-1)?.price ?? listing.price;
}

export const roundPrice = (value: number) => (value >= 100 ? Math.round(value / 5) * 5 : Math.round(value * 2) / 2);

/** Checks a farmer's price setup; returns a problem to show, or null. */
export function validatePricing(listing: Pick<Listing, "price" | "minQty" | "slabs" | "floorPrice">) {
  if (!(listing.price > 0)) return "Set a price.";
  if (!(listing.minQty > 0)) return "Set a minimum order quantity.";
  const steps = priceSteps({ ...listing, slabs: listing.slabs });
  for (let index = 1; index < steps.length; index += 1) {
    if (steps[index].price > steps[index - 1].price) return "Bigger quantities should never cost more per unit.";
  }
  if (listing.floorPrice > Math.min(...steps.map((step) => step.price))) return "Your lowest acceptable price can't be above your cheapest slab.";
  if (!(listing.floorPrice > 0)) return "Set the lowest price you'll accept.";
  return null;
}

/**
 * Sellers price against the live mandi rate: the app suggests a band of
 * ±10% around it. Outside the band is allowed — a farmer may know something the
 * mandi does not — but the UI says so, because a listing far off the local rate
 * either will not sell or leaves the farmer short.
 *
 * For crops with a Minimum Support Price the band never starts below MSP: the
 * government buys at MSP, so suggesting less would talk the farmer into a loss.
 */
export const PRICE_BAND = 0.1;

/** Crop groups the Government of India sets an MSP for (cereals, millets, pulses, oilseeds, cotton). */
const MSP_GROUPS = new Set(["cereal", "millet", "pulse", "oilseed", "fibre"]);

/** MSP per sale unit for a listing's crop, or null (no MSP for the crop, or a count-based unit like dozen). */
export function mspPerUnit(cropName: string | undefined, unit: SaleUnit): number | null {
  const crop = cropName ? CROPS.find((entry) => entry.name.toLowerCase() === cropName.trim().toLowerCase()) : undefined;
  const kg = KG_PER_UNIT[unit];
  if (!crop || !MSP_GROUPS.has(crop.group) || kg == null) return null;
  return Math.round(crop.price * (kg / 100) * 100) / 100; // crop.price is ₹ per quintal (100 kg)
}

export function priceBand(marketRate: number, msp: number | null = null) {
  const floor = msp ?? 0;
  return {
    min: roundPrice(Math.max(floor, marketRate * (1 - PRICE_BAND))),
    max: roundPrice(Math.max(marketRate, floor) * (1 + PRICE_BAND)),
  };
}

/** Where a price sits against the local rate (and MSP), for the hint shown under the price field. */
export function bandPosition(price: number, marketRate: number, msp: number | null = null): "below-msp" | "below" | "within" | "above" {
  if (msp != null && price < msp) return "below-msp";
  if (!(marketRate > 0)) return "within";
  const { min, max } = priceBand(marketRate, msp);
  if (price < min) return "below";
  if (price > max) return "above";
  return "within";
}

/**
 * The lowest price Kisaan Bazaar will agree to in a negotiation. For an MSP crop listed at or above MSP,
 * that is never below MSP, whatever floor was typed. A farmer who lists below MSP has chosen to, and
 * keeps their own floor.
 */
export function negotiationFloor(listing: Pick<Listing, "crop" | "unit" | "floorPrice" | "price">) {
  const msp = mspPerUnit(listing.crop, listing.unit);
  return msp != null && listing.price >= msp ? Math.max(listing.floorPrice, msp) : listing.floorPrice;
}

export const MAX_ROUNDS = 3;

/**
 * Kisaan Bazaar's answer to a buyer's offer (per unit).
 * - Within 3% of the asking slab price → accept the offer.
 * - Otherwise counter halfway between the offer and the ask, never below the farmer's floor.
 * - On the last round, accept anything at or above the floor; otherwise hold at the floor.
 */
export function negotiate(ask: number, floor: number, offer: number, round: number): { decision: "accept" | "counter"; price: number; note: string } {
  if (offer >= ask * 0.97) return { decision: "accept", price: Math.min(offer, ask), note: "Deal — that's a fair price for this load." };
  if (round >= MAX_ROUNDS) {
    if (offer >= floor) return { decision: "accept", price: offer, note: "Final round — we can do your price." };
    return { decision: "counter", price: floor, note: "This is the lowest the farmer can go." };
  }
  const counter = Math.max(floor, roundPrice(offer + (ask - offer) * 0.5));
  if (counter <= offer) return { decision: "accept", price: offer, note: "Agreed." };
  return { decision: "counter", price: counter, note: counter === floor ? "This is the lowest the farmer can go." : "We can meet you partway." };
}
