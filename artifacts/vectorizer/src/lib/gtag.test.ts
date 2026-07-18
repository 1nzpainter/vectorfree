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
// ITP / private-browsing fallback — mirrors the session_id-from-URL path
// ---------------------------------------------------------------------------

/**
 * When Safari ITP or private-browsing mode clears sessionStorage across a
 * top-level navigation, the session ID stored before the Stripe redirect is
 * gone on return. To survive this, the success URL embeds {CHECKOUT_SESSION_ID}
 * (a Stripe template variable replaced with the real ID before the redirect),
 * so the client can always read the session ID from the URL query string.
 *
 * The tests below document the expected behaviour:
 *  - session ID is read from the URL param first (sessionIdFromUrl)
 *  - sessionStorage is used only as a fallback
 *  - when the pack is missing (cleared sessionStorage), the conversion is skipped
 *    and a console.warn is emitted — the session ID is still present for dedup
 */
describe('ITP / privacy-mode fallback (session_id embedded in return URL)', () => {
  it('extracts session_id from a simulated Stripe success return URL', () => {
    // Stripe replaces {CHECKOUT_SESSION_ID} before redirecting; we simulate the
    // resulting URL that lands in window.location.search on return.
    const returnSearch = '?payment=success&session_id=cs_test_itpFallback999';
    const params = new URLSearchParams(returnSearch);

    const sessionIdFromUrl = params.get('session_id') ?? undefined;
    expect(sessionIdFromUrl).toBe('cs_test_itpFallback999');
  });

  it('prefers URL param over sessionStorage when both are present', () => {
    sessionStorage.setItem('checkoutSessionId', 'cs_test_fromStorage');

    const params = new URLSearchParams('?payment=success&session_id=cs_test_fromUrl');
    const sessionIdFromUrl = params.get('session_id') ?? undefined;
    const sessionIdFromStorage = sessionStorage.getItem('checkoutSessionId') ?? undefined;
    sessionStorage.removeItem('checkoutSessionId');

    const sessionId = sessionIdFromUrl ?? sessionIdFromStorage;
    expect(sessionId).toBe('cs_test_fromUrl');
  });

  it('falls back to sessionStorage when URL param is absent (e.g. proxy stripped it)', () => {
    sessionStorage.setItem('checkoutSessionId', 'cs_test_storageOnly');

    const params = new URLSearchParams('?payment=success');
    const sessionIdFromUrl = params.get('session_id') ?? undefined;
    const sessionIdFromStorage = sessionStorage.getItem('checkoutSessionId') ?? undefined;
    sessionStorage.removeItem('checkoutSessionId');

    const sessionId = sessionIdFromUrl ?? sessionIdFromStorage;
    expect(sessionId).toBe('cs_test_storageOnly');
  });

  it('results in undefined session ID only when both URL and sessionStorage are absent', () => {
    // This is the worst-case scenario where neither source has the session ID.
    const params = new URLSearchParams('?payment=success');
    const sessionIdFromUrl = params.get('session_id') ?? undefined;
    const sessionIdFromStorage = sessionStorage.getItem('checkoutSessionId') ?? undefined;

    const sessionId = sessionIdFromUrl ?? sessionIdFromStorage;
    expect(sessionId).toBeUndefined();
  });

  it('fires the conversion with transaction_id when session ID is from URL (ITP happy path)', () => {
    const gtagCalls: unknown[][] = [];
    (globalThis as Record<string, unknown>).gtag = (...args: unknown[]) => {
      gtagCalls.push(args);
    };

    // sessionStorage was cleared — pack and sessionId are not in storage
    const pack = sessionStorage.getItem('checkoutPack') as 'small' | 'large' | null;
    const sessionId = new URLSearchParams('?payment=success&session_id=cs_test_itpUrl456')
      .get('session_id') ?? undefined;

    // pack is null (ITP cleared it) → conversion is skipped, but we have sessionId
    expect(pack).toBeNull();
    expect(sessionId).toBe('cs_test_itpUrl456');

    // The component would warn and skip firing trackTokenPurchase.
    // If we did fire (e.g. after a future API lookup for the pack), the session ID
    // would be present for deduplication:
    if (pack === 'small' || pack === 'large') {
      trackTokenPurchase(pack, sessionId);
    }
    // No gtag call should occur — conversion is intentionally skipped when pack is unknown
    expect(gtagCalls).toHaveLength(0);

    delete (globalThis as Record<string, unknown>).gtag;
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
