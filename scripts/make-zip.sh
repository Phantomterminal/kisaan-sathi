#!/usr/bin/env bash
# Builds the shareable project zip. Never includes .env files (real keys), node_modules or build output.
set -euo pipefail
cd "$(dirname "$0")/../.."
out="${1:-$HOME/Downloads/kisaan-sathi.zip}"
rm -f "$out"
zip -qr "$out" kisaan-sathi \
  -x 'kisaan-sathi/.env*' 'kisaan-sathi/node_modules/*' 'kisaan-sathi/dist/*' 'kisaan-sathi/.vercel/*' \
     'kisaan-sathi/test-results/*' 'kisaan-sathi/playwright-report/*' 'kisaan-sathi/.data/*' 'kisaan-sathi/public/ort/*' \
     'kisaan-sathi/android/build/*' 'kisaan-sathi/android/app/build/*' 'kisaan-sathi/android/.gradle/*' \
     'kisaan-sathi/*.zip' '*.tsbuildinfo'
zip -q "$out" kisaan-sathi/.env.example
if unzip -l "$out" | grep -E '\.env' | grep -v '\.env\.example'; then echo "ERROR: an env file got into the zip" >&2; rm -f "$out"; exit 1; fi
echo "$out ($(du -h "$out" | cut -f1)), no env files"
