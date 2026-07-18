---
name: Blog generator architecture
description: How the daily AI blog generation pipeline works and its Google quality safeguards
---

## Architecture

- Articles stored in Postgres `articles` table (drizzle schema: `lib/db/src/schema/articles.ts`)
- API routes: `GET /api/blog/articles`, `GET /api/blog/articles/:slug` (in `artifacts/api-server/src/routes/blog.ts`)
- Seeder runs on every API startup, inserts static seed articles (idempotent via slug unique constraint)
- Cron runs daily at 02:00 UTC via `node-cron`, generates one article, inserts to DB
- Frontend: `useArticles` / `useArticle` hooks fetch from API; module-scoped cache avoids refetching
- Prerender plugin (`prerender-blog-plugin.ts`) queries DB via raw `pg` at build time, falls back to static `articles.ts` if DB unreachable

## Google quality safeguards (baked into prompt)

- 10-12 sections required, each answer 150-250 words (blocks thin content)
- Explicit instruction: write for users, not search engines; no keyword stuffing
- Deduplication: checks all existing slugs/titles before picking a topic; 50-item topic seed list
- Author attribution: `{ "@type": "Organization", "name": "VectorFree" }` in schema.org Article + FAQPage JSON-LD
- `dateModified` always present in schema.org (freshness signal)
- Topics cover genuine user tasks (Cricut, laser cutting, embroidery, logo vectorizing, etc.)

## Dependencies added

- `node-cron` + `@types/node-cron` → `@workspace/api-server`
- `openai`, `p-limit`, `p-retry` → `@workspace/api-server` (bundled by esbuild)
- `@workspace/integrations-openai-ai-server` → `@workspace/api-server` dependency + tsconfig reference

**Why:** The integrations lib uses TypeScript source exports directly (no build step), so esbuild bundles from source. The lib's own deps (openai etc.) must also be installed in the workspace for esbuild to resolve them.

## Build-time prerender

The prerender plugin tries `pg` direct connection at `writeBundle` time. This works in deployment because `DATABASE_URL` is set. Falls back to static `articles.ts` gracefully if DB is unavailable.
