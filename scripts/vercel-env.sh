#!/usr/bin/env bash
# Copies the production keys from .env.local into the linked Vercel project (production environment).
# Values are piped, never printed. Local-only settings (localhost OmniRoute, separate market server) are skipped:
# on Vercel the one /api function serves the marketplace on the same origin.
set -euo pipefail
cd "$(dirname "$0")/.."
VERCEL="npx --yes vercel@48.1.0"
KEYS=(VITE_FIREBASE_API_KEY VITE_FIREBASE_AUTH_DOMAIN VITE_FIREBASE_PROJECT_ID VITE_FIREBASE_STORAGE_BUCKET VITE_FIREBASE_MESSAGING_SENDER_ID VITE_FIREBASE_APP_ID
      FIREBASE_PROJECT_ID FIREBASE_SERVICE_ACCOUNT
      RAZORPAY_KEY_ID RAZORPAY_KEY_SECRET PRO_TOKEN_SECRET ADMIN_EMAILS GEMINI_API_KEY GEMINI_MODELS GROQ_API_KEY GROQ_MODEL GROQ_VISION_MODEL
      OPENCODE_API_KEY OPENCODE_MODELS
      OPENAI_COMPAT_URL OPENAI_COMPAT_KEY OPENAI_COMPAT_MODEL OPENAI_COMPAT_NAME OMNIROUTE_URL OMNIROUTE_API_KEY
      OMNIROUTE_MODEL OMNIROUTE_VISION_MODEL VITE_DATA_GOV_API_KEY VITE_PLANTNET_API_KEY)
for key in "${KEYS[@]}"; do
  value=$(grep -E "^${key}=" .env.local | tail -1 | cut -d= -f2- || true)
  if [[ -z "$value" || "$value" == PASTE_* ]]; then echo "skip  $key (not set)"; continue; fi
  $VERCEL env rm "$key" production --yes >/dev/null 2>&1 || true
  printf '%s' "$value" | $VERCEL env add "$key" production >/dev/null
  echo "added $key"
done
