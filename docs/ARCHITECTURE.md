# Kisaan Sathi — how it works

A walkthrough for the team: what each part does, why it's built that way, and answers to questions the jury is likely to ask.

## 1. The problem and the product

Small and marginal farmers lose money in three places: **wrong inputs at the wrong time** (fertiliser, water, sprays), **selling through middlemen at mandi rates**, and **missing safety nets** (insurance, schemes). Kisaan Sathi is one app, in the farmer's language and by voice, that covers all three:

1. **Grow better** — Today's tasks, crop scan, fertiliser schedule, irrigation, weather, reminders.
2. **Sell better** — Mandi prices + **Kisaan Bazaar**, a direct farmer → buyer marketplace.
3. **Stay protected** — PMFBY insurance analyzer, scheme matcher.

## 2. Tech stack

| Layer | Choice | Why |
|---|---|---|
| UI | React 19 + TypeScript + Tailwind 4 (Vite) | Fast to build, typed end to end |
| Phone app | Capacitor 8 (Android) + installable PWA | One codebase for web and Android; native speech, notifications, file sharing |
| Server | Plain Node `http` handlers (`server/`) | Runs the same in `npm run dev`, `npm start` and as one Vercel function |
| Data | Firebase (Auth + Firestore) | Email/password and Google accounts, Bazaar account profiles and marketplace storage; Firestore rules are default-deny, the server's service account is the only reader/writer |
| AI | OmniRoute (ordered model list) → OpenCode Zen models → any OpenAI-compatible → offline rules | Fallback chain so a demo never dies on one provider |
| Maps | Leaflet + OpenStreetMap + OSRM routing | Free, no API keys |
| Payments | Razorpay Checkout + server-side signature check | UPI/RuPay/cards; secrets never in the browser |
| Tests | Playwright (end-to-end tests, desktop + mobile) | Clicks through every screen like a user |

## 3. Code map

```
src/views/          one screen each: Today, Scan, Yield, Irrigation, Climate, Market, Schemes,
                    Insurance, Sell, Planner, Assistant, Farm, Plans, Onboarding, Auth
src/components/     Shell (navigation), bot (chat), call (Sathi Call), land (unit converter), ui kit
src/lib/            the "brains" — pure functions, no UI:
  agent.ts          understands spoken/typed farm commands (Hindi/Hinglish/English) and acts
  fertilizer.ts     crop-wise NPK → urea/DAP/MOP kg, bags, dates, cost
  tasks.ts          dated task list per crop (feeds Today, Planner, reminders)
  insurance.ts      PMFBY premium/claim formulas
  land.ts           acre ⇄ bigha (state-specific) ⇄ guntha ⇄ kanal …
  notify.ts         reminders → Android notifications / web service worker
  ai-core.ts        AI prompts + JSON schemas, shared by server and app
  store.tsx         app state (farm profile, settings, plan, reminders)
src/market/         Kisaan Bazaar: types (contract), pricing, engine, KYC helpers, buyer UI, map
server/             kisaansathi-api.ts (AI, payments, rate limit), market-api.ts (marketplace), account-api.ts
                    (Bazaar profile), admin-api.ts (admin console), firebase.ts (service-account OAuth, ID-token
                    verification, Identity Toolkit + Firestore REST), index.ts, vercel.ts
tests/              Playwright tests
```

## 4. Key flows

**Sathi Call (voice agent).** Browser/Android speech recognition → text → `understand()` in `agent.ts` tries to recognise a command (reminder, sowing, fertiliser need, insurance claim, land conversion, price alert, task done). It normalises Devanagari digits and number words ("तीन बीघा" → "3 bigha"), finds the crop ("gehu" → Wheat), the unit and the date ("kal", "5 नवंबर"), then **runs the action on the farm** and speaks the answer. If it isn't a command, the question goes to the AI; the AI can also request actions by adding `[[do:{…}]]`, which go through the same validated executor. Every action has Undo.

**Fertiliser schedule.** `fertilizer.ts` holds the recommended N-P-K per hectare per crop and how nitrogen is split by crop stage. It converts to products: DAP covers phosphorus (and some nitrogen), MOP covers potash, urea covers the remaining nitrogen. Doses are scaled by the farmer's area and nudged by soil nutrient levels; bags and cost use subsidised MRP. `tasks.ts` turns these into dated tasks → Today card, calendar, notifications.

**Kisaan Bazaar.** All marketplace rules live once in `src/market/engine.ts` and run against a small document store. The browser runs it on localStorage (offline demo); the server runs it on Firestore, or a JSON file locally when Firebase server credentials are absent. Prices are always computed on the server from listing data — the client only sends ids and quantities. Sellers get a secret key on first save; every seller write must present it.

**Wholesale + negotiation.** `pricing.ts`: 10 quintal or more = wholesale = lowest slab. A wholesale buyer can offer a price; `negotiate()` answers instantly — accept near the ask, otherwise counter halfway, never below the farmer's floor price. The farmer sets the range once and never has to haggle.

**Farmer ⇄ Seller mode.** A slider in the header (`components/mode.tsx`) switches the whole app. Going to Seller plays a 2D SVG seed-to-tree animation (`components/growth.tsx`: roots draw with `pathLength`, trunk thickens, canopy springs in, fruit and ₹ coins appear), then `seller/SellerApp.tsx` boots with its own green theme: dashboard KPIs and 14-day sales chart, orders board, listings, deals (every negotiation round), payouts ledger (8% commission, T+1 settlement), demand insights from real orders within 150 km, and the live mandi comparison.

**Real reference data.** Crop prices are the official MSPs (Kharif 2026-27, Rabi 2027-28); fertiliser MRPs are government figures; buyer locations come from GPS / pincode / town search (OpenStreetMap); the Bazaar fair-price card uses live Agmarknet rates. Built-in demo farms are labelled "Sample farm".

**Payments.** The server creates the Razorpay order and verifies the HMAC signature (`order_id|payment_id`). Pro is a server-signed token, so editing browser storage can't unlock unlimited AI; the server also enforces 5 free AI scans per connection per day.

## 5. Technical decisions worth explaining

- **Offline first.** Every AI feature has a rule-based fallback; the marketplace falls back to on-device storage. Rural networks are unreliable.
- **One engine, three stores.** The same TypeScript rules run in the browser and on the server — no duplicated business logic.
- **Security.** AI keys, the Razorpay secret and the Firebase service account are server-only; the browser only gets the public Firebase web config. `/api` rejects other websites, verifies Firebase ID tokens on the server, rate-limits AI calls (30/10 min per IP), and never stores raw Aadhaar or bank numbers — only masked forms.
- **Accounts (Firebase).** Email/password and Google sign-in via Firebase Auth. The client never touches Firestore: Bazaar profiles go through `/api/account/profile` and the marketplace through `/api/market`, both on the server. New email accounts are signed in but gated behind a "confirm your email" screen until Firebase reports `emailVerified` (Google accounts arrive verified).
- **Local units.** Farmers think in bigha/guntha/kanal, and bigha differs by state, so every area input converts with the farm's state.
- **Honest data.** Estimates are labelled (mandi projections, insurance sum insured, sample farms, prototype OTP/penny-drop).

## 6. Likely jury questions

- *Is the AI diagnosis accurate?* — It uses vision models when connected (OmniRoute / OpenCode) with a structured JSON schema, shows a confidence score, and always pairs chemical advice with label/safety guidance and a KVK referral. Offline it falls back to colour screening and says so.
- *Where does the data come from?* — Weather: Open-Meteo / MET Norway; climate normals: NASA POWER; mandi: data.gov.in Agmarknet; schemes and PMFBY: published guidelines; fertiliser: ICAR/SAU package of practices.
- *How do you make money?* — Pro subscription (₹49/month, ₹149/season, ₹399/year), 8% marketplace commission from farmers' sales, and an FPO/dealer plan (₹20 per farmer per season, pilot).
- *How do you stop fake sellers or fake organic claims?* — Aadhaar e-KYC + bank verification before any listing goes live; organic is shown only as the exact claim (PGS/NPOP certificate number and expiry, or "natural, not certified").
- *What's real vs prototype?* — Real: all calculators, AI chain, IFSC lookup, Aadhaar checksum, Razorpay order/verify, marketplace backend, maps/routing, notifications. Prototype: Aadhaar OTP, penny-drop, rider movement.

## 7. Demo script (3 minutes)

1. **Today** in Hindi → this week's fertiliser task with bags and cost.
2. **Sathi Call** → say "3 बीघा गेहूं में कितना यूरिया लगेगा" then "कल सुबह 7 बजे यूरिया डालने की याद दिलाना" → reminder appears.
3. **Sell** → a verified farmer lists soybean with a price range.
4. **Kisaan Bazaar** → a trader buys 10 quintal, makes an offer, Kisaan Bazaar counters, deal → farm pickup.
5. Back to **Sell** → farmer marks it packed. Close on the fair-price card: farmer earns more than the mandi, buyer pays less than the shop.
