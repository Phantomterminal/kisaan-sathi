// Per-account profile for Kisaan Bazaar (the buyer key that owns a buyer's orders,
// plus saved checkout details). Stored in Firestore and reached only through this
// API after verifying the Firebase ID token, so the browser never touches Firestore
// directly and the database can keep default-deny security rules.
import type { IncomingMessage, ServerResponse } from "node:http";
import { firebaseServerConfigured, firestoreGet, firestoreSet, verifyFirebaseIdToken } from "./firebase.ts";

type BuyerProfile = { name?: string; phone?: string; address?: string; pincode?: string; place?: string };
type AccountProfile = { fullName?: string; bazaarBuyerKey?: string; bazaarBuyer?: BuyerProfile };

const COLLECTION = "user_profiles";
const BUYER_KEY = /^[A-Za-z0-9_-]{20,128}$/;
const BUYER_FIELDS: [keyof BuyerProfile, number][] = [["name", 80], ["phone", 10], ["address", 300], ["pincode", 6], ["place", 120]];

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
        reject(Object.assign(new Error("Request is too large."), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown) : {};
        if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("bad");
        resolve(body as Record<string, unknown>);
      } catch {
        reject(Object.assign(new Error("Request body must be JSON."), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, max) : undefined);

function cleanBuyer(value: unknown): BuyerProfile | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Record<string, unknown>;
  const buyer: BuyerProfile = {};
  for (const [field, max] of BUYER_FIELDS) {
    const cleaned = clean(raw[field], max);
    if (cleaned !== undefined) buyer[field] = cleaned;
  }
  return buyer;
}

/** Handles /api/account/profile (GET reads, PUT merges). */
export async function accountApi(req: IncomingMessage, res: ServerResponse) {
  if (!firebaseServerConfigured()) {
    send(res, 503, { error: "Accounts are not set up on this server." });
    return;
  }
  if (req.method !== "GET" && req.method !== "PUT") {
    send(res, 405, { error: "Method not allowed." });
    return;
  }
  const header = req.headers.authorization ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token || token.length > 8192) {
    send(res, 401, { error: "Sign in again." });
    return;
  }
  let uid: string;
  try {
    uid = (await verifyFirebaseIdToken(token)).uid;
  } catch {
    send(res, 401, { error: "Your session has expired. Sign in again." });
    return;
  }
  try {
    const existing = (await firestoreGet<AccountProfile>(COLLECTION, uid)) ?? {};
    if (req.method === "GET") {
      send(res, 200, { profile: existing });
      return;
    }
    const body = await readBody(req);
    const next: AccountProfile = { ...existing };
    const fullName = clean(body.fullName, 80);
    if (fullName) next.fullName = fullName;
    if (typeof body.bazaarBuyerKey === "string" && BUYER_KEY.test(body.bazaarBuyerKey)) next.bazaarBuyerKey = body.bazaarBuyerKey;
    const buyer = cleanBuyer(body.bazaarBuyer);
    if (buyer) next.bazaarBuyer = buyer;
    await firestoreSet(COLLECTION, uid, next);
    send(res, 200, { profile: next });
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 400 || status === 413) {
      send(res, status, { error: (error as Error).message });
      return;
    }
    console.error("[account-api]", error);
    send(res, 502, { error: "The account service is having trouble right now. Please try again." });
  }
}
