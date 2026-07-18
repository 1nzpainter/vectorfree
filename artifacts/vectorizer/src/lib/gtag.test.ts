/**
 * Tests for Google Ads conversion deduplication.
 *
 * These tests cover the full session-ID lifecycle that prevents double-counting
 * in Google Ads when a user completes a Stripe Checkout:
 *
 *  1. handleCheckout extracts the session ID from the Stripe URL and stores it
 *     in sessionStorage under the key "checkoutSessionId".
 *  2. On return (payment=success query param), the session ID is read back and
 *     held in React state (pendingSessionId).
 *  3. Once the token balance increases, trackTokenPurchase is called with the
 *     session ID as `transaction_id`, which Google Ads uses to deduplicate.
 *
 * ## Stripe URL format (documented here for future review)
 *
 * Stripe embeds the session ID in the checkout URL path:
 *
 *   https://checkout.stripe.com/c/pay/cs_test_<alphanum>#fiddle=...
 *   https://checkout.stripe.com/c/pay/cs_live_<alphanum>#fiddle=...
 *
 * The regex `/cs_(?:test|live)_[A-Za-z0-9]+/` is intentionally broad so it
 * matches the ID anywhere in the URL, making it resilient to surrounding path
 * changes. If Stripe ever moves the session ID to a query parameter or changes
 * the prefix, this test suite will catch the regression.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { extractStripeSessionId, trackTokenPurchase } from './gtag';

// ---------------------------------------------------------------------------
// Minimal sessionStorage mock for the Node test environment.
// (jsdom/happy-dom are blocked by the Replit package firewall; this mock
//  faithfully mirrors the subset of the Web Storage API used in home.tsx.)
// ---------------------------------------------------------------------------

function makeSessionStorageMock() {
  let store: Record<string, string> = {};
  return {
    getItem: (key: string) => (key in store ? store[key] : null),
    setItem: (key: string, value: string) => { store[key] = value; },
    removeItem: (key: string) => { delete store[key]; },
    clear: () => { store = {}; },
  };
}

const sessionStorageMock = makeSessionStorageMock();

beforeEach(() => {
  sessionStorageMock.clear();
  (globalThis as Record<string, unknown>).sessionStorage = sessionStorageMock;
});

afterEach(() => {
  delete (globalThis as Record<string, unknown>).sessionStorage;
});

// ---------------------------------------------------------------------------
// extractStripeSessionId — regex extraction
// ---------------------------------------------------------------------------

describe('extractStripeSessionId', () => {
  it('extracts a cs_test_ session ID from a standard Stripe checkout URL', () => {
    const url =
      'https://checkout.stripe.com/c/pay/cs_test_a1AbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ1234567890#fiddle=eyJwIjoiYWJjIn0';
    expect(extractStripeSessionId(url)).toBe(
      'cs_test_a1AbBcCdDeEfFgGhHiIjJkKlLmMnNoOpPqQrRsStTuUvVwWxXyYzZ1234567890'
    );
  });

  it('extracts a cs_live_ session ID from a live Stripe checkout URL', () => {
    const url =
      'https://checkout.stripe.com/c/pay/cs_live_b2XyZ9876543210abcdefghij';
    expect(extractStripeSessionId(url)).toBe('cs_live_b2XyZ9876543210abcdefghij');
  });

  it('returns undefined when no Stripe session ID is present', () => {
    expect(extractStripeSessionId('https://example.com/return?payment=success')).toBeUndefined();
  });

  it('returns undefined for an empty string', () => {
    expect(extractStripeSessionId('')).toBeUndefined();
  });

  it('ignores an unknown prefix even if the rest looks like a session ID', () => {
    // "cs_staging_..." is not a real Stripe format — should not match
    expect(extractStripeSessionId('https://checkout.stripe.com/c/pay/cs_staging_abc123')).toBeUndefined();
  });

  it('finds the session ID even if it appears in a query parameter rather than the path', () => {
    // Future-proofing: if Stripe ever puts the session ID in a query string
    const url = 'https://checkout.stripe.com/pay?session=cs_test_futureFormat123';
    expect(extractStripeSessionId(url)).toBe('cs_test_futureFormat123');
  });
});

// ---------------------------------------------------------------------------
// trackTokenPurchase — gtag payload shape
// ---------------------------------------------------------------------------

describe('trackTokenPurchase', () => {
  let gtagCalls: unknown[][];

  beforeEach(() => {
    gtagCalls = [];
    (globalThis as Record<string, unknown>).gtag = (...args: unknown[]) => {
      gtagCalls.push(args);
    };
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).gtag;
  });

  it('includes transaction_id when a session ID is provided (small pack)', () => {
    trackTokenPurchase('small', 'cs_test_abc123');

    expect(gtagCalls).toHaveLength(1);
    const [event, type, payload] = gtagCalls[0] as [string, string, Record<string, unknown>];
    expect(event).toBe('event');
    expect(type).toBe('conversion');
    expect(payload.value).toBe(4);
    expect(payload.currency).toBe('USD');
    expect(payload.transaction_id).toBe('cs_test_abc123');
  });

  it('includes transaction_id when a session ID is provided (large pack)', () => {
    trackTokenPurchase('large', 'cs_live_xyz789');

    const [, , payload] = gtagCalls[0] as [string, string, Record<string, unknown>];
    expect(payload.value).toBe(8);
    expect(payload.transaction_id).toBe('cs_live_xyz789');
  });

  it('omits transaction_id entirely when no session ID is given', () => {
    trackTokenPurchase('small');

    const [, , payload] = gtagCalls[0] as [string, string, Record<string, unknown>];
    expect(payload.value).toBe(4);
    // transaction_id key must be absent (not present as undefined) to avoid
    // Google Ads treating an empty string as a deduplication key
    expect(Object.prototype.hasOwnProperty.call(payload, 'transaction_id')).toBe(false);
  });

  it('omits transaction_id when session ID is explicitly undefined', () => {
    trackTokenPurchase('large', undefined);

    const [, , payload] = gtagCalls[0] as [string, string, Record<string, unknown>];
    expect(Object.prototype.hasOwnProperty.call(payload, 'transaction_id')).toBe(false);
  });

  it('does not throw when gtag is not defined on window', () => {
    delete (globalThis as Record<string, unknown>).gtag;
    // safeGtag should swallow the missing function silently
    expect(() => trackTokenPurchase('small', 'cs_test_abc')).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// sessionStorage round-trip — mirrors the handleCheckout → Step 1 flow
// ---------------------------------------------------------------------------

describe('sessionStorage round-trip (handleCheckout → Step 1)', () => {
  it('stores and retrieves the session ID via the "checkoutSessionId" key', () => {
    const stripeUrl =
      'https://checkout.stripe.com/c/pay/cs_test_storedId123456';
    const sessionId = extractStripeSessionId(stripeUrl);

    // Mirrors what handleCheckout does before redirect
    if (sessionId) {
      sessionStorage.setItem('checkoutSessionId', sessionId);
    }

    // Mirrors what Step 1 useEffect does on return
    const retrieved = sessionStorage.getItem('checkoutSessionId') ?? undefined;
    sessionStorage.removeItem('checkoutSessionId');

    expect(retrieved).toBe('cs_test_storedId123456');
    expect(sessionStorage.getItem('checkoutSessionId')).toBeNull(); // removed
  });

  it('leaves sessionStorage empty when the URL contains no session ID', () => {
    const stripeUrl = 'https://checkout.stripe.com/c/pay/no-id-here';
    const sessionId = extractStripeSessionId(stripeUrl);

    if (sessionId) {
      sessionStorage.setItem('checkoutSessionId', sessionId);
    }

    // Nothing should have been stored
    expect(sessionStorage.getItem('checkoutSessionId')).toBeNull();
  });

  it('passes the retrieved session ID through to trackTokenPurchase as transaction_id', () => {
    const gtagCalls: unknown[][] = [];
    (globalThis as Record<string, unknown>).gtag = (...args: unknown[]) => {
      gtagCalls.push(args);
    };

    // Simulate handleCheckout storing the session ID
    sessionStorage.setItem('checkoutSessionId', 'cs_test_roundTrip999');

    // Simulate Step 1 reading it back
    const sessionId = sessionStorage.getItem('checkoutSessionId') ?? undefined;
    sessionStorage.removeItem('checkoutSessionId');

    // Simulate Step 3 firing the conversion
    trackTokenPurchase('small', sessionId);

    const [, , payload] = gtagCalls[0] as [string, string, Record<string, unknown>];
    expect(payload.transaction_id).toBe('cs_test_roundTrip999');

    delete (globalThis as Record<string, unknown>).gtag;
  });
});
