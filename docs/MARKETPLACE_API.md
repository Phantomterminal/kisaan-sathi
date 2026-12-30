# Kisaan Bazaar — marketplace API

Kisaan Bazaar connects farmers (sellers) directly with households, shops, hotels and traders (buyers).

| Part | Where | What it does |
|---|---|---|
| Buyer app | `#/bazaar` — `src/market/Bazaar.tsx` | Browse nearby farms, price slabs, wholesale offers, basket, checkout, live delivery tracking |
| Seller app | `#/sell` in the farmer app — `src/views/Sell.tsx` | KYC, listings with selling range and bulk slabs, incoming orders |
| Rules | `src/market/engine.ts`, `src/market/pricing.ts` | Every marketplace rule, shared by the browser and the server |
| Backend | `server/market-api.ts`, mounted at `/api/market` | This HTTP API, stored in Firestore (or a JSON file locally without Firebase credentials) |

The types in [`src/market/types.ts`](../src/market/types.ts) are the contract — JSON field names on the wire match them exactly.

## How the app picks a backend

1. `VITE_MARKET_API_URL` set → that URL (an external gateway implementing this spec).
2. Otherwise, if the Kisaan Sathi server answers `/api/status` with `market: true` → `/api/market` on the same server.
3. Otherwise (offline, or the phone app without a server) → the same engine on the device's own storage, so demos never break.

## Storage (server)

- **Firestore** when Firebase server credentials are set (`FIREBASE_SERVICE_ACCOUNT` — the service-account JSON on one line — or `FIREBASE_SERVICE_ACCOUNT_FILE`, or `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`). Each logical collection `c` is stored as Firestore collection `kb_c`; each document holds `{ data: "<JSON>", updatedAt }`. Documents over 800,000 bytes are base64-chunked into `kb_chunks` and reassembled on read. The browser never talks to Firestore: keep the rules default-deny and let only the server's service account read/write. The service account is server-only and must never be given a `VITE_` prefix.
- **JSON file** at `MARKET_DATA_FILE` (default `.data/market.json`) for `npm run dev` / `npm start` — enough for a single server or a phone + laptop demo on the same Wi-Fi.
- **Memory** on Vercel without Firebase server credentials — works, but resets whenever the function cold-starts. Set up Firebase before a public demo.

Bazaar buyer accounts (optional sign-in) are Firebase Auth accounts. The per-device buyer key stays in browser storage and is linked to the account through `GET/PUT /api/account/profile` (Firestore `user_profiles/{uid}`, Bearer Firebase ID token); see `server/account-api.ts`.

## Visibility (who sees which farms)

- **Household / retail buyers** see only listings from farms within **20 km** (straight line) of their delivery location — set by GPS, pincode or town search. Without a location they see nothing and are asked to set one.
- **Wholesale buyers** (`buyer=wholesale`) see every verified farm whose available stock can fill a wholesale order (10 quintal or more), across India — truck delivery makes the distance viable.
- `POST /quote` and `POST /orders` enforce the same rule: a retail-size line from a farm beyond 20 km is rejected with a reason; the same line at 10 quintal+ is accepted with truck delivery.
- Sample farms are off on the live marketplace unless `MARKET_SAMPLE_FARMS=on`.

## Pricing rules (`src/market/pricing.ts`)

- **Retail vs wholesale:** an order line of **10 quintal (1,000 kg) or more** is wholesale. Wholesale lines always get the farmer's **lowest slab price**, ship by truck (`deliveryFee = 700 + ₹20/km`) or farm pickup, and may be negotiated.
- **Farmer's selling range:** list price (smallest orders) → quantity slabs (ascending quantity, never-increasing price) → **floor price**, the lowest the farmer accepts. Validated by `validatePricing`.
- **Negotiation** (wholesale only, listings with `negotiable: true`): Kisaan Bazaar answers each buyer offer instantly — accepts within 3% of the ask; otherwise counters halfway between offer and ask; the 3rd round accepts anything at or above the floor; **never below the floor**. Agreed prices are held 24 h and the basket line is locked to the deal.
- **Money:** buyer pays `total` (no platform fee); farmers get `farmerPayout = subtotal × 0.92`; the 8% commission funds payments and delivery. (A platform margin on negotiated deals is planned but intentionally not implemented yet.)

## Endpoints (all under `/api/market`)

Errors are non-2xx with `{ "error": "Human readable message" }`.

### Buyer
| Method & path | Body / query | Returns |
|---|---|---|
| `GET /listings` | `lat, lon, buyer=retail\|wholesale, q, category, organic=1` | `{ listings: Listing[] }` nearest first; only KYC-verified sellers; radius rule above |
| `GET /listings/:id` | | `Listing` |
| `GET /farmers/:id` | | `{ farmer, listings }` |
| `POST /quote` | `{ items: CartItem[], buyer, mode }` | `Quote` — prices computed on the server, never trusted from the client |
| `POST /orders` | `{ items, buyer, mode: "home"\|"pickup", slot, payment, paymentReference? }` | `Order` (201) — reserves stock, closes offers used |
| `GET /orders?phone=` | | `{ orders }` |
| `GET /orders/:id` | | `Order` — polled every 2 s by the tracking screen |
| `POST /orders/:id/rating` | `{ stars }` | 204 |
| `POST /offers` | `{ listingId, qty, price, buyer, note? }` | `Offer` (201), already answered (`accepted` or `countered`) |
| `GET /offers?phone=` | | `{ offers }` |
| `POST /offers/:id/respond` | `{ accept: true }` or `{ accept: false, price }` | `Offer` |
| `POST /offers/:id/decline` | | `Offer` |

### Seller — every call except the first profile save needs the header `x-seller-key`
| Method & path | Body | Returns |
|---|---|---|
| `PUT /sellers/:farmerId` | `SellerProfile` | first save: profile + `sellerKey` (store it; it's shown once). Later saves need the key |
| `GET /sellers/:farmerId` | | `SellerProfile` |
| `GET /sellers/:farmerId/listings` | | `{ listings }` including paused ones |
| `PUT /sellers/:farmerId/listings/:listingId` | `Listing` | saved `Listing` (requires verified Aadhaar + bank) |
| `DELETE /sellers/:farmerId/listings/:listingId` | | 204 |
| `GET /sellers/:farmerId/orders` | | `{ orders }` containing this farmer's items |
| `POST /sellers/:farmerId/orders/:orderId/status` | `{ status: "confirmed"\|"packed"\|"delivered"\|"cancelled" }` | `Order` |

## Seller KYC (prototype vs production)

| Step | In this prototype | In production |
|---|---|---|
| Profile | name, mobile, village, farm location | + mobile OTP sign-in |
| Aadhaar e-KYC | real format + Verhoeff checksum check; OTP is fixed (`123456`); only `XXXX XXXX 1234` + a reference is stored | licensed KYC partner (UIDAI OTP / offline XML / DigiLocker) |
| Bank account | real IFSC lookup (Razorpay's public IFSC directory) + name match; only the masked account is stored | penny-drop through the payment partner's fund-account validation |
| Land record / FPO letter | file name recorded, status "under review" | reviewer or FPO admin approves |
| Organic | type + certificate number + expiry shown to buyers | checked against PGS-India / APEDA records |

## Delivery

Order status: `placed → confirmed → packed → picked-up → out-for-delivery → delivered` (or `cancelled`).
- Sample-farm orders advance automatically so a demo plays out in about 3 minutes.
- Orders for real seller listings wait for the farmer to confirm and pack; then the rider (two-wheeler) or truck (wholesale) leg is simulated on the map.
- Pickup orders stop at `packed` until the farmer marks them collected.
- Every home delivery has a 4-digit OTP the buyer gives the rider.
