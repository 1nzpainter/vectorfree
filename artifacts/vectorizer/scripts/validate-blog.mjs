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
 *   4. dist/public/blog/index.html has a non-empty <meta name="description">.
 *   5. dist/public/blog/index.html has a <link rel="canonical"> containing /blog.
 *   6. For every slug in src/data/articles.ts:
 *        - dist/public/blog/<slug>/index.html exists
 *        - The file contains a <h1> whose text matches the article's title
 *        - The file has a non-empty <meta name="description">
 *        - The file has a <link rel="canonical"> containing /blog/<slug>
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

// ── Helper: check meta description and canonical URL in an HTML string ────────

/**
 * Returns an array of failure strings (empty = all good).
 * @param {string} html       - Raw HTML content
 * @param {string} label      - Human-readable label for error messages (e.g. "dist/public/blog/index.html")
 * @param {string} expectedCanonicalSubstr - Substring that must appear in the canonical href
 */
function checkMetaAndCanonical(html, label, expectedCanonicalSubstr) {
  const errs = [];

  // <meta name="description" content="…"> — must be present and non-empty
  const metaMatch = html.match(/<meta\s[^>]*name=["']description["'][^>]*>/i)
    ?? html.match(/<meta\s[^>]*content=["'][^"']*["'][^>]*name=["']description["'][^>]*>/i);
  if (!metaMatch) {
    errs.push(`NO META DESC   ${label} — <meta name="description"> is missing`);
  } else {
    const contentMatch = metaMatch[0].match(/content=["']([^"']*)["']/i);
    const content = contentMatch ? contentMatch[1].trim() : '';
    if (!content) {
      errs.push(`EMPTY META DESC   ${label} — <meta name="description" content=""> is blank`);
    }
  }

  // <link rel="canonical" href="…"> — must be present and contain the expected path
  const canonicalMatch = html.match(/<link\s[^>]*rel=["']canonical["'][^>]*>/i)
    ?? html.match(/<link\s[^>]*href=["'][^"']*["'][^>]*rel=["']canonical["'][^>]*>/i);
  if (!canonicalMatch) {
    errs.push(`NO CANONICAL   ${label} — <link rel="canonical"> is missing`);
  } else {
    const hrefMatch = canonicalMatch[0].match(/href=["']([^"']*)["']/i);
    const href = hrefMatch ? hrefMatch[1].trim() : '';
    if (!href) {
      errs.push(`EMPTY CANONICAL   ${label} — <link rel="canonical" href=""> is blank`);
    } else if (!href.includes(expectedCanonicalSubstr)) {
      errs.push(
        `BAD CANONICAL   ${label}\n` +
          `         expected href to contain: "${expectedCanonicalSubstr}"\n` +
          `         got:                      "${href}"`,
      );
    }
  }

  return errs;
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

  // Meta description and canonical URL
  for (const err of checkMetaAndCanonical(blogIndexHtml, 'dist/public/blog/index.html', '/blog')) {
    failures.push(err);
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
  } else {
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

  // Meta description and canonical URL
  for (const err of checkMetaAndCanonical(
    html,
    `dist/public/blog/${article.slug}/index.html`,
    `/blog/${article.slug}`,
  )) {
    failures.push(err);
  }
}

// ── 3. Report ─────────────────────────────────────────────────────────────────

// sitemap (1) + blog index (3: links, meta desc, canonical)
// + per article (3 each: h1, meta desc, canonical)
const total = 1 + 3 + articles.length * 3;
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
