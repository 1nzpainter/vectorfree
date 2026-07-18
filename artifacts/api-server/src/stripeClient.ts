import Stripe from 'stripe';
import { StripeSync } from 'stripe-replit-sync';

export async function getStripeCredentials(): Promise<{ secretKey: string; webhookSecret?: string }> {
  // 1. Prefer directly-set environment secrets (live keys take priority over the connector proxy)
  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (secretKey) {
    return {
      secretKey,
      webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
    };
  }

  // 2. Fall back to the Replit connectors proxy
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
      // fall through
    }
  }

  throw new Error(
    'Stripe credentials not found. ' +
    'Set STRIPE_SECRET_KEY as a Secret, or re-connect Stripe via the Integrations tab.'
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
    // Do NOT pass stripeWebhookSecret here. StripeSync falls back to reading
    // the secret from its stripe._managed_webhooks table when this is absent,
    // which is always current even after the webhook is recreated on startup
    // (e.g. a new dev URL). Passing the env var here would lock in the OLD
    // secret and cause signature verification failures on every webhook.
  });
}
