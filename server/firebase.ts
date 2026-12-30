// Server-only Firebase helpers: service-account OAuth, Firestore REST storage and
// Firebase Auth token checks / user management. Used by the marketplace store, the
// account-profile API and the admin console. Secrets stay on the server: the
// service account JSON is never sent to the browser.
import { createHash, createSign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createRemoteJWKSet, jwtVerify } from "jose";

const env = (key: string) => process.env[key]?.trim() || "";

export type FirebaseServiceAccount = { project_id: string; client_email: string; private_key: string };

function parseServiceAccount(raw: string): FirebaseServiceAccount | null {
  try {
    const data = JSON.parse(raw) as Partial<FirebaseServiceAccount>;
    if (!data.project_id || !data.client_email || !data.private_key) return null;
    return { project_id: data.project_id, client_email: data.client_email, private_key: data.private_key };
  } catch {
    return null;
  }
}

/** The service account from FIREBASE_SERVICE_ACCOUNT (JSON), FIREBASE_SERVICE_ACCOUNT_FILE, or the three FIREBASE_* fields. */
export function firebaseServiceAccount(): FirebaseServiceAccount | null {
  const inline = env("FIREBASE_SERVICE_ACCOUNT");
  if (inline) return parseServiceAccount(inline);
  const file = env("FIREBASE_SERVICE_ACCOUNT_FILE");
  if (file && existsSync(file)) {
    try {
      return parseServiceAccount(readFileSync(file, "utf8"));
    } catch {
      return null;
    }
  }
  const projectId = env("FIREBASE_PROJECT_ID");
  const clientEmail = env("FIREBASE_CLIENT_EMAIL");
  const privateKey = env("FIREBASE_PRIVATE_KEY").replace(/\\n/g, "\n");
  return projectId && clientEmail && privateKey ? { project_id: projectId, client_email: clientEmail, private_key: privateKey } : null;
}

export function firebaseProjectId(): string {
  return env("FIREBASE_PROJECT_ID") || firebaseServiceAccount()?.project_id || env("VITE_FIREBASE_PROJECT_ID");
}

/** True when the server can reach Firestore and the Firebase Auth admin API. */
export function firebaseServerConfigured(): boolean {
  return Boolean(firebaseProjectId() && firebaseServiceAccount());
}

// ---------- Google OAuth (service account JWT -> access token) ----------

const SCOPES = [
  "https://www.googleapis.com/auth/cloud-platform",
  "https://www.googleapis.com/auth/datastore",
  "https://www.googleapis.com/auth/identitytoolkit",
  "https://www.googleapis.com/auth/firebase",
].join(" ");
let tokenCache: { token: string; until: number } | null = null;

export async function googleAccessToken(): Promise<string> {
  if (tokenCache && tokenCache.until > Date.now()) return tokenCache.token;
  const account = firebaseServiceAccount();
  if (!account) throw new Error("Firebase service account is not configured.");
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url");
  const claims = Buffer.from(JSON.stringify({
    iss: account.client_email, scope: SCOPES, aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600,
  })).toString("base64url");
  const signer = createSign("RSA-SHA256");
  signer.update(`${header}.${claims}`);
  const assertion = `${header}.${claims}.${signer.sign(account.private_key).toString("base64url")}`;
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await response.json().catch(() => ({}))) as { access_token?: string; expires_in?: number };
  if (!response.ok || !data.access_token) throw new Error(`Google refused the server sign-in (${response.status}).`);
  tokenCache = { token: data.access_token, until: Date.now() + Math.max(60, (data.expires_in ?? 3600) - 120) * 1000 };
  return tokenCache.token;
}

// ---------- Firebase ID tokens ----------

export type FirebaseIdentity = { uid: string; email: string; emailVerified: boolean; name: string };

const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com"));

/** Checks a browser ID token's signature, issuer, audience and lifetime against Google's public keys. */
export async function verifyFirebaseIdToken(token: string): Promise<FirebaseIdentity> {
  const projectId = firebaseProjectId();
  if (!projectId) throw new Error("Firebase project is not configured.");
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${projectId}`,
    audience: projectId,
    algorithms: ["RS256"],
    clockTolerance: 30,
  });
  if (typeof payload.sub !== "string" || !payload.sub) throw new Error("The sign-in token has no subject.");
  const now = Math.floor(Date.now() / 1000);
  if (typeof payload.auth_time === "number" && payload.auth_time > now + 60) throw new Error("The sign-in token is from the future.");
  return {
    uid: payload.sub,
    email: typeof payload.email === "string" ? payload.email : "",
    emailVerified: payload.email_verified === true,
    name: typeof payload.name === "string" ? payload.name : "",
  };
}

// ---------- Firebase Auth admin API (Identity Toolkit) ----------

export type FirebaseUserRecord = {
  localId: string;
  email?: string;
  emailVerified?: boolean;
  displayName?: string;
  disabled?: boolean;
  createdAt?: string;
  lastLoginAt?: string;
  providerUserInfo?: { providerId?: string; rawId?: string; email?: string; displayName?: string }[];
};

export async function identityToolkit<T>(
  path: string,
  options: { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string> } = {},
): Promise<T> {
  const projectId = firebaseProjectId();
  if (!projectId) throw new Error("FIREBASE_PROJECT_ID is not configured.");
  const token = await googleAccessToken();
  const query = options.query ? `?${new URLSearchParams(options.query)}` : "";
  const response = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(projectId)}${path}${query}`, {
    method: options.method ?? "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: { message?: string } };
  if (!response.ok) throw new Error(data.error?.message ? `Firebase Auth: ${data.error.message}` : `Firebase Auth refused the request (${response.status}).`);
  return data;
}

export async function lookupFirebaseUser(uid: string): Promise<FirebaseUserRecord | null> {
  const data = await identityToolkit<{ users?: FirebaseUserRecord[] }>("/accounts:lookup", { body: { localId: [uid] } });
  return data.users?.[0] ?? null;
}

// ---------- Firestore REST document store ----------
// Every logical collection maps to Firestore collection `kb_<collection>` and every
// document is stored as a JSON string in its `data` field. Documents above 800 kB
// (a listing with three full-size photos can pass Firestore's 1 MiB limit) are
// base64-encoded and split across chunk documents in `kb_chunks`.

type FirestoreValue = { stringValue?: string; integerValue?: string; booleanValue?: boolean };
type FirestoreDocument = { name?: string; fields?: Record<string, FirestoreValue> };

const INLINE_LIMIT = 800_000;
const CHUNK_CHARS = 600_000;
const COLLECTION_PREFIX = "kb_";
const CHUNK_COLLECTION = "kb_chunks";

const databaseRoot = () =>
  `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(firebaseProjectId())}/databases/(default)/documents`;

const collectionPath = (collection: string) => `/${encodeURIComponent(COLLECTION_PREFIX + collection)}`;

function documentPath(collection: string, id: string) {
  if (!id || id === "." || id === ".." || id.includes("/")) throw new Error("Invalid document id.");
  return `${collectionPath(collection)}/${encodeURIComponent(id)}`;
}

async function firestoreRequest(path: string, init: RequestInit = {}) {
  const token = await googleAccessToken();
  return fetch(`${databaseRoot()}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
  });
}

async function failure(response: Response) {
  return new Error(`Firestore ${response.status}: ${(await response.text().catch(() => "")).slice(0, 200)}`);
}

const chunkId = (collection: string, id: string) => createHash("sha256").update(`${collection}/${id}`).digest("hex").slice(0, 40);

async function readDocument<T>(collection: string, id: string): Promise<{ value: T; manifest: FirestoreDocument } | null> {
  const response = await firestoreRequest(documentPath(collection, id));
  if (response.status === 404) return null;
  if (!response.ok) throw await failure(response);
  const manifest = (await response.json()) as FirestoreDocument;
  const fields = manifest.fields ?? {};
  if (fields.encoding?.stringValue === "base64") {
    const count = Number(fields.chunks?.stringValue ?? 0);
    const digest = chunkId(collection, id);
    const parts: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const chunk = await firestoreRequest(`/${CHUNK_COLLECTION}/${digest}-${index}`);
      if (!chunk.ok) throw await failure(chunk);
      const document = (await chunk.json()) as FirestoreDocument;
      const part = document.fields?.data?.stringValue;
      if (part == null) throw new Error("A stored chunk is missing.");
      parts.push(part);
    }
    const json = Buffer.from(parts.join(""), "base64").toString("utf8");
    return { value: JSON.parse(json) as T, manifest };
  }
  const raw = fields.data?.stringValue;
  if (raw == null) return null;
  return { value: JSON.parse(raw) as T, manifest };
}

export async function firestoreGet<T>(collection: string, id: string): Promise<T | null> {
  const document = await readDocument<T>(collection, id);
  return document ? document.value : null;
}

export async function firestoreSet<T>(collection: string, id: string, value: T): Promise<void> {
  const json = JSON.stringify(value);
  const fields: Record<string, FirestoreValue> = { updatedAt: { stringValue: new Date().toISOString() } };
  if (Buffer.byteLength(json, "utf8") <= INLINE_LIMIT) {
    fields.data = { stringValue: json };
  } else {
    const encoded = Buffer.from(json, "utf8").toString("base64");
    const digest = chunkId(collection, id);
    let count = 0;
    for (let offset = 0; offset < encoded.length; offset += CHUNK_CHARS) {
      const chunk = encoded.slice(offset, offset + CHUNK_CHARS);
      const response = await firestoreRequest(`/${CHUNK_COLLECTION}/${digest}-${count}`, {
        method: "PATCH",
        body: JSON.stringify({ fields: { data: { stringValue: chunk } } }),
      });
      if (!response.ok) throw await failure(response);
      count += 1;
    }
    fields.encoding = { stringValue: "base64" };
    fields.chunks = { stringValue: String(count) };
  }
  // A PATCH without an update mask replaces the whole field set, so switching between an inline
  // document (`data`) and a chunked one (`encoding` + `chunks`) never leaves stale fields behind.
  const response = await firestoreRequest(documentPath(collection, id), { method: "PATCH", body: JSON.stringify({ fields }) });
  if (!response.ok) throw await failure(response);
}

export async function firestoreRemove(collection: string, id: string): Promise<void> {
  const existing = await readDocument<unknown>(collection, id).catch(() => null);
  const digest = chunkId(collection, id);
  const chunks = existing?.manifest.fields?.encoding?.stringValue === "base64" ? Number(existing.manifest.fields.chunks?.stringValue ?? 0) : 0;
  for (let index = 0; index < chunks; index += 1) {
    await firestoreRequest(`/${CHUNK_COLLECTION}/${digest}-${index}`, { method: "DELETE" }).catch(() => undefined);
  }
  const response = await firestoreRequest(documentPath(collection, id), { method: "DELETE" });
  if (!response.ok && response.status !== 404) throw await failure(response);
}

export async function firestoreList<T>(collection: string): Promise<T[]> {
  const items: T[] = [];
  let pageToken = "";
  for (let page = 0; page < 100; page += 1) {
    const query = new URLSearchParams({ pageSize: "300" });
    if (pageToken) query.set("pageToken", pageToken);
    const response = await firestoreRequest(`${collectionPath(collection)}?${query}`);
    if (response.status === 404) return items;
    if (!response.ok) throw await failure(response);
    const data = (await response.json()) as { documents?: FirestoreDocument[]; nextPageToken?: string };
    for (const document of data.documents ?? []) {
      const fields = document.fields ?? {};
      const raw = fields.data?.stringValue;
      if (fields.encoding?.stringValue === "base64") {
        // Chunked documents are only reachable by id; recover it from the resource name.
        const id = decodeURIComponent(document.name?.split("/").pop() ?? "");
        const value = id ? await firestoreGet<T>(collection, id) : null;
        if (value !== null) items.push(value);
        continue;
      }
      if (raw == null) continue;
      items.push(JSON.parse(raw) as T);
    }
    if (!data.nextPageToken) break;
    pageToken = data.nextPageToken;
  }
  return items;
}
