# Kisaan Sathi

**Photo se rog pehchaan, khaad aur sinchai ke reminders, mandi bhav, fasal bima aur sarkari yojanaayein — apni bhasha mein.**

A farming companion for small and marginal Indian farmers: it tells a farmer *what to do on their field this week* (which fertiliser, how many bags, when to irrigate, when to spray), diagnoses crop problems from a photo, and helps them sell, insure and claim — fully in English and Hindi (menus and labels also in Marathi, Gujarati, Punjabi, Bengali, Telugu, Tamil and Kannada) with voice in 10 languages, installable on any Android phone.

| Module | What it does | Powered by |
|---|---|---|
| **Onboarding** | Language → location (GPS or state/district) → crops with area in the farmer's own unit. "Open the demo farm" for visitors | — |
| **Today** | This week's field tasks (fertiliser doses, irrigation, scouting, harvest), weather, irrigation decision, spray window, mandi pulse, schemes, insurance | All modules below |
| **Crop Scan** | Camera / upload → disease, pest, deficiency or **weed ID**; **auto-detects the crop** from the photo; organic + chemical treatment; 16 L knapsack spray calculator | Our own offline models (80 leaf diseases, 26 weeds, in the browser) → AI vision chain (OmniRoute → OpenCode Zen → any OpenAI-compatible) → Pl@ntNet (optional) → on-device colour analysis |
| **Planner** | Profit-ranked crop recommender; **crop-wise fertiliser schedule** (urea / DAP / MOP kg and bags per split, cost at MRP, soil-test adjusted); dated care calendar; `.ics` export; **reminders & notifications** | ICAR / SAU package-of-practices doses |
| **Insurance** | **PMFBY analyzer**: premium per crop (2% / 1.5% / 5%), government share, editable sum insured, claim calculator, enrolment deadlines, 72-hour claim steps, documents, state-scheme notes | PMFBY operational guidelines |
| **Land converter** | Acre ⇄ hectare ⇄ **bigha (state-specific)** ⇄ biswa ⇄ guntha ⇄ kanal ⇄ marla ⇄ cent ⇄ kattha ⇄ sq ft/m/gaj; every area field accepts any unit | Revenue-record unit sizes by state |
| **Yield** | Yield forecast with range, revenue and a factor breakdown | Agronomic model + live forecast + NASA POWER |
| **Irrigation** | FAO-56 root-zone water balance, pump run-time, water saved vs flood | Open-Meteo soil moisture & ET₀ |
| **Micro-Climate** | GPS-precise 48 h / 7-day forecast, spray windows, fungal-risk index, alerts | Open-Meteo / MET Norway, NASA POWER |
| **Mandi** | Live Agmarknet prices, trend, sell/hold signal, net take-home per mandi, price alerts | data.gov.in (Agmarknet) with seasonal fallback |
| **Schemes** | Eligibility check for central and state schemes, documents, portal links | Rule engine over published criteria |
| **Sathi Call** | Hands-free "phone call" with the assistant: the farmer speaks Hindi/Hinglish/English and it *acts* — sets reminders ("कल सुबह 7 बजे यूरिया की याद दिलाना"), records sowing in local units ("3 bigha gehu aaj boya"), answers urea/DAP need with bags and cost, works out insurance claims, sets mandi price alerts, marks tasks done — every action undoable | Offline command parser (`src/lib/agent.ts`) + AI tool calls (`[[do:{…}]]`) |
| **Kisaan Sathi Bot** | Voice + text assistant in 10 languages, read-aloud replies, voice navigation, same farm actions as Sathi Call | AI chain → offline brain |
| **Sell** (`#/sell`) | Farmer seller hub: Aadhaar e-KYC (checksum-validated), bank verification with live IFSC lookup, land record upload; listings with list price, bulk slabs and a minimum price (selling range); incoming orders → confirm / packed / collected | `server/market-api.ts` backend |
| **Kisaan Bazaar** (`#/bazaar`) | Buyer marketplace: nearby verified farms, KYC + organic-certificate transparency, fair-price card (farmer vs mandi, buyer vs shop), basket, checkout (UPI/COD/Razorpay), live delivery tracking on a map with delivery OTP | Demo backend built in; set `VITE_MARKET_API_URL` for the gateway — contract in [docs/MARKETPLACE_API.md](docs/MARKETPLACE_API.md) |
| **Pro (Razorpay)** | Free tier forever; Pro ₹49/month · ₹149/season · ₹399/year removes AI scan limits and unlocks the printable farm report for bank/KCC loans; 7-day free trial | Razorpay Checkout (UPI, RuPay, cards) with server-side signature verification |

Docs for the team and the jury: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (how everything works, decisions, demo script) and [docs/MARKETPLACE_API.md](docs/MARKETPLACE_API.md) (marketplace API, pricing and negotiation rules, KYC).

## Deploy on Vercel

1. Push this folder to a GitHub repo and import it in Vercel. `vercel.json` already sets the build (`npm run build:vercel`), which produces Vercel's Build Output: the app as static files plus one Node function serving `/api/*`.
2. In **Project → Settings → Environment Variables**, add what you have from `.env.example` — at minimum the six `VITE_FIREBASE_*` web config keys (Firebase console → Project settings → General → Your apps → Web app) for accounts, `FIREBASE_PROJECT_ID` + `FIREBASE_SERVICE_ACCOUNT` (the service-account JSON on one line, server-only) for marketplace storage, Bazaar account profiles and the admin console, an AI source (`OMNIROUTE_URL` pointing at a public OmniRoute, `OPENCODE_API_KEY`, or an `OPENAI_COMPAT_*` provider such as Groq), a random `PRO_TOKEN_SECRET`, and `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (test keys) for payments. `scripts/vercel-env.sh` pushes the server values from `.env.local` without printing them.
3. In Firebase console → Authentication → Sign-in method enable **Email/Password** and **Google**. In Authentication → Settings → Authorized domains add your Vercel domain (`localhost` is there by default). Confirmation and password-reset emails use Firebase's action links; set the action URL in the email templates to your site.
4. In Firebase console → Firestore Database create the database (Native mode). Keep the rules default-deny (no client read/write): the browser signs in with Firebase Auth only and never talks to Firestore; the server's service account is the only reader/writer. Without the server credentials the marketplace falls back to memory on Vercel and resets on cold starts.
5. Redeploy. Open the site on a phone and use **Add to Home screen** — it installs as an app (PWA) with offline start-up and reminder notifications.

`/api` has a per-IP rate limit (`AI_RATE_LIMIT`, default 30 AI calls / 10 min) and rejects calls from other websites. Serverless functions keep the limit per warm instance, so for a large public launch put a shared store (e.g. Upstash Redis) behind it.

## Run the marketplace as its own server

Kisaan Bazaar (buyer app + marketplace API) runs on its own port and the farmer/seller app connects to it:

```bash
npm run build                # once, and after code changes
npm run market               # http://localhost:8790 → buyer app + /api/market
npm run dev                  # farmer/seller app; .env.local has VITE_MARKET_API_URL=http://localhost:8790/api/market and KISAANSATHI_MARKET=off
```

A listing made in Seller Studio appears instantly for buyers on :8790. For phones on the same Wi-Fi, set `VITE_MARKET_API_URL=http://<your-LAN-IP>:8790/api/market` before `npm run build`. On Vercel both live in one deployment — leave `VITE_MARKET_API_URL` empty and the app uses its own `/api/market` (with Firestore storage when the Firebase server credentials are set, otherwise in-memory).

**Who sees what:** household (retail) buyers see only farms within **20 km** of their delivery location; wholesale buyers (10 quintal or more) see every verified farm whose stock can fill a wholesale order, because truck delivery makes distance viable. The server enforces this at checkout too. The built-in sample farms are off unless `MARKET_SAMPLE_FARMS=on`.

## Run it locally

On Windows, double-click **`start-kisaansathi.bat`**. Or:

```bash
npm install
cp .env.example .env.local   # optional keys
npm run dev                  # http://localhost:5180 (app + /api in one process)
```

Production build on your own server: `npm run build && npm start` (http://localhost:8787). Requires Node 22.18+.

## Configuration

See `.env.example` for every variable. AI keys, the Razorpay secret and the Firebase service account are read only by the server (`server/`) and are never bundled into the browser. Only the public Firebase web config (`VITE_FIREBASE_*`) and other `VITE_` values reach the client. Configured AI providers are tried in order (OmniRoute → OpenCode Zen with a key → OpenAI-compatible); if all fail the app falls back to on-device and rule-based answers, so every screen keeps working offline. Without the `VITE_FIREBASE_*` keys the app runs guest-only and Bazaar accounts are unavailable (the e2e tests use this mode).

**Accounts (Firebase Auth):** email/password and Google sign-in. New email accounts must confirm their address before the farmer app or Kisaan Bazaar unlocks; Bazaar account profiles (`user_profiles/{uid}`) and the marketplace store (`kb_*`, big documents chunked into `kb_chunks`) live in Firestore and are reached only through the server. `/admin` signs in with Firebase and lets in only verified accounts listed in `ADMIN_EMAILS`.

## Android

```bash
npm run build && npx cap sync android
cd android && gradlew.bat assembleDebug      # android/app/build/outputs/apk/debug/app-debug.apk
```

Set `VITE_API_BASE_URL` to your Vercel URL before building so the phone uses your server (AI chain + payments). Reminders use Android's native scheduled notifications (`@capacitor/local-notifications`), so they arrive even when the app is closed.

The finished APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`; rename it `KisaanSathi.apk` before sharing.

## Tests

```bash
npm run typecheck
npm run test:e2e             # Playwright, uses your installed Chrome
```

## Project layout

```
server/              /api middleware (AI chain, Razorpay, rate limit), Node server, Vercel entry
scripts/             build-vercel.mjs (Build Output API)
src/lib/             models & data: crops, fertilizer, tasks, insurance, land, notify, payments, weather, market, schemes, vision, bot, i18n
src/components/      shell, bot, land converter, location picker, UI kit
src/views/           one file per section (+ Onboarding, Insurance, Plans)
public/              PWA manifest, service worker, icons
tests/               Playwright end-to-end tests
```
