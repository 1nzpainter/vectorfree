import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { db, users } from '@workspace/db';
import { eq } from 'drizzle-orm';
import { sql as drizzleSql } from 'drizzle-orm';
import { getUncachableStripeClient } from '../stripeClient';

const router = Router();

const PACKS = {
  small: { tokenCount: 5, label: '5 Tokens' },
  large: { tokenCount: 12, label: '12 Tokens' },
} as const;
type Pack = keyof typeof PACKS;

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  req.userId = userId;
  next();
}

/** Create a Stripe Checkout session for a token pack. */
router.post('/checkout', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const { pack, successUrl, cancelUrl } = req.body as {
      pack: Pack;
      successUrl: string;
      cancelUrl: string;
    };

    if (!PACKS[pack]) { res.status(400).json({ error: 'Invalid pack' }); return; }
    if (!successUrl || !cancelUrl) { res.status(400).json({ error: 'Missing successUrl or cancelUrl' }); return; }

    // Validate that redirect URLs belong to the application's own origin to prevent open-redirect abuse
    const allowedOrigin = process.env.ALLOWED_ORIGIN ??
      (process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0].trim()}` : null);
    if (!allowedOrigin) {
      req.log?.error('ALLOWED_ORIGIN is not configured');
      res.status(500).json({ error: 'Checkout failed' });
      return;
    }
    try {
      const successOrigin = new URL(successUrl).origin;
      const cancelOrigin = new URL(cancelUrl).origin;
      if (successOrigin !== allowedOrigin || cancelOrigin !== allowedOrigin) {
        res.status(400).json({ error: 'Invalid redirect URL' });
        return;
      }
    } catch {
      res.status(400).json({ error: 'Invalid redirect URL' });
      return;
    }

    const userId: string = req.userId;
    const packConfig = PACKS[pack];

    // Get or create user
    let [user] = await db.select().from(users).where(eq(users.clerkUserId, userId));
    if (!user) {
      [user] = await db.insert(users).values({ clerkUserId: userId }).returning();
    }

    const stripe = await getUncachableStripeClient();

    // Get or create Stripe customer
    let customerId = user.stripeCustomerId;
    if (!customerId) {
      const customer = await stripe.customers.create({ metadata: { userId } });
      await db.update(users)
        .set({ stripeCustomerId: customer.id })
        .where(eq(users.clerkUserId, userId));
      customerId = customer.id;
    }

    // Look up the price from the synced stripe schema (products seeded via seed-token-packs script)
    const priceResult = await db.execute(drizzleSql`
      SELECT pr.id as price_id
      FROM stripe.products p
      JOIN stripe.prices pr ON pr.product = p.id
      WHERE (p.metadata->>'tokenCount')::int = ${packConfig.tokenCount}
        AND p.active = true AND pr.active = true
      LIMIT 1
    `);

    if (!priceResult.rows.length) {
      res.status(503).json({ error: 'Token packs not yet configured. Please try again in a moment.' });
      return;
    }

    const priceId = (priceResult.rows[0] as any).price_id;

    const session = await stripe.checkout.sessions.create({
      customer: customerId,
      payment_method_types: ['card'],
      line_items: [{ price: priceId, quantity: 1 }],
      mode: 'payment',
      success_url: successUrl,
      cancel_url: cancelUrl,
      metadata: { userId, tokenCount: String(packConfig.tokenCount), pack },
    });

    res.json({ url: session.url });
  } catch (err: any) {
    req.log?.error({ err }, 'checkout error');
    res.status(500).json({ error: 'Checkout failed' });
  }
});

export default router;
