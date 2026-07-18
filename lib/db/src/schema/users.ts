import { pgTable, text, integer, boolean, timestamp, date } from "drizzle-orm/pg-core";

export const users = pgTable("users", {
  clerkUserId: text("clerk_user_id").primaryKey(),
  tokenBalance: integer("token_balance").notNull().default(1),
  reviewClaimUsed: boolean("review_claim_used").notNull().default(false),
  stripeCustomerId: text("stripe_customer_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),

  // Payment method
  stripePaymentMethodId: text("stripe_payment_method_id"),

  // Auto top-up settings
  autoTopupEnabled: boolean("auto_topup_enabled").notNull().default(false),
  autoTopupThreshold: integer("auto_topup_threshold"),   // trigger when balance ≤ this
  autoTopupAmount: integer("auto_topup_amount"),          // token count to buy (must match a Stripe product)

  // Monthly spending cap
  monthlySpendCapCents: integer("monthly_spend_cap_cents"),
  monthlyAutoSpentCents: integer("monthly_auto_spent_cents").notNull().default(0),
  monthlyAutoSpentResetAt: date("monthly_auto_spent_reset_at"),  // date of last reset
  monthlyCapNotifiedAt: date("monthly_cap_notified_at"),          // date cap-reached email was last sent
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
