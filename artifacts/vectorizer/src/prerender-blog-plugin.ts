/**
 * Vite plugin: pre-render /blog and /blog/:slug routes to static HTML.
 *
 * Why: The app is a React SPA, so crawlers that don't execute JavaScript
 * see an empty <div id="root">. This plugin writes full HTML files for
 * every article route so AI answer engines (ChatGPT, Perplexity, etc.)
 * and regular crawlers can index the article text without needing JS.
 *
 * How: During writeBundle, we query the articles table directly (using pg)
 * to get all published articles — including AI-generated ones — then write
 * one HTML file per route. The app still uses createRoot (not hydrateRoot),
 * so React replaces pre-rendered content when JS loads (no hydration mismatch).
 * Falls back to the static articles.ts seed data if the DB is unreachable.
 */

import path from 'path';
import fs from 'fs';
import fsPromises from 'node:fs/promises';
import os from 'os';
import { transformWithEsbuild, type Plugin, type ViteDevServer } from 'vite';
import { injectArticleMetadata, injectBlogListingMetadata } from './prerender-blog';
import type { Article } from './data/articles';

/** Fetch all published articles from the DB using a direct pg connection. */
async function fetchArticlesFromDb(): Promise<Article[]> {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) return [];
  try {
    // Dynamic import so pg isn't bundled into the browser build
    const { Pool } = await import('pg' as any);
    const pool = new Pool({ connectionString, max: 1 });
    try {
      const result = await pool.query<{
        slug: string; title: string; meta_description: string;
        publish_date: string; updated_date: string | null;
        excerpt: string; sections: Article['sections']; related_slugs: string[] | null;
      }>(
        `SELECT slug, title, meta_description, publish_date, updated_date,
                excerpt, sections, related_slugs
         FROM articles WHERE status = 'published'
         ORDER BY publish_date DESC`
      );
      return result.rows.map((r) => ({
        slug: r.slug,
        title: r.title,
        metaDescription: r.meta_description,
        publishDate: r.publish_date,
        updatedDate: r.updated_date ?? undefined,
        excerpt: r.excerpt,
        sections: r.sections,
        relatedSlugs: r.related_slugs ?? undefined,
      }));
    } finally {
      await pool.end();
    }
  } catch (err) {
    console.warn('[prerender-blog] DB query failed, falling back to static articles:', err);
    return [];
  }
}

// Single source of truth for the production URL — keeps canonical tags and OG
// metadata consistent between dev-middleware output and build-time HTML files.
const SITE_URL = process.env.VITE_SITE_URL ?? 'https://vector.free';
const SITE_NAME = 'VectorFree';


function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;');
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

/** Extract <script> and <link rel="stylesheet"> tags from the built index.html */
function extractAssetTags(indexHtml: string): string {
  const tags: string[] = [];
  // stylesheet links
  const linkRe = /<link[^>]+rel="stylesheet"[^>]*>/g;
  for (const m of indexHtml.matchAll(linkRe)) tags.push(m[0]);
  // module preload links
  const preloadRe = /<link[^>]+rel="modulepreload"[^>]*>/g;
  for (const m of indexHtml.matchAll(preloadRe)) tags.push(m[0]);
  // script tags
  const scriptRe = /<script[^>]*src="[^"]*"[^>]*><\/script>/g;
  for (const m of indexHtml.matchAll(scriptRe)) tags.push(m[0]);
  return tags.join('\n    ');
}

function buildBlogListHtml(articles: Article[], assetTags: string, basePath: string): string {
  const canonicalUrl = `${SITE_URL}/blog`;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: `${SITE_NAME} Blog`,
    description:
      'Guides, tips, and explainers about SVG, image vectorization, and vector graphics for designers and developers.',
    url: canonicalUrl,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    blogPost: articles.map((a) => ({
      '@type': 'BlogPosting',
      headline: a.title,
      description: a.metaDescription,
      url: `${SITE_URL}/blog/${a.slug}`,
      datePublished: a.publishDate,
    })),
  };

  const articleItems = articles
    .map(
      (a) => `
        <article>
          <time datetime="${escapeHtml(a.publishDate)}">${formatDate(a.publishDate)}</time>
          <h2><a href="${basePath}/blog/${escapeHtml(a.slug)}">${escapeHtml(a.title)}</a></h2>
          <p>${escapeHtml(a.excerpt)}</p>
        </article>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1" />
    <title>Blog — SVG, Vectorization &amp; Image Conversion Guides | ${SITE_NAME}</title>
    <meta name="description" content="Practical guides on converting images to SVG, vectorizing logos, understanding vector formats, and getting the most out of your graphic design workflow." />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonicalUrl}" />
    <link rel="alternate" hreflang="en" href="${canonicalUrl}" />
    <meta property="og:title" content="Blog — SVG &amp; Vectorization Guides | ${SITE_NAME}" />
    <meta property="og:description" content="Practical guides on converting images to SVG, vectorizing logos, and understanding vector formats." />
    <meta property="og:type" content="website" />
    <meta property="og:url" content="${canonicalUrl}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta name="twitter:card" content="summary_large_image" />
    <script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    ${assetTags}
  </head>
  <body>
    <div id="root"><main>
      <header>
        <a href="${basePath}/">${SITE_NAME}</a>
      </header>
      <h1>SVG &amp; Vectorization Guides</h1>
      <p>Practical answers to the most common questions about converting images to SVG, working with vector files, and getting clean results every time.</p>
      <section>${articleItems}
      </section>
    </main></div>
    <noscript>Enable JavaScript to use the full interactive app.</noscript>
  </body>
</html>`;
}

function buildArticleHtml(article: Article, assetTags: string, basePath: string): string {
  const canonicalUrl = `${SITE_URL}/blog/${article.slug}`;

  const articleLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.metaDescription,
    url: canonicalUrl,
    datePublished: article.publishDate,
    dateModified: article.updatedDate ?? article.publishDate,
    author: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
  };

  const faqLd = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: article.sections.map((s) => ({
      '@type': 'Question',
      name: s.question,
      acceptedAnswer: { '@type': 'Answer', text: s.answer },
    })),
  };

  const sections = article.sections
    .map(
      (s) => `
        <section>
          <h2>${escapeHtml(s.question)}</h2>
          <p>${escapeHtml(s.answer)}</p>
        </section>`,
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1" />
    <title>${escapeHtml(article.title)} | ${SITE_NAME}</title>
    <meta name="description" content="${escapeHtml(article.metaDescription)}" />
    <meta name="robots" content="index, follow" />
    <link rel="canonical" href="${canonicalUrl}" />
    <link rel="alternate" hreflang="en" href="${canonicalUrl}" />
    <meta property="og:title" content="${escapeHtml(article.title)}" />
    <meta property="og:description" content="${escapeHtml(article.metaDescription)}" />
    <meta property="og:type" content="article" />
    <meta property="og:url" content="${canonicalUrl}" />
    <meta property="og:site_name" content="${SITE_NAME}" />
    <meta property="article:published_time" content="${escapeHtml(article.publishDate)}" />
    <meta property="article:modified_time" content="${escapeHtml(article.updatedDate ?? article.publishDate)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${escapeHtml(article.title)}" />
    <meta name="twitter:description" content="${escapeHtml(article.metaDescription)}" />
    <script type="application/ld+json">${JSON.stringify(articleLd)}</script>
    <script type="application/ld+json">${JSON.stringify(faqLd)}</script>
    <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
    ${assetTags}
  </head>
  <body>
    <div id="root"><main>
      <header>
        <a href="${basePath}/">${SITE_NAME}</a>
        <a href="${basePath}/blog">← All articles</a>
      </header>
      <article>
        <a href="${basePath}/blog">${SITE_NAME} Blog</a>
        <h1>${escapeHtml(article.title)}</h1>
        <p>${escapeHtml(article.excerpt)}</p>
        <time datetime="${escapeHtml(article.publishDate)}">${formatDate(article.publishDate)}</time>
        ${sections}
      </article>
    </main></div>
    <noscript>Enable JavaScript to use the full interactive app.</noscript>
  </body>
</html>`;
}

export function prerenderBlogPlugin(): Plugin {
  let outDir: string;
  let resolvedBase: string;

  return {
    name: 'prerender-blog',

    configResolved(config) {
      outDir = config.build.outDir;
      // base is like "/vectorizer/" — strip trailing slash for href use
      resolvedBase = (config.base ?? '/').replace(/\/$/, '');
    },

    // ── Dev-server middleware ──────────────────────────────────────────────
    // Intercepts /blog and /blog/:slug in dev mode and returns pre-rendered
    // HTML so social preview bots and AI crawlers see full metadata + content.
    configureServer(server: ViteDevServer) {
      server.middlewares.use(async (req, res, next) => {
        try {
          const url = (req.url ?? '/').split('?')[0];
          const base = resolvedBase;
          const localUrl =
            base && url.startsWith(base) ? url.slice(base.length) || '/' : url;

          let articleSlug: string | null = null;
          let isBlogListing = false;

          if (localUrl === '/blog' || localUrl === '/blog/') {
            isBlogListing = true;
          } else {
            const m = localUrl.match(/^\/blog\/([^/]+?)\/?$/);
            if (m) articleSlug = m[1];
          }

          if (!isBlogListing && !articleSlug) return next();

          // Compile articles.ts at runtime so we don't need to import it statically
          const articlesTs = path.resolve(import.meta.dirname, 'data/articles.ts');
          const raw = await fsPromises.readFile(articlesTs, 'utf-8');
          const { code: js } = await transformWithEsbuild(raw, articlesTs, {
            loader: 'ts',
            format: 'esm',
            target: 'node18',
          });
          const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prerender-dev-'));
          const tmpFile = path.join(tmpDir, 'articles.mjs');
          fs.writeFileSync(tmpFile, js, 'utf-8');
          // The dynamic import produces a runtime-typed module; cast via unknown
          // to Article[] which is structurally compatible with the data shape.
          const { articles } = (await import(tmpFile)) as unknown as {
            articles: Article[];
          };
          fs.rmSync(tmpDir, { recursive: true, force: true });

          // Read and Vite-transform index.html (adds HMR, resolves @/, etc.)
          const rawHtml = await fsPromises.readFile(
            path.resolve(import.meta.dirname, '..', 'index.html'),
            'utf-8',
          );
          const transformed = await server.transformIndexHtml(url, rawHtml);

          let finalHtml: string;
          if (isBlogListing) {
            finalHtml = injectBlogListingMetadata(transformed, articles);
          } else {
            const article = articles.find((a) => a.slug === articleSlug);
            if (!article) return next();
            finalHtml = injectArticleMetadata(transformed, article);
          }

          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(finalHtml);
        } catch (err) {
          next(err);
        }
      });
    },

    async writeBundle() {
      // ── 1. Load articles: DB first, fall back to static articles.ts ───────
      let articles: Article[] = await fetchArticlesFromDb();

      if (articles.length === 0) {
        // DB unavailable or empty — compile and import the static seed file
        const articlesTs = path.resolve(import.meta.dirname, 'data/articles.ts');
        const raw = fs.readFileSync(articlesTs, 'utf-8');
        const { code: js } = await transformWithEsbuild(raw, articlesTs, {
          loader: 'ts',
          format: 'esm',
          target: 'node18',
        });
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'prerender-'));
        const tmpFile = path.join(tmpDir, 'articles.mjs');
        fs.writeFileSync(tmpFile, js, 'utf-8');
        const mod = (await import(tmpFile)) as { articles: Article[] };
        articles = mod.articles;
        fs.rmSync(tmpDir, { recursive: true, force: true });
        this.info(`prerender-blog: DB unavailable, using ${articles.length} static articles`);
      } else {
        this.info(`prerender-blog: loaded ${articles.length} articles from DB`);
      }

      // ── 2. Read the built index.html for asset tags ───────────────────
      const indexHtmlPath = path.join(outDir, 'index.html');
      const indexHtml = fs.readFileSync(indexHtmlPath, 'utf-8');
      const assetTags = extractAssetTags(indexHtml);

      // ── 3. Write /blog/index.html ──────────────────────────────────────
      const blogDir = path.join(outDir, 'blog');
      fs.mkdirSync(blogDir, { recursive: true });
      fs.writeFileSync(
        path.join(blogDir, 'index.html'),
        buildBlogListHtml(articles, assetTags, resolvedBase),
        'utf-8',
      );
      this.info(`prerender-blog: wrote blog/index.html`);

      // ── 4. Write /blog/[slug]/index.html for each article ─────────────
      for (const article of articles) {
        const slugDir = path.join(blogDir, article.slug);
        fs.mkdirSync(slugDir, { recursive: true });
        fs.writeFileSync(
          path.join(slugDir, 'index.html'),
          buildArticleHtml(article, assetTags, resolvedBase),
          'utf-8',
        );
        this.info(`prerender-blog: wrote blog/${article.slug}/index.html`);
      }

      // ── 5. Generate sitemap.xml ────────────────────────────────────────
      const sitemapEntries: string[] = [
        `  <url>\n    <loc>${SITE_URL}/</loc>\n    <changefreq>weekly</changefreq>\n    <priority>1.0</priority>\n  </url>`,
        `  <url>\n    <loc>${SITE_URL}/blog</loc>\n    <changefreq>weekly</changefreq>\n    <priority>0.8</priority>\n  </url>`,
        ...articles.map((a) => {
          const lastmod = a.updatedDate ?? a.publishDate;
          return (
            `  <url>\n` +
            `    <loc>${SITE_URL}/blog/${a.slug}</loc>\n` +
            `    <changefreq>monthly</changefreq>\n` +
            `    <priority>0.7</priority>\n` +
            `    <lastmod>${lastmod}</lastmod>\n` +
            `  </url>`
          );
        }),
      ];

      const sitemapXml =
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
        `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
        sitemapEntries.join('\n') +
        `\n</urlset>\n`;

      fs.writeFileSync(path.join(outDir, 'sitemap.xml'), sitemapXml, 'utf-8');
      this.info(`prerender-blog: wrote sitemap.xml (${articles.length} articles)`);

    },
  };
}
