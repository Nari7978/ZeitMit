#!/usr/bin/env bash
# Checks the Stripe calls behind companion payouts with the Stripe key in STRIPE_SECRET_KEY: makes a recipient account
# (Accounts v2, as src/lib/stripe.ts does), an onboarding link, reads its status, then closes the account again.
# Test keys only: with a live key, or none, it only says so. The key goes to curl on stdin and is never printed.
# Used by the deploy (backend.yml) and by the "Stripe Connect check" workflow. Usage: bash scripts/stripe-connect-check.sh [mode]
set -u
cd "$(dirname "$0")/.."
MODE="${1:-on}"
case "${STRIPE_SECRET_KEY:-}" in
  sk_test_*|rk_test_*) ;;
  "") echo "::notice::Stripe Connect: $MODE, but there's no Stripe key, so payouts through Stripe are simulated."; exit 0 ;;
  *) echo "::notice::Stripe Connect: $MODE (live key: not checked here)"; exit 0 ;;
esac
VERSION=$(sed -nE "s/^export const STRIPE_V2_VERSION = '([^']+)'.*/\1/p" src/lib/stripe.ts)
# req METHOD PATH [JSON] → the answer's body, then its HTTP status on the last line.
req() {
  printf 'header = "Authorization: Bearer %s"\nheader = "Stripe-Version: %s"\n' "$STRIPE_SECRET_KEY" "$VERSION" |
    curl -s -m 30 -K - -X "$1" -H 'Content-Type: application/json' ${3:+--data "$3"} -w '\n%{http_code}' "https://api.stripe.com$2"
}
# field OUTPUT PATH → one field of the answer ("" if missing); problem OUTPUT → "HTTP code: Stripe's message", or nothing if fine.
field() { printf '%s' "$1" | sed '$d' | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{try{console.log(process.argv[1].split('.').reduce((a,k)=>a==null?a:a[k],JSON.parse(s))??'')}catch{console.log('')}})" "$2"; }
problem() { local code; code=$(printf '%s' "$1" | tail -n1); case "$code" in 2*) ;; *) echo "HTTP $code: $(field "$1" error.message)";; esac; }

OUT=$(req POST /v2/core/accounts '{"contact_email":"deploy-check@example.com","display_name":"ZeitMit check","identity":{"country":"de","entity_type":"individual"},"configuration":{"recipient":{"capabilities":{"stripe_balance":{"stripe_transfers":{"requested":true}}}}},"defaults":{"responsibilities":{"fees_collector":"application","losses_collector":"application"}},"dashboard":"express","include":["configuration.recipient","requirements"],"metadata":{"purpose":"deploy-check"}}')
ACCT=$(field "$OUT" id)
if [ -z "$ACCT" ]; then
  echo "::warning::Stripe Connect isn't working: making a payout account failed ($(problem "$OUT")). Stripe dashboard (sandbox/test mode): Connect → Get started, as a marketplace."
  exit 0
fi
FAILED=""
OUT=$(req POST /v2/core/account_links '{"account":"'"$ACCT"'","use_case":{"type":"account_onboarding","account_onboarding":{"refresh_url":"https://zeitmit.pages.dev/","return_url":"https://zeitmit.pages.dev/"}}}')
[ -n "$(field "$OUT" url)" ] || FAILED="$FAILED onboarding link ($(problem "$OUT"));"
OUT=$(req GET "/v2/core/accounts/$ACCT?include=configuration.recipient&include=requirements")
STATUS=$(field "$OUT" configuration.recipient.capabilities.stripe_balance.stripe_transfers.status)
[ -n "$STATUS" ] || FAILED="$FAILED status ($(problem "$OUT"));"
OUT=$(req POST "/v2/core/accounts/$ACCT/close" '{"applied_configurations":["recipient"]}')
[ "$(field "$OUT" closed)" = "true" ] || echo "::warning::The test account $ACCT couldn't be closed ($(problem "$OUT")). It's only in the sandbox; you can delete it in Stripe."
if [ -n "$FAILED" ]; then
  echo "::warning::Stripe Connect: payout accounts can be made, but these calls failed:$FAILED"
else
  echo "::notice::Stripe Connect works (sandbox/test mode, payouts: $MODE): payout account, onboarding link and status all answered (new account: $STATUS until onboarding is done)."
fi
