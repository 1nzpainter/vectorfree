# Stripe Webhook Runbook

End-to-end guide to verify that a real Stripe `checkout.session.completed`
event reaches the server and credits tokens before going live.

---

## How the webhook is configured

On every server startup, `index.ts` calls
`stripeSync.findOrCreateManagedWebhook(webhookUrl)`.  
That call:

1. Registers `https://<REPLIT_DOMAINS>/api/stripe/webhook` with Stripe if it
   does not already exist.
2. Rotates the signing secret and writes it back to the connector (or, when
   `STRIPE_WEBHOOK_SECRET` is set as an environment secret, uses that value
   and **does not** auto-rotate it).

Server logs will show either:

```
Stripe webhook configured    ← success
```

or an error line if Stripe credentials are missing.

---

## Pre-flight checks

### 1 — Confirm the webhook secret is present

Look for this line in the server startup logs:

```
STRIPE_WEBHOOK_SECRET: <present>
```

If you see `<missing>` instead, the server will reject all webhook calls with
`400 Webhook processing error`. Fix it before proceeding:

- **Using Replit Secrets:** add `STRIPE_WEBHOOK_SECRET` in the Secrets tab.
  Copy the value from the Stripe Dashboard → Developers → Webhooks →
  *your endpoint* → Signing secret.
- **Using the Replit Stripe connector:** the secret is fetched automatically;
  restart the server and check logs again.

### 2 — Confirm the endpoint URL matches

In the Stripe Dashboard (test mode):

1. Go to **Developers → Webhooks**.
2. Find the endpoint URL — it must be
   `https://<your-domain>/api/stripe/webhook`.
3. The domain must match `REPLIT_DOMAINS` (shown in server startup logs).

---

## Smoke-test: fire a real test event

### Option A — Stripe CLI (recommended)

```bash
# Install once: https://stripe.com/docs/stripe-cli#install
stripe login

# Run the smoke test (server must be running at $PORT)
bash artifacts/api-server/scripts/webhook-smoke-test.sh

# Or target a specific deployment:
WEBHOOK_URL=https://your-domain.replit.app/api/stripe/webhook \
  bash artifacts/api-server/scripts/webhook-smoke-test.sh
```

The script probes `GET /api/healthz` to confirm the server is up before triggering the event.

What to look for in the **API server logs**:

| Log line | Meaning |
|---|---|
| `POST /api/stripe/webhook 200` | Event received and verified ✓ |
| `Webhook error` with "No signatures found" | `STRIPE_WEBHOOK_SECRET` mismatch |
| `Webhook error` with "Timestamp too old" | Clock skew; re-run immediately |
| `POST /api/stripe/webhook 400` | Signature check failed or handler crashed |

A successful run looks like:

```
[INFO] POST /api/stripe/webhook 200
```

### Option B — Stripe Dashboard

1. Open **Developers → Webhooks → your endpoint → Send test event**.
2. Select `checkout.session.completed`.
3. Click **Send test event**.
4. The Dashboard shows the delivery attempt and server response code.

---

## Verify tokens were credited

After a successful event delivery, query the database:

```sql
SELECT clerk_user_id, token_balance
FROM users
WHERE clerk_user_id = 'smoke_test_user';
```

The `token_balance` column must have increased by the `tokenCount` in the
event metadata (`1` for the smoke-test script, higher for real purchases).

---

## Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `400 Missing stripe-signature` | Request missing `Stripe-Signature` header | Only Stripe (or the CLI) should call this endpoint directly |
| `400 Webhook processing error` | Bad signature | `STRIPE_WEBHOOK_SECRET` does not match the Stripe Dashboard value |
| `200` but tokens not credited | `userId` or `tokenCount` missing from session metadata | Check the Checkout session creation in `routes/checkout.ts` |
| CLI error `No such event type` | Stripe CLI version too old | `stripe upgrade` |

---

## Keeping secrets in sync

`STRIPE_WEBHOOK_SECRET` must always match the signing secret shown in the
Stripe Dashboard for the registered endpoint.

- If you **rotate** the Stripe signing secret, update the environment secret
  immediately and restart the server.
- If you **delete and recreate** the webhook endpoint in Stripe, a new secret
  is issued — update it accordingly.
- When using `findOrCreateManagedWebhook`, the library manages rotation
  automatically; avoid manually editing the secret in the Dashboard to
  prevent drift.
