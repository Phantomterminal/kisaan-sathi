// Kisaan Sathi API: the only place the web app talks to an AI model or the
// payment gateway. Every configured AI provider is tried in order, so one
// outage (or an expired free model) falls through to the next:
//   1. OmniRoute (AI gateway, default http://localhost:20128/v1) when OMNIROUTE_URL is set or
//      KISAANSATHI_OMNIROUTE=on — OMNIROUTE_MODEL / OMNIROUTE_VISION_MODEL are comma-separated
//      lists of models tried in order (e.g. Mistral, OpenRouter models connected in its dashboard);
//   2. OpenCode Zen — every model in OPENCODE_MODELS (or the built-in list), one after another
//      (uses OPENCODE_API_KEY when set; Zen refuses keyless calls from outside OpenCode);
//   3. any other OpenAI-compatible provider (Groq, OpenRouter…) via OPENAI_COMPAT_*;
//   4. none (or KISAANSATHI_AI=off) — routes return `{ offline: true }` and
//      the client uses its local/open-data fallbacks.
// Prompts live in src/lib/ai-core.ts, shared with the Android app.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  AiInputError, buildChatRequest, buildDiagnoseRequest, buildInsightRequest, completeOpenAiCompatible, DEFAULT_ZEN_MODEL,
  describeZenFailure, parseDiagnosis, ZEN_URL, type AiRequest,
} from "../src/lib/ai-core.ts";
import { accountApi } from "./account-api.ts";
import { adminApi } from "./admin-api.ts";
import { clientIp } from "./client-ip.ts";
import { askOpencodeCli, opencodeCliModels, opencodeCliReady, opencodeCliStatus } from "./opencode-cli.ts";
import { marketApi, marketEnabled, marketStore } from "./market-api.ts";
import { issuePaymentProof } from "./payment-proof.ts";

const env = (key: string) => process.env[key]?.trim() || "";
/** OpenCode Zen models, tried one after another (OPENCODE_MODELS, comma-separated). */
const ZEN_MODELS = [DEFAULT_ZEN_MODEL, "big-pickle", "ling-3.1-flash-free", "mimo-v2.6-flash-free", "nemotron-3.5-lightning-free", "step-5-preview-free", "longcat-2.5-preview-free", "jev-1.13-free"];
const zenModels = () => (env("OPENCODE_MODELS") || env("OPENCODE_MODEL")).split(",").map((entry) => entry.trim()).filter(Boolean).concat(env("OPENCODE_MODELS") ? [] : ZEN_MODELS)
  .filter((model, index, all) => all.indexOf(model) === index);
const zenEnabled = () => env("KISAANSATHI_OPENCODE").toLowerCase() !== "off";
const MAX_BODY_BYTES = 8 * 1024 * 1024;
/** Total time one request may spend across all providers (serverless functions have hard limits). */
const budgetMs = () => Number(env("AI_BUDGET_MS")) || 150_000;

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

type ProviderName = "OpenCode CLI" | "Gemini" | "Groq" | "OmniRoute" | "OpenAI-compatible" | "OpenCode Zen";
type Provider = { provider: ProviderName; model: string; label?: string };

/** Groq: fast, with a free per-minute token quota. When it is used up (429), the next provider answers. */
const GROQ_URL = "https://api.groq.com/openai/v1/chat/completions";
const groqModel = (vision: boolean) => (vision ? env("GROQ_VISION_MODEL") || "qwen/qwen3.8-27b" : env("GROQ_MODEL") || "openai/gpt-oss-120b");

/** Gemini through Google's OpenAI-compatible endpoint; models tried in order (the newest are often busy). */
const GEMINI_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const geminiModels = () => (env("GEMINI_MODELS") || "gemini-2.5-flash,gemini-flash-latest").split(",").map((model) => model.trim()).filter(Boolean);

/** OmniRoute chat endpoint: OMNIROUTE_URL (base …/v1 or the full …/chat/completions), or the local default when switched on. */
function omnirouteUrl() {
  const base = env("OMNIROUTE_URL") || (env("KISAANSATHI_OMNIROUTE").toLowerCase() === "on" ? "http://localhost:20128/v1" : "");
  if (!base) return "";
  return base.endsWith("/chat/completions") ? base : `${base.replace(/\/$/, "")}/chat/completions`;
}

/** OmniRoute models to try in order; photos use OMNIROUTE_VISION_MODEL ("auto" may pick a text-only model). */
function omnirouteModels(vision: boolean) {
  const list = (vision ? env("OMNIROUTE_VISION_MODEL") || env("OMNIROUTE_MODEL") : env("OMNIROUTE_MODEL")) || "auto";
  return list.split(",").map((entry) => entry.trim()).filter(Boolean);
}

/**
 * Configured providers, in the order they are tried. Chat, insights and voice navigation: Gemini, then Groq.
 * Photos (disease and weed ID): Groq, then Gemini (the OpenCode CLI goes in front of both, see ask()).
 * OmniRoute and the rest follow when those are down or out of quota.
 */
function providers(vision = false): Provider[] {
  if (env("KISAANSATHI_AI").toLowerCase() === "off") return [];
  const list: Provider[] = [];
  const gemini: Provider | null = env("GEMINI_API_KEY") ? { provider: "Gemini", model: geminiModels()[0] } : null;
  const groq: Provider | null = env("GROQ_API_KEY") ? { provider: "Groq", model: groqModel(vision) } : null;
  for (const provider of vision ? [groq, gemini] : [gemini, groq]) if (provider) list.push(provider);
  if (omnirouteUrl()) list.push({ provider: "OmniRoute", model: omnirouteModels(false)[0] });
  // Zen's free models refuse calls from outside OpenCode, so the web API is only worth trying with a key.
  if (zenEnabled() && env("OPENCODE_API_KEY")) for (const model of zenModels()) list.push({ provider: "OpenCode Zen", model });
  if (env("OPENAI_COMPAT_URL") && env("OPENAI_COMPAT_MODEL")) list.push({ provider: "OpenAI-compatible", model: env("OPENAI_COMPAT_MODEL"), label: env("OPENAI_COMPAT_NAME") || "AI" });
  return list;
}

export function activeProvider(): Provider | null {
  return providers()[0] ?? null;
}

type AskResult = { text: string; model: string; provider: ProviderName };

async function askOne(provider: Provider, request: AiRequest, timeoutMs: number): Promise<AskResult> {
  switch (provider.provider) {
    case "OpenCode CLI": {
      // Each image model gets a turn (60 s at most); a refusal (not signed in) stops the CLI for a while.
      const started = Date.now();
      let lastError: unknown = null;
      for (const model of opencodeCliModels()) {
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining < 8000) break;
        try {
          return { text: await askOpencodeCli(request, model, Math.min(remaining, 60_000)), model, provider: "OpenCode CLI" };
        } catch (error) {
          lastError = error;
          if (opencodeCliStatus().unavailableFor > 0) break;
        }
      }
      throw lastError ?? new HttpError(504, "OpenCode took too long to answer.");
    }
    case "Gemini": {
      const started = Date.now();
      let lastError: unknown = null;
      for (const model of geminiModels()) {
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining < 4000) break;
        try {
          return {
            text: await completeOpenAiCompatible({ url: GEMINI_URL, provider: "Gemini", model, key: env("GEMINI_API_KEY"), timeoutMs: Math.min(remaining, request.image ? 45_000 : 30_000), maxTokens: 8000 }, request),
            model, provider: "Gemini",
          };
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError ?? new HttpError(504, "Gemini took too long to answer.");
    }
    case "Groq": {
      const model = groqModel(Boolean(request.image));
      return {
        // Groq's free tier allows only ~1000 output tokens a minute per model and refuses any request whose
        // max_tokens is above that, so the answer budget stays under it, and the photo model skips thinking.
        text: await completeOpenAiCompatible({
          url: GROQ_URL, provider: "Groq", model, key: env("GROQ_API_KEY"), timeoutMs: Math.min(timeoutMs, 30_000),
          maxTokens: 950, reasoningEffort: request.image ? "none" : "low",
        }, request),
        model, provider: "Groq",
      };
    }
    case "OmniRoute": {
      // Each listed model gets a turn (30 s at most), so one slow or rate-limited model falls through to the next.
      const models = omnirouteModels(Boolean(request.image));
      const started = Date.now();
      let lastError: unknown = null;
      for (const model of models) {
        const remaining = timeoutMs - (Date.now() - started);
        if (remaining < 4000) break;
        try {
          return {
            text: await completeOpenAiCompatible({ url: omnirouteUrl(), provider: "OmniRoute", model, key: env("OMNIROUTE_API_KEY") || undefined, timeoutMs: Math.min(remaining, request.image ? 45_000 : 30_000) }, request),
            model, provider: "OmniRoute",
          };
        } catch (error) {
          lastError = error;
        }
      }
      throw lastError ?? new HttpError(504, "The AI took too long to answer.");
    }
    case "OpenAI-compatible":
      return {
        text: await completeOpenAiCompatible({ url: env("OPENAI_COMPAT_URL"), provider: provider.label ?? "AI", model: provider.model, key: env("OPENAI_COMPAT_KEY") || undefined, timeoutMs }, request),
        model: provider.model, provider: "OpenAI-compatible",
      };
    case "OpenCode Zen":
      return {
        text: await completeOpenAiCompatible({ url: ZEN_URL, provider: "OpenCode Zen", model: provider.model, key: env("OPENCODE_API_KEY") || undefined, timeoutMs: Math.min(timeoutMs, 25_000) }, request),
        model: provider.model, provider: "OpenCode Zen",
      };
  }
}

/**
 * Tries each provider until one answers. Input errors and refusals are not retried elsewhere.
 * `confidence`: for diagnoses — an answer below 50% gets one second opinion from the next provider,
 * and whichever of the two is more confident is returned.
 */
async function ask(request: AiRequest, parse?: (text: string) => unknown, confidence?: (parsed: unknown) => number): Promise<(AskResult & { parsed?: unknown }) | null> {
  const list = providers(Boolean(request.image));
  // Photos go to OpenCode first when its CLI is installed and signed in here; the rest of the chain follows.
  if (request.image && env("KISAANSATHI_AI").toLowerCase() !== "off" && (await opencodeCliReady())) {
    list.unshift({ provider: "OpenCode CLI", model: opencodeCliModels()[0] });
  }
  if (!list.length) return null;
  const deadline = Date.now() + budgetMs();
  let lastError: unknown = null;
  let unsure: (AskResult & { parsed?: unknown; score: number }) | null = null;
  for (const provider of list) {
    const remaining = deadline - Date.now();
    if (remaining < 4000) break;
    try {
      const result = await askOne(provider, request, remaining);
      // A provider that answers with unreadable JSON counts as a failure, so the next one gets a turn.
      if (!parse) return result;
      const answered = { ...result, parsed: parse(result.text) };
      if (!confidence) return answered;
      const score = confidence(answered.parsed);
      if (unsure) return score > unsure.score ? answered : unsure; // the second opinion decides
      if (score >= 50) return answered;
      unsure = { ...answered, score };
      console.warn(`[kisaansathi-api] ${provider.provider} was only ${score}% sure; asking the next provider for a second opinion.`);
    } catch (error) {
      if (error instanceof AiInputError || (error instanceof HttpError && error.status === 422)) throw error;
      lastError = error;
      console.warn(`[kisaansathi-api] ${provider.provider} failed, trying the next provider:`, error instanceof Error ? error.message : error);
    }
  }
  // No second opinion came back: an unsure answer still beats none.
  if (unsure) {
    const { score: _score, ...answer } = unsure;
    return answer;
  }
  throw lastError ?? new HttpError(504, "The AI took too long to answer.");
}

// ---------- Payments (Razorpay) ----------

/** Plans sold in the app. Amounts are in paise. */
export const PLANS = {
  "pro-month": { amount: 4900, days: 30, label: "Kisaan Sathi Pro · 1 month" },
  "pro-season": { amount: 14900, days: 120, label: "Kisaan Sathi Pro · 1 season (4 months)" },
  "pro-year": { amount: 39900, days: 365, label: "Kisaan Sathi Pro · 1 year" },
} as const;
type PlanId = keyof typeof PLANS;

const razorpayKeys = () => ({ id: env("RAZORPAY_KEY_ID"), secret: env("RAZORPAY_KEY_SECRET") });

async function createOrder(body: Record<string, unknown>) {
  const { id, secret } = razorpayKeys();
  if (!id || !secret) throw new HttpError(503, "Payments are not set up on this server yet.");
  const planId = String(body.plan) as PlanId;
  const plan = PLANS[planId];
  if (!plan) throw new HttpError(400, "Unknown plan.");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    body: JSON.stringify({ amount: plan.amount, currency: "INR", receipt: `ks_${Date.now()}`, notes: { plan: planId, user: String(body.user ?? "").slice(0, 64) } }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await response.json().catch(() => ({}))) as { id?: string; amount?: number; currency?: string; error?: { description?: string } };
  if (!response.ok || !data.id) throw new HttpError(502, `Razorpay could not create the order${data.error?.description ? `: ${data.error.description}` : ""}.`);
  return { orderId: data.id, amount: data.amount, currency: data.currency, keyId: id, plan: planId, label: plan.label, days: plan.days };
}

async function verifyPayment(body: Record<string, unknown>) {
  const { id, secret } = razorpayKeys();
  if (!secret) throw new HttpError(503, "Payments are not set up on this server yet.");
  const orderId = String(body.razorpay_order_id ?? "");
  const paymentId = String(body.razorpay_payment_id ?? "");
  const signature = String(body.razorpay_signature ?? "");
  if (!orderId || !paymentId || !signature) throw new HttpError(400, "Missing payment details.");
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  const valid = expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
  if (!valid) throw new HttpError(400, "Payment signature did not match. If money was deducted, it will be refunded automatically.");
  // The plan comes from the order Razorpay holds (created by createOrder), never from the request,
  // so paying for one month can't be redeemed as a year.
  const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    signal: AbortSignal.timeout(15000),
  });
  const order = (await response.json().catch(() => ({}))) as { amount?: number; amount_paid?: number; notes?: { plan?: string; user?: string } };
  if (!response.ok || !order.amount || order.amount_paid !== order.amount) throw new HttpError(402, "Razorpay has not confirmed this payment yet. If money was deducted, it will be refunded automatically.");
  const planId = String(order.notes?.plan ?? "") as PlanId;
  if (!Object.hasOwn(PLANS, planId) || PLANS[planId].amount !== order.amount) throw new HttpError(400, "This payment isn't for a Kisaan Sathi Pro plan.");
  // One payment, one Pro token.
  const { store } = marketStore();
  if (await store.get("payments", `pro:${paymentId}`)) throw new HttpError(409, "This payment has already been used to unlock Pro.");
  const until = Date.now() + PLANS[planId].days * 86400000;
  // Kept for the admin console: who bought which plan, for how much, valid until when.
  await store.put("payments", `pro:${paymentId}`, { razorpayOrderId: orderId, plan: planId, amountPaise: order.amount, user: String(order.notes?.user ?? "").slice(0, 120), until, at: new Date().toISOString() });
  return { verified: true, paymentId, plan: planId, until, token: signPro({ plan: planId, until, ref: paymentId }) };
}

/**
 * Prepaid marketplace orders (demo marketplace only). The live gateway owns
 * listing prices and creates its own Razorpay orders; here the amount comes
 * from the buyer app's quote, capped, so the prototype can take real test payments.
 */
async function createMarketOrder(body: Record<string, unknown>) {
  const { id, secret } = razorpayKeys();
  if (!id || !secret) throw new HttpError(503, "Payments are not set up on this server yet.");
  const rupees = Number(body.amount);
  if (!(rupees >= 1 && rupees <= 50000)) throw new HttpError(400, "Order amount must be between ₹1 and ₹50,000.");
  const response = await fetch("https://api.razorpay.com/v1/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    body: JSON.stringify({ amount: Math.round(rupees * 100), currency: "INR", receipt: `kb_${Date.now()}`, notes: { kind: "bazaar", ref: String(body.ref ?? "").slice(0, 40) } }),
    signal: AbortSignal.timeout(15000),
  });
  const data = (await response.json().catch(() => ({}))) as { id?: string; amount?: number; currency?: string; error?: { description?: string } };
  if (!response.ok || !data.id) throw new HttpError(502, `Razorpay could not create the order${data.error?.description ? `: ${data.error.description}` : ""}.`);
  return { orderId: data.id, amount: data.amount, currency: data.currency, keyId: id };
}

async function verifyMarketPayment(body: Record<string, unknown>) {
  const { id, secret } = razorpayKeys();
  if (!secret) throw new HttpError(503, "Payments are not set up on this server yet.");
  const orderId = String(body.razorpay_order_id ?? "");
  const paymentId = String(body.razorpay_payment_id ?? "");
  const signature = String(body.razorpay_signature ?? "");
  const expected = createHmac("sha256", secret).update(`${orderId}|${paymentId}`).digest("hex");
  if (!orderId || !paymentId || expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) {
    throw new HttpError(400, "Payment signature did not match. If money was deducted, it will be refunded automatically.");
  }
  // Ask Razorpay what was actually paid, so the marketplace can match it to the basket total.
  const response = await fetch(`https://api.razorpay.com/v1/orders/${encodeURIComponent(orderId)}`, {
    headers: { Authorization: `Basic ${Buffer.from(`${id}:${secret}`).toString("base64")}` },
    signal: AbortSignal.timeout(15000),
  });
  const order = (await response.json().catch(() => ({}))) as { amount?: number; amount_paid?: number; status?: string };
  if (!response.ok || !order.amount || order.amount_paid !== order.amount) throw new HttpError(402, "Razorpay has not confirmed this payment yet. If money was deducted, it will be refunded automatically.");
  return { verified: true, paymentId, proof: issuePaymentProof({ orderId, paymentId, amountPaise: order.amount }) };
}

// ---------- Pro entitlement ----------
// Pro is a server-signed token, so editing browser storage can't unlock
// unlimited AI. Stateless: any instance with the same secret can check it.

const TRIAL_DAYS = 7;
let ephemeralSecret = "";
function proSecret() {
  const configured = env("PRO_TOKEN_SECRET") || env("RAZORPAY_KEY_SECRET");
  if (configured) return configured;
  ephemeralSecret ||= randomBytes(32).toString("hex");
  return ephemeralSecret;
}

type ProClaims = { plan: string; until: number; ref: string };

function signPro(claims: ProClaims) {
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${createHmac("sha256", proSecret()).update(body).digest("base64url")}`;
}

export function readPro(token: string | undefined): ProClaims | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = createHmac("sha256", proSecret()).update(body).digest("base64url");
  if (expected.length !== signature.length || !timingSafeEqual(Buffer.from(expected), Buffer.from(signature))) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as ProClaims;
    return claims.until > Date.now() ? claims : null;
  } catch {
    return null;
  }
}

const trialsByIp = new Map<string, number>();
async function startTrial(body: Record<string, unknown>, req: IncomingMessage) {
  const ip = clientIp(req);
  const last = trialsByIp.get(ip) ?? 0;
  if (Date.now() - last < 24 * 3600000) throw new HttpError(429, "A free trial was already started from this connection today.");
  trialsByIp.set(ip, Date.now());
  const until = Date.now() + TRIAL_DAYS * 86400000;
  const ref = `trial-${Date.now().toString(36)}${randomBytes(3).toString("hex")}`;
  // Recorded for the admin console (who is on a trial); never blocks the trial if storage is down.
  await marketStore().store.put("trials", ref, { user: String(body.user ?? "").slice(0, 120), until, at: new Date().toISOString() }).catch(() => undefined);
  return { plan: "trial", until, token: signPro({ plan: "trial", until, ref }) };
}

/** Free photo diagnoses per connection per day; Pro tokens skip the limit. */
const FREE_DIAGNOSES = () => Number(env("FREE_AI_SCANS_PER_DAY")) || 5;
const diagnosesByIp = new Map<string, { day: string; count: number }>();
function freeDiagnosesUsed(req: IncomingMessage) {
  const header = req.headers["x-kisaansathi-pro"];
  if (readPro(Array.isArray(header) ? header[0] : header)) return null;
  const day = new Date().toISOString().slice(0, 10);
  const entry = diagnosesByIp.get(clientIp(req));
  return { day, count: entry?.day === day ? entry.count : 0 };
}
const overFreeQuota = (req: IncomingMessage) => {
  const used = freeDiagnosesUsed(req);
  return used !== null && used.count >= FREE_DIAGNOSES();
};
/** Only a diagnosis the farmer actually received counts; failed or offline AI attempts are free. */
function countDiagnosis(req: IncomingMessage) {
  const used = freeDiagnosesUsed(req);
  if (used) diagnosesByIp.set(clientIp(req), { day: used.day, count: used.count + 1 });
}

// ---------- Rate limiting ----------

// Per-IP sliding window, in memory. On serverless each warm instance keeps its
// own window, which still stops a single client from draining the AI quota.
const AI_LIMIT = () => Number(env("AI_RATE_LIMIT")) || 30;
const AI_WINDOW_MS = 10 * 60 * 1000;
const hits = new Map<string, number[]>();

/**
 * Separate budgets per kind of call, so browsing the market never eats the AI quota.
 * `read` covers marketplace GETs: every listing request loads the whole store, so it is limited too, generously.
 */
const LIMITS = {
  ai: AI_LIMIT,
  market: () => Number(env("MARKET_RATE_LIMIT")) || 120,
  read: () => Number(env("MARKET_READ_LIMIT")) || 600,
  pay: () => 20,
} as const;

/** AI chat and insight answers per connection per day (photo diagnosis has its own free quota). */
const AI_DAILY_LIMIT = () => Number(env("AI_DAILY_LIMIT")) || 150;
const aiByIp = new Map<string, { day: string; count: number }>();
function overDailyAi(req: IncomingMessage) {
  const day = new Date().toISOString().slice(0, 10);
  const entry = aiByIp.get(clientIp(req));
  const count = entry?.day === day ? entry.count : 0;
  if (count >= AI_DAILY_LIMIT()) return true;
  aiByIp.set(clientIp(req), { day, count: count + 1 });
  if (aiByIp.size > 5000) for (const [key, value] of aiByIp) if (value.day !== day) aiByIp.delete(key);
  return false;
}

function rateLimited(req: IncomingMessage, bucket: keyof typeof LIMITS = "ai") {
  const ip = `${bucket}:${clientIp(req)}`;
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((time) => now - time < AI_WINDOW_MS);
  if (recent.length >= LIMITS[bucket]()) {
    hits.set(ip, recent);
    return Math.ceil((AI_WINDOW_MS - (now - recent[0])) / 1000);
  }
  recent.push(now);
  hits.set(ip, recent);
  if (hits.size > 5000) {
    for (const [key, times] of hits) if (!times.some((time) => now - time < AI_WINDOW_MS)) hits.delete(key);
  }
  return 0;
}

/** Blocks other websites from spending this server's AI quota (browsers send Origin on cross-site POSTs). */
function originAllowed(req: IncomingMessage) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const allowed = env("ALLOWED_ORIGINS").split(",").map((entry) => entry.trim()).filter(Boolean);
  const host = req.headers["x-forwarded-host"] ?? req.headers.host;
  const sameOrigin = (() => {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  })();
  // Capacitor's Android WebView uses https://localhost; dev servers use localhost too.
  return sameOrigin || allowed.includes(origin) || /^https?:\/\/localhost(:\d+)?$/.test(origin) || origin === "capacitor://localhost";
}

// ---------- Routing ----------

const aiRoutes: Record<string, (body: Record<string, unknown>, req: IncomingMessage) => Promise<unknown>> = {
  "/api/chat": (body) => ask(buildChatRequest(body as Parameters<typeof buildChatRequest>[0])),
  "/api/diagnose": async (body) => {
    // An empty verdict (no crop, no condition, zero confidence) counts as a failure, so the next model gets the photo.
    const parseUseful = (text: string) => {
      const diagnosis = parseDiagnosis(text);
      if (!diagnosis.subject && diagnosis.condition === "Unclear from photo" && !(Number(diagnosis.confidence) > 0)) throw new SyntaxError("Empty diagnosis");
      return diagnosis;
    };
    const result = await ask(buildDiagnoseRequest(body as Parameters<typeof buildDiagnoseRequest>[0]), parseUseful, (parsed) => Number((parsed as { confidence?: number }).confidence) || 0);
    return result && { text: result.text, model: result.model, provider: result.provider, diagnosis: result.parsed };
  },
  "/api/insight": (body) => ask(buildInsightRequest(body as Parameters<typeof buildInsightRequest>[0])),
};

const payRoutes: Record<string, (body: Record<string, unknown>, req: IncomingMessage) => Promise<unknown> | unknown> = {
  "/api/pay/order": createOrder,
  "/api/pay/verify": verifyPayment,
  "/api/pay/trial": startTrial,
  "/api/pay/market/order": createMarketOrder,
  "/api/pay/market/verify": verifyMarketPayment,
};

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new HttpError(413, "Request is too large. Use a smaller photo."));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {});
      } catch {
        reject(new HttpError(400, "Request body must be JSON."));
      }
    });
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, payload: unknown, headers: Record<string, string> = {}) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.setHeader("Cache-Control", "no-store");
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  res.end(JSON.stringify(payload));
}

function describeError(error: unknown): { status: number; message: string } {
  if (error instanceof HttpError) return { status: error.status, message: error.message };
  if (error instanceof AiInputError) return { status: 400, message: error.message };
  return describeZenFailure(error) ?? { status: 500, message: "Unexpected server error." };
}

/** Connect-style middleware, shared by the Vite dev/preview servers, server/index.ts and the Vercel function. */
export async function kisaansathiApi(req: IncomingMessage, res: ServerResponse, next?: () => void) {
  const path = (req.url ?? "").split("?")[0].replace(/\/$/, "");
  if (!path.startsWith("/api/")) {
    next?.();
    return;
  }
  // CORS for the apps on other ports/domains (e.g. the farmer app calling the marketplace server).
  const origin = req.headers.origin;
  if (origin && originAllowed(req)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, x-seller-key, x-buyer-key, x-kisaansathi-pro");
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
  }
  if (req.method === "OPTIONS") {
    res.statusCode = 204;
    res.end();
    return;
  }
  if (path === "/api/status" && req.method === "GET") {
    const list = providers();
    const active = list[0];
    send(res, 200, {
      available: Boolean(active), provider: active?.provider ?? null, model: active?.model ?? null,
      fallbacks: list.slice(1).map((entry) => entry.provider), payments: Boolean(razorpayKeys().id && razorpayKeys().secret),
      market: marketEnabled(), marketStore: marketEnabled() ? marketStore().kind : null,
      time: new Date().toISOString(),
    });
    return;
  }
  // Bazaar account profile: same origin only, Firebase ID token checked inside.
  if (path === "/api/account/profile") {
    if (!originAllowed(req)) {
      send(res, 403, { error: "This API only serves the Kisaan Sathi app." });
      return;
    }
    await accountApi(req, res);
    return;
  }
  // Admin console: same origin only, rate-limited like marketplace writes, admin session checked inside.
  if (path === "/api/admin" || path.startsWith("/api/admin/")) {
    if (!originAllowed(req)) {
      send(res, 403, { error: "This API only serves the Kisaan Sathi app." });
      return;
    }
    const retryAfter = rateLimited(req, "market");
    if (retryAfter) {
      send(res, 429, { error: "Too many requests from this connection. Try again shortly." }, { "Retry-After": String(retryAfter) });
      return;
    }
    await adminApi(req, res, path.slice("/api/admin".length));
    return;
  }
  if (path === "/api/market" || path.startsWith("/api/market/")) {
    if (!marketEnabled()) {
      send(res, 404, { error: "Not found" });
      return;
    }
    if (req.method !== "GET" && !originAllowed(req)) {
      send(res, 403, { error: "This API only serves the Kisaan Sathi app." });
      return;
    }
    // Writes (orders, offers, listings, handover photos) are limited per connection; reads get a larger budget.
    const retryAfter = rateLimited(req, req.method === "GET" ? "read" : "market");
    if (retryAfter) {
      send(res, 429, { error: `Too many requests from this connection. Try again in ${Math.ceil(retryAfter / 60)} min.` }, { "Retry-After": String(retryAfter) });
      return;
    }
    await marketApi(req, res, path.slice("/api/market".length), new URL(req.url ?? "/", "http://localhost").searchParams);
    return;
  }
  const isAi = Object.hasOwn(aiRoutes, path);
  const handler = isAi ? aiRoutes[path] : Object.hasOwn(payRoutes, path) ? payRoutes[path] : null;
  if (!handler) {
    send(res, 404, { error: "Not found" });
    return;
  }
  if (req.method !== "POST") {
    send(res, 405, { error: "Use POST" });
    return;
  }
  if (!originAllowed(req)) {
    send(res, 403, { error: "This API only serves the Kisaan Sathi app." });
    return;
  }
  if (!isAi) {
    const retryAfter = rateLimited(req, "pay");
    if (retryAfter) {
      send(res, 429, { error: "Too many payment attempts. Please wait a few minutes." }, { "Retry-After": String(retryAfter) });
      return;
    }
  }
  if (isAi) {
    const retryAfter = rateLimited(req);
    if (retryAfter) {
      send(res, 429, { error: `Too many AI requests from this connection. Try again in ${Math.ceil(retryAfter / 60)} min.` }, { "Retry-After": String(retryAfter) });
      return;
    }
    if (path === "/api/diagnose" && overFreeQuota(req)) {
      send(res, 402, { error: "Free AI scans for today are used up. Kisaan Sathi Pro gives unlimited AI diagnosis.", limit: true });
      return;
    }
    if (path !== "/api/diagnose" && overDailyAi(req)) {
      send(res, 429, { error: "The assistant has answered a lot from this connection today. Please try again tomorrow." });
      return;
    }
  }
  try {
    const body = await readJson(req);
    const result = await handler(body, req);
    if (path === "/api/diagnose" && result) countDiagnosis(req);
    send(res, 200, result ?? { offline: true });
  } catch (error) {
    const { status, message } = describeError(error);
    if (status >= 500 && !(error instanceof HttpError)) console.error("[kisaansathi-api]", error);
    send(res, status, { error: message });
  }
}
