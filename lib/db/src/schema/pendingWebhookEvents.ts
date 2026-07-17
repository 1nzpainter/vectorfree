import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

/**
 * Queue for Stripe webhook events that failed token-crediting due to a transient
 * error (e.g. DB outage). A background reconciliation job replays them.
 *
 * Lifecycle:
 *   1. Row inserted when handleTokenCrediting throws.
 *   2. Reconciliation job retries periodically, deleting rows on success.
 *   3. After MAX_REPLAY_ATTEMPTS failures the row is left in place for manual
 *      inspection; `lastError` records the most recent failure reason.
 */
export const pendingWebhookEvents = pgTable("pending_webhook_events", {
  id: serial("id").primaryKey(),

  /** Stripe event ID — used as an idempotency key so duplicate deliveries are safe. */
  stripeEventId: text("stripe_event_id").notNull().unique(),

  /** Full raw JSON payload as received from Stripe. */
  payload: text("payload").notNull(),

  /** How many replay attempts have been made (not counting the original delivery). */
  attempts: integer("attempts").notNull().default(0),

  /** ISO timestamp of the most recent replay attempt. */
  lastAttemptAt: timestamp("last_attempt_at"),

  /** Error message from the most recent failed attempt. */
  lastError: text("last_error"),

  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type PendingWebhookEvent = typeof pendingWebhookEvents.$inferSelect;
export type InsertPendingWebhookEvent = typeof pendingWebhookEvents.$inferInsert;
