import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { kisaansathiApi } from "./server/kisaansathi-api.ts";
import { securityHeaders } from "./server/security-headers.ts";

// Mounts the /api routes inside `vite` and `vite preview`, so one command runs
// the whole app locally.
function kisaansathiApiPlugin(): Plugin {
  return {
    name: "kisaansathi-api",
    configureServer(server) {
      server.middlewares.use((req, res, next) => void kisaansathiApi(req, res, next));
    },
    configurePreviewServer(server) {
      // Same headers as production (not in dev: the React refresh preamble is an inline script).
      const headers = securityHeaders();
      server.middlewares.use((req, res, next) => {
        for (const [name, value] of Object.entries(headers)) res.setHeader(name, value);
        void kisaansathiApi(req, res, next);
      });
    },
  };
}

const SERVER_ENV = [
  "OMNIROUTE_URL", "OMNIROUTE_MODEL", "OMNIROUTE_VISION_MODEL", "OMNIROUTE_API_KEY", "KISAANSATHI_OMNIROUTE", "PRO_TOKEN_SECRET", "OPENAI_COMPAT_URL", "OPENAI_COMPAT_KEY", "OPENAI_COMPAT_MODEL",
  "OPENAI_COMPAT_NAME", "OPENCODE_MODEL", "OPENCODE_API_KEY", "KISAANSATHI_OPENCODE", "KISAANSATHI_AI", "AI_RATE_LIMIT", "AI_BUDGET_MS",
  "ALLOWED_ORIGINS", "FIREBASE_PROJECT_ID", "FIREBASE_SERVICE_ACCOUNT", "FIREBASE_SERVICE_ACCOUNT_FILE", "FIREBASE_CLIENT_EMAIL", "FIREBASE_PRIVATE_KEY",
  "MARKET_DATA_FILE", "KISAANSATHI_MARKET", "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET",
  "GEMINI_API_KEY", "GEMINI_MODELS", "GROQ_API_KEY", "GROQ_MODEL", "GROQ_VISION_MODEL", "OPENCODE_CLI", "OPENCODE_CLI_MODELS", "OPENCODE_MODELS",
  "AI_DAILY_LIMIT", "TRUST_PROXY", "MARKET_READ_LIMIT", "MARKET_UNPAID_LIMIT", "MARKET_UNPAID_IP_LIMIT", "MARKET_SAMPLE_FARMS", "ADMIN_EMAILS",
];

export default defineConfig(({ mode }) => {
  // Server-only secrets: deliberately not VITE_-prefixed so they never reach the bundle.
  const env = loadEnv(mode, process.cwd(), "");
  for (const key of SERVER_ENV) {
    // An explicitly set variable wins, even an empty one (the tests blank the Firebase credentials to stay off the real project).
    if (env[key] && process.env[key] === undefined) process.env[key] = env[key];
  }
  return {
    plugins: [react(), kisaansathiApiPlugin()],
    // 5180 is the documented dev port (README, HANDOVER, launch config); tests pass --port explicitly.
    server: { port: 5180 },
    build: {
      chunkSizeWarningLimit: 900,
      rollupOptions: {
        // Two pages: the app, and the admin console (its own bundle, never loaded by farmers or buyers).
        input: { main: fileURLToPath(new URL("./index.html", import.meta.url)), admin: fileURLToPath(new URL("./admin.html", import.meta.url)) },
        output: {
          manualChunks: { charts: ["recharts"], motion: ["framer-motion"] },
        },
      },
    },
  };
});
