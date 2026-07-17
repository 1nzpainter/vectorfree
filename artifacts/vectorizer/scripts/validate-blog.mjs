#!/usr/bin/env node
/**
 * Post-build validation: confirms that the prerender-blog Vite plugin wrote
 * all expected static HTML files and the sitemap into dist/public/.
 *
 * Checks performed:
 *   1. dist/public/sitemap.xml exists and contains at least as many <url>
 *      entries as there are articles in src/data/articles.ts (plus 2 for the
 *      homepage and /blog listing).
 *   2. dist/public/sitemap.xml contains a <loc> entry for every article slug.
 *   3. dist/public/blog/index.html exists and contains at least one article link.
 *   4. For every slug in src/data/articles.ts:
 *        - dist/public/blog/<slug>/index.html exists
 *        - The file contains a <h1> whose text matches the article's title
 *
 * Exits with code 1 (and prints the failures) if any check fails so that the
 * build pipeline fails loudly rather than silently shipping an empty blog.
 */

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist', 'public');
const ARTICLES_TS = path.join(ROOT, 'src', 'data', 'articles.ts');

// ── 1. Compile articles.ts using Vite's esbuild wrapper ──────────────────────
// Same technique as prerender-blog-plugin.ts so we don't need a separate dep.
const { transformWithEsbuild } = await import('vite');

const raw = fs.readFileSync(ARTICLES_TS, 'utf-8');
const { code: js } = await transformWithEsbuild(raw, ARTICLES_TS, {
  loader: 'ts',
  format: 'esm',
  target: 'node18',
});

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'validate-blog-'));
const tmpFile = path.join(tmpDir, 'articles.mjs');
fs.writeFileSync(tmpFile, js, 'utf-8');

let articles;
try {
  ({ articles } = await import(tmpFile));
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

// ── 2. Run checks ─────────────────────────────────────────────────────────────

const failures = [];

function readFile(filePath) {
  try {
    return fs.readFileSync(filePath, 'utf-8');
  } catch {
    return null;
  }
}

// Check sitemap.xml
const sitemapPath = path.join(DIST, 'sitemap.xml');
const sitemapXml = readFile(sitemapPath);

if (!sitemapXml) {
  failures.push('MISSING  dist/public/sitemap.xml');
} else {
  // Count <url> elements in the sitemap
  const urlMatches = sitemapXml.match(/<url>/g);
  const urlCount = urlMatches ? urlMatches.length : 0;
  // Expected: 1 (homepage) + 1 (/blog listing) + one per article
  const expectedMinUrls = 2 + articles.length;

  if (urlCount < expectedMinUrls) {
    failures.push(
      `INCOMPLETE dist/public/sitemap.xml — found ${urlCount} <url> entries, ` +
        `expected at least ${expectedMinUrls} (2 static + ${articles.length} articles)`,
    );
  }

  // Verify every article slug has a <loc> entry
  for (const article of articles) {
    if (!sitemapXml.includes(`/blog/${article.slug}`)) {
      failures.push(
        `MISSING ENTRY  sitemap.xml has no <loc> for /blog/${article.slug}`,
      );
    }
  }

  // Verify there are no extra <loc> entries for slugs not in articles.ts
  // (guards against ghost URLs from deleted articles surviving in the sitemap)
  const knownSlugs = new Set(articles.map((a) => a.slug));
  const sitemapBlogSlugs = [
    ...sitemapXml.matchAll(/<loc>[^<]*\/blog\/([^/<\s]+)\/?<\/loc>/g),
  ].map((m) => m[1]);
  for (const slug of sitemapBlogSlugs) {
    if (!knownSlugs.has(slug)) {
      failures.push(
        `GHOST ENTRY  sitemap.xml contains <loc> for /blog/${slug} but no matching article exists in articles.ts`,
      );
    }
  }
}

// Check blog index
const blogIndexPath = path.join(DIST, 'blog', 'index.html');
const blogIndexHtml = readFile(blogIndexPath);

if (!blogIndexHtml) {
  failures.push('MISSING  dist/public/blog/index.html');
} else {
  // Must contain at least one article link — the plugin writes href="…/blog/<slug>"
  const hasLinks = articles.some((a) => blogIndexHtml.includes(`/blog/${a.slug}`));
  if (!hasLinks) {
    failures.push(
      `EMPTY    dist/public/blog/index.html — no article links found (expected links to ${articles.length} articles)`,
    );
  }
}

// Check each article page
for (const article of articles) {
  const articlePath = path.join(DIST, 'blog', article.slug, 'index.html');
  const html = readFile(articlePath);

  if (!html) {
    failures.push(`MISSING  dist/public/blog/${article.slug}/index.html`);
    continue;
  }

  // Look for <h1>…</h1> containing the article title
  const h1Match = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
  if (!h1Match) {
    failures.push(`NO <h1>  dist/public/blog/${article.slug}/index.html`);
    continue;
  }

  // The plugin HTML-escapes titles; unescape for a clean comparison
  const h1Text = h1Match[1]
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'")
    .trim();

  if (h1Text !== article.title) {
    failures.push(
      `BAD <h1> dist/public/blog/${article.slug}/index.html\n` +
        `         expected: "${article.title}"\n` +
        `         got:      "${h1Text}"`,
    );
  }
}

// ── 3. Report ─────────────────────────────────────────────────────────────────

// sitemap (1) + blog index (1) + one HTML file per article
const total = 2 + articles.length;
const passed = total - failures.length;

if (failures.length === 0) {
  console.log(`validate-blog: all ${total} checks passed ✓`);
  process.exit(0);
} else {
  console.error(`validate-blog: ${failures.length} of ${total} checks FAILED\n`);
  for (const f of failures) {
    console.error(`  ✗ ${f}`);
  }
  console.error(`\n${passed} of ${total} checks passed`);
  process.exit(1);
}
