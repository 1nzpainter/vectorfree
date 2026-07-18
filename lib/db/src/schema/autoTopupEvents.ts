import { pgTable, serial, text, integer, timestamp } from "drizzle-orm/pg-core";

export const autoTopupEvents = pgTable("auto_topup_events", {
  id: serial("id").primaryKey(),
  clerkUserId: text("clerk_user_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  tokensAdded: integer("tokens_added").notNull(),
  /**
   * 'pending'      – event claimed the idempotency slot; charge not yet confirmed
   * 'success'      – charge succeeded and tokens were credited
   * 'failed'       – Stripe charge was declined or errored
   * 'credit_failed'– charge succeeded but token credit failed (CRITICAL: user was charged)
   * 'cap_reached'  – monthly cap prevented the charge
   */
  status: text("status").notNull(),
  stripePaymentIntentId: text("stripe_payment_intent_id"),
  errorMessage: text("error_message"),
  /**
   * Unique key used as a concurrency lock: at most one auto top-up can be
   * processed per user per hour. The INSERT on this key serialises concurrent
   * spend-triggered requests so we never double-charge or double-credit.
   */
  idempotencyKey: text("idempotency_key").unique(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type AutoTopupEvent = typeof autoTopupEvents.$inferSelect;
export type InsertAutoTopupEvent = typeof autoTopupEvents.$inferInsert;
