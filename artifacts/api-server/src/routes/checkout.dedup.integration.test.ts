/**
 * Integration test: Google Ads conversion deduplication — Stripe URL format verification
 *
 * This test calls the real Stripe test API to create a Checkout session and
 * confirms that:
 *
 *  1. Stripe embeds the session ID in the checkout URL in the expected format.
 *  2. The regex used by the frontend (`extractStripeSessionId`) correctly
 *     extracts that session ID from the URL.
 *  3. The extracted ID matches `session.id` exactly — so the value stored in
 *     sessionStorage and later passed to gtag as `transaction_id` is correct.
 *
 * REQUIRES: STRIPE_SECRET_KEY env var set to a Stripe **test mode** secret key.
 * The test is skipped automatically when the key is absent.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * MANUAL BROWSER FLOW VERIFICATION (supplement to this automated check)
 * ─────────────────────────────────────────────────────────────────────────────
 * After confirming the URL format here, verify the full browser flow once:
 *
 * Step 1 — Open DevTools Application → Storage → Session Storage.
 *
 * Step 2 — Sign in, open the token shop, and click "Buy tokens".
 *          Before the redirect fires, confirm these keys appear:
 *            checkoutSessionId  → cs_test_<alphanum>  ← must be non-empty
 *            checkoutPack       → "small" or "large"
 *            preCheckoutBalance → current integer token balance
 *
 * Step 3 — On the Stripe checkout page, use card number 4242 4242 4242 4242,
 *          any future expiry, any CVC, and click "Pay".
 *
 * Step 4 — After redirect back, open DevTools Network → filter "gtag".
 *          Find the request to www.googletagmanager.com or google.com/pagead.
 *          Confirm the payload contains:
 *            event=conversion
 *            transaction_id=cs_test_<same ID from Step 2>
 *            value=4  (small) or 8 (large)
 *            currency=USD
 *
 * Step 5 — Refresh the success page. Confirm the gtag conversion does NOT
 *          fire again (sessionStorage keys have been removed after first read).
 *
 * If the Stripe checkout URL format ever changes (e.g. the session ID moves
 * to a query parameter, or the prefix changes from cs_test_/cs_live_), this
 * integration test will fail and prompt a regex update in gtag.ts.
 * ─────────────────────────────────────────────────────────────────────────────
 */

import Stripe from 'stripe';
import { describe, it, expect, beforeAll } from 'vitest';

/** Re-declare the same regex used by the frontend so the test is self-contained. */
const SESSION_ID_REGEX = /cs_(?:test|live)_[A-Za-z0-9]+/;

const stripeKey = process.env.STRIPE_SECRET_KEY;

describe.skipIf(!stripeKey)(
  'Stripe checkout URL format (real Stripe test API)',
  () => {
    let stripe: Stripe;
    let session: Stripe.Checkout.Session;

    beforeAll(async () => {
      stripe = new Stripe(stripeKey!);

      // Create a minimal test checkout session using inline price_data so
      // no pre-configured products or prices are required.
      session = await stripe.checkout.sessions.create({
        payment_method_types: ['card'],
        line_items: [
          {
            price_data: {
              currency: 'usd',
              product_data: { name: 'Test Token Pack (dedup verification)' },
              unit_amount: 400, // $4.00 — matches the "small" pack value
            },
            quantity: 1,
          },
        ],
        mode: 'payment',
        success_url: 'https://example.com/success',
        cancel_url: 'https://example.com/cancel',
      });
    }, 30_000);

    it('returns a non-null checkout URL', () => {
      expect(session.url).toBeTruthy();
    });

    it('session.id matches the deduplication regex (cs_test_ or cs_live_)', () => {
      // This is the value that will be stored as transaction_id in Google Ads.
      expect(session.id).toMatch(SESSION_ID_REGEX);
    });

    it('the checkout URL contains the session ID at a location the regex can find', () => {
      const url = session.url!;
      const match = url.match(SESSION_ID_REGEX);

      expect(match).not.toBeNull();

      // The extracted value must equal the session ID — confirming that
      // sessionStorage.setItem('checkoutSessionId', extractStripeSessionId(url))
      // stores exactly the right string.
      expect(match![0]).toBe(session.id);
    });

    it('session ID and URL are logged for manual inspection', () => {
      // Not an assertion — printed so reviewers can confirm the format visually.
      console.info('✅ Stripe checkout session created in test mode');
      console.info('   session.id :', session.id);
      console.info('   session.url:', session.url);
      console.info('   Regex match:', session.url!.match(SESSION_ID_REGEX)?.[0]);
    });
  }
);
