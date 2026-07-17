-- Migration: add pending_webhook_events table
-- Run once against the target database (dev and production).
-- This table queues Stripe webhook events whose token-crediting failed
-- so a background reconciliation job can replay them later.

CREATE TABLE IF NOT EXISTS pending_webhook_events (
  id              SERIAL PRIMARY KEY,
  stripe_event_id TEXT        NOT NULL UNIQUE,
  payload         TEXT        NOT NULL,
  attempts        INTEGER     NOT NULL DEFAULT 0,
  last_attempt_at TIMESTAMPTZ,
  last_error      TEXT,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
