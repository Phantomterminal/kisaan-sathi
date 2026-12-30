// The caller's IP for per-connection limits, shared by the AI/pay routes and the marketplace.
import type { IncomingMessage } from "node:http";

const env = (key: string) => process.env[key]?.trim() || "";

/**
 * X-Forwarded-For is only trusted behind a proxy that sets it (Vercel, or TRUST_PROXY=on).
 * On a directly exposed server any client could send a fake one and dodge every per-IP limit.
 */
export function clientIp(req: IncomingMessage) {
  if (env("VERCEL") || env("TRUST_PROXY").toLowerCase() === "on") {
    const forwarded = req.headers["x-forwarded-for"];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress || "unknown";
}
