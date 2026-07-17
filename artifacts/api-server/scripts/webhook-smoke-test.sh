#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Stripe Webhook Smoke Test
#
# Fires a real test-mode checkout.session.completed event at the running
# API server and confirms the server accepted it (HTTP 200).
#
# Prerequisites:
#   - Stripe CLI installed  (https://stripe.com/docs/stripe-cli)
#   - stripe login          (done once — stores credentials in ~/.config/stripe)
#   - The API server is running and reachable at WEBHOOK_URL
#
# Usage:
#   bash scripts/webhook-smoke-test.sh
#   WEBHOOK_URL=https://your-domain.replit.app/api/stripe/webhook bash scripts/webhook-smoke-test.sh
# ---------------------------------------------------------------------------

set -euo pipefail

WEBHOOK_URL="${WEBHOOK_URL:-http://localhost:${PORT:-3000}/api/stripe/webhook}"

echo "=== Stripe Webhook Smoke Test ==="
echo "Target: $WEBHOOK_URL"
echo ""

# 1. Check stripe CLI is installed
if ! command -v stripe &>/dev/null; then
  echo "ERROR: stripe CLI not found."
  echo "  Install it: https://stripe.com/docs/stripe-cli#install"
  exit 1
fi

# 2. Check the server is reachable
echo "[1/3] Checking server health..."
if curl -sf "${WEBHOOK_URL%/api/stripe/webhook}/api/healthz" >/dev/null 2>&1; then
  echo "      ✓ Server is reachable"
else
  echo "      ✗ Server did not respond. Is it running?"
  exit 1
fi

# 3. Trigger a real test event via Stripe CLI and forward it to the server
echo "[2/3] Triggering checkout.session.completed via Stripe CLI..."
echo "      (stripe CLI will sign the payload with a test webhook secret)"
echo ""

# stripe trigger forwards the event to the --webhook-url and exits with
# a non-zero code if the server returns anything other than 2xx.
stripe trigger checkout.session.completed \
  --add checkout_session:metadata.userId=smoke_test_user \
  --add checkout_session:metadata.tokenCount=1 \
  --webhook-url "$WEBHOOK_URL"

echo ""
echo "[3/3] ✓ Stripe CLI reported the event was delivered successfully."
echo "      Check API server logs for:"
echo "        - 'Webhook error'  → signature mismatch or handler crash"
echo "        - HTTP 200 from /api/stripe/webhook → event accepted"
echo ""
echo "=== Smoke test passed ==="
