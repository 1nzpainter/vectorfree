import Stripe from 'stripe';
import { StripeSync } from 'stripe-replit-sync';

export async function getStripeCredentials(): Promise<{ secretKey: string; webhookSecret?: string }> {
  // 1. Try the Replit connectors proxy (works once the integration is bound to this Repl)
  const hostname = process.env.REPLIT_CONNECTORS_HOSTNAME;
  const xReplitToken = process.env.REPL_IDENTITY
    ? "repl " + process.env.REPL_IDENTITY
    : process.env.WEB_REPL_RENEWAL
      ? "depl " + process.env.WEB_REPL_RENEWAL
      : null;

  if (hostname && xReplitToken) {
    try {
      const resp = await fetch(
        `https://${hostname}/api/v2/connection?include_secrets=true&connector_names=stripe`,
        {
          headers: { Accept: "application/json", X_REPLIT_TOKEN: xReplitToken },
          signal: AbortSignal.timeout(10_000),
        }
      );
      if (resp.ok) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const data = await resp.json() as any;
        const settings = data.items?.[0]?.settings;
        if (settings?.secret_key) {
          return {
            secretKey: settings.secret_key,
            webhookSecret: settings.webhook_secret,
          };
        }
      }
    } catch {
      // fall through to env-var fallback
    }
  }

  // 2. Fall back to a directly-set environment secret
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (secretKey) {
    return {
      secretKey,
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    };
  }

  throw new Error(
    'Stripe credentials not found. ' +
    'Either re-connect Stripe via the Integrations tab, or set STRIPE_SECRET_KEY as a Secret.'
  );
}

export async function getUncachableStripeClient(): Promise<Stripe> {
  const { secretKey } = await getStripeCredentials();
  return new Stripe(secretKey);
}

export async function getStripeSync(): Promise<StripeSync> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) throw new Error('DATABASE_URL environment variable is required');

  const { secretKey, webhookSecret } = await getStripeCredentials();
  return new StripeSync({
    poolConfig: { connectionString: databaseUrl },
    stripeSecretKey: secretKey,
    stripeWebhookSecret: webhookSecret ?? '',
  });
}
