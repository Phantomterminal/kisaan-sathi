import { defineConfig, devices } from "@playwright/test";

const PORT = 5199;

export default defineConfig({
  testDir: "tests",
  timeout: 120_000,
  expect: { timeout: 25_000 },
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Uses the locally installed Chrome, so no browser download is needed.
    channel: "chrome",
    geolocation: { latitude: 22.7196, longitude: 75.8577 },
    permissions: ["geolocation", "camera", "microphone"],
    launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] },
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    { name: "desktop", use: { viewport: { width: 1440, height: 900 } }, testIgnore: /mobile\.spec/ },
    { name: "mobile", use: { ...devices["Pixel 7"], channel: "chrome" }, testMatch: /mobile\.spec/ },
  ],
  webServer: {
    command: `npx vite --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    // Tests cover the deterministic offline paths; live AI answers vary run to run.
    // Marketplace data goes to a throwaway file inside Playwright's output folder (wiped each run).
    // Tests run a self-contained marketplace on the same server, with the sample farms switched on.
    // Firebase keys are blanked so tests never touch the real Firebase project: the app runs guest-only and
    // the marketplace uses the throwaway file below.
    env: {
      KISAANSATHI_AI: "off",
      VITE_FIREBASE_API_KEY: "", VITE_FIREBASE_AUTH_DOMAIN: "", VITE_FIREBASE_PROJECT_ID: "", VITE_FIREBASE_STORAGE_BUCKET: "", VITE_FIREBASE_MESSAGING_SENDER_ID: "", VITE_FIREBASE_APP_ID: "",
      FIREBASE_PROJECT_ID: "", FIREBASE_SERVICE_ACCOUNT: "", FIREBASE_SERVICE_ACCOUNT_FILE: "", FIREBASE_CLIENT_EMAIL: "", FIREBASE_PRIVATE_KEY: "",
      MARKET_DATA_FILE: "test-results/market-e2e.json", KISAANSATHI_MARKET: "on", MARKET_SAMPLE_FARMS: "on", MARKET_RATE_LIMIT: "100000", MARKET_READ_LIMIT: "100000", VITE_MARKET_API_URL: `http://localhost:${PORT}/api/market`,
    },
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
