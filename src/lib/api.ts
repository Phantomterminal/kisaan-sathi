// Browser client for server/kisaansathi-api.ts. VITE_API_BASE_URL lets the
// Android build point at the deployed server; otherwise /api is same-origin.
// No server reachable → every AI feature falls back to its offline answer.
const BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export type AiProvider = "OpenCode CLI" | "Gemini" | "Groq" | "OmniRoute" | "OpenAI-compatible" | "OpenCode Zen";
export type AiStatus = { available: boolean; provider: AiProvider | null; model: string | null; fallbacks?: AiProvider[]; payments?: boolean };

/** Human-readable name of the active AI model, e.g. "OmniRoute · mistral-large" or "Space Bunny (free)". */
export function aiLabel(status: Pick<AiStatus, "provider" | "model">) {
  if (status.provider === "OpenCode CLI") return `OpenCode · ${status.model ?? "free model"}`;
  if (status.provider === "Gemini" || status.provider === "Groq") return status.model ? `${status.provider} · ${status.model}` : status.provider;
  if (status.provider === "OmniRoute") return status.model && status.model !== "auto" ? `OmniRoute · ${status.model}` : "OmniRoute";
  if (status.model === "space-bunny-free") return "Space Bunny (free)";
  return status.model ?? "AI";
}

/** Base URL of the Kisaan Sathi server ("" = same origin). */
export const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");

export type AiFailure = { ok: false; reason: string };

export type AiDiagnosis = {
  isPlant: boolean;
  subject: string;
  condition: string;
  localName: string;
  healthy: boolean;
  severity: "none" | "low" | "moderate" | "high";
  confidence: number;
  symptoms: string;
  cause: string;
  organic: { name: string; dosePerLitre: string; note: string }[];
  chemical: { activeIngredient: string; dosePerLitre: string; note: string }[];
  prevention: string[];
  weedType: "none" | "broadleaf" | "grass" | "sedge";
};

/** Server-signed Kisaan Sathi Pro token, sent with AI requests so the server lifts the free limits. */
let proToken = "";
export const setProToken = (token: string | undefined) => {
  proToken = token ?? "";
};

const offlineStatus: AiStatus = { available: false, provider: null, model: null };
let statusPromise: Promise<AiStatus> | null = null;

export function aiStatus(refresh = false): Promise<AiStatus> {
  if (!statusPromise || refresh) {
    statusPromise = fetch(`${BASE}/api/status`, { signal: AbortSignal.timeout(5000) })
      .then((response) => (response.ok ? (response.json() as Promise<AiStatus>) : offlineStatus))
      .catch(() => offlineStatus);
  }
  return statusPromise;
}

async function post<T>(path: string, body: unknown, timeoutMs: number): Promise<{ ok: true; data: T } | AiFailure> {
  const status = await aiStatus();
  if (!status.available) return { ok: false, reason: "offline" };
  try {
    const response = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(proToken ? { "x-kisaansathi-pro": proToken } : {}) },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = (await response.json().catch(() => ({}))) as T & { error?: string; offline?: boolean; limit?: boolean };
    if (response.status === 402 && data.limit) return { ok: false, reason: "limit" };
    if (!response.ok) return { ok: false, reason: data.error ?? `Server error ${response.status}` };
    if (data.offline) return { ok: false, reason: "offline" };
    return { ok: true, data };
  } catch (error) {
    return { ok: false, reason: error instanceof DOMException && error.name === "TimeoutError" ? "The AI took too long to answer" : "Could not reach the Kisaan Sathi server" };
  }
}

export type ChatMessage = { role: "user" | "assistant"; content: string };

type Answered = { text: string; provider: AiStatus["provider"]; model: string };

export async function aiChat(messages: ChatMessage[], language: string, farm: unknown): Promise<{ ok: true; reply: string; label: string } | AiFailure> {
  const result = await post<Answered>("/api/chat", { messages, language, farm }, 170000);
  return result.ok ? { ok: true, reply: result.data.text, label: aiLabel(result.data) } : result;
}

export async function aiDiagnose(image: string, mode: string, crop: string, language: string): Promise<{ ok: true; diagnosis: AiDiagnosis; label: string } | AiFailure> {
  const result = await post<Answered & { diagnosis: AiDiagnosis }>("/api/diagnose", { image, mode, crop, language }, 170000);
  return result.ok ? { ok: true, diagnosis: result.data.diagnosis, label: aiLabel(result.data) } : result;
}

export type InsightTopic = "yield" | "irrigation" | "market" | "schemes" | "climate" | "insurance";

export async function aiInsight(topic: InsightTopic, data: unknown, language: string): Promise<{ ok: true; text: string; label: string } | AiFailure> {
  const result = await post<Answered>("/api/insight", { topic, data, language }, 170000);
  return result.ok ? { ok: true, text: result.data.text, label: aiLabel(result.data) } : result;
}
