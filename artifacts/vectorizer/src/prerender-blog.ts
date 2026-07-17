/**
 * prerender-blog.ts
 *
 * Pure TypeScript helpers (no React) that inject per-route metadata and
 * crawlable article content into the static index.html shell.
 *
 * Used by the Vite plugin defined in vite.config.ts:
 *   - configureServer  → dev-mode middleware (serves pre-rendered HTML to any request)
 *   - closeBundle      → build-time SSG (writes dist/public/blog/…/index.html)
 */

import type { Article } from './data/articles';

const SITE_URL = process.env.VITE_SITE_URL ?? 'https://vector.free';
const SITE_NAME = 'VectorFree';
const OG_IMAGE = `${SITE_URL}/og-image.png`;

// ─── helpers ────────────────────────────────────────────────────────────────

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Replace a tag in the HTML string; no-op when tag not found. */
function replaceTag(html: string, pattern: RegExp, replacement: string): string {
  return html.replace(pattern, replacement);
}

/** Inject a string immediately before </head>. */
function injectBeforeHeadClose(html: string, extra: string): string {
  return html.includes('</head>') ? html.replace('</head>', `${extra}\n</head>`) : html + extra;
}

/** Inject content inside <div id="root"></div> for crawlers. */
function injectRootContent(html: string, content: string): string {
  return html.replace('<div id="root"></div>', `<div id="root">${content}</div>`);
}

// ─── article HTML builder ────────────────────────────────────────────────────

function buildArticleHeadTags(article: Article): string {
  const canonicalUrl = `${SITE_URL}/blog/${article.slug}`;
  const fullTitle = `${article.title} | ${SITE_NAME}`;

  const articleLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: article.title,
    description: article.metaDescription,
    url: canonicalUrl,
    datePublished: article.publishDate,
    dateModified: article.publishDate,
    author: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonicalUrl },
  });

  const faqLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: article.sections.map((s) => ({
      '@type': 'Question',
      name: s.question,
      acceptedAnswer: { '@type': 'Answer', text: s.answer },
    })),
  });

  return [
    `  <link rel="canonical" href="${esc(canonicalUrl)}" />`,
    `  <meta property="og:url" content="${esc(canonicalUrl)}" />`,
    `  <meta property="article:published_time" content="${article.publishDate}" />`,
    `  <script type="application/ld+json">${articleLd}</script>`,
    `  <script type="application/ld+json">${faqLd}</script>`,
  ].join('\n');
}

function buildArticleCrawlableContent(article: Article): string {
  const sectionsHtml = article.sections
    .map(
      (s) =>
        `<section><h2>${esc(s.question)}</h2><p>${esc(s.answer)}</p></section>`,
    )
    .join('\n');

  return `<main aria-label="article-prerender" style="display:none">` +
    `<h1>${esc(article.title)}</h1>` +
    `<p>${esc(article.excerpt)}</p>` +
    sectionsHtml +
    `</main>`;
}

/**
 * Inject article-specific metadata and crawlable content into the built
 * (or dev-transformed) index.html shell.
 */
export function injectArticleMetadata(indexHtml: string, article: Article): string {
  const fullTitle = `${article.title} | ${SITE_NAME}`;

  let html = indexHtml;

  // Title
  html = replaceTag(html, /<title>[^<]*<\/title>/, `<title>${esc(fullTitle)}</title>`);

  // Description
  html = replaceTag(
    html,
    /<meta name="description"[^>]*>/,
    `<meta name="description" content="${esc(article.metaDescription)}" />`,
  );

  // Open Graph
  html = replaceTag(
    html,
    /<meta property="og:title"[^>]*>/,
    `<meta property="og:title" content="${esc(fullTitle)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:description"[^>]*>/,
    `<meta property="og:description" content="${esc(article.metaDescription)}" />`,
  );
  html = replaceTag(html, /<meta property="og:type"[^>]*>/, `<meta property="og:type" content="article" />`);
  // og:image stays as the default OG image (acceptable for articles)

  // Twitter Card
  html = replaceTag(
    html,
    /<meta name="twitter:title"[^>]*>/,
    `<meta name="twitter:title" content="${esc(fullTitle)}" />`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:description"[^>]*>/,
    `<meta name="twitter:description" content="${esc(article.metaDescription)}" />`,
  );

  // Canonical + JSON-LD injected before </head>
  html = injectBeforeHeadClose(html, buildArticleHeadTags(article));

  // Crawlable content inside #root (hidden from visual users; visible to bots)
  html = injectRootContent(html, buildArticleCrawlableContent(article));

  return html;
}

// ─── blog listing HTML builder ───────────────────────────────────────────────

const BLOG_TITLE = 'Blog — SVG, Vectorization & Image Conversion Guides';
const BLOG_DESCRIPTION =
  'Practical guides on converting images to SVG, vectorizing logos, understanding vector formats, and getting the most out of your graphic design workflow.';
const BLOG_CANONICAL = `${SITE_URL}/blog`;
const BLOG_FULL_TITLE = `${BLOG_TITLE} | ${SITE_NAME}`;

function buildBlogListingHeadTags(articles: Article[]): string {
  const blogLd = JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'Blog',
    name: `${SITE_NAME} Blog`,
    description: BLOG_DESCRIPTION,
    url: BLOG_CANONICAL,
    publisher: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    blogPost: articles.map((a) => ({
      '@type': 'BlogPosting',
      headline: a.title,
      description: a.metaDescription,
      url: `${SITE_URL}/blog/${a.slug}`,
      datePublished: a.publishDate,
    })),
  });

  return [
    `  <link rel="canonical" href="${BLOG_CANONICAL}" />`,
    `  <meta property="og:url" content="${BLOG_CANONICAL}" />`,
    `  <script type="application/ld+json">${blogLd}</script>`,
  ].join('\n');
}

function buildBlogListingCrawlableContent(articles: Article[]): string {
  const articlesHtml = articles
    .map(
      (a) =>
        `<article><h2><a href="/blog/${a.slug}">${esc(a.title)}</a></h2>` +
        `<p>${esc(a.excerpt)}</p></article>`,
    )
    .join('\n');

  return `<main aria-label="blog-listing-prerender" style="display:none">` +
    `<h1>VectorFree Blog — SVG &amp; Vectorization Guides</h1>` +
    articlesHtml +
    `</main>`;
}

/**
 * Inject blog-listing metadata and crawlable article list into the index.html shell.
 */
export function injectBlogListingMetadata(indexHtml: string, articles: Article[]): string {
  let html = indexHtml;

  html = replaceTag(html, /<title>[^<]*<\/title>/, `<title>${esc(BLOG_FULL_TITLE)}</title>`);
  html = replaceTag(
    html,
    /<meta name="description"[^>]*>/,
    `<meta name="description" content="${esc(BLOG_DESCRIPTION)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:title"[^>]*>/,
    `<meta property="og:title" content="${esc(BLOG_FULL_TITLE)}" />`,
  );
  html = replaceTag(
    html,
    /<meta property="og:description"[^>]*>/,
    `<meta property="og:description" content="${esc(BLOG_DESCRIPTION)}" />`,
  );

  html = replaceTag(
    html,
    /<meta name="twitter:title"[^>]*>/,
    `<meta name="twitter:title" content="${esc(BLOG_FULL_TITLE)}" />`,
  );
  html = replaceTag(
    html,
    /<meta name="twitter:description"[^>]*>/,
    `<meta name="twitter:description" content="${esc(BLOG_DESCRIPTION)}" />`,
  );

  html = injectBeforeHeadClose(html, buildBlogListingHeadTags(articles));
  html = injectRootContent(html, buildBlogListingCrawlableContent(articles));

  return html;
}
