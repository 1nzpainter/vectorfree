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

## Resilience: what happens during a DB outage

The webhook handler is designed to **never return 4xx for a DB error** —
Stripe retries only help when the server is down, not when the DB is down.

Instead, the handler follows this layered recovery strategy:

```
Stripe delivers event
  └─ Signature verified (processWebhook)
       └─ Token crediting attempted (_creditTokens)
            ├─ Success → tokens credited, respond 200
            └─ Failure (DB down)
                 └─ Queue event in pending_webhook_events
                      ├─ Success → event queued, respond 200
                      └─ Failure (DB fully down)
                           └─ CRITICAL log with full payload, respond 200
                              (recover manually via Stripe Dashboard)
```

On every server startup — and every **5 minutes** thereafter — the
reconciliation job (`replayPendingWebhookEvents`) automatically retries all
queued events. Rows are deleted on success. After **10 failed attempts** the
row is kept and a `CRITICAL` log is emitted for manual intervention.

### Applying the DB migration

Before deploying, run the migration to create the queue table:

```sql
-- lib/db/migrations/0002_pending_webhook_events.sql
CREATE TABLE IF NOT EXISTS pending_webhook_events (
  id              SERIAL PRIMARY KEY,
  stripe_event_id TEXT        NOT NULL UNIQUE,
  payload         TEXT        NOT NULL,
  attempts        INTEGER     NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ,
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
```

Or run with psql:

```bash
psql "$DATABASE_URL" -f lib/db/migrations/0002_pending_webhook_events.sql
```

### Inspecting the queue

```sql
-- Show all pending events
SELECT id, stripe_event_id, attempts, last_error, created_at
FROM pending_webhook_events
ORDER BY created_at DESC;

-- Remove a successfully resolved event manually
DELETE FROM pending_webhook_events WHERE stripe_event_id = 'evt_xxx';
```

---

## Pre-flight checks

### 1 — Confirm the webhook secret is present

Look for this line in the server startup logs:

```
STRIPE_WEBHOOK_SECRET: <present>
```

If you see `<missing>` instead, the server will reject all webhook calls with
`400 Webhook signature verification failed`. Fix it before proceeding:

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
| `Webhook signature verification failed` | `STRIPE_WEBHOOK_SECRET` mismatch |
| `Token crediting failed — queueing for replay` | DB hiccup; event queued ✓ |
| `CRITICAL: failed to queue webhook event` | DB fully unavailable; recover manually |

A successful run looks like:

```
[INFO] Tokens credited  { stripeEventId: "evt_...", userId: "...", tokenCount: 5 }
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
| `400 Webhook signature verification failed` | Bad signature | `STRIPE_WEBHOOK_SECRET` does not match the Stripe Dashboard value |
| `200` but tokens not credited | DB was down at delivery | Check `pending_webhook_events` table; reconciliation job will retry automatically |
| `CRITICAL: failed to queue webhook event` | DB fully down at delivery | Credit tokens manually: find the `rawPayload` in logs, extract `userId` and `tokenCount`, run `UPDATE users SET token_balance = token_balance + N WHERE clerk_user_id = '...'` |
| `CRITICAL: pending webhook event exceeded max replay attempts` | DB issue persisted for >10 replay cycles | Fix DB, delete the row from `pending_webhook_events`, then credit manually |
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
