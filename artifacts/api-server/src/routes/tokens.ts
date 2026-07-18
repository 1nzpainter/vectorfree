import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { db, users } from '@workspace/db';
import { eq, sql } from 'drizzle-orm';
import { maybeAutoTopup } from '../lib/autoTopup';

const router = Router();

/**
 * requireAuth — accepts either a Clerk browser session or an API key
 * (resolved earlier by apiKeyAuthMiddleware into req.apiUserId).
 * Clerk takes priority so web-UI flows are unaffected.
 */
function requireAuth(req: any, res: any, next: any) {
  // 1. Try Clerk session
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (clerkUserId) {
    req.userId = clerkUserId;
    next();
    return;
  }
  // 2. Fall back to API key auth (set by apiKeyAuthMiddleware)
  const apiUserId = req.apiUserId as string | undefined;
  if (apiUserId) {
    req.userId = apiUserId;
    next();
    return;
  }
  res.status(401).json({ error: 'Unauthorized' });
}

/**
 * Get or create a user row by clerk user ID.
 * Uses ON CONFLICT DO NOTHING with RETURNING so:
 *   - If the row is new: RETURNING gives us the newly-inserted row (no extra SELECT).
 *   - If the row already existed: RETURNING is empty, so we SELECT to get the row.
 * Concurrent calls can never produce a duplicate-key crash.
 */
async function getOrCreateUser(userId: string) {
  const inserted = await db
    .insert(users)
    .values({ clerkUserId: userId })
    .onConflictDoNothing()
    .returning();
  if (inserted.length > 0) return inserted[0];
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
