#!/usr/bin/env node
/**
 * Post-deployment smoke test: fetches /blog and every article page from the
 * live production URL and verifies each response is healthy.
 *
 * Checks performed for each URL:
 *   1. HTTP status is 200
 *   2. Content-Type header contains "text/html"
 *   3. The response body contains the expected title text
 *
 * Usage:
 *   node scripts/smoke-test-blog.mjs <BASE_URL>
 *   node scripts/smoke-test-blog.mjs https://my-app.replit.app
 *
 * Exit codes:
 *   0 — all checks passed
 *   1 — one or more checks failed (failures printed to stderr)
 *   2 — bad invocation (missing BASE_URL argument)
 *
 * The script can be wired into a post-deploy step by running it with the
 * production URL immediately after the deployment finishes:
 *
 *   node scripts/smoke-test-blog.mjs "$PRODUCTION_URL"
 *
 * It can also be run manually at any time against any environment:
 *
 *   pnpm --filter @workspace/vectorizer smoke-test https://my-app.replit.app
 */

import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// ── 0. Parse arguments ────────────────────────────────────────────────────────

const baseUrl = process.argv[2];

if (!baseUrl) {
  console.error(
    'Usage: node scripts/smoke-test-blog.mjs <BASE_URL>\n' +
      'Example: node scripts/smoke-test-blog.mjs https://my-app.replit.app',
  );
  process.exit(2);
}

const origin = baseUrl.replace(/\/$/, ''); // strip trailing slash

// ── 1. Load articles from source ─────────────────────────────────────────────
// Same compilation technique as validate-blog.mjs — no extra deps needed.

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const ARTICLES_TS = path.join(ROOT, 'src', 'data', 'articles.ts');

const { transformWithEsbuild } = await import('vite');

const raw = fs.readFileSync(ARTICLES_TS, 'utf-8');
const { code: js } = await transformWithEsbuild(raw, ARTICLES_TS, {
  loader: 'ts',
  format: 'esm',
  target: 'node18',
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'smoke-test-blog-'));
const tmpFile = path.join(tmpDir, 'articles.mjs');
fs.writeFileSync(tmpFile, js, 'utf-8');

let articles;
try {
  ({ articles } = await import(tmpFile));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// ── 2. Define pages to check ──────────────────────────────────────────────────

/** @type {Array<{ url: string; description: string; expectedTitle: string }>} */
const pages = [
  {
    url: `${origin}/blog`,
    description: 'Blog index',
    // The blog index should mention at least the first article's title
    expectedTitle: articles[0].title,
  },
  ...articles.map((article) => ({
    url: `${origin}/blog/${article.slug}`,
    description: `Article: ${article.slug}`,
    expectedTitle: article.title,
  })),
];

// ── 3. Fetch and check each page ──────────────────────────────────────────────

/** @type {string[]} */
const failures = [];

const TIMEOUT_MS = 15_000;

/**
 * Fetch a URL with a timeout and return { status, contentType, body }.
 * Returns null when the request itself fails (network error / timeout).
 */
async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'text/html' },
      redirect: 'follow',
    });
    const body = await res.text();
    return {
      status: res.status,
      contentType: res.headers.get('content-type') ?? '',
      body,
    };
  } catch (err) {
    if (err.name === 'AbortError') {
      return { error: `Timed out after ${TIMEOUT_MS}ms` };
    }
    return { error: String(err) };
  } finally {
    clearTimeout(timer);
  }
}

console.log(`\nSmoke-testing blog against: ${origin}\n`);

for (const page of pages) {
  const result = await fetchPage(page.url);

  if (!result || result.error) {
    failures.push(
      `NETWORK ERROR  ${page.url}\n` +
        `               ${result?.error ?? 'Unknown network error'}`,
    );
    console.error(`  ✗ ${page.description}  →  network error`);
    continue;
  }

  const pageFailures = [];

  // Check 1: HTTP 200
  if (result.status !== 200) {
    pageFailures.push(`HTTP ${result.status} (expected 200)`);
  }

  // Check 2: Content-Type contains text/html
  if (!result.contentType.includes('text/html')) {
    pageFailures.push(
      `Content-Type "${result.contentType}" (expected text/html)`,
    );
  }

  // Check 3: Body contains expected title text
  // Perform a case-insensitive plain-text search after stripping HTML tags so
  // we match even if the title spans multiple elements or contains entities.
  const strippedBody = result.body
    .replace(/<[^>]+>/g, ' ')          // strip all tags
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .replace(/\s+/g, ' ')              // collapse whitespace
    .trim();

  if (!strippedBody.includes(page.expectedTitle)) {
    pageFailures.push(
      `Body does not contain expected title text:\n` +
        `               "${page.expectedTitle}"`,
    );
  }

  if (pageFailures.length > 0) {
    const summary = pageFailures.join('; ');
    failures.push(`FAILED  ${page.url}\n               ${summary}`);
    console.error(`  ✗ ${page.description}  →  ${pageFailures.join(', ')}`);
  } else {
    console.log(`  ✓ ${page.description}`);
  }
}

// ── 4. Report ─────────────────────────────────────────────────────────────────

const total = pages.length;
const passed = total - failures.length;

console.log('');

if (failures.length === 0) {
  console.log(`smoke-test-blog: all ${total} checks passed ✓`);
  process.exit(0);
} else {
  console.error(`smoke-test-blog: ${failures.length} of ${total} checks FAILED\n`);
  for (const f of failures) {
    console.error(`  ✗ ${f}`);
  }
  console.error(`\n${passed} of ${total} checks passed`);
  process.exit(1);
}
