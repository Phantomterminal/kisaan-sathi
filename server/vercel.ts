// Vercel serverless entry: the same /api middleware as `npm start`, bundled
// into one function by scripts/build-vercel.mjs.
import type { IncomingMessage, ServerResponse } from "node:http";
import { kisaansathiApi } from "./kisaansathi-api.ts";

// Hobby functions stop at 60 s; leave headroom so the fallback chain can answer.
process.env.AI_BUDGET_MS ||= "50000";

export default function handler(req: IncomingMessage, res: ServerResponse) {
  return kisaansathiApi(req, res, () => {
    res.statusCode = 404;
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.end(JSON.stringify({ error: "Not found" }));
  });
}
