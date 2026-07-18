import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { db, users } from '@workspace/db';
import { eq, sql } from 'drizzle-orm';
import { maybeAutoTopup } from '../lib/autoTopup';

const router = Router();

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  req.userId = userId;
  next();
}

/**
 * Get or create a user row by clerk user ID.
 * Uses ON CONFLICT DO NOTHING so concurrent calls (e.g. /session + /spend-token
 * firing simultaneously right after sign-up) can never produce a duplicate-key crash.
 */
async function getOrCreateUser(userId: string) {
  await db
    .insert(users)
    .values({ clerkUserId: userId })
    .onConflictDoNothing();
  const [user] = await db.select().from(users).where(eq(users.clerkUserId, userId));
  return user;
}

/** Get or create user session, returning token balance. */
router.get('/session', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const user = await getOrCreateUser(req.userId);
    res.json({ tokenBalance: user.tokenBalance, reviewClaimUsed: user.reviewClaimUsed });
  } catch (err) {
    req.log?.error({ err }, 'session error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

/** Spend 1 token if available. */
router.post('/spend-token', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const user = await getOrCreateUser(req.userId);
    if (user.tokenBalance <= 0) {
      res.status(402).json({ ok: false, requiresPurchase: true }); return;
    }
    await db.update(users)
      .set({ tokenBalance: sql`${users.tokenBalance} - 1` })
      .where(eq(users.clerkUserId, req.userId));
    res.json({ ok: true });

    // Fire auto top-up in the background after responding. Do not await —
    // any error here must not affect the token spend response.
    maybeAutoTopup(req.userId).catch((err) => {
      req.log?.error({ err }, 'auto top-up background error');
    });
  } catch (err) {
    req.log?.error({ err }, 'spend-token error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

/** Claim 3 free tokens for leaving a Google review (honor system, once per account). */
router.post('/review/claim', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const user = await getOrCreateUser(req.userId);
    if (user.reviewClaimUsed) {
      res.status(400).json({ error: 'Review reward already claimed' }); return;
    }
    await db.update(users)
      .set({ tokenBalance: sql`${users.tokenBalance} + 3`, reviewClaimUsed: true })
      .where(eq(users.clerkUserId, req.userId));
    res.json({ ok: true, tokensGranted: 3 });
  } catch (err) {
    req.log?.error({ err }, 'review/claim error');
    res.status(500).json({ error: 'Internal server error' });
  }
});

export default router;
