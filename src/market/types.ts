// Kisaan Bazaar — the shared contract between the three parts of the marketplace:
//   • farmer side (listing produce, KYC)        — writes Farmer + Listing
//   • gateway (API, payments, delivery partner) — serves everything below over HTTP
//   • buyer side (this app's /bazaar screens)    — reads Listing, writes Order
// Field names here are the JSON names on the wire. See docs/MARKETPLACE_API.md.

export type LatLon = { lat: number; lon: number };

/** How a farmer's identity was checked during onboarding. */
export type FarmerKyc = {
  /** Aadhaar e-KYC (OTP or offline XML) completed. */
  aadhaar: boolean;
  /** Bank account verified (penny drop) — payouts go here. */
  bank: boolean;
  /** Land record matched (Bhulekh / 7-12 / khatauni) or FPO membership confirmed. */
  landRecord: boolean;
  /** ISO date of the last successful verification. */
  verifiedAt: string | null;
};

/** What backs an "organic" claim. Buyers see exactly this, never a bare "organic" label. */
export type OrganicClaim =
  | { type: "npop"; certificateId: string; validTill: string }      // Third-party certified (NPOP / India Organic)
  | { type: "pgs-organic"; certificateId: string; validTill: string } // PGS-India Organic (peer group)
  | { type: "pgs-green"; certificateId: string; validTill: string }   // PGS-India Green (in conversion)
  | { type: "natural"; note: string }                                  // Self-declared natural farming, no certificate
  | { type: "conventional" };

export type Farmer = {
  id: string;
  name: string;
  village: string;
  district: string;
  stateCode: string;
  location: LatLon;
  /** Optional FPO / collective the farmer sells through. */
  fpo?: string;
  kyc: FarmerKyc;
  rating: number;
  ratingCount: number;
  memberSince: string;
  story?: string;
  photoUrl?: string;
};

export type Category = "vegetables" | "fruits" | "grains" | "pulses" | "spices" | "oils" | "dairy" | "other";
export type SaleUnit = "kg" | "g" | "dozen" | "bunch" | "piece" | "litre" | "quintal";

/** Price per unit once the order reaches `minQty` (in the listing's unit). Bigger orders, lower price. */
export type PriceSlab = { minQty: number; price: number };

export type Listing = {
  id: string;
  farmerId: string;
  /** Denormalised for listing cards; the gateway fills it from Farmer. */
  farmer: Farmer;
  name: string;
  /** Name in Hindi / local language, shown under the English name. */
  localName?: string;
  /** Crop name from the farmer app's catalogue (e.g. "Tomato"), used for mandi price comparison. */
  crop?: string;
  category: Category;
  variety?: string;
  description?: string;
  /** List price: rupees per `unit` for the smallest order. */
  price: number;
  /** Quantity discounts set by the farmer, ascending `minQty`. The 10-quintal slab is the wholesale price. */
  slabs: PriceSlab[];
  /** Lowest price per `unit` the farmer accepts — the bottom of their selling range. Negotiation never goes below it. */
  floorPrice: number;
  /** Wholesale buyers may make an offer (Kisaan Bazaar negotiates; the farmer's floor is fixed). */
  negotiable: boolean;
  /** Farmer can pause a listing without deleting it. */
  active: boolean;
  unit: SaleUnit;
  /** Smallest quantity per order, in `unit`. */
  minQty: number;
  /** Quantity still available, in `unit`. */
  available: number;
  harvestedOn: string;
  organic: OrganicClaim;
  photoUrls: string[];
  /** Emoji fallback when there is no photo. */
  emoji?: string;
  /** Farmer's own delivery reach; beyond it the gateway uses a delivery partner. */
  deliveryRadiusKm: number;
  pickupAvailable: boolean;
};

/** `offerId` locks the line to a negotiated price and quantity. */
export type CartItem = { listingId: string; qty: number; offerId?: string };

export type BuyerType = "retail" | "wholesale";

export type DeliveryMode = "home" | "pickup";
export type PaymentMethod = "upi-on-delivery" | "cod" | "prepaid";

/** `place` is a readable "Town, State" for the delivery location; empty until the buyer sets it. */
/** Wholesale buyers are either (A) institutions — mandis, processors, hotels, FPOs — or (B) individuals buying in bulk. */
export type WholesaleKind = "institutional" | "individual";

export type Buyer = { name: string; phone: string; address: string; pincode: string; location: LatLon; place?: string; wholesaleKind?: WholesaleKind };

export type OrderStatus = "placed" | "confirmed" | "packed" | "picked-up" | "out-for-delivery" | "delivered" | "cancelled";

/**
 * The buyer's money sits with the gateway until the produce has been in their
 * hands for a day, so a farmer cannot be paid for a load that never arrived and
 * a buyer cannot walk away with produce they never paid for.
 */
export type Escrow = {
  status: "held" | "released" | "refunded";
  /** What the farmer receives when it releases. */
  amount: number;
  heldAt: string;
  /** 24 h after the buyer received the order; null until delivery. */
  releaseDueAt: string | null;
  releasedAt?: string;
  /** Why a release is still blocked, for the UI to explain. */
  blockedBy?: "inspection" | "dispute" | "admin";
  /** Set when an admin settled the money by hand (admin console). */
  settledBy?: string;
};

/** Photo evidence from both sides at the moment the produce changes hands. */
export type Handover = {
  /** The farmer photographs the goods as they hand them over. */
  sellerPhotoUrl?: string;
  sellerAt?: string;
  /** The buyer photographs them where they collect, before leaving the farm. */
  buyerPhotoUrl?: string;
  buyerAt?: string;
};

/** Wholesale loads are checked before any money moves. */
export type Inspection = {
  required: boolean;
  status: "pending" | "passed" | "failed";
  at?: string;
  note?: string;
};

/** Who moves a wholesale load: the buyer's own transport, or Kisaan Bazaar's partner. */
export type Logistics = "self" | "partner";

export type DisputeReason = "not-received" | "quality" | "quantity" | "wrong-item" | "other";

/**
 * A buyer's complaint while the money is still held. An open dispute stops the
 * release; the farmer can refund, the buyer can withdraw (the 24 h clock then
 * starts again from the withdrawal), otherwise the platform reviews it.
 */
export type Dispute = {
  status: "open" | "withdrawn" | "refunded";
  reason: DisputeReason;
  note?: string;
  photoUrl?: string;
  at: string;
  closedAt?: string;
};

export type Order = {
  id: string;
  createdAt: string;
  buyer: Buyer;
  items: { listingId: string; name: string; emoji?: string; farmerId: string; farmerName: string; qty: number; unit: SaleUnit; price: number; offerId?: string }[];
  buyerType: BuyerType;
  subtotal: number;
  deliveryFee: number;
  platformFee: number;
  total: number;
  /** What farmers receive in total (subtotal minus the platform commission). */
  farmerPayout: number;
  payment: { method: PaymentMethod; status: "pending" | "paid" | "failed"; reference?: string };
  delivery: {
    mode: DeliveryMode;
    slot: string;
    from: LatLon;
    to: LatLon;
    distanceKm: number;
    /** The order's unique code: the rider asks for it at the door, and the farm asks for it at pickup. */
    otp: string;
    /** Wholesale buyers may send their own truck instead of the partner's. */
    logistics?: Logistics;
    partner?: { name: string; phone: string; vehicle: string };
    /** Wholesale loads go by truck. */
    vehicle: "two-wheeler" | "truck";
    /** Live rider position, when the gateway has one. */
    rider?: LatLon;
    eta?: string;
  };
  status: OrderStatus;
  /** `reason: "expired"` marks the cancellation of an order the farmer never confirmed within 24 h. */
  timeline: { status: OrderStatus; at: string; reason?: "expired" }[];
  /** Payment is held until the buyer has had the goods for 24 h (and passed inspection, for wholesale). */
  escrow: Escrow;
  handover: Handover;
  inspection: Inspection;
  /** "Report a problem" while the money is still held. */
  dispute?: Dispute;
  /** An admin froze the payout (suspected fraud, unresolved complaint); release waits until it is lifted. */
  adminHold?: { at: string; by: string; reason: string };
  rating?: number;
  /** When the farmer marked it packed (orders for farmer-managed listings wait for this). */
  packedAt?: string;
};

export type OfferStatus = "countered" | "accepted" | "declined" | "ordered" | "expired";

/** A wholesale buyer's price offer. Kisaan Bazaar's negotiation engine answers it; the farmer's floor price is never crossed. */
export type Offer = {
  id: string;
  createdAt: string;
  expiresAt: string;
  listingId: string;
  listingName: string;
  emoji?: string;
  farmerId: string;
  farmerName: string;
  buyer: Buyer;
  qty: number;
  unit: SaleUnit;
  /** Slab price for this quantity when the offer was made. */
  askPrice: number;
  status: OfferStatus;
  /** Latest price on the table from Kisaan Bazaar (when countered) or the agreed price (when accepted). */
  currentPrice: number;
  rounds: { by: "buyer" | "bazaar"; price: number; at: string; note?: string }[];
};

/** Seller (farmer) KYC as stored by the platform — never the raw Aadhaar or full account number. */
export type SellerKyc = {
  aadhaar: { status: "verified" | "pending" | "none"; masked?: string; reference?: string };
  bank: { status: "verified" | "pending" | "none"; holder?: string; maskedAccount?: string; ifsc?: string; bankName?: string; branch?: string };
  landRecord: { status: "verified" | "pending" | "none"; kind?: "khatauni" | "7-12" | "patta" | "fpo-letter" | "other"; fileName?: string };
  organic?: OrganicClaim;
};

export type SellerProfile = {
  farmerId: string;
  name: string;
  phone: string;
  village: string;
  district: string;
  stateCode: string;
  location: LatLon;
  fpo?: string;
  story?: string;
  kyc: SellerKyc;
  createdAt: string;
};

/**
 * Retail buyers only see farms within RETAIL_RADIUS_KM of `near` (fresh produce, two-wheeler delivery).
 * Wholesale buyers (10 quintal+) see every farm whose stock can fill a wholesale order — trucks make distance viable.
 */
export type ListingQuery = { near?: LatLon; q?: string; category?: Category | "all"; organicOnly?: boolean; buyerType?: BuyerType };

/** Price quote for a cart, computed by the gateway (the buyer app never sets prices). */
export type Quote = { subtotal: number; deliveryFee: number; platformFee: number; total: number; farmerPayout: number; distanceKm: number; unavailable: string[]; reasons?: Record<string, string> };

export interface MarketApi {
  readonly kind: "demo" | "live";
  listings(query: ListingQuery): Promise<Listing[]>;
  listing(id: string): Promise<Listing | null>;
  farmer(id: string): Promise<{ farmer: Farmer; listings: Listing[] } | null>;
  quote(items: CartItem[], buyer: Buyer, mode: DeliveryMode): Promise<Quote>;
  /** `paymentProof`: the pay server's signed proof, required by the live marketplace for prepaid orders. */
  placeOrder(input: { items: CartItem[]; buyer: Buyer; mode: DeliveryMode; slot: string; payment: PaymentMethod; paymentReference?: string; paymentProof?: string; logistics?: Logistics }): Promise<Order>;
  /** Wholesale price offer; the answer (accept / counter) comes back immediately. */
  makeOffer(input: { listingId: string; qty: number; price: number; buyer: Buyer; note?: string }): Promise<Offer>;
  /** Buyer accepts Kisaan Bazaar's counter, or counters again with `price`. */
  respondToOffer(offerId: string, response: { accept: true } | { accept: false; price: number }): Promise<Offer>;
  declineOffer(offerId: string): Promise<Offer>;
  offers(phone: string): Promise<Offer[]>;

  // ----- Seller (farmer) side -----
  seller(farmerId: string): Promise<SellerProfile | null>;
  saveSeller(profile: SellerProfile): Promise<SellerProfile>;
  sellerListings(farmerId: string): Promise<Listing[]>;
  saveListing(listing: Listing): Promise<Listing>;
  deleteListing(farmerId: string, listingId: string): Promise<void>;
  sellerOrders(farmerId: string): Promise<Order[]>;
  /**
   * Farmer confirms or packs an order (pickup orders end at "packed" until collected, then "delivered").
   * Marking a pickup collected needs the buyer's pickup `code`, so a farm can't close an order the buyer never collected.
   */
  updateOrderStatus(farmerId: string, orderId: string, status: "confirmed" | "packed" | "delivered" | "cancelled", code?: string): Promise<Order>;
  /** Buyer reports a problem while the money is still held; the release stops until it is resolved. */
  reportProblem(orderId: string, input: { reason: DisputeReason; note?: string; photoUrl?: string }): Promise<Order>;
  /** Buyer withdraws their complaint; the 24 h release clock starts again. */
  withdrawProblem(orderId: string): Promise<Order>;
  /** Farmer settles an open complaint by refunding the buyer. */
  refundBuyer(farmerId: string, orderId: string): Promise<Order>;
  /** Wholesale negotiations on this farmer's listings (how each deal was closed). */
  sellerOffers(farmerId: string): Promise<Offer[]>;
  /** Photo evidence at handover, from whichever side is present. */
  recordHandover(orderId: string, input: { by: "seller" | "buyer"; photoUrl: string; farmerId?: string }): Promise<Order>;
  /** Wholesale buyer's verdict after checking the load; a failure holds the money. */
  recordInspection(orderId: string, input: { passed: boolean; note?: string }): Promise<Order>;
  /** What is selling on Kisaan Bazaar within 150 km of the farm over the last 30 days. */
  insights(farmerId: string): Promise<MarketInsights>;
  orders(phone: string): Promise<Order[]>;
  order(id: string): Promise<Order | null>;
  rate(orderId: string, stars: number): Promise<void>;
}

export type MarketInsights = {
  radiusKm: number;
  buyers: number;
  orders: number;
  /** Crops ranked by quantity sold nearby, with the average price paid per unit. */
  topCrops: { crop: string; unit: SaleUnit; qty: number; orders: number; avgPrice: number }[];
};
