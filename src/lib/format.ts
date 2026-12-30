export const rupees = (value: number) => `₹${Math.round(value).toLocaleString("en-IN")}`;

export function compactRupees(value: number) {
  const abs = Math.abs(value);
  if (abs >= 1e7) return `₹${(value / 1e7).toLocaleString("en-IN", { maximumFractionDigits: 2 })} Cr`;
  if (abs >= 1e5) return `₹${(value / 1e5).toLocaleString("en-IN", { maximumFractionDigits: 1 })} L`;
  if (abs >= 1e3) return `₹${(value / 1e3).toLocaleString("en-IN", { maximumFractionDigits: 1 })}k`;
  return rupees(value);
}

export const round = (value: number, digits = 1) => {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
};

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function isoDate(date: Date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 10);
}

export const parseIsoDate = (value: string) => new Date(`${value}T12:00:00`);

export function daysBetween(from: Date, to: Date) {
  return Math.round((to.getTime() - from.getTime()) / 86400000);
}

export function addDays(date: Date, days: number) {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export const shortDate = (date: Date) => date.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
export const weekday = (date: Date) => date.toLocaleDateString("en-IN", { weekday: "short" });
export const hourLabel = (time: number) => new Date(time).toLocaleTimeString("en-IN", { hour: "numeric", hour12: true }).replace(" ", "").toLowerCase();

export function timeAgo(time: number) {
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return `${Math.round(hours / 24)} d ago`;
}

export function hashString(value: string) {
  let hash = 0;
  for (const character of value) hash = (hash * 31 + character.charCodeAt(0)) | 0;
  return Math.abs(hash);
}

// Storage can be disabled (private mode, WebView settings); never let that break the app.
export function readStore<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStore(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Quota or disabled storage: the in-memory state still works for this session.
  }
}

export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 9000, signal, ...rest } = init;
  const timeout = AbortSignal.timeout(timeoutMs);
  const response = await fetch(url, { ...rest, signal: signal ? AbortSignal.any([signal, timeout]) : timeout });
  if (!response.ok) throw new Error(`HTTP_${response.status}`);
  return (await response.json()) as T;
}
