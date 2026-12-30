// Production server: serves the built app from dist/ and the /api routes.
// Run `npm run build` first, then `npm start`.
import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { activeProvider, kisaansathiApi } from "./kisaansathi-api.ts";
import { securityHeaders } from "./security-headers.ts";

for (const file of [".env.local", ".env"]) {
  if (existsSync(file)) process.loadEnvFile(file);
}

const root = resolve("dist");
const port = Number(process.env.PORT) || 8787;
const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
};

if (!existsSync(join(root, "index.html"))) {
  console.error("dist/ is missing. Run `npm run build` before `npm start`.");
  process.exit(1);
}

const headers = securityHeaders();

createServer((req, res) => {
  for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
  kisaansathiApi(req, res, () => {
    let urlPath: string;
    try {
      urlPath = decodeURIComponent((req.url ?? "/").split("?")[0]);
    } catch {
      res.statusCode = 400;
      res.end("Bad request");
      return;
    }
    // The marketplace server opens straight into the buyer app.
    if (process.env.KISAANSATHI_ROLE === "market" && urlPath === "/" && !(req.url ?? "").includes("?app")) {
      res.statusCode = 302;
      res.setHeader("Location", "/?app#/bazaar");
      res.end();
      return;
    }
    // The admin console is its own page (admin.html), reachable at /admin.
    if (urlPath === "/admin" || urlPath === "/admin/") urlPath = "/admin.html";
    const candidate = normalize(join(root, urlPath));
    const insideRoot = candidate === root || candidate.startsWith(root + sep);
    const file = insideRoot && existsSync(candidate) && statSync(candidate).isFile() ? candidate : join(root, "index.html");
    res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
    // Hashed assets never change; everything else (index.html, sw.js, model info) must be revalidated, or a
    // browser keeps serving an old page that points at assets from a previous build.
    res.setHeader("Cache-Control", file.includes(`${join(root, "assets")}`) ? "public, max-age=31536000, immutable" : "no-cache");
    res.end(readFileSync(file));
  });
}).listen(port, () => {
  const active = activeProvider();
  if (process.env.KISAANSATHI_ROLE === "market") console.log(`Kisaan Bazaar marketplace running at http://localhost:${port} (API: /api/market)`);
  else console.log(`Kisaan Sathi running at http://localhost:${port} (AI: ${active ? `${active.provider} · ${active.model}` : "offline fallbacks"})`);
});
