import { isoDate } from "../lib/format.ts";
// Sample farmers and produce for the demo marketplace (no backend needed).
// All names are fictional. The live gateway replaces this entirely.
import { roundPrice, wholesaleQty } from "./pricing.ts";
import type { Farmer, Listing, PriceSlab } from "./types.ts";

const day = (offset: number) => isoDate(new Date(Date.now() + offset * 86400000));
const kycAll = { aadhaar: true, bank: true, landRecord: true, verifiedAt: day(-40) };

export const SEED_FARMERS: Farmer[] = [
  { id: "f-sanwer", name: "Ramesh Patidar", village: "Sanwer", district: "Indore", stateCode: "MP", location: { lat: 22.975, lon: 75.828 }, fpo: "Sanwer Organic FPO", kyc: kycAll, rating: 4.8, ratingCount: 212, memberSince: "2025-03-11", story: "Third-generation farmer on 6 acres of black soil. Moved to natural farming in 2021 — jeevamrut, mulching and no chemical sprays." },
  { id: "f-mhow", name: "Sunita Chouhan", village: "Badgonda", district: "Indore", stateCode: "MP", location: { lat: 22.556, lon: 75.725 }, fpo: "Mhow Mahila Kisan Samuh", kyc: kycAll, rating: 4.9, ratingCount: 158, memberSince: "2025-06-02", story: "Runs a women's farming group of 40 members growing leafy greens and vegetables on drip irrigation." },
  { id: "f-depalpur", name: "Gopal Yadav", village: "Depalpur", district: "Indore", stateCode: "MP", location: { lat: 22.85, lon: 75.543 }, kyc: kycAll, rating: 4.6, ratingCount: 94, memberSince: "2025-09-20", story: "Grows Sharbati wheat and chana on 12 acres; stone-ground atta is milled to order." },
  { id: "f-dewas", name: "Harish & Meena Malviya", village: "Tonk Khurd", district: "Dewas", stateCode: "MP", location: { lat: 23.07, lon: 76.13 }, kyc: kycAll, rating: 4.7, ratingCount: 130, memberSince: "2025-01-15", story: "Desi Gir cows and a small kolhu (wooden press) for cold-pressed mustard and groundnut oil." },
  { id: "f-ujjain", name: "Lakshmi Bai Sharma", village: "Tarana", district: "Ujjain", stateCode: "MP", location: { lat: 23.333, lon: 76.04 }, kyc: { aadhaar: true, bank: true, landRecord: false, verifiedAt: day(-12) }, rating: 4.5, ratingCount: 41, memberSince: "2026-05-04", story: "Turmeric, guava and papaya orchard; new on Kisaan Bazaar this season." },
  { id: "f-pune", name: "Sachin Jadhav", village: "Manchar", district: "Pune", stateCode: "MH", location: { lat: 19.004, lon: 73.944 }, fpo: "Ambegaon Farmers Producer Co.", kyc: kycAll, rating: 4.7, ratingCount: 176, memberSince: "2025-02-08", story: "Onion and potato grower supplying Pune housing societies every Thursday." },
];

const farmer = (id: string) => SEED_FARMERS.find((entry) => entry.id === id)!;

type Seed = Omit<Listing, "farmer" | "photoUrls" | "deliveryRadiusKm" | "pickupAvailable" | "slabs" | "floorPrice" | "negotiable" | "active">
  & Partial<Pick<Listing, "deliveryRadiusKm" | "pickupAvailable" | "slabs" | "floorPrice" | "negotiable">>;

const seeds: Seed[] = [
  { id: "l-tomato", farmerId: "f-sanwer", name: "Desi tomatoes", localName: "देसी टमाटर", crop: "Tomato", category: "vegetables", variety: "Local red", price: 28, unit: "kg", minQty: 1, available: 140, harvestedOn: day(-1), organic: { type: "pgs-organic", certificateId: "DEMO-PGS-04417", validTill: "2027-03-31" }, emoji: "🍅", description: "Vine-ripened, picked yesterday evening. Firm, tangy — good for chutney and curries." },
  { id: "l-brinjal", farmerId: "f-sanwer", name: "Round brinjal", localName: "भटा / बैंगन", crop: "Brinjal", category: "vegetables", price: 32, unit: "kg", minQty: 1, available: 60, harvestedOn: day(0), organic: { type: "pgs-organic", certificateId: "DEMO-PGS-04417", validTill: "2027-03-31" }, emoji: "🍆" },
  { id: "l-chilli", farmerId: "f-sanwer", name: "Green chillies", localName: "हरी मिर्च", crop: "Chilli", category: "vegetables", price: 50, unit: "kg", minQty: 0.25, available: 25, harvestedOn: day(0), organic: { type: "pgs-organic", certificateId: "DEMO-PGS-04417", validTill: "2027-03-31" }, emoji: "🌶️" },
  { id: "l-spinach", farmerId: "f-mhow", name: "Spinach", localName: "पालक", category: "vegetables", price: 20, unit: "bunch", minQty: 1, available: 80, harvestedOn: day(0), organic: { type: "pgs-green", certificateId: "DEMO-PGS-01182", validTill: "2026-12-31" }, emoji: "🥬", description: "Cut at dawn, delivered the same day. Each bunch is about 250 g." },
  { id: "l-coriander", farmerId: "f-mhow", name: "Coriander", localName: "हरा धनिया", category: "vegetables", price: 15, unit: "bunch", minQty: 1, available: 120, harvestedOn: day(0), organic: { type: "pgs-green", certificateId: "DEMO-PGS-01182", validTill: "2026-12-31" }, emoji: "🌿" },
  { id: "l-okra", farmerId: "f-mhow", name: "Tender okra", localName: "भिंडी", crop: "Okra", category: "vegetables", price: 40, unit: "kg", minQty: 0.5, available: 45, harvestedOn: day(0), organic: { type: "pgs-green", certificateId: "DEMO-PGS-01182", validTill: "2026-12-31" }, emoji: "🫛" },
  { id: "l-atta", farmerId: "f-depalpur", name: "Sharbati wheat atta, stone-ground", localName: "शरबती गेहूं आटा (चक्की)", crop: "Wheat", category: "grains", price: 48, unit: "kg", minQty: 5, available: 600, harvestedOn: day(-160), organic: { type: "natural", note: "No chemical fertiliser this season; not certified." }, emoji: "🌾", description: "Milled to order on a stone chakki the day before dispatch. 5 kg and 10 kg bags." },
  { id: "l-chana", farmerId: "f-depalpur", name: "Desi chana", localName: "देसी चना", crop: "Chickpea", category: "pulses", price: 78, unit: "kg", minQty: 1, available: 300, harvestedOn: day(-200), organic: { type: "conventional" }, emoji: "🫘" },
  { id: "l-mustard-oil", farmerId: "f-dewas", name: "Kachi ghani mustard oil", localName: "कच्ची घानी सरसों तेल", category: "oils", price: 230, unit: "litre", minQty: 1, available: 90, harvestedOn: day(-6), organic: { type: "natural", note: "Pressed on a wooden kolhu from our own mustard." }, emoji: "🫗" },
  { id: "l-ghee", farmerId: "f-dewas", name: "Gir cow bilona ghee", localName: "गिर गाय बिलोना घी", category: "dairy", price: 1450, unit: "kg", minQty: 0.5, available: 18, harvestedOn: day(-3), organic: { type: "natural", note: "Grass-fed Gir cows; hand-churned curd method." }, emoji: "🧈" },
  { id: "l-groundnut", farmerId: "f-dewas", name: "Groundnut, shelled", localName: "मूंगफली दाना", crop: "Groundnut", category: "pulses", price: 125, unit: "kg", minQty: 1, available: 70, harvestedOn: day(-20), organic: { type: "conventional" }, emoji: "🥜" },
  { id: "l-turmeric", farmerId: "f-ujjain", name: "Turmeric powder (high curcumin)", localName: "हल्दी पाउडर", category: "spices", price: 260, unit: "kg", minQty: 0.25, available: 40, harvestedOn: day(-120), organic: { type: "npop", certificateId: "DEMO-NPOP-1123", validTill: "2027-02-28" }, emoji: "🟡" },
  { id: "l-guava", farmerId: "f-ujjain", name: "Guava", localName: "अमरूद", category: "fruits", price: 60, unit: "kg", minQty: 1, available: 110, harvestedOn: day(-1), organic: { type: "npop", certificateId: "DEMO-NPOP-1123", validTill: "2027-02-28" }, emoji: "🍐" },
  { id: "l-papaya", farmerId: "f-ujjain", name: "Papaya", localName: "पपीता", category: "fruits", price: 35, unit: "kg", minQty: 1, available: 90, harvestedOn: day(-1), organic: { type: "npop", certificateId: "DEMO-NPOP-1123", validTill: "2027-02-28" }, emoji: "🥭" },
  { id: "l-onion", farmerId: "f-pune", name: "Red onions", localName: "लाल प्याज़ / कांदा", crop: "Onion", category: "vegetables", variety: "Bhima Super", price: 30, unit: "kg", minQty: 2, available: 900, harvestedOn: day(-15), organic: { type: "conventional" }, emoji: "🧅" },
  // Bulk lots priced per quintal, for wholesale buyers (traders, hotels, kirana stores).
  { id: "l-wheat-bulk", farmerId: "f-depalpur", name: "Sharbati wheat (grain, bulk)", localName: "शरबती गेहूं — थोक", crop: "Wheat", category: "grains", variety: "Sharbati", price: 2780, unit: "quintal", minQty: 1, available: 180, harvestedOn: day(-160), organic: { type: "natural", note: "No chemical fertiliser this season; not certified." }, emoji: "🌾", slabs: [{ minQty: 10, price: 2650 }, { minQty: 50, price: 2590 }], floorPrice: 2540, description: "Cleaned and graded, 50 kg bags. Lab moisture report on request." },
  { id: "l-onion-bulk", farmerId: "f-pune", name: "Red onion (bulk lot)", localName: "लाल प्याज़ — थोक", crop: "Onion", category: "vegetables", variety: "Bhima Super", price: 2050, unit: "quintal", minQty: 2, available: 400, harvestedOn: day(-15), organic: { type: "conventional" }, emoji: "🧅", slabs: [{ minQty: 10, price: 1900 }, { minQty: 40, price: 1840 }], floorPrice: 1780, description: "Medium-large, cured 2 weeks. Loaded from Manchar in 50 kg jute bags." },
  { id: "l-chana-bulk", farmerId: "f-depalpur", name: "Desi chana (bulk)", localName: "देसी चना — थोक", crop: "Chickpea", category: "pulses", price: 6100, unit: "quintal", minQty: 1, available: 90, harvestedOn: day(-200), organic: { type: "conventional" }, emoji: "🫘", slabs: [{ minQty: 10, price: 5850 }], floorPrice: 5750 },
  { id: "l-potato", farmerId: "f-pune", name: "Potatoes", localName: "आलू / बटाटा", crop: "Potato", category: "vegetables", price: 24, unit: "kg", minQty: 2, available: 700, harvestedOn: day(-10), organic: { type: "conventional" }, emoji: "🥔" },
];

/** Default quantity discounts for a retail listing: ~8% off at a bulk pack, ~18% off at the wholesale threshold (10 quintal). */
function defaultSlabs(seed: Seed): PriceSlab[] {
  const wholesale = wholesaleQty(seed.unit);
  if (wholesale == null) return seed.unit === "bunch" || seed.unit === "dozen" ? [{ minQty: 20, price: roundPrice(seed.price * 0.9) }] : [];
  const bulk = seed.unit === "kg" ? 25 : seed.unit === "litre" ? 15 : Math.max(seed.minQty * 5, 5);
  return [{ minQty: bulk, price: roundPrice(seed.price * 0.92) }, { minQty: wholesale, price: roundPrice(seed.price * 0.82) }];
}

export const SEED_LISTINGS: Listing[] = seeds.map((seed) => {
  const slabs = seed.slabs ?? defaultSlabs(seed);
  const lowest = Math.min(seed.price, ...slabs.map((slab) => slab.price));
  return {
    ...seed,
    farmer: farmer(seed.farmerId),
    photoUrls: [],
    slabs,
    floorPrice: seed.floorPrice ?? roundPrice(lowest * 0.96),
    negotiable: seed.negotiable ?? wholesaleQty(seed.unit) != null,
    active: true,
    deliveryRadiusKm: seed.deliveryRadiusKm ?? 40,
    pickupAvailable: seed.pickupAvailable ?? true,
  };
});
