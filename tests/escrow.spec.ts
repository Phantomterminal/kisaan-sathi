import { expect, test } from "@playwright/test";
import { createEngine, ESCROW_HOLD_HOURS, settleEscrow, type MarketStore } from "../src/market/engine.ts";
import { bandPosition, mspPerUnit, negotiationFloor, priceBand } from "../src/market/pricing.ts";
import type { Buyer, Escrow, Inspection, Listing, Order, OrderStatus, SellerProfile } from "../src/market/types.ts";

// The payment, handover and inspection rules from the seller/buyer/wholesale
// spec. These are pure functions, so they are checked directly — the money path
// deserves assertions that do not depend on a browser.

const H = 3600_000;
const T0 = Date.parse("2026-10-12T06:00:00.000Z");
const iso = (ms: number) => new Date(ms).toISOString();

const order = (over: Partial<Order> & { status: OrderStatus; timeline: Order["timeline"] }): Order => ({
  farmerPayout: 5000,
  createdAt: iso(T0),
  escrow: { status: "held", amount: 5000, heldAt: iso(T0), releaseDueAt: null } as Escrow,
  inspection: { required: false, status: "pending" } as Inspection,
  handover: {},
  ...over,
}) as Order;
const delivered = (at: number) => [{ status: "placed" as const, at: iso(T0) }, { status: "delivered" as const, at: iso(at) }];

test.describe("escrow", () => {
  test("money is held until the buyer has had the goods for 24 h", () => {
    const retail = order({ status: "delivered", timeline: delivered(T0) });
    expect(settleEscrow(retail, T0 + H).status).toBe("held");
    expect(settleEscrow(retail, T0 + H).releaseDueAt).toBe(iso(T0 + ESCROW_HOLD_HOURS * H));
    expect(settleEscrow(retail, T0 + 24 * H - 60_000).status).toBe("held");
    expect(settleEscrow(retail, T0 + 24 * H).status).toBe("released");
  });

  test("nothing is released before delivery", () => {
    const placed = order({ status: "confirmed", timeline: [{ status: "placed", at: iso(T0) }] });
    expect(settleEscrow(placed, T0 + 100 * H).status).toBe("held");
    expect(settleEscrow(placed, T0 + 100 * H).releaseDueAt).toBeNull();
  });

  test("a wholesale load pays out only after it is inspected", () => {
    const pending = order({ status: "delivered", timeline: delivered(T0), inspection: { required: true, status: "pending" } });
    expect(settleEscrow(pending, T0 + 72 * H).status).toBe("held");
    expect(settleEscrow(pending, T0 + 72 * H).blockedBy).toBe("inspection");

    // The 24 h clock starts at the inspection, not at delivery.
    const passed = order({ status: "delivered", timeline: delivered(T0), inspection: { required: true, status: "passed", at: iso(T0 + 10 * H) } });
    expect(settleEscrow(passed, T0 + 33 * H).status).toBe("held");
    expect(settleEscrow(passed, T0 + 34 * H).status).toBe("released");
  });

  test("a rejected load refunds the buyer instead of paying the farmer", () => {
    const failed = order({ status: "delivered", timeline: delivered(T0), inspection: { required: true, status: "failed", at: iso(T0 + 2 * H) } });
    expect(settleEscrow(failed, T0 + 3 * H).status).toBe("refunded");
  });

  test("an admin freeze stops the release until it is lifted", () => {
    const frozen = order({ status: "delivered", timeline: delivered(T0), adminHold: { at: iso(T0 + H), by: "admin@example.com", reason: "Buyer called about rotten stock" } });
    expect(settleEscrow(frozen, T0 + 48 * H).status).toBe("held");
    expect(settleEscrow(frozen, T0 + 48 * H).blockedBy).toBe("admin");
    const lifted = { ...frozen, adminHold: undefined };
    expect(settleEscrow(lifted, T0 + 48 * H).status).toBe("released");
  });

  test("a cancelled order refunds, and settled money never moves again", () => {
    expect(settleEscrow(order({ status: "cancelled", timeline: [{ status: "placed", at: iso(T0) }] }), T0 + H).status).toBe("refunded");
    const released = order({ status: "delivered", timeline: delivered(T0), escrow: { status: "released", amount: 5000, heldAt: iso(T0), releaseDueAt: iso(T0 + 24 * H), releasedAt: iso(T0 + 24 * H) } });
    expect(settleEscrow(released, T0 + 500 * H).status).toBe("released");
    const refunded = order({ status: "delivered", timeline: delivered(T0), escrow: { status: "refunded", amount: 5000, heldAt: iso(T0), releaseDueAt: null } });
    expect(settleEscrow(refunded, T0 + 500 * H).status).toBe("refunded");
  });

  test("orders written before escrow existed are treated as held, not undefined", () => {
    const legacy = { ...order({ status: "delivered", timeline: delivered(T0) }), escrow: undefined } as unknown as Order;
    expect(settleEscrow(legacy, T0 + H).status).toBe("held");
    expect(settleEscrow(legacy, T0 + 25 * H).status).toBe("released");
  });
});

// The same rules, but through the engine: orders that are already delivered or
// cancelled must still settle (they used to keep their escrow frozen as "held").
const memoryStore = (): MarketStore => {
  const data = new Map<string, Map<string, unknown>>();
  const collection = (name: string) => data.get(name) ?? data.set(name, new Map()).get(name)!;
  return {
    list: async <T,>(name: string) => [...collection(name).values()] as T[],
    get: async <T,>(name: string, id: string) => (collection(name).get(id) as T | undefined) ?? null,
    put: async (name, id, doc) => void collection(name).set(id, structuredClone(doc)),
    remove: async (name, id) => void collection(name).delete(id),
  };
};
const now = Date.now();
// A farmer-managed (non-sample) pickup order, so nothing advances on a timer.
const stored = (id: string, over: Partial<Order> = {}) => ({
  ...order({ status: "confirmed", timeline: [{ status: "placed", at: iso(now - 2 * H) }, { status: "confirmed", at: iso(now - 2 * H) }] }),
  id,
  createdAt: iso(now - 2 * H),
  buyerType: "retail",
  buyer: { name: "B", phone: "9876500000", address: "a", pincode: "452001", location: { lat: 22.7, lon: 75.8 } },
  items: [{ listingId: "ls-own", farmerId: "fs-test", qty: 1, price: 5000 }],
  delivery: { mode: "pickup", from: { lat: 22.7, lon: 75.8 }, to: { lat: 22.7, lon: 75.8 }, otp: "482913" },
  payment: { method: "prepaid", status: "paid" },
  escrow: { status: "held", amount: 5000, heldAt: iso(now - 2 * H), releaseDueAt: null },
  ...over,
}) as unknown as Order;

test.describe("escrow through the marketplace engine", () => {
  test("a farmer's cancellation refunds the buyer", async () => {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    await store.put("orders", "o-cancel", stored("o-cancel"));
    expect((await engine.updateOrderStatus("fs-test", "o-cancel", "cancelled")).escrow.status).toBe("refunded");
    expect((await engine.order("o-cancel"))?.escrow.status).toBe("refunded");
  });

  test("a pickup handed over starts the 24 h clock and later releases", async () => {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    await store.put("orders", "o-pickup", stored("o-pickup", { status: "packed", timeline: [{ status: "placed", at: iso(now - 2 * H) }, { status: "packed", at: iso(now - H) }] }));
    // Both sides photograph the produce at handover before it can be closed.
    await expect(engine.updateOrderStatus("fs-test", "o-pickup", "delivered", "482913")).rejects.toThrow(/handover photo/);
    await engine.recordHandover("o-pickup", { by: "seller", photoUrl: "https://example.com/farmer.jpg" });
    await expect(engine.updateOrderStatus("fs-test", "o-pickup", "delivered", "482913")).rejects.toThrow(/buyer has to photograph/);
    await engine.recordHandover("o-pickup", { by: "buyer", photoUrl: "https://example.com/buyer.jpg" });
    // Without the buyer's pickup code (or with a wrong one) the farm can't close it.
    await expect(engine.updateOrderStatus("fs-test", "o-pickup", "delivered")).rejects.toThrow(/pickup code/);
    await expect(engine.updateOrderStatus("fs-test", "o-pickup", "delivered", "000000")).rejects.toThrow(/doesn't match/);
    expect((await engine.updateOrderStatus("fs-test", "o-pickup", "delivered", "482913")).escrow.releaseDueAt).not.toBeNull();

    await store.put("orders", "o-old", stored("o-old", { status: "delivered", timeline: [{ status: "placed", at: iso(now - 30 * H) }, { status: "delivered", at: iso(now - 25 * H) }] }));
    expect((await engine.order("o-old"))?.escrow.status).toBe("released");
  });

  test("a wholesale inspection settles the money, and never before the load is packed", async () => {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    const wholesale = { buyerType: "wholesale" as const, inspection: { required: true, status: "pending" as const } };
    await store.put("orders", "o-early", stored("o-early", wholesale));
    await expect(engine.recordInspection("o-early", { passed: false })).rejects.toThrow(/once it is packed or delivered/);

    await store.put("orders", "o-load", stored("o-load", { ...wholesale, status: "delivered", timeline: [{ status: "placed", at: iso(now - 3 * H) }, { status: "delivered", at: iso(now - H) }] }));
    expect((await engine.order("o-load"))?.escrow.blockedBy).toBe("inspection");
    expect((await engine.recordInspection("o-load", { passed: false })).escrow.status).toBe("refunded");
  });

  test("a reported problem holds the money until the farmer refunds", async () => {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    await store.put("orders", "o-bad", stored("o-bad", { status: "delivered", timeline: [{ status: "placed", at: iso(now - 3 * H) }, { status: "delivered", at: iso(now - H) }] }));
    const reported = await engine.reportProblem("o-bad", { reason: "quality", note: "Half the onions were rotten" });
    expect(reported.escrow.blockedBy).toBe("dispute");
    expect(reported.escrow.releaseDueAt).toBeNull();
    await expect(engine.reportProblem("o-bad", { reason: "quality" })).rejects.toThrow(/already reported/);
    await expect(engine.refundBuyer("fs-someone-else", "o-bad")).rejects.toThrow(/not found/);
    expect((await engine.refundBuyer("fs-test", "o-bad")).escrow.status).toBe("refunded");
  });

  test("a withdrawn complaint restarts the 24 h clock; settled money can't be disputed", async () => {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    await store.put("orders", "o-ok", stored("o-ok", { status: "delivered", timeline: [{ status: "placed", at: iso(now - 3 * H) }, { status: "delivered", at: iso(now - 20 * H) }] }));
    await engine.reportProblem("o-ok", { reason: "quantity" });
    const withdrawn = await engine.withdrawProblem("o-ok");
    expect(withdrawn.escrow.status).toBe("held");
    expect(Date.parse(withdrawn.escrow.releaseDueAt!)).toBeGreaterThan(now + 23 * H);

    await store.put("orders", "o-paid", stored("o-paid", { status: "delivered", timeline: [{ status: "placed", at: iso(now - 50 * H) }, { status: "delivered", at: iso(now - 30 * H) }] }));
    await expect(engine.reportProblem("o-paid", { reason: "quality" })).rejects.toThrow(/already settled/);
  });
});

// Marketplace rules found in the 12 Oct audit: listing takeover, overselling,
// ratings, stock on cancel, pay-later orders, expiry and guessable ids.
test.describe("marketplace rules", () => {
  const farm = { lat: 22.72, lon: 75.86 };
  const seller = (farmerId: string) => ({
    farmerId, name: farmerId, phone: "9876543210", village: "V", district: "Indore", stateCode: "MP", location: farm,
    kyc: { aadhaar: { status: "verified" }, bank: { status: "verified" }, landRecord: { status: "none" } }, createdAt: iso(now - 100 * H),
  }) as SellerProfile;
  const listing = (id: string, farmerId: string, over: Partial<Listing> = {}) => ({
    id, farmerId, farmer: undefined, name: "Onion", category: "vegetables", price: 30, slabs: [], floorPrice: 25, negotiable: false, active: true,
    unit: "kg", minQty: 1, available: 10, harvestedOn: "2026-10-10", organic: { type: "conventional" }, photoUrls: [], deliveryRadiusKm: 40, pickupAvailable: true, ...over,
  }) as unknown as Listing;
  const shopper = (phone = "9876500000") => ({ name: "B", phone, address: "a", pincode: "452001", location: farm }) as Buyer;
  async function market() {
    const store = memoryStore();
    const engine = createEngine(store, "live");
    await engine.saveSeller(seller("fs-a"));
    await engine.saveSeller(seller("fs-b"));
    await engine.saveListing(listing("ls-a", "fs-a"));
    return { store, engine };
  }
  const buy = (engine: Awaited<ReturnType<typeof market>>["engine"], qty: number, phone?: string, items?: { listingId: string; qty: number }[]) =>
    engine.placeOrder({ items: items ?? [{ listingId: "ls-a", qty }], buyer: shopper(phone), mode: "pickup", slot: "", payment: "cod" });

  test("a seller can't overwrite another farmer's listing", async () => {
    const { engine } = await market();
    await expect(engine.saveListing(listing("ls-a", "fs-b", { price: 99 }))).rejects.toThrow(/not found/);
    expect((await engine.listing("ls-a"))?.farmerId).toBe("fs-a");
  });

  test("two basket lines of the same produce can't oversell it", async () => {
    const { engine } = await market();
    await expect(buy(engine, 0, undefined, [{ listingId: "ls-a", qty: 6 }, { listingId: "ls-a", qty: 6 }])).rejects.toThrow(/Only 10/);
  });

  test("a cancelled order puts its stock back", async () => {
    const { engine } = await market();
    const order = await buy(engine, 4);
    expect((await engine.listing("ls-a"))?.available).toBe(6);
    await engine.updateOrderStatus("fs-a", order.id, "cancelled");
    expect((await engine.listing("ls-a"))?.available).toBe(10);
  });

  test("only delivered orders can be rated, and cancelled orders never count", async () => {
    const { store, engine } = await market();
    const order = await buy(engine, 1);
    await expect(engine.rate(order.id, 5)).rejects.toThrow(/delivered/);
    await store.put("orders", "o-fake", { ...stored("o-fake"), items: [{ listingId: "ls-a", farmerId: "fs-a", qty: 1, price: 30 }], status: "cancelled", rating: 5 });
    expect((await engine.listing("ls-a"))?.farmer.ratingCount).toBe(0);
  });

  test("one number can hold only a few pay-later orders", async () => {
    const { engine } = await market();
    for (let index = 0; index < 3; index += 1) await buy(engine, 1);
    await expect(buy(engine, 1)).rejects.toThrow(/pay-later/);
    await expect(buy(engine, 1, "9876500099")).resolves.toBeTruthy();
  });

  test("an order nobody confirmed in 24 h expires and returns its stock", async () => {
    const { store, engine } = await market();
    await store.put("listings", "ls-a", { ...(await store.get<Listing>("listings", "ls-a"))!, available: 8 });
    await store.put("orders", "o-stale", {
      ...stored("o-stale"), status: "placed", createdAt: iso(now - 25 * H), timeline: [{ status: "placed", at: iso(now - 25 * H) }],
      payment: { method: "cod", status: "pending" }, items: [{ listingId: "ls-a", farmerId: "fs-a", qty: 2, price: 30 }],
    });
    expect((await engine.listing("ls-a"))?.available).toBe(10);
    const expired = await engine.order("o-stale");
    expect(expired?.status).toBe("cancelled");
    expect(expired?.timeline.at(-1)?.reason).toBe("expired");
    // Settled once: another read doesn't put the stock back twice.
    expect((await engine.listing("ls-a"))?.available).toBe(10);
  });

  test("order ids and pickup codes are random", async () => {
    const { engine } = await market();
    const order = await buy(engine, 1);
    expect(order.id).toMatch(/^KB-[A-Z2-9]{8}$/);
    expect(order.delivery.otp).toMatch(/^\d{6}$/);
  });
});

test.describe("price band", () => {
  test("the suggested range is the mandi rate ±10%", () => {
    expect(priceBand(2000)).toEqual({ min: 1800, max: 2200 });
    expect(bandPosition(2000, 2000)).toBe("within");
    expect(bandPosition(1850, 2000)).toBe("within");
    expect(bandPosition(1500, 2000)).toBe("below");
    expect(bandPosition(2500, 2000)).toBe("above");
  });

  test("MSP crops never get a suggestion below MSP, and deals stop at MSP", () => {
    // Wheat MSP is ₹2,610/quintal (₹26.10/kg); no MSP for tomatoes or for count-based units.
    expect(mspPerUnit("Wheat", "quintal")).toBe(2610);
    expect(mspPerUnit("wheat", "kg")).toBe(26.1);
    expect(mspPerUnit("Tomato", "kg")).toBeNull();
    expect(mspPerUnit("Wheat", "dozen")).toBeNull();
    // Mandi at ₹2,400 is below MSP: the band starts at MSP, not 10% under the mandi.
    expect(priceBand(2400, 2610).min).toBe(2610);
    expect(bandPosition(2500, 2400, 2610)).toBe("below-msp");
    expect(bandPosition(2700, 2400, 2610)).toBe("within");
    // A wheat listing at ₹2,900 with a typed floor of ₹2,300: negotiations still stop at MSP.
    expect(negotiationFloor({ crop: "Wheat", unit: "quintal", price: 2900, floorPrice: 2300 })).toBe(2610);
    // A farmer who deliberately lists below MSP keeps their own floor.
    expect(negotiationFloor({ crop: "Wheat", unit: "quintal", price: 2500, floorPrice: 2300 })).toBe(2300);
  });

  test("an unknown market rate never flags the farmer's price", () => {
    expect(bandPosition(1234, 0)).toBe("within");
  });
});
