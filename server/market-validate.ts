// Server-side input checks for the marketplace API. Every write is rebuilt
// from an allow-list of fields, so a tampered request can't add fields the
// app never sends (ratings, farmer details, KYC flags on a listing…), and
// uploads are limited to small JPEG/PNG/WebP images.
import { MarketError } from "../src/market/engine.ts";
import type { Category, LatLon, Listing, OrganicClaim, PriceSlab, SaleUnit, SellerKyc, SellerProfile } from "../src/market/types.ts";

const CATEGORIES: Category[] = ["vegetables", "fruits", "grains", "pulses", "spices", "oils", "dairy", "other"];
const UNITS: SaleUnit[] = ["kg", "g", "dozen", "bunch", "piece", "litre", "quintal"];
const STATUSES = ["verified", "pending", "none"] as const;
const LAND_KINDS = ["khatauni", "7-12", "patta", "fpo-letter", "other"] as const;
/** ~400 KB of base64 ≈ a 300 KB image; the app sends 720 px JPEGs of ~80 KB. */
const MAX_PHOTO_CHARS = 400_000;

type Raw = Record<string, unknown>;
const obj = (value: unknown): Raw => (value && typeof value === "object" && !Array.isArray(value) ? (value as Raw) : {});

export function text(value: unknown, max: number, field = "Text"): string {
  if (value == null) return "";
  if (typeof value !== "string") throw new MarketError(400, `${field} must be text.`);
  // Strip control characters; React escapes the rest when it renders.
  const clean = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "").trim();
  if (clean.length > max) throw new MarketError(400, `${field} is too long (max ${max} characters).`);
  return clean;
}
const optionalText = (value: unknown, max: number, field?: string) => text(value, max, field) || undefined;

export function amount(value: unknown, field: string, { min = 0, max = 1e7 } = {}): number {
  const number = typeof value === "number" ? value : Number.NaN;
  if (!Number.isFinite(number) || number < min || number > max) throw new MarketError(400, `${field} must be a number between ${min} and ${max}.`);
  return number;
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], field: string): T {
  if (!allowed.includes(value as T)) throw new MarketError(400, `${field} is not valid.`);
  return value as T;
}

function location(value: unknown): LatLon {
  const raw = obj(value);
  return { lat: amount(raw.lat, "Latitude", { min: -90, max: 90 }), lon: amount(raw.lon, "Longitude", { min: -180, max: 180 }) };
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
function date(value: unknown, field: string) {
  const clean = text(value, 10, field);
  if (!DATE.test(clean)) throw new MarketError(400, `${field} must be a date.`);
  return clean;
}

/** Only small inline images (from the app's camera/upload) or HTTPS image links. */
export function photo(value: unknown): string {
  if (typeof value !== "string" || !value) throw new MarketError(400, "A photo is needed.");
  if (value.length > MAX_PHOTO_CHARS) throw new MarketError(413, "Photo is too large. Please retake it.");
  if (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(value)) return value;
  if (/^https:\/\/[^\s"'<>]+$/.test(value) && value.length <= 500) return value;
  throw new MarketError(415, "Only JPEG, PNG or WebP photos can be uploaded.");
}

function organic(value: unknown): OrganicClaim {
  const raw = obj(value);
  switch (raw.type) {
    case "npop":
    case "pgs-organic":
    case "pgs-green":
      return { type: raw.type, certificateId: text(raw.certificateId, 60, "Certificate number"), validTill: date(raw.validTill, "Certificate expiry") };
    case "natural":
      return { type: "natural", note: text(raw.note, 300, "Note") };
    default:
      return { type: "conventional" };
  }
}

/** A listing as the seller may set it; `farmer` is filled in by the engine from the verified profile. */
export function cleanListing(body: unknown, id: string, farmerId: string): Listing {
  const raw = obj(body);
  if (!/^[\w-]{1,64}$/.test(id)) throw new MarketError(400, "Invalid listing id.");
  const slabs = Array.isArray(raw.slabs) ? raw.slabs : [];
  if (slabs.length > 6) throw new MarketError(400, "Up to 6 price slabs.");
  const photos = Array.isArray(raw.photoUrls) ? raw.photoUrls : [];
  if (photos.length > 3) throw new MarketError(400, "Up to 3 photos per listing.");
  return {
    id,
    farmerId,
    farmer: undefined as unknown as Listing["farmer"],
    name: text(raw.name, 80, "Name"),
    localName: optionalText(raw.localName, 80, "Local name"),
    crop: optionalText(raw.crop, 40, "Crop"),
    category: oneOf(raw.category, CATEGORIES, "Category"),
    variety: optionalText(raw.variety, 60, "Variety"),
    description: optionalText(raw.description, 600, "Description"),
    price: amount(raw.price, "Price", { min: 0.01 }),
    slabs: slabs.map((slab): PriceSlab => ({ minQty: amount(obj(slab).minQty, "Slab quantity"), price: amount(obj(slab).price, "Slab price", { min: 0.01 }) })),
    floorPrice: amount(raw.floorPrice, "Lowest price", { min: 0.01 }),
    negotiable: raw.negotiable === true,
    active: raw.active !== false,
    unit: oneOf(raw.unit, UNITS, "Unit"),
    minQty: amount(raw.minQty, "Minimum order", { min: 0.01, max: 1e6 }),
    available: amount(raw.available, "Available quantity", { max: 1e7 }),
    harvestedOn: date(raw.harvestedOn, "Harvest date"),
    organic: organic(raw.organic),
    photoUrls: photos.map(photo),
    emoji: optionalText(raw.emoji, 8),
    deliveryRadiusKm: amount(raw.deliveryRadiusKm ?? 40, "Delivery radius", { max: 500 }),
    pickupAvailable: raw.pickupAvailable !== false,
  };
}

function kyc(value: unknown): SellerKyc {
  const raw = obj(value);
  const aadhaar = obj(raw.aadhaar);
  const bank = obj(raw.bank);
  const land = obj(raw.landRecord);
  const masked = optionalText(aadhaar.masked, 20, "Aadhaar");
  // Only the last 4 digits may ever reach the server.
  if (masked && !/^(X{4} ?){2}\d{4}$/.test(masked)) throw new MarketError(400, "Send only the masked Aadhaar number.");
  const maskedAccount = optionalText(bank.maskedAccount, 24, "Account");
  if (maskedAccount && /\d{5,}/.test(maskedAccount)) throw new MarketError(400, "Send only the masked account number.");
  const ifsc = optionalText(bank.ifsc, 11, "IFSC")?.toUpperCase();
  if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) throw new MarketError(400, "IFSC is not valid.");
  return {
    aadhaar: { status: oneOf(aadhaar.status ?? "none", STATUSES, "Aadhaar status"), masked, reference: optionalText(aadhaar.reference, 64) },
    bank: { status: oneOf(bank.status ?? "none", STATUSES, "Bank status"), holder: optionalText(bank.holder, 80, "Account holder"), maskedAccount, ifsc, bankName: optionalText(bank.bankName, 80), branch: optionalText(bank.branch, 120) },
    landRecord: { status: oneOf(land.status ?? "none", STATUSES, "Land record status"), kind: land.kind == null ? undefined : oneOf(land.kind, LAND_KINDS, "Land record"), fileName: optionalText(land.fileName, 120) },
    organic: raw.organic ? organic(raw.organic) : undefined,
  };
}

export function cleanSeller(body: unknown, farmerId: string, createdAt?: string): SellerProfile {
  const raw = obj(body);
  return {
    farmerId,
    name: text(raw.name, 80, "Name"),
    phone: text(raw.phone, 10, "Mobile number"),
    village: text(raw.village, 80, "Village"),
    district: text(raw.district, 80, "District"),
    stateCode: text(raw.stateCode, 4, "State"),
    location: location(raw.location),
    fpo: optionalText(raw.fpo, 120, "FPO"),
    story: optionalText(raw.story, 600, "Story"),
    kyc: kyc(raw.kyc),
    // The first save sets it; later saves can't backdate "member since".
    createdAt: createdAt ?? new Date().toISOString(),
  };
}
