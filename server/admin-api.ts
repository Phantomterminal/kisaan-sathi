// Admin console API (/api/admin/*), shared by Kisaan Sathi and Kisaan Bazaar.
//
// Who may use it: a Firebase account whose confirmed email is listed in ADMIN_EMAILS. Every request
// sends that account's ID token; the server verifies it with Google's keys, checks the live account
// in Firebase Auth and checks the allow-list (cached for a minute), so a stolen admin page or a
// user token is useless on its own.
// What it can see and do: user accounts (sign-in problems), Pro subscribers and trials, the Razorpay
// gateway, every order's escrow (hold, release, refund, settle complaints), sellers' KYC and listings.
// Every change is written to an audit log (collection "admin-log").
// Server-only: the Firebase service account and Razorpay secret never leave the server.
import { createHash, randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import { orderNow, type MarketStore } from "../src/market/engine.ts";
import type { Listing, Order, SellerProfile } from "../src/market/types.ts";
import { firebaseProjectId, firebaseServiceAccount, identityToolkit, lookupFirebaseUser, verifyFirebaseIdToken, type FirebaseUserRecord } from "./firebase.ts";
import { marketStore } from "./market-api.ts";

const env = (key: string) => process.env[key]?.trim() || "";

class AdminError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function send(res: ServerResponse, status: number, payload: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  res.end(JSON.stringify(payload));
}

function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 64 * 1024) {
        reject(new AdminError(413, "Request is too large."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new AdminError(400, "Request body must be JSON."));
      }
    });
    req.on("error", reject);
  });
}

const text = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : "");

// ---------- Who is an admin ----------

const adminEmails = () => env("ADMIN_EMAILS").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
const sessions = new Map<string, { email: string; until: number }>();

export const adminConfigured = () => Boolean(firebaseProjectId() && firebaseServiceAccount() && adminEmails().length);

async function requireAdmin(req: IncomingMessage): Promise<string> {
  if (!adminConfigured()) {
    throw new AdminError(503, "The admin console isn't set up on this server. It needs FIREBASE_PROJECT_ID, FIREBASE_SERVICE_ACCOUNT and ADMIN_EMAILS.");
  }
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 8192) throw new AdminError(401, "Sign in with an admin account.");
  const key = createHash("sha256").update(token).digest("hex");
  const cached = sessions.get(key);
  if (cached && cached.until > Date.now() && adminEmails().includes(cached.email)) return cached.email;
  const identity = await verifyFirebaseIdToken(token).catch(() => null);
  if (!identity) throw new AdminError(401, "Your admin session has expired. Sign in again.");
  // Read the live account so a blocked or newly unconfirmed admin loses access without waiting for the token to expire.
  const user = await lookupFirebaseUser(identity.uid).catch(() => null);
  if (!user || user.disabled) throw new AdminError(401, "Your admin session has expired. Sign in again.");
  const email = (user.email ?? "").toLowerCase();
  if (!email || !user.emailVerified || !adminEmails().includes(email)) throw new AdminError(403, "This account is not an admin.");
  sessions.set(key, { email, until: Date.now() + 60_000 });
  if (sessions.size > 500) for (const [entry, value] of sessions) if (value.until < Date.now()) sessions.delete(entry);
  return email;
}

async function audit(store: MarketStore, admin: string, action: string, target: string, detail = "") {
  const at = new Date().toISOString();
  await store.put("admin-log", `${at}-${randomBytes(3).toString("hex")}`, { at, admin, action, target, detail });
}

// ---------- Users (Firebase Auth admin API) ----------

const isoFromMillis = (value?: string) => {
  if (!value) return null;
  const date = new Date(Number(value));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

function providerLabel(entry: FirebaseUserRecord) {
  const names = (entry.providerUserInfo ?? []).map((provider) => provider.providerId === "password" ? "email" : provider.providerId === "google.com" ? "google" : provider.providerId).filter(Boolean);
  return names.length ? names.join(", ") : "email";
}

async function listUsers() {
  const users: FirebaseUserRecord[] = [];
  let pageToken = "";
  for (let page = 0; page < 20; page += 1) {
    const query: Record<string, string> = { maxResults: "1000" };
    if (pageToken) query.nextPageToken = pageToken;
    const data = await identityToolkit<{ users?: FirebaseUserRecord[]; nextPageToken?: string }>("/accounts:batchGet", { method: "GET", query })
      .catch(() => { throw new AdminError(502, "Firebase refused the user list."); });
    users.push(...(data.users ?? []));
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return users.map((user) => {
    const confirmed = Boolean(user.emailVerified);
    const banned = Boolean(user.disabled);
    const createdAt = isoFromMillis(user.createdAt);
    const lastSignInAt = isoFromMillis(user.lastLoginAt);
    const problems: string[] = [];
    if (!confirmed) problems.push("Email not confirmed — sign-in fails until it is");
    if (banned) problems.push("Blocked by an admin");
    if (!lastSignInAt && confirmed) problems.push("Never signed in");
    return {
      id: user.localId, email: user.email ?? "",
      name: user.displayName?.trim() || user.providerUserInfo?.find((provider) => provider.displayName?.trim())?.displayName?.trim() || "",
      provider: providerLabel(user), createdAt, lastSignInAt, confirmed, banned, problems,
    };
  }).sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

const UID = /^[A-Za-z0-9_-]{1,128}$/;

async function updateUser(id: string, patch: { emailVerified?: boolean; disabled?: boolean }) {
  const body: Record<string, unknown> = { localId: id };
  if (patch.emailVerified !== undefined) body.emailVerified = patch.emailVerified;
  if (patch.disabled !== undefined) body.disableUser = patch.disabled;
  await identityToolkit("/accounts:update", { body }).catch((error) => {
    throw new AdminError(502, `Firebase refused the change: ${(error as Error).message}`);
  });
}

// ---------- Pro subscribers ----------

const PLAN_LABEL: Record<string, string> = { "pro-month": "Pro · 1 month", "pro-season": "Pro · 1 season", "pro-year": "Pro · 1 year", trial: "Free trial" };
/** Same as PLANS in kisaansathi-api.ts; fills in purchases recorded before amount/until were stored. */
const PLAN_FACTS: Record<string, { paise: number; days: number }> = { "pro-month": { paise: 4900, days: 30 }, "pro-season": { paise: 14900, days: 120 }, "pro-year": { paise: 39900, days: 365 } };

async function premium(store: MarketStore) {
  const now = Date.now();
  const payments = await store.list<{ plan?: string; user?: string; until?: number; amountPaise?: number; at?: string; razorpayOrderId?: string }>("payments");
  const purchases = payments
    .filter((entry) => entry.plan && PLAN_LABEL[entry.plan])
    .map((entry) => {
      const facts = PLAN_FACTS[entry.plan!];
      const until = entry.until ?? (entry.at && facts ? Date.parse(entry.at) + facts.days * 86_400_000 : null);
      return {
        kind: "paid" as const, user: entry.user || "(bought before accounts were recorded)", plan: PLAN_LABEL[entry.plan!],
        amount: (entry.amountPaise ?? facts?.paise ?? 0) / 100, at: entry.at ?? null, until, active: (until ?? 0) > now, ref: entry.razorpayOrderId ?? "",
      };
    });
  const trials = (await store.list<{ user?: string; until?: number; at?: string }>("trials"))
    .map((entry) => ({ kind: "trial" as const, user: entry.user || "(guest)", plan: PLAN_LABEL.trial, amount: 0, at: entry.at ?? null, until: entry.until ?? null, active: (entry.until ?? 0) > now, ref: "" }));
  const all = [...purchases, ...trials].sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  return {
    activePaid: purchases.filter((entry) => entry.active).length,
    activeTrials: trials.filter((entry) => entry.active).length,
    revenue: purchases.reduce((sum, entry) => sum + entry.amount, 0),
    subscribers: all,
  };
}

// ---------- Razorpay gateway ----------

type RzpPayment = {
  id: string; amount: number; status: string; method?: string; email?: string; contact?: string; order_id?: string; created_at: number;
  amount_refunded?: number; fee?: number; tax?: number; notes?: Record<string, string>; error_description?: string | null;
};

async function razorpay<T>(path: string): Promise<T> {
  const id = env("RAZORPAY_KEY_ID");
  const secret = env("RAZORPAY_KEY_SECRET");
  if (!id || !secret) throw new AdminError(503, "Razorpay keys aren't set on this server.");
  const response = await fetch(`https://api.razorpay.com/v1${path}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new AdminError(502, `Razorpay refused the request (${response.status}).`);
  return (await response.json()) as T;
}

async function gateway() {
  const payments: RzpPayment[] = [];
  for (let skip = 0; skip < 1000; skip += 100) {
    const page = await razorpay<{ items: RzpPayment[] }>(`/payments?count=100&skip=${skip}`);
    payments.push(...page.items);
    if (page.items.length < 100) break;
  }
  const orderNotes = new Map<string, Record<string, string>>();
  for (let skip = 0; skip < 500; skip += 100) {
    const page = await razorpay<{ items: { id: string; notes?: Record<string, string> | [] }[] }>(`/orders?count=100&skip=${skip}`);
    for (const order of page.items) orderNotes.set(order.id, Array.isArray(order.notes) ? {} : order.notes ?? {});
    if (page.items.length < 100) break;
  }
  const kindOf = (payment: RzpPayment) => {
    const notes = { ...(payment.order_id ? orderNotes.get(payment.order_id) : {}), ...(payment.notes && !Array.isArray(payment.notes) ? payment.notes : {}) };
    return notes.plan ? "Pro" : notes.kind === "bazaar" ? "Bazaar" : "Other";
  };
  const captured = payments.filter((payment) => payment.status === "captured" || payment.status === "refunded");
  const rupees = (paise: number) => Math.round(paise) / 100;
  const sum = (list: RzpPayment[], pick: (payment: RzpPayment) => number) => rupees(list.reduce((total, payment) => total + pick(payment), 0));
  const byKind = Object.fromEntries(["Pro", "Bazaar", "Other"].map((kind) => [kind, sum(captured.filter((payment) => kindOf(payment) === kind), (payment) => payment.amount)]));
  const settlements = await razorpay<{ items: { amount: number; status: string }[] }>("/settlements?count=100").catch(() => ({ items: [] }));
  const collected = sum(captured, (payment) => payment.amount);
  const refunded = sum(captured, (payment) => payment.amount_refunded ?? 0);
  const fees = sum(captured, (payment) => payment.fee ?? 0);
  return {
    mode: env("RAZORPAY_KEY_ID").startsWith("rzp_live_") ? "live" : "test",
    collected, refunded, fees, tax: sum(captured, (payment) => payment.tax ?? 0), net: Math.round((collected - refunded - fees) * 100) / 100,
    capturedCount: captured.length, failedCount: payments.filter((payment) => payment.status === "failed").length,
    settled: rupees(settlements.items.filter((item) => item.status === "processed").reduce((total, item) => total + item.amount, 0)),
    byKind,
    recent: payments.slice(0, 40).map((payment) => ({
      id: payment.id, amount: rupees(payment.amount), refunded: rupees(payment.amount_refunded ?? 0), status: payment.status, method: payment.method ?? "",
      email: payment.email ?? "", contact: payment.contact ?? "", kind: kindOf(payment), at: new Date(payment.created_at * 1000).toISOString(),
      error: payment.error_description ?? "",
    })),
  };
}

// ---------- Orders and farmer payouts (escrow) ----------

function orderRow(order: Order) {
  return {
    id: order.id, createdAt: order.createdAt, status: order.status, mode: order.delivery.mode, buyerType: order.buyerType,
    buyer: { name: order.buyer.name, phone: order.buyer.phone, place: order.buyer.place ?? order.buyer.pincode },
    farmers: [...new Set(order.items.map((item) => item.farmerName))], items: order.items.map((item) => `${item.qty} ${item.unit} ${item.name}`),
    total: order.total, farmerPayout: order.farmerPayout, payment: order.payment,
    escrow: order.escrow, dispute: order.dispute ?? null, adminHold: order.adminHold ?? null,
    inspection: order.inspection, photos: { seller: Boolean(order.handover?.sellerPhotoUrl), buyer: Boolean(order.handover?.buyerPhotoUrl) },
  };
}

async function orders(store: MarketStore) {
  const list = (await store.list<Order>("orders")).map((order) => orderNow(order)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const total = (status: "held" | "released" | "refunded") => list.filter((order) => order.escrow.status === status).reduce((sum, order) => sum + order.escrow.amount, 0);
  return {
    summary: {
      orders: list.length, held: total("held"), released: total("released"), refunded: total("refunded"),
      onHold: list.filter((order) => order.adminHold && order.escrow.status === "held").length,
      openDisputes: list.filter((order) => order.dispute?.status === "open").length,
      awaitingInspection: list.filter((order) => order.escrow.blockedBy === "inspection").length,
    },
    orders: list.map(orderRow),
  };
}

async function changeOrder(store: MarketStore, admin: string, id: string, action: string, body: Record<string, unknown>) {
  const stored = await store.get<Order>("orders", id);
  if (!stored) throw new AdminError(404, "Order not found.");
  const order = orderNow(stored);
  const now = new Date().toISOString();
  const reason = text(body.reason, 300);
  const held = order.escrow.status === "held";
  let next: Order;
  switch (action) {
    case "hold":
      if (!held) throw new AdminError(409, "Only money that is still held can be frozen.");
      if (!reason) throw new AdminError(400, "Give a reason for the hold.");
      next = { ...stored, adminHold: { at: now, by: admin, reason } };
      break;
    case "unhold":
      if (!stored.adminHold) throw new AdminError(409, "This order isn't on hold.");
      next = { ...stored, adminHold: undefined };
      break;
    case "release":
      if (!held) throw new AdminError(409, "This payment is already settled.");
      if (order.status !== "delivered") throw new AdminError(409, "Release only after the order is delivered.");
      next = { ...stored, adminHold: undefined, escrow: { ...order.escrow, status: "released", releasedAt: now, blockedBy: undefined, settledBy: admin } };
      break;
    case "refund":
      if (!held) throw new AdminError(409, "This payment is already settled.");
      if (!reason) throw new AdminError(400, "Give a reason for the refund.");
      next = {
        ...stored, adminHold: undefined, escrow: { ...order.escrow, status: "refunded", releasedAt: now, blockedBy: undefined, settledBy: admin },
        dispute: stored.dispute?.status === "open" ? { ...stored.dispute, status: "refunded", closedAt: now } : stored.dispute,
      };
      break;
    case "reject-complaint":
      if (stored.dispute?.status !== "open") throw new AdminError(409, "There is no open complaint on this order.");
      next = { ...stored, dispute: { ...stored.dispute, status: "withdrawn", closedAt: now, note: [stored.dispute.note, `Closed by admin: ${reason || "no reason given"}`].filter(Boolean).join(" · ") } };
      break;
    default:
      throw new AdminError(404, "Unknown action.");
  }
  await store.put("orders", id, next);
  await audit(store, admin, `order.${action}`, id, reason);
  return orderRow(orderNow(next));
}

// ---------- Sellers and listings ----------

async function sellers(store: MarketStore) {
  const [list, listings] = await Promise.all([store.list<SellerProfile>("sellers"), store.list<Listing>("listings")]);
  return list.map((seller) => ({
    farmerId: seller.farmerId, name: seller.name, phone: seller.phone, place: `${seller.village}, ${seller.district}`, createdAt: seller.createdAt,
    kyc: { aadhaar: seller.kyc.aadhaar.status, bank: seller.kyc.bank.status, landRecord: seller.kyc.landRecord.status, maskedAadhaar: seller.kyc.aadhaar.masked ?? "", ifsc: seller.kyc.bank.ifsc ?? "" },
    listings: listings.filter((listing) => listing.farmerId === seller.farmerId).map((listing) => ({ id: listing.id, name: listing.name, price: listing.price, unit: listing.unit, available: listing.available, active: listing.active })),
  })).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

const KYC_STATUS = ["verified", "pending", "none"] as const;

// ---------- Routing ----------

/** Handles /api/admin/*; `path` is the part after /api/admin. */
export async function adminApi(req: IncomingMessage, res: ServerResponse, path: string) {
  try {
    const admin = await requireAdmin(req);
    const { store } = marketStore();
    const method = req.method ?? "GET";
    const parts = path.split("/").filter(Boolean).map(decodeURIComponent);

    if (method === "GET" && path === "/me") return send(res, 200, { email: admin });
    if (method === "GET" && path === "/overview") {
      const [users, prem, ord, pay] = await Promise.all([
        listUsers().catch(() => null), premium(store), orders(store), gateway().catch(() => null),
      ]);
      return send(res, 200, {
        users: users && { total: users.length, withProblems: users.filter((user) => user.problems.some((problem) => !problem.startsWith("Never"))).length, unconfirmed: users.filter((user) => !user.confirmed).length },
        premium: { activePaid: prem.activePaid, activeTrials: prem.activeTrials, revenue: prem.revenue },
        escrow: ord.summary,
        gateway: pay && { mode: pay.mode, collected: pay.collected, net: pay.net, refunded: pay.refunded },
      });
    }
    if (method === "GET" && path === "/users") return send(res, 200, { users: await listUsers() });
    if (method === "POST" && parts[0] === "users" && parts.length === 3) {
      const id = parts[1];
      if (!UID.test(id)) throw new AdminError(400, "Invalid user id.");
      const action = parts[2];
      if (action === "confirm") await updateUser(id, { emailVerified: true });
      else if (action === "block") await updateUser(id, { disabled: true });
      else if (action === "unblock") await updateUser(id, { disabled: false });
      else if (action === "reset-link") {
        const body = await readBody(req);
        const email = text(body.email, 200);
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new AdminError(400, "A valid email is needed.");
        const request: Record<string, unknown> = { requestType: "PASSWORD_RESET", email, returnOobLink: true };
        // Identity Toolkit REST takes a flat continueUrl (not the client SDK's actionCodeSettings object).
        const continueUrl = env("APP_URL") || env("VITE_APP_URL");
        if (continueUrl) request.continueUrl = continueUrl;
        const data = await identityToolkit<{ oobLink?: string }>("/accounts:sendOobCode", { body: request })
          .catch(() => { throw new AdminError(502, "Firebase couldn't make a reset link."); });
        const link = data.oobLink;
        if (!link) throw new AdminError(502, "Firebase couldn't make a reset link.");
        await audit(store, admin, "user.reset-link", id, email);
        return send(res, 200, { link });
      } else throw new AdminError(404, "Unknown action.");
      await audit(store, admin, `user.${action}`, id);
      return send(res, 200, { ok: true });
    }
    if (method === "GET" && path === "/premium") return send(res, 200, await premium(store));
    if (method === "GET" && path === "/gateway") return send(res, 200, await gateway());
    if (method === "GET" && path === "/orders") return send(res, 200, await orders(store));
    if (method === "POST" && parts[0] === "orders" && parts.length === 3) {
      if (!/^[\w-]{1,64}$/.test(parts[1])) throw new AdminError(400, "Invalid order id.");
      return send(res, 200, { order: await changeOrder(store, admin, parts[1], parts[2], await readBody(req)) });
    }
    if (method === "GET" && path === "/sellers") return send(res, 200, { sellers: await sellers(store) });
    if (method === "POST" && parts[0] === "sellers" && parts[2] === "kyc" && parts.length === 3) {
      const seller = await store.get<SellerProfile>("sellers", parts[1]);
      if (!seller) throw new AdminError(404, "Seller not found.");
      const body = await readBody(req);
      const pick = (value: unknown) => (KYC_STATUS.includes(value as (typeof KYC_STATUS)[number]) ? (value as (typeof KYC_STATUS)[number]) : undefined);
      const kyc = {
        ...seller.kyc,
        aadhaar: { ...seller.kyc.aadhaar, status: pick(body.aadhaar) ?? seller.kyc.aadhaar.status },
        bank: { ...seller.kyc.bank, status: pick(body.bank) ?? seller.kyc.bank.status },
        landRecord: { ...seller.kyc.landRecord, status: pick(body.landRecord) ?? seller.kyc.landRecord.status },
      };
      await store.put("sellers", seller.farmerId, { ...seller, kyc });
      await audit(store, admin, "seller.kyc", seller.farmerId, JSON.stringify({ aadhaar: kyc.aadhaar.status, bank: kyc.bank.status, land: kyc.landRecord.status }));
      return send(res, 200, { ok: true });
    }
    if (method === "POST" && parts[0] === "listings" && parts.length === 3 && (parts[2] === "hide" || parts[2] === "show")) {
      const listing = await store.get<Listing>("listings", parts[1]);
      if (!listing) throw new AdminError(404, "Listing not found.");
      await store.put("listings", listing.id, { ...listing, active: parts[2] === "show" });
      await audit(store, admin, `listing.${parts[2]}`, listing.id, listing.name);
      return send(res, 200, { ok: true });
    }
    if (method === "GET" && path === "/log") {
      const log = (await store.list<{ at: string; admin: string; action: string; target: string; detail: string }>("admin-log")).sort((a, b) => b.at.localeCompare(a.at)).slice(0, 300);
      return send(res, 200, { log });
    }
    return send(res, 404, { error: "Not found" });
  } catch (error) {
    if (error instanceof AdminError) return send(res, error.status, { error: error.message });
    console.error("[admin-api]", error);
    return send(res, 500, { error: "The admin console hit an unexpected error." });
  }
}
