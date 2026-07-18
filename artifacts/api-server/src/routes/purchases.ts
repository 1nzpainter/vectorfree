import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { db } from '@workspace/db';
import { sql } from 'drizzle-orm';

const router = Router();

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) return res.status(401).json({ error: 'Unauthorized' });
  req.userId = userId;
  next();
}

/**
 * GET /api/purchases
 * Returns all paid Stripe checkout sessions for the authenticated user,
 * newest first. Reads directly from the stripe-replit-sync'd schema so
 * no separate purchase table is needed.
 */
router.get('/purchases', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const userId: string = req.userId;

    const result = await db.execute(sql`
      SELECT
        cs.id,
        cs.amount_total,
        cs.currency,
        cs.created,
        cs.metadata
      FROM stripe.checkout_sessions cs
      JOIN public.users u ON u.stripe_customer_id = cs.customer
      WHERE u.clerk_user_id = ${userId}
        AND cs.payment_status = 'paid'
      ORDER BY cs.created DESC
      LIMIT 50
    `);

    res.json({ purchases: result.rows });
  } catch (err: any) {
    req.log?.error({ err }, 'purchases error');
    res.status(500).json({ error: 'Failed to load purchases' });
  }
});

export default router;
