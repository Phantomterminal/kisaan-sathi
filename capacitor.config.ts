import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "ai.kisaansathi.app",
  appName: "Kisaan Sathi",
  webDir: "dist",
  backgroundColor: "#0e1512",
  plugins: {
    // Native HTTP for fetch(): lets the app call OpenCode Zen and other APIs
    // that don't send browser CORS headers.
    CapacitorHttp: { enabled: true },
  },
};

export default config;
