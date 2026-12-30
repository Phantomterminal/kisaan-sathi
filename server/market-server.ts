// Kisaan Bazaar marketplace server: the buyer app plus /api/market on its own
// port (default 8790). The farmer/seller app connects to it with
// VITE_MARKET_API_URL=http://<host>:8790/api/market, so a listing made there
// shows up for buyers here immediately. Run `npm run build` first.
process.env.KISAANSATHI_MARKET = "on";
process.env.KISAANSATHI_ROLE = "market";
process.env.PORT ||= process.env.MARKET_PORT || "8790";
await import("./index.ts");
