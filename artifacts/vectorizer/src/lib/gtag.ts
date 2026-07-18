/**
 * Google Ads conversion tracking helpers.
 *
 * HOW TO FILL IN THE LABELS
 * --------------------------
 * 1. In Google Ads go to Goals → Conversions → Summary.
 * 2. Click the conversion action you want (e.g. "SVG Download").
 * 3. Open "Tag setup" → "Install the tag yourself".
 * 4. Find the snippet:  gtag('event', 'conversion', { 'send_to': 'AW-1038605859/XXXXXXXXXX' })
 * 5. Copy the part after the slash (XXXXXXXXXX) and paste it below.
 */

const GADS_ID = 'AW-1038605859';

/**
 * Label for the "SVG downloaded" conversion action.
 * Replace TODO_DOWNLOAD_LABEL with the value from your Google Ads account.
 */
const DOWNLOAD_CONVERSION_LABEL = '5mBICLbWmdIcEKO8n-8D';

/**
 * Label for the "Token pack purchased" conversion action.
 * Replace TODO_PURCHASE_LABEL with the value from your Google Ads account.
 * If you only want one conversion action, you can use the same label as above.
 */
const PURCHASE_CONVERSION_LABEL = 'I-z2CMuDmtIcEKO8n-8D';

/** Declare gtag on window so TypeScript doesn't complain. */
declare function gtag(...args: unknown[]): void;

function safeGtag(...args: unknown[]): void {
  if (typeof gtag === 'function') {
    gtag(...args);
  }
}

/**
 * Fire a conversion event when a user successfully downloads an SVG.
 * Call this immediately after the download link is triggered.
 */
export function trackSvgDownload(): void {
  safeGtag('event', 'conversion', {
    send_to: `${GADS_ID}/${DOWNLOAD_CONVERSION_LABEL}`,
  });
}

/**
 * Fire a conversion event when a user completes a token-pack purchase.
 *
 * @param pack      - 'small' (5 tokens, $4) or 'large' (12 tokens, $8)
 * @param sessionId - Stripe Checkout session ID used as transaction_id to
 *                    deduplicate repeat firings (optional but recommended).
 */
export function trackTokenPurchase(pack: 'small' | 'large', sessionId?: string): void {
  const packValues: Record<string, number> = { small: 4, large: 8 };
  const value = packValues[pack] ?? 0;

  safeGtag('event', 'conversion', {
    send_to: `${GADS_ID}/${PURCHASE_CONVERSION_LABEL}`,
    value,
    currency: 'USD',
    ...(sessionId ? { transaction_id: sessionId } : {}),
  });
}
