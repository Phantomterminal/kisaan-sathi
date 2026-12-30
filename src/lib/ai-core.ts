// Prompts and the OpenCode Zen client shared by the Node server
// (server/kisaansathi-api.ts) and the Android app, which calls the free model
// directly because it has no server of its own. Uses only `fetch`, so it runs
// in both places. Never put secrets here — this file ships in the app bundle.
import { VOICE_LANGUAGES } from "./i18n.ts";

export type Effort = "low" | "medium" | "high";
export type ChatTurn = { role: "user" | "assistant"; content: string };
export type ImageMediaType = "image/jpeg" | "image/png" | "image/webp" | "image/gif";
export type AiRequest = {
  system: string;
  turns: ChatTurn[];
  /** Attached to the last user turn. */
  image?: { mediaType: ImageMediaType; data: string };
  effort: Effort;
  schema?: Record<string, unknown>;
};

export const ZEN_URL = "https://opencode.ai/zen/v1/chat/completions";
export const DEFAULT_ZEN_MODEL = "space-bunny-free";

/** Bad input from the caller (maps to HTTP 400). */
export class AiInputError extends Error {}

/** Non-2xx answer from an OpenAI-compatible provider (OpenCode Zen, OmniRoute, Groq, OpenRouter…). */
export class ZenError extends Error {
  status: number;
  provider: string;
  constructor(status: number, message: string, provider = "OpenCode Zen") {
    super(message);
    this.status = status;
    this.provider = provider;
  }
}

const BASE_PERSONA = `You are Kisaan Sathi Bot, a practical farming assistant for small and marginal farmers in India.
- Answer in the language and script the farmer asks for. Use simple everyday words, never jargon without explaining it.
- Be concrete: quantities per acre or per litre, timings, and which local office (Krishi Vigyan Kendra, agriculture department, bank) to visit.
- Answers are often read aloud, so write short sentences and avoid tables, code, or heavy markdown. Short bullet lists are fine.
- For pesticides, name the active ingredient and dose per litre, and remind the farmer to follow the label and wear protection.
- If you are unsure or the question needs a field visit, say so plainly. Never invent government scheme amounts or deadlines; point to the official portal.`;

const NAVIGATION_RULE = `The app has these sections: today, scan (photo disease and weed check), yield (harvest forecast), irrigation (water planner), climate (GPS micro-climate and spray windows), market (mandi prices), schemes (government scheme matcher), insurance (PMFBY crop insurance premium and claim calculator), planner (crop choice, fertiliser schedule, care calendar and reminders), farm (profile and settings).
If the farmer clearly asks to open or go to one of these sections, add a final line exactly like [[open:market]] using one section id. Otherwise do not add it.`;

const ACTION_RULE = `You can act inside the app. Only when the farmer clearly asks you to set a reminder, record a crop they sowed, or alert them at a mandi price, add one final line per action, exactly like:
[[do:{"type":"add_reminder","title":"Apply urea to wheat","date":"YYYY-MM-DD","time":"07:00"}]]
[[do:{"type":"add_crop","crop":"Wheat","area":3,"unit":"bigha","date":"YYYY-MM-DD"}]]  (unit: acre, hectare, bigha, biswa, guntha, kanal, marla, cent, kattha)
[[do:{"type":"price_alert","crop":"Chickpea","target":6000}]]  (target in rupees per quintal)
Use real dates computed from today's date. Confirm the action in one short sentence. Never invent actions the farmer did not ask for.`;

const DOSE_FORMAT = "Number and Latin unit only, e.g. '2.5 g/L', '1 ml/L' or '160 g/acre' (the app's spray calculator reads it), even when other text is in another language.";

const diagnosisSchema = {
  type: "object",
  additionalProperties: false,
  required: ["isPlant", "subject", "condition", "localName", "healthy", "severity", "confidence", "symptoms", "cause", "organic", "chemical", "prevention", "weedType"],
  properties: {
    isPlant: { type: "boolean", description: "False when the photo does not show a crop or weed." },
    subject: { type: "string", description: "Crop or weed identified, common English name." },
    condition: { type: "string", description: "Disease, pest, deficiency, weed species, or 'Healthy'." },
    localName: { type: "string", description: "Condition name in the farmer's language." },
    healthy: { type: "boolean" },
    severity: { type: "string", enum: ["none", "low", "moderate", "high"] },
    confidence: { type: "integer", description: "0-100 confidence in the identification." },
    symptoms: { type: "string", description: "What is visible in the photo, one or two sentences, farmer's language." },
    cause: { type: "string", description: "Likely cause and spread conditions, farmer's language." },
    organic: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["name", "dosePerLitre", "note"],
        properties: { name: { type: "string" }, dosePerLitre: { type: "string", description: DOSE_FORMAT }, note: { type: "string" } },
      },
    },
    chemical: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["activeIngredient", "dosePerLitre", "note"],
        properties: { activeIngredient: { type: "string" }, dosePerLitre: { type: "string", description: DOSE_FORMAT }, note: { type: "string" } },
      },
    },
    prevention: { type: "array", items: { type: "string" } },
    weedType: { type: "string", enum: ["none", "broadleaf", "grass", "sedge"] },
  },
};

const insightTopics: Record<string, string> = {
  yield: "Explain this yield forecast to the farmer and give the three changes most likely to raise yield or cut risk this season.",
  irrigation: "Explain this irrigation plan and what to watch in the field this week.",
  market: "Advise whether to sell now or hold, which market to prefer, and the risk in each choice.",
  schemes: "Explain which of these government schemes to apply for first, what documents to keep ready, and where to apply.",
  climate: "Turn this micro-climate forecast into field actions for the next 48 hours (spraying, irrigation, harvesting, protection).",
  insurance: "Recommend which crop insurance plan this farmer should take, why, what it will not cover, and the exact next steps and deadline to enrol.",
};

/**
 * The reply language goes into the system prompt, so only known languages pass: the app sends the
 * English name ("Hindi"), but codes ("hi", "hi-IN") and native names are accepted too. Anything else is English.
 */
export function replyLanguage(value: unknown): string {
  const wanted = String(value ?? "").trim().toLowerCase();
  const match = VOICE_LANGUAGES.find((language) =>
    [language.name, language.native, language.code, language.code.slice(0, 2)].some((name) => name.toLowerCase() === wanted));
  return match?.name ?? "English";
}

/** The farmer's crop name in prompts: short, one line. */
const cropName = (value: unknown) => String(value ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, 40);

export function buildChatRequest(body: { messages?: ChatTurn[]; language?: string; farm?: unknown }): AiRequest {
  const turns = (body.messages ?? [])
    .filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.content === "string" && turn.content.trim())
    .slice(-16)
    .map((turn) => ({ role: turn.role, content: turn.content.slice(0, 4000) }));
  while (turns.length && turns[0].role !== "user") turns.shift();
  if (!turns.length) throw new AiInputError("Send at least one user message.");
  const language = replyLanguage(body.language);
  return {
    system: `${BASE_PERSONA}\n\n${NAVIGATION_RULE}\n\n${ACTION_RULE}\nToday's date: ${new Date().toISOString().slice(0, 10)}.\n\nReply language: ${language}. Keep replies under 140 words unless the farmer asks for detail.\n\nFarm context (JSON, may be partial):\n${JSON.stringify(body.farm ?? {}).slice(0, 6000)}`,
    turns,
    effort: "low",
  };
}

function parseImage(dataUrl: unknown): { mediaType: ImageMediaType; data: string } {
  const match = typeof dataUrl === "string" && /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) throw new AiInputError("Send the photo as a base64 JPEG, PNG or WebP data URL.");
  return { mediaType: match[1] as ImageMediaType, data: match[2] };
}

export function buildDiagnoseRequest(body: { image?: string; mode?: string; crop?: string; language?: string }): AiRequest {
  const image = parseImage(body.image);
  const language = replyLanguage(body.language);
  const crop = cropName(body.crop);
  const task = body.mode === "weed"
    ? `Identify the weed in this field photo${crop ? ` growing in a ${crop} field` : ""}. Classify it as broadleaf, grass, or sedge, and give a targeted control plan: manual/organic options first, then a selective herbicide that is safe for the crop, with dose per litre and the right crop stage to spray.`
    : `${crop ? `Diagnose this crop photo (the farmer selected ${crop}, but trust the photo: if it clearly shows a different crop, put that crop in "subject" and diagnose what you actually see).` : `First identify which crop this is (put it in "subject"), then diagnose it.`} Identify the disease, pest damage, or nutrient deficiency, or say it is healthy. Give an organic option and a chemical option with dose per litre, plus prevention steps.`;
  return {
    system: `${BASE_PERSONA}\n\nYou are examining a photo for computer-vision crop diagnosis. Write every free-text field in ${language}. Use realistic confidence: lower it when the photo is blurry, distant, or ambiguous. Use empty arrays when no treatment is needed.`,
    turns: [{ role: "user", content: task }],
    image,
    effort: "medium",
    schema: diagnosisSchema,
  };
}

export function buildInsightRequest(body: { topic?: string; data?: unknown; language?: string }): AiRequest {
  const instruction = insightTopics[String(body.topic)];
  if (!instruction) throw new AiInputError("Unknown insight topic.");
  return {
    system: `${BASE_PERSONA}\n\nReply in ${replyLanguage(body.language)}. Give at most 6 short bullet points starting with "- ". No heading.`,
    turns: [{ role: "user", content: `${instruction}\n\nData (JSON):\n${JSON.stringify(body.data ?? {}).slice(0, 8000)}` }],
    effort: "low",
  };
}

/**
 * OpenAI-compatible call to OpenCode Zen. Free models work without a key;
 * a key (from opencode.ai/zen) raises limits and unlocks paid Zen models.
 */
export function completeWithZen(request: AiRequest, model: string, key?: string, timeoutMs = 150_000): Promise<string> {
  return completeOpenAiCompatible({ url: ZEN_URL, provider: "OpenCode Zen", model, key, timeoutMs }, request);
}

/**
 * `maxTokens`: answer budget (default 12000). Providers with a small per-minute token quota, like Groq's free
 * tier, need less. `reasoningEffort` overrides the default ("low"/"medium"), e.g. "none" to skip thinking.
 */
export type CompatTarget = { url: string; provider: string; model: string; key?: string; timeoutMs: number; maxTokens?: number; reasoningEffort?: string };

/** Chat-completions call to any OpenAI-compatible endpoint (Zen, OmniRoute, Groq, OpenRouter, a local server). */
export async function completeOpenAiCompatible(target: CompatTarget, request: AiRequest): Promise<string> {
  const { url, provider, model, key, timeoutMs, maxTokens = 12000 } = target;
  const system = request.schema
    ? `${request.system}\n\nRespond with only one JSON object — no markdown fences, no extra text — that matches this JSON Schema:\n${JSON.stringify(request.schema)}`
    : request.system;
  const messages = [
    { role: "system", content: system },
    ...request.turns.map((turn, index) =>
      request.image && index === request.turns.length - 1
        ? { role: turn.role, content: [{ type: "image_url", image_url: { url: `data:${request.image.mediaType};base64,${request.image.data}` } }, { type: "text", text: turn.content }] }
        : { role: turn.role, content: turn.content },
    ),
  ];
  const send = (extra: Record<string, unknown>) => fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    // Reasoning models spend part of max_tokens thinking before they answer.
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, ...extra }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  // Low reasoning effort keeps the free model's answers to ~20 s instead of ~60 s;
  // retry without it for models that don't accept the parameter.
  let response = await send({ reasoning_effort: target.reasoningEffort ?? (request.effort === "high" ? "medium" : "low") });
  if (response.status === 400) response = await send({});
  const data = (await response.json().catch(() => ({}))) as {
    choices?: { message?: { content?: string | null } }[];
    error?: { message?: string } | string;
  };
  if (!response.ok) {
    const detail = typeof data.error === "string" ? data.error : data.error?.message;
    throw new ZenError(response.status, detail ?? `HTTP ${response.status}`, provider);
  }
  const text = (data.choices?.[0]?.message?.content ?? "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
  if (!text) throw new ZenError(502, "The model returned an empty answer.", provider);
  return text;
}

/** Turns a diagnosis reply (JSON, possibly wrapped in prose or fences) into the exact shape the app renders. */
export function parseDiagnosis(text: string) {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start < 0 || end <= start) throw new SyntaxError("No JSON object in reply");
  const raw: unknown = JSON.parse(text.slice(start, end + 1));
  const value = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (input: unknown) => (typeof input === "string" ? input.trim() : "");
  const list = (input: unknown) => (Array.isArray(input) ? input : []);
  const item = (input: unknown) => (input && typeof input === "object" ? input as Record<string, unknown> : { name: input });
  const pick = <T extends string>(input: unknown, allowed: readonly T[], fallback: T) => (allowed.includes(input as T) ? input as T : fallback);
  const condition = str(value.condition) || "Unclear from photo";
  const healthy = typeof value.healthy === "boolean" ? value.healthy : /healthy/i.test(condition);
  return {
    isPlant: value.isPlant !== false,
    subject: str(value.subject),
    condition,
    localName: str(value.localName) || condition,
    healthy,
    severity: pick(value.severity, ["none", "low", "moderate", "high"] as const, healthy ? "none" : "moderate"),
    confidence: Math.max(0, Math.min(100, Math.round(Number(value.confidence) || 0))),
    symptoms: str(value.symptoms),
    cause: str(value.cause),
    organic: list(value.organic).map(item).map((entry) => ({ name: str(entry.name), dosePerLitre: str(entry.dosePerLitre ?? entry.dose), note: str(entry.note) })).filter((entry) => entry.name),
    chemical: list(value.chemical).map(item).map((entry) => ({ activeIngredient: str(entry.activeIngredient ?? entry.name), dosePerLitre: str(entry.dosePerLitre ?? entry.dose), note: str(entry.note) })).filter((entry) => entry.activeIngredient),
    prevention: list(value.prevention).map(str).filter(Boolean),
    weedType: pick(value.weedType, ["none", "broadleaf", "grass", "sedge"] as const, "none"),
  };
}

/** Farmer-facing message and HTTP status for an OpenAI-compatible provider failure. */
export function describeZenFailure(error: unknown): { status: number; message: string } | null {
  if (error instanceof ZenError) {
    if (error.status === 401 || error.status === 403) return { status: 502, message: `${error.provider} refused the request (${error.message}).${error.provider === "OpenCode Zen" ? " The free model may have ended." : " Check the API key."}` };
    if (error.status === 429) return { status: 429, message: "The AI model is busy. Try again in a minute." };
    return { status: 502, message: `${error.provider} error: ${error.message}` };
  }
  if (error instanceof DOMException && error.name === "TimeoutError") return { status: 504, message: "The AI model took too long to answer." };
  if (error instanceof SyntaxError) return { status: 502, message: "The AI returned an unreadable diagnosis." };
  if (error instanceof TypeError) return { status: 503, message: "Could not reach the AI service." };
  return null;
}
