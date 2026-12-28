#!/usr/bin/env bash
# Runs the engine check and the backend test suites against a local API with a fresh local database.
# Used by the deploy workflow before anything reaches production; also works on a developer machine
# (it reuses an API already running on port 8787).
set -u
cd "$(dirname "$0")/.."

# Local-only settings: a throwaway signing key and on-screen login codes. Never used in production.
if [ ! -f .dev.vars ]; then
  printf 'JWT_SECRET=local-dev-secret-change-me\nDEV_LOGIN_CODES=true\nDATA_KEY=local-dev-data-key-change-me-0123456789\n' > .dev.vars
fi

npx wrangler d1 migrations apply zeitmit --local > /tmp/zeitmit-migrate.log 2>&1 || { echo "::error::Local migrations failed"; cat /tmp/zeitmit-migrate.log; exit 1; }
if [ "$(npx wrangler d1 execute DB --local --json --command "SELECT COUNT(*) AS n FROM companions" 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(JSON.parse(s)[0].results[0].n)}catch{console.log(0)}})")" = "0" ]; then
  npm run -s seed:demo:local > /dev/null || { echo "::error::Demo data couldn't be loaded"; exit 1; }
fi

API=""
if ! curl -s -m 2 localhost:8787/ | grep -q zeitmit-api; then
  # Test settings: short video-date timers and pushes sent to the suites' own mock push service.
  npx wrangler dev --port 8787 --local --test-scheduled \
    --var CALL_WAIT_SECONDS:3 --var CALL_PAY_STEP_SECONDS:1 --var CALL_PING_GAP_SECONDS:2 \
    --var EXPO_PUSH_URL:http://localhost:8798/push --var STRIPE_CONNECT:on > /tmp/zeitmit-api.log 2>&1 &
  API=$!
  trap '[ -n "$API" ] && kill "$API" 2>/dev/null' EXIT
  for i in $(seq 1 120); do curl -s -m 1 localhost:8787/ | grep -q zeitmit-api && break; sleep 1; done
  curl -s -m 2 localhost:8787/ | grep -q zeitmit-api || { echo "::error::The local API didn't start"; tail -40 /tmp/zeitmit-api.log; exit 1; }
fi

FAILED=0
if ! npm run -s test:engine; then echo "::error::Engine check failed"; FAILED=$((FAILED + 1)); fi
for s in smoke local-flows slots reschedule feedback custom-dates meet-code video next-free kinds availability short-notice free-now call-screen admin-tools reminders arrivals support person security data-care connect jobs sos; do
  echo "::group::$s"
  if timeout 600 node "scripts/$s.mjs"; then
    echo "::endgroup::"
  else
    echo "::endgroup::"
    echo "::error::Test suite $s failed"
    FAILED=$((FAILED + 1))
  fi
done

if [ "$FAILED" -eq 0 ]; then
  echo "All backend checks passed"
else
  echo "$FAILED backend check(s) failed"
  [ -f /tmp/zeitmit-api.log ] && tail -60 /tmp/zeitmit-api.log
  exit 1
fi
