# SEO Strategy — VectorFree

## Site identity
- **Brand name**: VectorFree (also referred to as "Vectorizer" inconsistently in code)
- **App URL**: https://vector.free (used in sitemap, robots.txt, llms.txt)
- **Product**: Free online image-to-SVG vectorizer tool

## In scope
- Home page (`/`) — the main vectorizer tool
- Blog listing page (`/blog`)
- Blog article pages (`/blog/:slug`)
- Public assets: robots.txt, sitemap.xml, llms.txt, og-image.png

## Out of scope
- Authenticated pages (`/sign-in`, `/sign-up`)
- Admin/API routes

## Rendering mode
- Pure SPA (React + Wouter + Vite). All metadata is injected via `react-helmet-async` at runtime.
- No SSR or static generation. Blog articles and the home page are invisible to social crawlers and AI crawlers in terms of per-route metadata.

## Target audience
- Designers, developers, and hobbyists who need to convert raster images (PNG/JPG/GIF/WEBP) to SVG.

## Primary keywords
- "PNG to SVG", "image to SVG converter", "free online vectorizer", "vectorize image online"

## Dismissed categories
- (None yet)
