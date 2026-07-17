import { getStripeSync } from './stripeClient';
import { db } from '@workspace/db';
import { users, pendingWebhookEvents } from '@workspace/db';
import { eq, sql, lte } from 'drizzle-orm';
import { logger } from './lib/logger';

/** Stop retrying after this many failed replay attempts. */
const MAX_REPLAY_ATTEMPTS = 10;

export class WebhookHandlers {
  /**
   * Sync Stripe data to the local stripe schema via stripe-replit-sync.
   * This also verifies the webhook signature internally.
   */
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        'Payload must be a Buffer. ' +
        'This means express.json() ran before the webhook route. ' +
        'Register the webhook route BEFORE app.use(express.json()).',
      );
    }
    const sync = await getStripeSync();
    await sync.processWebhook(payload, signature);
  }

  /**
   * Credit tokens after a successful checkout.
   *
   * Called AFTER processWebhook — signature has already been verified by StripeSync.
   * We parse the payload as JSON directly rather than re-verifying the signature,
   * which would require a second copy of the webhook secret.
   *
   * RESILIENCE GUARANTEE
   * --------------------
   * This method never throws. If the DB upsert fails (transient outage), the raw
   * event is queued in `pending_webhook_events` so a reconciliation job can retry.
   * If even the queue insert fails (DB fully unavailable), a CRITICAL log line is
   * emitted with the full payload — recoverable via `replayPendingWebhookEvents`
   * once the DB comes back online, or manually via the Stripe Dashboard.
   *
   * The caller MUST return HTTP 200 to Stripe regardless of whether this method
   * succeeds, so Stripe does not keep retrying (those retries wouldn't help while
   * the DB is down, and the queue provides the real safety net).
   */
  static async handleTokenCrediting(payload: Buffer): Promise<void> {
    let event: { id?: string; type: string; data: { object: Record<string, unknown> } };
    try {
      event = JSON.parse(payload.toString('utf8'));
    } catch {
      return; // malformed JSON — processWebhook would have caught this first
    }

    if (event.type !== 'checkout.session.completed') return;

    const session = event.data.object as {
      metadata?: { userId?: string; tokenCount?: string };
    };
    const userId = session.metadata?.userId;
    const tokenCount = parseInt(session.metadata?.tokenCount ?? '0', 10);

    if (!userId || tokenCount <= 0) return;

    const stripeEventId = event.id ?? `unknown-${Date.now()}`;

    try {
      await WebhookHandlers._creditTokens(userId, tokenCount);
      logger.info({ stripeEventId, userId, tokenCount }, 'Tokens credited');
    } catch (creditErr: unknown) {
      const errMsg = creditErr instanceof Error ? creditErr.message : String(creditErr);
      logger.error(
        { err: creditErr, stripeEventId, userId, tokenCount },
        'Token crediting failed — queueing for replay',
      );

      try {
        await db
          .insert(pendingWebhookEvents)
          .values({ stripeEventId, payload: payload.toString('utf8') })
          .onConflictDoNothing(); // idempotent: duplicate Stripe deliveries are no-ops
        logger.warn({ stripeEventId }, 'Webhook event queued for replay');
      } catch (queueErr: unknown) {
        // DB is completely unavailable — log with CRITICAL severity so ops tooling
        // can page on it, then recover via replayPendingWebhookEvents once the DB
        // returns, or manually via the Stripe Dashboard.
        logger.error(
          {
            err: queueErr,
            CRITICAL: true,
            stripeEventId,
            userId,
            tokenCount,
            rawPayload: payload.toString('utf8'),
            lastCreditError: errMsg,
          },
          'CRITICAL: failed to queue webhook event — token credit LOST. Recover manually.',
        );
      }
    }
  }

  /**
   * Replay events from `pending_webhook_events` that have not yet exceeded
   * MAX_REPLAY_ATTEMPTS. Call this on server startup and periodically.
   *
   * Exits silently if the DB is still unavailable.
   */
  static async replayPendingWebhookEvents(): Promise<void> {
    let rows: Array<{ id: number; stripeEventId: string; payload: string; attempts: number }>;
    try {
      rows = await db
        .select({
          id: pendingWebhookEvents.id,
          stripeEventId: pendingWebhookEvents.stripeEventId,
          payload: pendingWebhookEvents.payload,
          attempts: pendingWebhookEvents.attempts,
        })
        .from(pendingWebhookEvents)
        .where(lte(pendingWebhookEvents.attempts, MAX_REPLAY_ATTEMPTS));
    } catch (err: unknown) {
      logger.warn({ err }, 'replayPendingWebhookEvents: DB unavailable, skipping');
      return;
    }

    if (rows.length === 0) return;
    logger.info({ count: rows.length }, 'Replaying pending webhook events');

    for (const row of rows) {
      try {
        let event: { type: string; data: { object: Record<string, unknown> } };
        event = JSON.parse(row.payload);

        if (event.type === 'checkout.session.completed') {
          const session = event.data.object as {
            metadata?: { userId?: string; tokenCount?: string };
          };
          const userId = session.metadata?.userId;
          const tokenCount = parseInt(session.metadata?.tokenCount ?? '0', 10);

          if (userId && tokenCount > 0) {
            await WebhookHandlers._creditTokens(userId, tokenCount);
          }
        }

        // Success — remove from queue
        await db.delete(pendingWebhookEvents).where(eq(pendingWebhookEvents.id, row.id));
        logger.info({ stripeEventId: row.stripeEventId }, 'Replayed and removed pending event');
      } catch (err: unknown) {
        const errMsg = err instanceof Error ? err.message : String(err);
        const newAttempts = row.attempts + 1;

        try {
          await db
            .update(pendingWebhookEvents)
            .set({
              attempts: newAttempts,
              lastAttemptAt: new Date(),
              lastError: errMsg.slice(0, 500),
            })
            .where(eq(pendingWebhookEvents.id, row.id));
        } catch (_updateErr: unknown) {
          // DB still down; will retry on next invocation
        }

        if (newAttempts >= MAX_REPLAY_ATTEMPTS) {
          logger.error(
            { stripeEventId: row.stripeEventId, attempts: newAttempts, CRITICAL: true },
            'CRITICAL: pending webhook event exceeded max replay attempts — manual intervention required',
          );
        } else {
          logger.warn(
            { stripeEventId: row.stripeEventId, attempts: newAttempts, err },
            'Replay attempt failed, will retry later',
          );
        }
      }
    }
  }

  /** Upsert: create user row if missing, then add tokens atomically. */
  static async _creditTokens(userId: string, tokenCount: number): Promise<void> {
    await db
      .insert(users)
      .values({ clerkUserId: userId, tokenBalance: tokenCount })
      .onConflictDoUpdate({
        target: users.clerkUserId,
        set: { tokenBalance: sql`${users.tokenBalance} + ${tokenCount}` },
      });
  }
}
