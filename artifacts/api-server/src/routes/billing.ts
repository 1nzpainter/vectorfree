/**
 * Billing routes — payment method management and auto top-up settings.
 *
 *  POST   /api/billing/setup-intent        Create a Stripe SetupIntent (returns clientSecret)
 *  POST   /api/billing/confirm-setup       Save the payment method after frontend confirms
 *  DELETE /api/billing/payment-method      Detach and clear the saved card
 *  GET    /api/billing/settings            Read auto top-up config + payment method summary
 *  PATCH  /api/billing/settings            Update auto top-up config
 *  GET    /api/billing/auto-topup-events   Recent auto top-up history (newest first)
 */
import { Router } from 'express';
import { getAuth } from '@clerk/express';
import { eq, desc } from 'drizzle-orm';
import { z } from 'zod';
import { db, users, autoTopupEvents } from '@workspace/db';
import { getUncachableStripeClient } from '../stripeClient';

const router = Router();

/** Valid token amounts that map to existing Stripe products. */
const VALID_TOPUP_AMOUNTS = [5, 12] as const;
type ValidTopupAmount = typeof VALID_TOPUP_AMOUNTS[number];

function requireAuth(req: any, res: any, next: any) {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) { res.status(401).json({ error: 'Unauthorized' }); return; }
  req.userId = userId;
  next();
}

/** Ensure the user row exists; returns the row. */
async function getOrCreateUser(clerkUserId: string) {
  await db.insert(users).values({ clerkUserId }).onConflictDoNothing();
  const [user] = await db.select().from(users).where(eq(users.clerkUserId, clerkUserId));
  return user;
}

/** Get or create a Stripe customer for the user. */
async function ensureStripeCustomer(clerkUserId: string, stripe: Awaited<ReturnType<typeof getUncachableStripeClient>>) {
  const user = await getOrCreateUser(clerkUserId);
  if (user.stripeCustomerId) return user.stripeCustomerId;

  const customer = await stripe.customers.create({ metadata: { userId: clerkUserId } });
  await db.update(users)
    .set({ stripeCustomerId: customer.id })
    .where(eq(users.clerkUserId, clerkUserId));
  return customer.id;
}

// ── POST /api/billing/setup-intent ──────────────────────────────────────────

router.post('/billing/setup-intent', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const stripe = await getUncachableStripeClient();
    const customerId = await ensureStripeCustomer(req.userId, stripe);

    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
      usage: 'off_session',
      payment_method_types: ['card'],
    });

    res.json({ clientSecret: setupIntent.client_secret, setupIntentId: setupIntent.id });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/setup-intent error');
    res.status(500).json({ error: 'Failed to create setup intent' });
  }
});

// ── POST /api/billing/confirm-setup ─────────────────────────────────────────

const confirmSetupSchema = z.object({
  setupIntentId: z.string().min(1),
});

router.post('/billing/confirm-setup', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const parsed = confirmSetupSchema.safeParse(req.body);
    if (!parsed.success) { res.status(400).json({ error: 'Invalid request' }); return; }

    const { setupIntentId } = parsed.data;
    const stripe = await getUncachableStripeClient();

    const setupIntent = await stripe.setupIntents.retrieve(setupIntentId);
    if (setupIntent.status !== 'succeeded') {
      res.status(400).json({ error: 'Setup intent not completed' });
      return;
    }

    // Verify the SI belongs to this user's Stripe customer
    const user = await getOrCreateUser(req.userId);
    if (!user.stripeCustomerId || setupIntent.customer !== user.stripeCustomerId) {
      res.status(403).json({ error: 'Forbidden' });
      return;
    }

    const pmId = typeof setupIntent.payment_method === 'string'
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id;

    if (!pmId) {
      res.status(400).json({ error: 'No payment method on setup intent' });
      return;
    }

    // Save to DB
    await db.update(users)
      .set({ stripePaymentMethodId: pmId })
      .where(eq(users.clerkUserId, req.userId));

    // Retrieve card details for the response
    const pm = await stripe.paymentMethods.retrieve(pmId);
    const card = pm.card;

    res.json({
      ok: true,
      paymentMethod: card ? { brand: card.brand, last4: card.last4 } : null,
    });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/confirm-setup error');
    res.status(500).json({ error: 'Failed to confirm setup' });
  }
});

// ── DELETE /api/billing/payment-method ──────────────────────────────────────

router.delete('/billing/payment-method', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const user = await getOrCreateUser(req.userId);

    if (user.stripePaymentMethodId) {
      try {
        const stripe = await getUncachableStripeClient();
        await stripe.paymentMethods.detach(user.stripePaymentMethodId);
      } catch (err: any) {
        // Log but don't fail — we still want to clear the local reference
        req.log?.warn({ err }, 'billing/payment-method: failed to detach from Stripe');
      }
    }

    await db.update(users)
      .set({ stripePaymentMethodId: null, autoTopupEnabled: false })
      .where(eq(users.clerkUserId, req.userId));

    res.json({ ok: true });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/payment-method delete error');
    res.status(500).json({ error: 'Failed to remove payment method' });
  }
});

// ── GET /api/billing/settings ───────────────────────────────────────────────

router.get('/billing/settings', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const user = await getOrCreateUser(req.userId);

    let paymentMethod: { brand: string; last4: string } | null = null;
    if (user.stripePaymentMethodId) {
      try {
        const stripe = await getUncachableStripeClient();
        const pm = await stripe.paymentMethods.retrieve(user.stripePaymentMethodId);
        if (pm.card) {
          paymentMethod = { brand: pm.card.brand, last4: pm.card.last4 };
        }
      } catch (err: any) {
        req.log?.warn({ err }, 'billing/settings: failed to retrieve PM from Stripe');
      }
    }

    res.json({
      paymentMethod,
      autoTopupEnabled: user.autoTopupEnabled,
      autoTopupThreshold: user.autoTopupThreshold,
      autoTopupAmount: user.autoTopupAmount,
      monthlySpendCapCents: user.monthlySpendCapCents,
      monthlyAutoSpentCents: user.monthlyAutoSpentCents,
    });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/settings GET error');
    res.status(500).json({ error: 'Failed to load settings' });
  }
});

// ── PATCH /api/billing/settings ─────────────────────────────────────────────

const settingsSchema = z.object({
  autoTopupEnabled: z.boolean().optional(),
  autoTopupThreshold: z.number().int().min(0).max(100).optional(),
  autoTopupAmount: z.number().int().refine(
    (v): v is ValidTopupAmount => (VALID_TOPUP_AMOUNTS as readonly number[]).includes(v),
    { message: 'autoTopupAmount must be 5 or 12' }
  ).optional(),
  monthlySpendCapCents: z.number().int().min(0).nullable().optional(),
});

router.patch('/billing/settings', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const parsed = settingsSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.errors[0]?.message ?? 'Invalid input' });
      return;
    }

    const { autoTopupEnabled, autoTopupThreshold, autoTopupAmount, monthlySpendCapCents } = parsed.data;

    // Require a saved payment method to enable auto top-up
    if (autoTopupEnabled) {
      const user = await getOrCreateUser(req.userId);
      if (!user.stripePaymentMethodId) {
        res.status(400).json({ error: 'A saved payment method is required to enable auto top-up' });
        return;
      }
    }

    const updates: Record<string, unknown> = {};
    if (autoTopupEnabled !== undefined) updates.autoTopupEnabled = autoTopupEnabled;
    if (autoTopupThreshold !== undefined) updates.autoTopupThreshold = autoTopupThreshold;
    if (autoTopupAmount !== undefined) updates.autoTopupAmount = autoTopupAmount;
    if (monthlySpendCapCents !== undefined) updates.monthlySpendCapCents = monthlySpendCapCents;

    if (Object.keys(updates).length === 0) {
      res.json({ ok: true });
      return;
    }

    await db.update(users)
      .set(updates as any)
      .where(eq(users.clerkUserId, req.userId));

    res.json({ ok: true });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/settings PATCH error');
    res.status(500).json({ error: 'Failed to update settings' });
  }
});

// ── GET /api/billing/auto-topup-events ──────────────────────────────────────

router.get('/billing/auto-topup-events', requireAuth, async (req: any, res): Promise<void> => {
  try {
    const events = await db
      .select()
      .from(autoTopupEvents)
      .where(eq(autoTopupEvents.clerkUserId, req.userId))
      .orderBy(desc(autoTopupEvents.createdAt))
      .limit(50);

    res.json({ events });
  } catch (err: any) {
    req.log?.error({ err }, 'billing/auto-topup-events error');
    res.status(500).json({ error: 'Failed to load history' });
  }
});

export default router;
