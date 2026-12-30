# Kisaan Sathi — security checklist

Status of the 20-point pre-launch checklist, with where each control lives. "Partial" means the
control exists but depends on a setting outside the code (noted), or is a prototype stand-in.

| # | Control | Status | How |
|---|---|---|---|
| 1 | Hide API keys | ✅ | AI, Razorpay and Firebase service-account keys are read only on the server (`server/`). Only `VITE_` values reach the browser: the public Firebase web config (`VITE_FIREBASE_*` app identifiers), data.gov.in sample key, marketplace URL. The production bundle was grepped for secrets: none. |
| 2 | Purge Git secrets | ✅ | No history was carried over. `.gitignore` covers `.env.local`, `.env.*.local`, `.data/`, `.vercel/`. Don't share zips that include `.env.local`. |
| 3 | Public DB key only in the client | ✅ | Browser gets only the public Firebase web config (app identifiers, not secrets). The service-account key is server-only, never `VITE_`-prefixed, and the browser never calls Firestore directly. |
| 4 | Row-level security | ✅ | Firestore rules are default-deny (no client read/write): only the server's service account (OAuth, `server/firebase.ts`) reads/writes `kb_*`, `kb_chunks` and `user_profiles`. |
| 5 | Encrypt / minimise sensitive data | ✅ | Aadhaar: only `XXXX XXXX 1234` is stored; the server rejects anything else. Bank: masked account only. Seller and buyer keys are stored as SHA-256 hashes. Firebase Auth stores password hashes (scrypt); Google Cloud encrypts at rest; all traffic is HTTPS. |
| 6 | Server-side auth | ✅ | Seller calls need `x-seller-key`; buyer calls need `x-buyer-key` (per-device random key, hash stored per order/offer). Pro is a server-signed token. |
| 7 | Lock record access | ✅ | Orders/offers are visible and actionable only by the device that created them (no more "list orders by phone number"). A farmer's handover photo needs that farmer's key **and** the order must contain their produce. |
| 8 | Block field tampering | ✅ | Every write is rebuilt from an allow-list (`server/market-validate.ts`). Prices always come from the stored listing. **Prepaid orders need a server-signed Razorpay proof for exactly the basket total, usable once** (`server/payment-proof.ts`). |
| 9 | Secure session cookies | N/A | No cookies are used. Firebase Auth keeps its session in browser storage (IndexedDB), protected by the CSP below. |
| 10 | Hash passwords | ✅ | Firebase Auth (scrypt, server-side). The app never sees or stores passwords. |
| 11 | Rate-limit login | ✅ partial | Firebase Auth rate-limits and throttles sign-in / sign-up / reset server-side (`auth/too-many-requests`); the farmer sign-in form adds a 60 s cool-down after 5 failed tries from the browser. API: per-IP limits for AI (30/10 min), marketplace writes (120/10 min) and payments (20/10 min). The client IP comes from `X-Forwarded-For` only behind a proxy that sets it (Vercel, or `TRUST_PROXY=on`); a directly exposed server uses the socket address, so a faked header can't dodge the limits, the free-scan quota or the one-trial-a-day rule. |
| 12 | Bot protection | ✅ partial | Hidden honeypot field on the farmer sign-in/sign-up form, origin check on every write, rate limits. For CAPTCHA, enable reCAPTCHA Enterprise in Firebase Auth / Identity Platform (needs a site key). |
| 13 | Parameterised queries | ✅ | No SQL is used. Firestore REST collection and document ids are URL-encoded and ids containing `/`, `.` or `..` are refused (`server/firebase.ts`). |
| 14 | Validate all input | ✅ | Type, range, length and enum checks on every marketplace field; 2 MB body cap; JSON-only bodies; malformed URLs return 400 instead of crashing the server. |
| 15 | Escape user content | ✅ | React escapes all text; no `dangerouslySetInnerHTML`; map pop-ups use `textContent`; control characters are stripped server-side. |
| 16 | Restrict file uploads | ✅ | Photos must be JPEG/PNG/WebP data URLs ≤ ~300 KB (or an HTTPS link); max 3 per listing; resized to 720 px in the browser first. |
| 17 | Trim API responses | ✅ | Public farmer data has no phone/KYC numbers; the farmer's **floor price is removed** from public listings (it would give away the negotiation); server errors return a generic message. |
| 18 | Security headers | ✅ | `server/security-headers.ts`, used by Vercel and the Node server: strict CSP (own scripts + Razorpay Checkout + Google sign-in frames on `*.firebaseapp.com` / `accounts.google.com`, `frame-ancestors 'none'`, `object-src 'none'`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `COOP`. No source maps in production. |
| 19 | Force HTTPS | ✅ | Vercel redirects HTTP → HTTPS; HSTS (2 years, preload) and `upgrade-insecure-requests` on the deployed site. |
| 20 | Scan dependencies | ✅ | `npm audit --omit=dev`: 0 vulnerabilities (12 Oct 2026). Unused SDKs removed. Dev-only tooling has 4 advisories (source-map-js; uuid/xcode via `@capacitor/cli`); none ship to users, and `npm audit fix --force` would downgrade the Capacitor CLI, so they are left for after the hackathon. |

## Audit, 12 Oct evening
- **Escrow could freeze.** Delivered and cancelled orders skipped escrow settlement, so a cancellation never refunded, a pickup never started its 24 h clock and a wholesale inspection never released or refunded. `advance()` in `src/market/engine.ts` now settles escrow for finished orders too, and a farmer's status change is saved with its settled escrow. Covered by "escrow through the marketplace engine" in `tests/escrow.spec.ts`.
- **Inspection too early.** A wholesale buyer could "reject" a load the moment the order was placed and trigger a refund. `recordInspection` now accepts a verdict only once the load is packed (ready at the farm) or delivered, the same point at which the buyer app shows the inspect buttons.
- **Android backups.** `android:allowBackup="false"`, so `adb backup` can't copy the app's storage (seller and buyer keys). Applies from the next APK build.
- **Secrets in old zips.** Earlier project zips in Downloads included `.env.local` (Razorpay **test** secret) and `.data/market.json` (buyer names, phones, addresses). If any was shared, rotate the Razorpay test keys. New zips must exclude `.env*` and `.data/`.
- Checked and fine: no server secret in `dist/`, `.vercel/output` or the Android assets (compared by value); the browser's Firebase keys are the public web config, never the service account; `.env*` is in `.gitignore` and `.vercelignore`; no source maps; there is no git history to leak from. (The admin console was added later — see below.)

## Marketplace rules, 12 Oct night
Found by running the engine against an in-memory store; each is now covered in `tests/escrow.spec.ts` ("marketplace rules").
- **Listing takeover.** Listing ids are public and `saveListing` never checked the owner, so one seller could overwrite another's listing. It now refuses (as "not found").
- **Overselling.** Stock was checked per basket line, so two lines of the same produce each passed. It is now checked against the basket's total per listing; the same negotiated deal can't be used twice.
- **Fake ratings.** Ratings were accepted on any order and counted even when cancelled, so a seller could rate their own cancelled orders. Only delivered orders can be rated, and cancelled orders never count. Re-rating replaces the buyer's earlier stars (still one vote per order).
- **Stock lost on cancel.** Cancelling now puts the quantities back on sale.
- **Negotiated prices bound to the buyer.** A basket line's `offerId` must belong to the buyer key that negotiated it.
- **Guessable ids.** Order and offer ids were a timestamp plus one random digit (a same-millisecond collision overwrote another order). They are now `KB-`/`OF-` plus 8 random characters from `crypto.getRandomValues`. Pickup/delivery codes are 6 random digits.
- **Pickup code required.** A farmer can only mark a pickup collected by entering the code on the buyer's phone; before, a farm could close (and start the payout clock on) an order nobody collected.
- **Report a problem.** While the money is held, the buyer can report a problem (not received, quality, quantity, wrong item, other). The release stops until the farmer refunds or the buyer withdraws (the 24 h clock then restarts). Unresolved complaints stay held for platform review.
- **Pay-later orders locking stock.** At most 3 open pay-later (cash/UPI on delivery) orders per mobile number (`MARKET_UNPAID_LIMIT`) and 10 per connection (`MARKET_UNPAID_IP_LIMIT`; looser because venue Wi-Fi shares one IP), for real farmers' listings. Orders the farmer hasn't confirmed in 24 h expire and their stock goes back on sale.
- **Pro plan upgrade.** Pro verification took the plan from the request, so paying for a month could be redeemed as a year, and one payment could be verified again and again. The plan and amount now come from the Razorpay order, and each payment unlocks Pro once.
- **AI used as an open proxy.** The reply language went unbounded into the system prompt. It is now one of the app's languages (anything else is English), the crop name is capped at 40 characters, and chat/insight answers are capped per connection per day (`AI_DAILY_LIMIT`, default 150).
- **Unlimited reads.** Marketplace GETs (which load the whole store) now have their own budget (`MARKET_READ_LIMIT`, default 600 per 10 min).

## Accounts on Firebase Auth (30 Dec)
- **Firebase Auth** (project `kissan-sathi-40b85`) replaces Supabase for the farmer app, Kisaan Bazaar and the admin console: email/password and Google sign-in. Unverified email accounts are signed in but held on a "confirm your email" screen until Firebase reports `emailVerified`; Google accounts arrive verified.
- **Server verification:** `/api/account/profile` and `/api/admin/*` verify the `Authorization: Bearer <Firebase ID token>` against Google's JWKS (signature, issuer, audience, expiry, `auth_time`), so no identity is taken from the request body. The admin check also reads the live account (not disabled, email verified) and matches `ADMIN_EMAILS`.
- **What is linked:** the Bazaar buyer key is tied to the account through `GET/PUT /api/account/profile` (Firestore `user_profiles/{uid}`; `server/account-api.ts`).
- **Still open, as before:** seller profiles and orders are not yet bound to the account — seller calls still use the per-device `x-seller-key`, there is no `GET /sellers/me`, sign-in is not required to sell, and guests are not given a lower AI cap. Phone OTP needs an SMS provider. Device keys remain the fallback when Firebase isn't configured (tests, offline demo).

## Admin console (/admin), 13 Oct — moved to Firebase 30 Dec
- **Separate page and bundle:** `admin.html` + `src/admin/` are their own Vite entry, so none of it ships to farmers or buyers. The service worker never caches `/admin`.
- **Who gets in:** a Firebase account whose *verified*, non-disabled email is listed in `ADMIN_EMAILS` (server env). Every `/api/admin/*` request carries the account's Firebase ID token; `server/admin-api.ts` verifies it against Google's JWKS, looks the user up live through the Identity Toolkit REST API and checks the allow-list on every call (cached 60 s, keyed by a hash of the token). Same-origin only, rate-limited, and CORS never allows the `Authorization` header from other sites.
- **What it reaches:** Firebase Auth admin via Identity Toolkit REST (list users, confirm email, create a one-time password-reset link, block/unblock), Pro purchases and trials, Razorpay payments/orders/settlements (read-only), every order's escrow (freeze, lift, release after delivery, refund, reject a complaint), seller KYC (verify/revoke) and listings (hide/show). The service-account key and Razorpay secret stay on the server; the console never talks to Google directly.
- **Accountability:** every change is written to the `admin-log` collection in Firestore (who, what, when, why) and shown in the console's audit log. Refunds, freezes and rejected complaints require a reason.
- **Admin freeze:** `Order.adminHold` blocks the payout (`escrow.blockedBy = "admin"`) until lifted; covered in `tests/escrow.spec.ts`.

## Known prototype limits (say these openly)
- **Aadhaar e-KYC is simulated**: we hold no UIDAI AUA/KUA licence, so the OTP is generated on screen. The Verhoeff checksum is real, and only the last 4 digits are stored. The "verified" flag is set by the app, not by UIDAI — and the server accepts it from the request, so KYC statuses should move server-side next.
- **Hidden floor price**: the negotiation bot counters at exactly the farmer's floor ("This is the lowest the farmer can go"), so a lowball offer reveals it. Needs a different negotiation design.
- **Buyer location is self-reported**: the 20 km radius and delivery fee use the coordinates the app sends, not a check against the pincode.
- **Phone numbers aren't verified**, so the per-number pay-later cap can be sidestepped with other numbers (the per-connection cap still applies).
- Two overlapping requests could both see an order as expired and restore its stock twice (the order is re-read just before the write, which makes it rare).
- **Bank verification** uses the real IFSC directory but no penny-drop.
- Rate limits are in memory per server instance.
- **Seller access is a per-device key**, not tied to the Firebase login: the server does not use the Firebase session for seller calls. Signing in on a new phone doesn't bring the seller profile with it. Binding sellers to the verified Firebase user is the next step.
- The prepaid "each payment is used once" check reads then writes; two simultaneous submissions of the same proof could both pass. A Firestore transaction or precondition would close it.

## How to show it
- DevTools → Network → any page → Response headers: CSP, HSTS, X-Frame-Options.
- `curl "<site>/api/market/orders?phone=9876543210"` → `{"orders":[]}` (no leak without the buyer's key).
- A forged prepaid order → `402 Payment could not be confirmed`.
