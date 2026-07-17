# Threat Model

## Project Overview

An image-vectorization SaaS (working title "VectorFree") built on Node.js 24 / Express 5 with a React + Vite frontend and PostgreSQL + Drizzle ORM backend. Users upload raster images, the server traces them to SVG using Potrace, and downloads are gated behind a token economy. Tokens are purchased via Stripe Checkout or earned via a Google-review reward. Authentication is provided by Clerk. Deployed on Replit as a public autoscale deployment at `https://vector.free` / `https://vectorfree.replit.app`.

## Assets

- **User accounts and token balances** — Clerk user IDs plus `tokenBalance` and `reviewClaimUsed` stored in PostgreSQL. Compromise allows impersonation, free vectorizations, or fraudulent token grants.
- **Stripe payment data** — Stripe customer IDs, checkout session URLs, and webhook payloads. The app never stores raw card numbers; Stripe handles PCI scope. Compromise of the Stripe secret key allows arbitrary charge operations.
- **Application secrets** — `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `CLERK_SECRET_KEY`, `DATABASE_URL`. All sourced from Replit Secrets or the connector proxy.
- **Vectorized SVG output** — user-uploaded images processed server-side. Malformed uploads could be used to attack image-processing libraries (Jimp, Potrace, Sharp).

## Trust Boundaries

- **Browser → API** — all client requests cross this boundary over HTTPS. The API must authenticate and authorize every request that touches user data or costs resources. Currently **not enforced** on `/api/vectorize`.
- **API → PostgreSQL** — application has direct database access via Drizzle ORM with parameterized queries (no raw SQL injection surface identified). Connection string must not leak.
- **API → Stripe** — server calls Stripe with a secret key; webhook payloads from Stripe must be signature-verified before acting on them. Signature verification is delegated to `stripe-replit-sync`.
- **API → Clerk Frontend API (proxy)** — the Clerk proxy at `/api/__clerk` forwards requests to `frontend-api.clerk.dev`, injecting `Clerk-Secret-Key`. The proxy is only active in production.
- **Authenticated / Unauthenticated** — `/api/healthz` and `/api/vectorize` are public; all other `/api/*` routes require a valid Clerk session. The vectorize route being public while resource-intensive is a significant risk.
- **User / Admin** — no admin surface exists in the current codebase.

## Scan Anchors

- **Production entry points:** `artifacts/api-server/src/app.ts` (Express app wiring), `artifacts/api-server/src/routes/index.ts` (route registry)
- **Highest-risk areas:** `artifacts/api-server/src/routes/vectorize.ts` (unauthenticated CPU-intensive endpoint), `artifacts/api-server/src/routes/tokens.ts` (token economy), `artifacts/api-server/src/routes/checkout.ts` (Stripe integration), `artifacts/api-server/src/webhookHandlers.ts` (webhook processing)
- **Public surface:** `POST /api/vectorize` (no auth), `GET /api/healthz` (no auth)
- **Authenticated surface:** `/api/session`, `/api/spend-token`, `/api/review/claim`, `/api/checkout`
- **Dev-only:** `artifacts/mockup-sandbox/` — design sandbox, not reachable in production API

## Threat Categories

### Spoofing

Clerk handles user authentication. The `requireAuth` middleware in `tokens.ts` and `checkout.ts` correctly validates Clerk session tokens on every request. However, the CORS policy (`origin: true` + `credentials: true`) reflects any `Origin` header back to the browser, allowing cross-origin credentialed requests from any domain — making CSRF feasible without a CSRF token. All mutating endpoints (`/api/spend-token`, `/api/review/claim`, `/api/checkout`) are vulnerable.

**Required guarantee:** `origin` in the CORS config MUST be an explicit allowlist of the application's own origins. `credentials: true` MUST NOT be paired with a wildcard or reflected origin.

### Tampering

The Stripe webhook signature is verified by `stripe-replit-sync` inside `processWebhook`. Token crediting then re-parses the already-verified buffer, which is safe. However, if `STRIPE_WEBHOOK_SECRET` is absent, `getStripeSync` falls back to an empty string `''`, which may silently disable signature verification.

The `successUrl` / `cancelUrl` passed to Stripe Checkout sessions come from the client body without origin validation, enabling open-redirect abuse.

**Required guarantee:** `STRIPE_WEBHOOK_SECRET` MUST be present; startup MUST fail or warn loudly if absent. `successUrl` / `cancelUrl` MUST be validated to share the application's own origin.

### Information Disclosure

The checkout error handler returns `err.message` verbatim to clients, potentially exposing internal infrastructure details (database URLs, Stripe error codes, etc.).

The `/api/session` endpoint returns `tokenBalance` and `reviewClaimUsed`; access is gated by `requireAuth`, which is correct.

**Required guarantee:** 500-level error responses MUST return a generic message; full errors MUST be logged server-side only.

### Denial of Service

`POST /api/vectorize` is unauthenticated, accepts files up to 20 MB, and for `ultra+color` mode spawns up to 8 parallel CPU-bound Potrace calls per request. There is no rate limiting on any endpoint. A flood of concurrent vectorize requests can saturate server CPU and take down the service.

**Required guarantee:** `/api/vectorize` MUST require authentication (or at minimum a valid token check). Rate limiting (e.g. `express-rate-limit`) MUST be applied to all public endpoints, with strict limits on compute-heavy routes.

### Elevation of Privilege

The vectorize endpoint lacks a server-side token check entirely — the frontend calls `/api/spend-token` as a separate request, but the server does not enforce token deduction before running Potrace. Any caller can obtain unlimited free vectorizations by bypassing the frontend.

**Required guarantee:** `/api/vectorize` MUST atomically verify and deduct a token (with a database-level constraint such as `WHERE token_balance > 0`) before dispatching the image to Potrace.
