/**
 * Seed token pack products in Stripe.
 * Safe to run multiple times — checks for existing products first.
 *
 * Run with: pnpm --filter @workspace/scripts exec tsx src/seed-token-packs.ts
 */
import { getUncachableStripeClient } from './stripeClient';

const PACKS = [
  { name: '5 Token Pack', tokenCount: 5, amount: 400, description: '5 image vectorization downloads' },
  { name: '12 Token Pack', tokenCount: 12, amount: 800, description: '12 image vectorization downloads' },
];

async function seed() {
  const stripe = await getUncachableStripeClient();
  console.log('Seeding token pack products in Stripe…\n');

  for (const pack of PACKS) {
    // Check if product already exists
    const existing = await stripe.products.search({
      query: `name:'${pack.name}' AND active:'true'`,
    });

    if (existing.data.length > 0) {
      console.log(`✓ "${pack.name}" already exists (${existing.data[0].id})`);
      continue;
    }

    const product = await stripe.products.create({
      name: pack.name,
      description: pack.description,
      metadata: { tokenCount: String(pack.tokenCount), type: 'token_pack' },
    });

    const price = await stripe.prices.create({
      product: product.id,
      unit_amount: pack.amount,
      currency: 'usd',
    });

    console.log(`✓ Created "${pack.name}" — product: ${product.id}, price: ${price.id} ($${pack.amount / 100})`);
  }

  console.log('\nDone! Webhooks will sync these products to the local database automatically.');
}

seed().catch((err) => { console.error(err); process.exit(1); });
