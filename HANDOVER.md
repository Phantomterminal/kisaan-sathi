# Kisaan Sathi — handover (12 Oct 2026)

## State
- React 19 + Vite app (`npm run dev`, port 5180) + Node server (`server/`), marketplace server `npm run market` (port 8790).
- Vercel: `npm run build:vercel` → `.vercel/output`. Tests: Playwright, 32 passing (run in batches; full run OOMs).
- Docs: `docs/ARCHITECTURE.md`, `docs/MARKETPLACE_API.md`, `README.md`.

## 30 Dec 2026 — Firebase migration (done)

- **Accounts + data moved from Supabase to Firebase** (project `kissan-sathi-40b85`): Firebase Auth for farmer login, Kisaan Bazaar accounts and `/admin` (email/password + Google); Firestore for the marketplace store, Bazaar buyer profiles (`user_profiles/{uid}`) and the admin audit log. The old Supabase project (`lryzgncrymxsooitisrk`) was gone (NXDOMAIN), so no old accounts or data were migrated; `supabase/` was removed.
- **Client:** `firebase` (auth only — the browser never talks to Firestore). New `src/lib/firebase.ts`, `src/components/GoogleButton.tsx`; rewrote `src/lib/auth.ts`, `src/App.tsx`, `src/views/Auth.tsx` (adds `VerifyEmailScreen`, drops the old recovery-hash screen), `src/market/auth.tsx`, `src/market/Account.tsx` (pending-email panel, Google), `src/admin/AdminApp.tsx` (Firebase login, `getIdToken()`). Unverified email accounts are signed in but gated behind the "confirm your email" screen until Firebase reports `emailVerified`; password reset goes through Firebase's hosted reset page.
- **Server:** new `server/firebase.ts` (service-account OAuth with `jose` + `node:crypto`, ID-token verification against Google's JWKS, Identity Toolkit REST, Firestore REST with inline docs up to 800 kB and `kb_chunks` chunking above that; a PATCH without an update mask replaces the field set so inline↔chunked switches cleanly), new `server/account-api.ts` (`GET/PUT /api/account/profile`, 64 KB cap, Bearer ID token), rewritten `server/admin-api.ts` (Firebase Auth admin; verified + not disabled + `ADMIN_EMAILS`; audit log in Firestore), `server/market-api.ts` store choice: Firestore → Vercel `/tmp` (memory) → `MARKET_DATA_FILE`. `server/security-headers.ts` CSP allows Firebase Auth / Google sign-in endpoints and frames. Removed `@supabase/supabase-js`; added `firebase@13.5.1` and `jose@6.3.1`.
- **Env:** six public `VITE_FIREBASE_*` web keys in `.env.local` and Vercel; server secret as `FIREBASE_SERVICE_ACCOUNT` (one-line JSON; alternatives `FIREBASE_SERVICE_ACCOUNT_FILE`, or `FIREBASE_PROJECT_ID` + `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY`). `scripts/vercel-env.sh`, `.env.example` and `src/vite-env.d.ts` updated; `playwright.config.ts` blanks all `VITE_FIREBASE_*` and `FIREBASE_*` so e2e stays offline (guest-only).
- **Verified:** `tsc` clean; production build + `build:vercel` Output clean (no secrets, no localhost URLs); live smoke against the real project: Firestore inline/chunked round-trips + overwrite switching + remove; `/api/account/profile` 401 without a token, GET/PUT round-trip, invalid buyer key ignored; `/api/admin/me` refuses non-admins; browser flow: farmer sign-up → verify gate → farm unlocked after confirm, session survives reload; Bazaar sign-up → pending panel → confirmed → account panel + profile saved in Firestore with the matching buyer key; admin console signs in and is refused as non-admin.
- **Playwright e2e (blank Firebase keys → guest-only offline mode):** 52 passed, 2 failed. The failures were the old "Sign-in screen" test (it expected the Supabase-era email form, which is hidden when Firebase keys are blank) and the pre-existing `marketplace.spec.ts` "Suggest slabs" MSP failure (same as before the migration). The sign-in test was rewritten for guest-only mode and `tests/firebase-auth.spec.ts` was added (password rules, error messages, account/admin APIs saying Firebase is not set up, market falling back to its file store) — those 4 tests pass.
- **Firebase Console (read through the API):** Email/Password enabled, Google provider enabled, authorized domains `localhost`, `kissan-sathi-40b85.firebaseapp.com`, `kissan-sathi-40b85.web.app`; Firestore reachable and its rules are default-deny (`allow read, write: if false` for all documents); improved email privacy on; `PASSWORD_RESET` oob links return a Firebase hosted action link (`kissan-sathi-40b85.firebaseapp.com/__/auth/action`, `mode=resetPassword`) and honour a `continueUrl`.
- **Still to do:** add the Vercel production domain under Firebase Auth → Authorized domains and set the action URL in the email templates; add the web + server env in Vercel and redeploy (`scripts/vercel-env.sh`); rebuild the Android assets (`android/app/src/main/assets/public` still holds the old Supabase bundle); `docs/Kisaan-Sathi.pptx` tech slide now says Firebase.

## Done this session
1. **AI chain** (`server/kisaansathi-api.ts` `providers()`): OmniRoute (`OMNIROUTE_URL` or `KISAANSATHI_OMNIROUTE=on`) → every OpenCode Zen model in turn
   (`OPENCODE_MODELS` comma list, else built-in free list; 25 s each) → OpenAI-compatible → OmniRoute last.
   ⚠ Zen refuses keyless calls from outside OpenCode ("FreeTierError"). Set `OPENCODE_API_KEY` in Vercel env or it will fall through.
   ⚠ OmniRoute is `localhost:20128` — not reachable from Vercel unless `OMNIROUTE_URL` points to a public URL.
2. **Crop photos**: seller can upload an optional photo in the listing editor (`src/views/Sell.tsx`, `shrinkPhoto` → 720 px JPEG data URL in `photoUrls`).
   No photo → `src/market/CropImage.tsx` shows the crop's Wikipedia lead photo (cached in localStorage), else a leaf icon. Used in Bazaar tiles/cart, Seller Studio, Sell list.
   Typecheck passes; not yet browser-tested / e2e-run.

## To do
- [x] **Small PPT** → `docs/Kisaan-Sathi.pptx` (10 slides, screenshots in docs/shots; regenerate with pptxgenjs) (plain, simple, ~6 slides): Problem → Kisaan Sathi (farmer AI app) → Kisaan Bazaar (direct farm-to-buyer, 20 km retail / 10 qtl+ wholesale, negotiation) → Seller mode + KYC → Tech (React, Node, Supabase, AI fallback chain) → Business model / next steps.
- [x] Run tests in batches — **40 passing** (32 existing + 8 new in `tests/escrow.spec.ts`); `npm run build:vercel` OK.
- [x] **Handover logic implemented** from the user's handwritten note (seller / buyer / wholesale buyer). See "Escrow & handover" below.
- [x] NEW Supabase project `lryzgncrymxsooitisrk` (migration run, kb_documents verified) + Vercel project `kisaan-sathi`
      → https://kisaan-sathi-alpha.vercel.app. Env pushed with `scripts/vercel-env.sh` (never prints values).
      Still open: Supabase Auth → URL Configuration → Site URL must be the Vercel URL; an online AI key (`OPENCODE_API_KEY`
      or `OPENAI_COMPAT_*`) for AI on Vercel.
- [ ] APK: needs Android SDK (license acceptance pending) or friend builds on Windows.
- Deferred by user: platform margin on negotiated deals.

## Escrow & handover (12 Oct, from the user's note)

Money is no longer paid straight to the farmer. `Order` now carries `escrow`,
`handover` and `inspection` (`src/market/types.ts`), settled by `settleEscrow()`
in `src/market/engine.ts`:

- **Held** from the moment the order is placed; the 24 h release clock starts
  only when the buyer actually has the goods (`ESCROW_HOLD_HOURS`).
- **Wholesale waits for inspection.** A required inspection blocks release
  indefinitely (`escrow.blockedBy = "inspection"`); passing it starts the 24 h
  clock *from the inspection*, failing it refunds the buyer.
- Cancelled → refunded. Settled money never moves again.
- Orders written before this change are backfilled as `held`, not `undefined`.

New API (engine, HTTP and live client): `recordHandover(orderId, {by, photoUrl})`
and `recordInspection(orderId, {passed, note})` →
`POST /orders/:id/handover` and `POST /orders/:id/inspection`.

UI: buyer sees the escrow countdown, the **pickup code** (previously shown for
home delivery only), a photo capture at handover and the wholesale inspect /
reject actions (`HandoverPanel` in `src/market/Bazaar.tsx`). Farmer gets a
handover-photo button and a payout-state chip (`OrderActions` in
`src/seller/SellerApp.tsx`). `shrinkPhoto` moved to `src/market/photo.ts` so both
sides share it. Listing editor shows the mandi **±10% price band**
(`priceBand` / `bandPosition` in `src/market/pricing.ts`).

Still from the note, not built: wholesale **A institutional / B individual** is a
`Buyer.wholesaleKind` field with no checkout UI yet, and `delivery.logistics`
("self" vs "partner") is stored but not yet selectable at checkout.

## Aadhaar verification (12 Oct)

No UIDAI-registered **AUA/KUA** licence yet, so e-KYC cannot be real. The OTP was
a fixed `123456`; it is now **generated per attempt and shown on screen** inside a
"Simulated verification" notice that states plainly that we are not connected to
UIDAI and that only the last 4 digits are stored. The check itself is real (the
typed code must match the generated one), so the step is a visible simulation
rather than a magic constant. The Aadhaar **Verhoeff checksum is genuine** either
way. `tests/marketplace.spec.ts` and `tests/seller-mode.spec.ts` read the code
from `data-testid="demo-otp"` instead of assuming one.

Swap for the real thing when the AUA licence lands: replace the `demoOtp` branch
in `verifyAadhaar` (`src/views/Sell.tsx`) with the partner's send-OTP / verify-OTP
calls. Nothing else changes — `kyc.ts` already masks and stores only what is safe.

## Bazaar UI — quick-commerce layout (12 Oct)

Reshaped the buyer app to read like Blinkit / Zepto / Instamart / JioMart rather
than a dashboard. All in `src/market/Bazaar.tsx`:

- **Header is location-first** — the delivery location sits next to the logo with
  the basket on the right; the big hero block is gone, replaced by a slim strip
  carrying the headline, the radius/commission promise and the
  Household ⇄ Wholesale toggle.
- **Search is a full-width sticky bar** under the header on the catalogue page.
- **Category rail** of rounded image tiles that scrolls horizontally, instead of
  the old pill row.
- **Denser grid** — 2 columns on mobile up to 5 on xl (was 2→4), with a compact
  `ProductCard`: picture, freshness and organic badges overlaid, crop name,
  minimum quantity, farmer + distance, price, and the bulk slab price when the
  farmer set one.
- **`AddControl`** is the q-commerce signature: a flat ADD button that becomes an
  inline −/+ stepper once the item is in the basket, so quantity never needs the
  product page. Dropping to zero removes the line and restores ADD. Wholesale
  keeps its "Bulk" route — those orders are negotiated, not tapped.
- **Floating basket bar** (`CartBar`) with item count and running total, hidden
  on the basket and checkout screens.

No fake MRP strike-throughs: the only "was/now" shown is the farmer's own bulk
slab, which is a real price. Accessible names (`Search the bazaar`,
`Basket (n)`, the buyer-type radios, product links) were kept so the existing
Playwright selectors still resolve.

## Rules from the user
- No Gemini. 2D animations. No Agrimantra traces. No hardcoded fake data. Hackathon: CodeX 3.0.
- Be honest about history: project is built on the team's earlier codebase (organisers approved); git history was not copied. Never deny this.

## Sathi Call voice + payments (12 Oct, later)

- **Voice input**: browser Web Speech API (as originally). It needs Google Chrome/Edge online; Chromium/Brave/Electron show
  "could not reach the speech service". Android uses the native plugin. (An on-device Whisper fallback was tried and removed at the user's request.)
- **Sathi Call overlay** (`src/components/call.tsx`): its Tailwind gradient class was never generated, so the overlay was
  transparent and overlapped the page. Now a forced-dark, blurred backdrop (`data-theme="dark"`, z-95).
- **Razorpay test keys** are in `.env.local` (`RAZORPAY_KEY_ID`/`RAZORPAY_KEY_SECRET`, server only). Verified: order create,
  HMAC verify OK, forged signature rejected. Add the same two vars in Vercel env.
- **Mandi prices:** data.gov.in Agmarknet resource `9ef84268-d588-465a-a308-a864a43d0070` (`src/lib/market.ts`) uses the public
  sample key (10 rows/call). Register a free key at data.gov.in → set `VITE_DATA_GOV_API_KEY` (better: proxy via server).

## Security pass + AI chain (12 Oct, morning)
- Full 20-point checklist in `docs/SECURITY.md`. Main fixes: buyer keys (orders/offers no longer readable by phone number),
  signed Razorpay proof for prepaid marketplace orders, server-side allow-list validation (`server/market-validate.ts`),
  floor price hidden from buyers, CSP/HSTS/X-Frame headers (`server/security-headers.ts`), rate limits for market + pay,
  crash-proof static server, login hardening (8+ char passwords, neutral sign-up message, cool-down, honeypot).
- Bugs fixed: header overflow on 320–412 px phones; Seller Studio polling 404s before a seller exists; Razorpay
  risk script blocked by CSP; UPI shown first in checkout (`UPI_FIRST` in `src/lib/payments.ts`).
- AI: **Claude removed** (code + `@anthropic-ai/sdk`). Order is now OmniRoute (`OMNIROUTE_MODEL` = Nemotron 3 Super → Nemotron 3.5 Lightning → auto, tested 12 Oct: ~4–8 s, good Hindi, set in
  `.env.local`) → OpenCode Zen models → OpenAI-compatible. OmniRoute has Mistral + OpenRouter keys connected; it must be
  running (`localhost:20128`) — not reachable from Vercel unless exposed and `OMNIROUTE_URL` set.
- Razorpay UPI missing in test checkout: not our code; Razorpay shows UPI on phones / after account activation.
- OmniRoute start command on this laptop: `~/.npm/_npx/44b85dff014d9ceb/node_modules/.bin/omniroute` (port 20128). Vision models via OmniRoute were all rate-limited on 12 Oct → Crop Scan falls back; own trained model recommended.

## Own leaf-disease model (12 Oct)
- Trained on free Colab T4 GPU with `ml/train.py` (see `ml/README.md`): PlantVillage 38 classes, MobileNetV3-Large frozen
  features + trained head. **Validation 98.71%, held-out test 98.88%** (test used once; best epoch picked on a 10% validation split).
  Lab photos → field accuracy is lower; app only trusts it at ≥70% (≥85% auto-detect), else AI chain.
- Files: `public/models/leaf-disease.onnx` (17 MB, sha256 4e46ccad7d34fae0…) + `.json`. Runtime: onnxruntime-web 1.29
  (`src/lib/leaf-model.ts`), wasm copied to `public/ort/` by `scripts/copy-ort.mjs` (runs in `npm run dev`/`build`). ~50 ms/photo.
- Verified in-app: tomato/potato late blight, maize rust, healthy tomato all correct (84–95%).
- Today's note also done: Schemes/Insurance translations, planner crop search (+10 crops), acres only, map pickers.
- Test fix still to apply: `tests/features.spec.ts` onboarding test expects guntha units (now acres only).
- 12 Oct: photo AI order = Nemotron 3 Nano Omni → Dots 3 Note → Gemma 4 31B → Mistral Small (all via OmniRoute, free). Tested: paddy leaf → rice, bacterial leaf blight, 34 s. OpenCode free tier refuses outside OpenCode even via OmniRoute (needs paid OPENCODE_API_KEY). Free-scan quota now counts only successful diagnoses.

## NEXT (in progress when usage ran out, 12 Oct ~10:30)
- Multi-crop model: `ml/train_multi.py` (sha256 95c7f104…) adds rice, sugarcane, cotton, soybean, groundnut, mango, chilli
  (Hugging Face, Project-AgML / WaruniSHA) to PlantVillage. NOT yet run. Run on Colab next to train.py with pv/features.npz:
  `!python -u train_multi.py --plantvillage pv --cache extra --out out` → download out/leaf-disease.* → public/models/.
  Then `src/lib/leaf-model.ts` LEAF_CLASSES must be rebuilt from the json class names (currently index-ordered 38 classes)
  with crop/Hindi/condition metadata for the new classes. No usable wheat dataset found.
- Fix tests/features.spec.ts onboarding test (acres only), run all tests, rebuild, restart market server (8790), re-zip.

## Model v2 installed (12 Oct, 15:05)
- `public/models/leaf-disease.onnx` + `.json`: 80 classes, test 95.9% (PlantVillage 97.3%, Indian crops 92.8%). Trained on Colab
  with `ml/train_multi.py` (sha e2d222d1…). Colab free GPU sessions now cap at ~50 min; full run took 47.5 min.
- Skipped: groundnut (labels are "0"–"4" text; map by README order), chilli (label mismatch) — next run can add them.
- `src/lib/leaf-model.ts` reads class names from the json (FIELD_CLASSES has Hindi + treatments for new classes).
- Bug fixes this round: service worker now caches model + ORT + theme.js (real offline Crop Scan), model URL versioned,
  Hindi labels on Schemes/Insurance/Planner badges & selects, Insurance no longer shows "गेहूं" for unknown crops.
- Gap: Kisaan Bazaar buyer screens have no Hindi.

## Weed-ID model + cache bug (12 Oct, 15:55)
- `public/models/weed-id.onnx/.json` (26 weeds, test 91.1%) from `ml/train_weeds.py` on Colab. `classifyWeed()` in
  `src/lib/leaf-model.ts`; Weed ID mode uses it first (`fromWeedModel` in `src/lib/vision.ts`).
- Fixed: Node server sent index.html without Cache-Control, so browsers kept a stale page pointing at old build assets
  after an update. Now `no-cache` for everything except hashed /assets. SW cache bumped to v3; all /models/*.json fresh.

## Review fixes (12 Oct, 17:00) — from an external review (kisaan-sathi-ISSUES.md)
- KS-01: the shared zip contained `.env.local`. Zip now ONLY via `scripts/make-zip.sh` (refuses to finish if any .env file is
  inside). `PRO_TOKEN_SECRET` now has its own random value (local + Vercel). Razorpay test keys should be rotated by the owner.
- KS-02: `android/` re-synced after the build (`npx cap sync android`).
- KS-03/KS-08: README AI chain and port fixed; dev port pinned to 5180 in vite.config.ts.
- KS-04: Kisaan Bazaar is English/Hindi (`src/market/i18n.ts`), toggle in its header. KS-12: wholesale buyer type + truck choice at checkout.
- KS-05: the model's own class list decides which crops it is loaded for (`modelDiagnoses`); groundnut/chilli no longer load it for nothing.
- KS-06: classes under 80% test accuracy say so in the scan result. Pitch the split numbers (97.3% / 92.8%), not 95.9%.
- KS-07: no 31 MB model download on Data Saver / 2G (`modelDownloadAllowed`).
- Not changed: KS-09 (Aadhaar OTP is simulated, shown on screen), KS-10 (dev-only npm advisories; don't `audit fix --force`).
- Verified 12 Oct 18:00: `tsc` clean; Playwright 43/43 (one file at a time, `--workers=1`: app 17, features 9, mobile 1,
  bazaar 3, marketplace 1, seller-mode 1, escrow 11). Full parallel runs freeze this 7 GB laptop — don't.
- Tests now blank `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` (playwright.config.ts) and vite.config.ts respects an explicitly
  empty variable, so e2e runs never write into the real Supabase project.
- Android: `VITE_API_BASE_URL=https://kisaan-sathi-alpha.vercel.app VITE_MARKET_API_URL=https://kisaan-sathi-alpha.vercel.app/api/market npm run build && npx cap sync android`
  (a plain local build would bake in localhost:8790). allowBackup=false. APK still needs the Android SDK.
- Security (other session): X-Forwarded-For trusted only on Vercel / TRUST_PROXY=on; escrow settles for cancelled and
  delivered orders; inspection only once packed/delivered. See docs/SECURITY.md.
- Deployed: https://kisaan-sathi-alpha.vercel.app (Vercel env has TRUST_PROXY=on and its own PRO_TOKEN_SECRET).
