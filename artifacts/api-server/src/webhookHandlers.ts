import { getStripeSync } from './stripeClient';
import { db } from '@workspace/db';
import { users } from '@workspace/db';
import { eq, sql } from 'drizzle-orm';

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
   */
  static async handleTokenCrediting(payload: Buffer): Promise<void> {
    let event: { type: string; data: { object: Record<string, unknown> } };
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

    if (userId && tokenCount > 0) {
      await db
        .insert(users)
        .values({ clerkUserId: userId, tokenBalance: tokenCount })
        .onConflictDoUpdate({
          target: users.clerkUserId,
          set: { tokenBalance: sql`${users.tokenBalance} + ${tokenCount}` },
        });
    }
  }
}
