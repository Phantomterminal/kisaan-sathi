// Builds Vercel's Build Output API layout (.vercel/output) from `vite build`:
//   static/            the app (dist/)
//   functions/api.func one Node function serving every /api/* route
//   config.json        routing: /api/* → function, files, then SPA fallback
// Run with `npm run build:vercel` (Vercel does this via vercel.json).
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { securityHeaders } from "../server/security-headers.ts";

const out = ".vercel/output";
if (!existsSync("dist/index.html")) {
  console.error("dist/ is missing. Run `vite build` first.");
  process.exit(1);
}
// A laptop build reads .env.local, which points the browser at local servers (market 8790, OmniRoute 20128).
// Shipping that would make every phone call its own localhost, so refuse instead of deploying a broken app.
const LOCAL = /localhost:(8790|5173|5180|5199|20128)/;
const baked = readdirSync("dist/assets").filter((file) => file.endsWith(".js") && LOCAL.test(readFileSync(join("dist/assets", file), "utf8")));
if (baked.length) {
  console.error(`dist/ points at a local server (${baked.join(", ")}). Build with VITE_MARKET_API_URL= (empty) or let Vercel build it.`);
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });

cpSync("dist", join(out, "static"), { recursive: true });

const fn = join(out, "functions", "api.func");
mkdirSync(fn, { recursive: true });
await build({
  entryPoints: ["server/vercel.ts"],
  outfile: join(fn, "index.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  // Some dependencies still call require(); give the ESM bundle one.
  banner: { js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);" },
  logLevel: "warning",
});
writeFileSync(join(fn, ".vc-config.json"), JSON.stringify({
  runtime: "nodejs22.x",
  handler: "index.mjs",
  launcherType: "Nodejs",
  shouldAddHelpers: false,
  maxDuration: Number(process.env.VERCEL_MAX_DURATION) || 60,
}, null, 2));
writeFileSync(join(fn, "package.json"), JSON.stringify({ type: "module" }));

writeFileSync(join(out, "config.json"), JSON.stringify({
  version: 3,
  routes: [
    { src: "/sw\\.js", headers: { "Cache-Control": "no-cache" }, continue: true },
    { src: "/assets/(.*)", headers: { "Cache-Control": "public, max-age=31536000, immutable" }, continue: true },
    { src: "/(.*)", headers: securityHeaders(true), continue: true },
    { src: "/api/(.*)", dest: "/api" },
    { src: "/admin/?", dest: "/admin.html" },
    { handle: "filesystem" },
    { src: "/(.*)", dest: "/index.html" },
  ],
}, null, 2));

console.log("Vercel output ready in .vercel/output");
