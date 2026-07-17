import type Stripe from 'stripe';
import { getStripeSync, getUncachableStripeClient, getStripeCredentials } from './stripeClient';
import { db } from '@workspace/db';
import { users } from '@workspace/db';
import { eq, sql } from 'drizzle-orm';

export class WebhookHandlers {
  /** Sync Stripe data to the local stripe schema via stripe-replit-sync. */
  static async processWebhook(payload: Buffer, signature: string): Promise<void> {
    if (!Buffer.isBuffer(payload)) {
      throw new Error(
        'Payload must be a Buffer. ' +
        'This means express.json() ran before the webhook route. ' +
        'Register the webhook route BEFORE app.use(express.json()).'
      );
    }
    const sync = await getStripeSync();
    await sync.processWebhook(payload, signature);
  }

  /** Handle checkout.session.completed to credit tokens to the user. */
  static async handleTokenCrediting(payload: Buffer, signature: string): Promise<void> {
    const { webhookSecret } = await getStripeCredentials();
    if (!webhookSecret) return;

    const stripeClient = await getUncachableStripeClient();
    const event = stripeClient.webhooks.constructEvent(payload, signature, webhookSecret);

    if (event.type === 'checkout.session.completed') {
      const session = event.data.object as Stripe.Checkout.Session;
      const userId = session.metadata?.userId;
      const tokenCount = parseInt(session.metadata?.tokenCount ?? '0', 10);

      if (userId && tokenCount > 0) {
        // Upsert: credit tokens to existing user, or create with granted amount
        await db.insert(users)
          .values({ clerkUserId: userId, tokenBalance: tokenCount })
          .onConflictDoUpdate({
            target: users.clerkUserId,
            set: { tokenBalance: sql`${users.tokenBalance} + ${tokenCount}` },
          });
      }
    }
  }
}
