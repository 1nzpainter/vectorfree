import { runMigrations } from "stripe-replit-sync";
import { getStripeSync } from "./stripeClient";
import app from "./app";
import { logger } from "./lib/logger";
import { pool } from "@workspace/db";
import { seedArticles } from "./seed/seedArticles";
import { startBlogCron } from "./cron/blogGenerator";
import { startMonthlyCapResetCron } from "./cron/monthlyCapReset";

async function runAppMigrations() {
  const sql = `
    CREATE TABLE IF NOT EXISTS pending_webhook_events (
      id              SERIAL PRIMARY KEY,
      stripe_event_id TEXT        NOT NULL UNIQUE,
      payload         TEXT        NOT NULL,
      attempts        INTEGER     NOT NULL DEFAULT 0,
      last_attempt_at TIMESTAMPTZ,
      last_error      TEXT,
      created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Auto top-up: extend users table
    ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_payment_method_id    TEXT;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_topup_enabled          BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_topup_threshold        INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS auto_topup_amount           INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_spend_cap_cents     INTEGER;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_auto_spent_cents    INTEGER NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_auto_spent_reset_at DATE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS monthly_cap_notified_at     DATE;

    -- Auto top-up event log
    CREATE TABLE IF NOT EXISTS auto_topup_events (
      id                       SERIAL PRIMARY KEY,
      clerk_user_id            TEXT        NOT NULL REFERENCES users(clerk_user_id),
      amount_cents             INTEGER     NOT NULL,
      tokens_added             INTEGER     NOT NULL,
      status                   TEXT        NOT NULL,
      stripe_payment_intent_id TEXT,
      error_message            TEXT,
      idempotency_key          TEXT,
      created_at               TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    -- Backfill: add idempotency_key column to pre-existing tables
    ALTER TABLE auto_topup_events ADD COLUMN IF NOT EXISTS idempotency_key TEXT;

    -- Unique index on idempotency_key: serialises concurrent spend-triggered top-ups
    CREATE UNIQUE INDEX IF NOT EXISTS auto_topup_events_idempotency_key_unique
      ON auto_topup_events(idempotency_key)
      WHERE idempotency_key IS NOT NULL;

    CREATE UNIQUE INDEX IF NOT EXISTS auto_topup_events_pi_id_unique
      ON auto_topup_events(stripe_payment_intent_id)
      WHERE stripe_payment_intent_id IS NOT NULL;

    -- API keys for programmatic access
    CREATE TABLE IF NOT EXISTS api_keys (
      id            SERIAL PRIMARY KEY,
      clerk_user_id TEXT        NOT NULL,
      label         TEXT        NOT NULL,
      key_hash      TEXT        NOT NULL UNIQUE,
      key_prefix    TEXT        NOT NULL,
      created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_used_at  TIMESTAMPTZ
    );
  `;
  await pool.query(sql);
  logger.info("App migrations applied — pending_webhook_events + auto_topup + api_keys tables ready");
}

async function initStripe() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    logger.warn("DATABASE_URL not set — skipping Stripe initialisation");
    return;
  }

  try {
    logger.info("Running app schema migrations…");
    await runAppMigrations();

    logger.info("Running Stripe schema migrations…");
    await runMigrations({ databaseUrl, logger: { info: logger.info.bind(logger), warn: logger.warn.bind(logger), error: logger.error.bind(logger) } });
    logger.info("Stripe schema ready");

    const stripeSync = await getStripeSync();

    const webhookBaseUrl = `https://${process.env.REPLIT_DOMAINS?.split(",")[0]}`;
    const webhookUrl = `${webhookBaseUrl}/api/stripe/webhook`;
    await stripeSync.findOrCreateManagedWebhook(webhookUrl);

    // After findOrCreateManagedWebhook the secret may have been updated in the
    // connector. Re-read credentials so the log reflects the live value.
    const { getStripeCredentials } = await import("./stripeClient.js");
    const { webhookSecret } = await getStripeCredentials();
    const secretStatus = webhookSecret ? "<present>" : "<missing — webhook signature checks WILL fail>";
    logger.info({ webhookUrl, STRIPE_WEBHOOK_SECRET: secretStatus }, "Stripe webhook configured");

    // Backfill runs in background — don't block server startup
    stripeSync.syncBackfill()
      .then(() => logger.info("Stripe backfill complete"))
      .catch((err) => logger.error({ err }, "Stripe backfill error"));

  // Replay any webhook events that failed token-crediting during a previous
  // DB outage. Also schedule periodic replays every 5 minutes.
  const { WebhookHandlers } = await import("./webhookHandlers.js");
  WebhookHandlers.replayPendingWebhookEvents()
    .catch((err) => logger.error({ err }, "Initial webhook replay error"));
  setInterval(() => {
    WebhookHandlers.replayPendingWebhookEvents()
      .catch((err) => logger.error({ err }, "Periodic webhook replay error"));
  }, 5 * 60 * 1000);
  } catch (err) {
    logger.error({ err }, "Stripe initialisation failed");
    // Don't throw — let the server start even if Stripe is temporarily unavailable
  }
}

const rawPort = process.env["PORT"];
if (!rawPort) throw new Error("PORT environment variable is required");

const port = Number(rawPort);
if (Number.isNaN(port) || port <= 0) throw new Error(`Invalid PORT value: "${rawPort}"`);

await initStripe();

// Seed starter articles then start the daily generator
seedArticles().catch((err) => logger.error({ err }, "Article seed failed"));
startBlogCron();
startMonthlyCapResetCron();

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
});
