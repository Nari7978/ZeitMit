#!/usr/bin/env bash
# Runs the click-through test the way CI does: a local API with demo data, the app's web build and the admin panel
# built against it, both served, then e2e/smoke.mjs. Nothing here touches production.
# Expects `npm ci` done in backend/, admin/, mobile/ and the repo root, and Playwright's Chromium installed.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/.e2e"
mkdir -p "$OUT"
PIDS=()
cleanup() { for p in "${PIDS[@]}"; do kill "$p" 2>/dev/null || true; done; }
trap cleanup EXIT

# 1) Local API: throwaway signing key, on-screen login codes, demo companions.
cd "$ROOT/backend"
[ -f .dev.vars ] || printf 'JWT_SECRET=local-dev-secret-change-me\nDEV_LOGIN_CODES=true\nDATA_KEY=local-dev-data-key-change-me-0123456789\n' > .dev.vars
npx wrangler d1 migrations apply zeitmit --local > "$OUT/migrate.log" 2>&1 || { echo "::error::Local migrations failed"; cat "$OUT/migrate.log"; exit 1; }
COUNT=$(npx wrangler d1 execute DB --local --json --command "SELECT COUNT(*) AS n FROM companions" 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s)[0].results[0].n)}catch{console.log(0)}})")
[ "$COUNT" != "0" ] || npm run -s seed:demo:local > /dev/null
npx wrangler dev --port 8787 --local > "$OUT/api.log" 2>&1 &
PIDS+=($!)

# 2) The two builds, pointed at the local API (while the API starts).
cd "$ROOT/admin"
VITE_API_URL=http://localhost:8787 npx vite build --outDir "$OUT/admin" --emptyOutDir > "$OUT/admin-build.log" 2>&1 || { echo "::error::Admin build failed"; tail -30 "$OUT/admin-build.log"; exit 1; }
cd "$ROOT/mobile"
EXPO_NO_TELEMETRY=1 EXPO_PUBLIC_API_URL=http://localhost:8787 npx expo export -p web --output-dir "$OUT/web" > "$OUT/web-build.log" 2>&1 || { echo "::error::App web build failed"; tail -30 "$OUT/web-build.log"; exit 1; }

# 3) Serve them and wait for everything.
node "$ROOT/e2e/serve.mjs" "$OUT/web" 8083 > /dev/null 2>&1 &
PIDS+=($!)
node "$ROOT/e2e/serve.mjs" "$OUT/admin" 8084 > /dev/null 2>&1 &
PIDS+=($!)
for i in $(seq 1 120); do curl -s -m 1 localhost:8787/ | grep -q zeitmit-api && break; sleep 1; done
curl -s -m 2 localhost:8787/ | grep -q zeitmit-api || { echo "::error::The local API didn't start"; tail -40 "$OUT/api.log"; exit 1; }
for port in 8083 8084; do
  for i in $(seq 1 30); do curl -s -m 1 -o /dev/null "localhost:$port/" && break; sleep 1; done
done

# 4) The test.
cd "$ROOT"
node e2e/smoke.mjs
