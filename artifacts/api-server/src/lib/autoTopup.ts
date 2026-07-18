/**
 * Auto top-up service.
 *
 * Called fire-and-forget from the spend-token route after a token is deducted.
 * Charges the user's saved payment method off-session when their balance falls
 * to or below the configured threshold, subject to a monthly spending cap.
 *
 * ## Concurrency and atomicity guarantee
 *
 * The `auto_topup_events` table's UNIQUE index on `idempotency_key` is used as
 * a serialisation lock:
 *
 *   1. Before charging, we INSERT an event row with status='pending' and a per-
 *      user-per-hour idempotency key. If two concurrent spend-triggered top-ups
 *      race, only the one whose INSERT succeeds proceeds — the other gets a
 *      UNIQUE conflict and exits immediately.
 *
 *   2. After a successful Stripe charge, we credit tokens and then UPDATE the
 *      event to 'success'. If the credit step fails, the event is marked
 *      'credit_failed' and the user is notified (they were charged but not
 *      credited — this is a CRITICAL situation requiring manual intervention).
 *
 *   3. Stripe-level idempotency is still applied via `idempotencyKey` so that
 *      even if the same PI ID is returned on replay, we don't double-charge.
 */
import { eq } from 'drizzle-orm';
import { sql as drizzleSql } from 'drizzle-orm';
import { db, users, autoTopupEvents } from '@workspace/db';
import { WebhookHandlers } from '../webhookHandlers';
import { getUncachableStripeClient } from '../stripeClient';
import { logger } from './logger';
import {
  sendAutoTopupSuccessEmail,
  sendAutoTopupFailureEmail,
  sendMonthlyCapReachedEmail,
} from './email';

/** Returns true if the monthly counter needs to be reset (it's a new month). */
function isNewMonth(resetAt: string | null): boolean {
  if (!resetAt) return true;
  const reset = new Date(resetAt);
  const now = new Date();
  return reset.getFullYear() < now.getFullYear() ||
    reset.getMonth() < now.getMonth();
}

/**
 * Check whether auto top-up should fire and, if so, charge the saved card
 * and credit tokens. Designed to be called after every successful token spend.
 *
 * All errors are caught internally — callers should fire-and-forget with
 * `.catch(() => {})`.
 */
export async function maybeAutoTopup(clerkUserId: string): Promise<void> {
  try {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.clerkUserId, clerkUserId));

    if (!user) return;
    if (!user.autoTopupEnabled) return;
    if (!user.stripePaymentMethodId) return;
    if (!user.stripeCustomerId) return;
    if (user.autoTopupThreshold == null || user.autoTopupAmount == null) return;
    // Balance must be at or below the threshold to trigger
    if (user.tokenBalance > user.autoTopupThreshold) return;

    const now = new Date();

    // Lazily reset monthly spend counter if it's a new month
    let monthlySpent = user.monthlyAutoSpentCents ?? 0;
    if (isNewMonth(user.monthlyAutoSpentResetAt)) {
      monthlySpent = 0;
      await db.update(users)
        .set({
          monthlyAutoSpentCents: 0,
          monthlyAutoSpentResetAt: drizzleSql`CURRENT_DATE`,
          monthlyCapNotifiedAt: null,
        })
        .where(eq(users.clerkUserId, clerkUserId));
    }

    // Check monthly spending cap
    if (user.monthlySpendCapCents != null && monthlySpent >= user.monthlySpendCapCents) {
      logger.info({ clerkUserId, monthlySpent, cap: user.monthlySpendCapCents }, 'Auto top-up: monthly cap reached, skipping');
      await _maybeNotifyCap(clerkUserId, user.monthlyCapNotifiedAt, user.monthlySpendCapCents, now);
      return;
    }

    // Look up the Stripe price for the configured token amount
    const priceResult = await db.execute(drizzleSql`
      SELECT pr.id AS price_id, pr.unit_amount AS unit_amount_cents
      FROM stripe.products p
      JOIN stripe.prices pr ON pr.product = p.id
      WHERE (p.metadata->>'tokenCount')::int = ${user.autoTopupAmount}
        AND p.active = true AND pr.active = true
      LIMIT 1
    `);

    if (!priceResult.rows.length) {
      logger.warn({ clerkUserId, autoTopupAmount: user.autoTopupAmount }, 'Auto top-up: no Stripe price found');
      return;
    }

    const priceRow = priceResult.rows[0] as { price_id: string; unit_amount_cents: number };
    const priceCents = priceRow.unit_amount_cents;

    // Would this charge exceed the cap?
    if (user.monthlySpendCapCents != null && monthlySpent + priceCents > user.monthlySpendCapCents) {
      logger.info({ clerkUserId, monthlySpent, priceCents, cap: user.monthlySpendCapCents }, 'Auto top-up: charge would exceed cap, skipping');
      await _maybeNotifyCap(clerkUserId, user.monthlyCapNotifiedAt, user.monthlySpendCapCents, now);
      return;
    }

    // ----------------------------------------------------------------
    // CONCURRENCY LOCK: INSERT a 'pending' event with the idempotency
    // key BEFORE charging. The UNIQUE constraint on idempotency_key means
    // only one concurrent request per user-hour can proceed past this point.
    // The other will get a unique-violation and exit — no double charge,
    // no double credit.
    // ----------------------------------------------------------------
    const hourSlot = Math.floor(Date.now() / (3600 * 1000));
    const idempotencyKey = `auto-topup-${clerkUserId}-${hourSlot}`;

    let eventId: number;
    try {
      const [inserted] = await db.insert(autoTopupEvents).values({
        clerkUserId,
        amountCents: priceCents,
        tokensAdded: user.autoTopupAmount,
        status: 'pending',
        idempotencyKey,
      }).returning({ id: autoTopupEvents.id });
      eventId = inserted.id;
    } catch (_conflictErr) {
      // Another concurrent request already claimed this hour slot — skip.
      logger.info({ clerkUserId, idempotencyKey }, 'Auto top-up: idempotency slot already claimed, skipping');
      return;
    }

    // ----------------------------------------------------------------
    // CHARGE: attempt off-session payment
    // ----------------------------------------------------------------
    const stripe = await getUncachableStripeClient();

    let paymentIntentId: string;
    try {
      const intent = await stripe.paymentIntents.create(
        {
          amount: priceCents,
          currency: 'usd',
          customer: user.stripeCustomerId,
          payment_method: user.stripePaymentMethodId,
          confirm: true,
          off_session: true,
        },
        { idempotencyKey },
      );
      paymentIntentId = intent.id;
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      logger.error({ err, clerkUserId }, 'Auto top-up: charge failed');

      // Pause auto top-up so we don't keep hammering a bad card
      await db.update(users)
        .set({ autoTopupEnabled: false })
        .where(eq(users.clerkUserId, clerkUserId));

      await db.update(autoTopupEvents)
        .set({ status: 'failed', errorMessage: errorMessage.slice(0, 500) })
        .where(eq(autoTopupEvents.id, eventId));

      await sendAutoTopupFailureEmail(clerkUserId);
      return;
    }

    // ----------------------------------------------------------------
    // CREDIT TOKENS: token crediting must succeed; if it doesn't, the
    // user was charged but not credited — CRITICAL situation.
    // ----------------------------------------------------------------
    const tokensToAdd = user.autoTopupAmount;
    try {
      await WebhookHandlers._creditTokens(clerkUserId, tokensToAdd);
    } catch (creditErr: unknown) {
      const creditErrMsg = creditErr instanceof Error ? creditErr.message : String(creditErr);
      logger.error(
        { creditErr, clerkUserId, paymentIntentId, priceCents, tokensToAdd },
        'Auto top-up: CRITICAL — charge succeeded but token credit failed. Manual intervention required.',
      );
      await db.update(autoTopupEvents)
        .set({
          status: 'credit_failed',
          stripePaymentIntentId: paymentIntentId,
          errorMessage: creditErrMsg.slice(0, 500),
        })
        .where(eq(autoTopupEvents.id, eventId));
      // Notify the user their card was charged but tokens weren't applied
      await sendAutoTopupFailureEmail(clerkUserId).catch(() => {});
      return;
    }

    // ----------------------------------------------------------------
    // FINALIZE: update event, monthly spend counter, and send receipt
    // ----------------------------------------------------------------

    // Re-read fresh balance for the receipt email
    const [updated] = await db.select({ tokenBalance: users.tokenBalance })
      .from(users)
      .where(eq(users.clerkUserId, clerkUserId));
    const newBalance = updated?.tokenBalance ?? 0;

    const newMonthlySpent = monthlySpent + priceCents;
    await db.update(users)
      .set({
        monthlyAutoSpentCents: newMonthlySpent,
        monthlyAutoSpentResetAt: drizzleSql`CURRENT_DATE`,
      })
      .where(eq(users.clerkUserId, clerkUserId));

    await db.update(autoTopupEvents)
      .set({ status: 'success', stripePaymentIntentId: paymentIntentId, tokensAdded: tokensToAdd })
      .where(eq(autoTopupEvents.id, eventId));

    logger.info({ clerkUserId, priceCents, tokensToAdd, paymentIntentId }, 'Auto top-up: success');
    await sendAutoTopupSuccessEmail(clerkUserId, tokensToAdd, priceCents, newBalance);

    // Notify if cap is now reached after this charge
    if (user.monthlySpendCapCents != null && newMonthlySpent >= user.monthlySpendCapCents) {
      await _maybeNotifyCap(clerkUserId, user.monthlyCapNotifiedAt, user.monthlySpendCapCents, now);
    }
  } catch (err) {
    logger.error({ err, clerkUserId }, 'Auto top-up: unexpected error');
  }
}

async function _maybeNotifyCap(
  clerkUserId: string,
  monthlyCapNotifiedAt: string | null,
  capCents: number,
  now: Date,
): Promise<void> {
  void now; // kept for future per-month logic if needed
  // Only send one cap-reached email per calendar month
  const alreadyNotified = monthlyCapNotifiedAt && !isNewMonth(monthlyCapNotifiedAt);
  if (alreadyNotified) return;

  try {
    await db.update(users)
      .set({ monthlyCapNotifiedAt: drizzleSql`CURRENT_DATE` })
      .where(eq(users.clerkUserId, clerkUserId));
    await sendMonthlyCapReachedEmail(clerkUserId, capCents);
  } catch (err) {
    logger.warn({ err, clerkUserId }, 'Auto top-up: failed to send cap notification');
  }
}
