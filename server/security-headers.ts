// Security headers for every page and API response, shared by the Node server
// (server/index.ts) and the Vercel build (scripts/build-vercel.mjs).

const env = (key: string) => process.env[key]?.trim() || "";

function origin(url: string) {
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
}

/** Content-Security-Policy: only our own scripts plus Razorpay Checkout and Google sign-in; data calls only to the APIs the app uses. */
export function contentSecurityPolicy(https: boolean) {
  const market = origin(env("VITE_MARKET_API_URL"));
  const connect = [
    "'self'", market,
    // Firebase Auth (Identity Toolkit, token refresh) and Google sign-in.
    "https://*.googleapis.com", "https://accounts.google.com", "https://*.firebaseapp.com",
    "https://api.open-meteo.com", "https://geocoding-api.open-meteo.com", "https://api.met.no", "https://power.larc.nasa.gov",
    "https://nominatim.openstreetmap.org", "https://router.project-osrm.org", "https://api.data.gov.in", "https://ifsc.razorpay.com",
    "https://en.wikipedia.org", "https://my-api.plantnet.org", "https://api.mymemory.translated.net", "https://*.razorpay.com",
  ].filter(Boolean);
  return [
    "default-src 'self'",
    "script-src 'self' 'wasm-unsafe-eval' https://checkout.razorpay.com https://cdn.razorpay.com",
    // React/framer-motion and Leaflet set inline styles.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.razorpay.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob: https://tile.openstreetmap.org https://upload.wikimedia.org https://*.razorpay.com https://*.razorpay.in",
    `connect-src ${connect.join(" ")}`,
    "frame-src https://api.razorpay.com https://checkout.razorpay.com https://*.firebaseapp.com https://accounts.google.com",
    "worker-src 'self'",
    "manifest-src 'self'",
    "media-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    // Only on a real HTTPS deployment: upgrading would break the two local http:// ports.
    https && "upgrade-insecure-requests",
  ].filter(Boolean).join("; ");
}

/** `https`: the site is served over HTTPS (Vercel), so browsers may be told to never use plain HTTP. */
export function securityHeaders(https = env("FORCE_HTTPS") === "on"): Record<string, string> {
  return {
    "Content-Security-Policy": contentSecurityPolicy(https),
    ...(https ? { "Strict-Transport-Security": "max-age=63072000; includeSubDomains; preload" } : {}),
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(self), microphone=(self), geolocation=(self), payment=(self \"https://checkout.razorpay.com\" \"https://api.razorpay.com\"), usb=(), interest-cohort=()",
    "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
    "X-Permitted-Cross-Domain-Policies": "none",
  };
}
