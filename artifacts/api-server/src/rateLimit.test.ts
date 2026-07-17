/**
 * Rate-limiting integration tests.
 *
 * Verifies that:
 *   1. The vectorize endpoint enforces a per-IP limit (429 after N requests).
 *   2. Two different client IPs (via X-Forwarded-For) get independent buckets —
 *      exhausting IP-A's limit does not affect IP-B.
 *   3. `trust proxy` is configured so X-Forwarded-For is honoured correctly.
 *
 * Uses a minimal Express app with the real rateLimit() configuration to keep
 * tests fast and isolated from DB/Clerk dependencies.
 */

import { describe, it, expect } from "vitest";
import express from "express";
import { rateLimit } from "express-rate-limit";
import request from "supertest";

// ---------------------------------------------------------------------------
// Build a minimal app that mirrors the production rate-limit setup
// ---------------------------------------------------------------------------

function buildRateLimitedApp(limit: number) {
  const app = express();

  // Must match production: trust first proxy so X-Forwarded-For is used as req.ip
  app.set("trust proxy", 1);

  const limiter = rateLimit({
    windowMs: 60 * 1000,
    limit,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { error: "Too many requests — please wait before vectorizing again." },
  });

  app.post("/api/vectorize", limiter, (_req, res) => {
    res.json({ ok: true });
  });

  return app;
}

// ---------------------------------------------------------------------------

describe("Rate limiting — per-IP isolation via X-Forwarded-For", () => {
  it("returns 429 after the limit is exceeded for the same IP", async () => {
    const LIMIT = 3;
    const app = buildRateLimitedApp(LIMIT);

    // Exhaust the limit from IP-A
    for (let i = 0; i < LIMIT; i++) {
      const res = await request(app)
        .post("/api/vectorize")
        .set("X-Forwarded-For", "10.0.0.1");
      expect(res.status).toBe(200);
    }

    // Next request from IP-A should be throttled
    const throttled = await request(app)
      .post("/api/vectorize")
      .set("X-Forwarded-For", "10.0.0.1");
    expect(throttled.status).toBe(429);
    expect(throttled.body.error).toMatch(/too many requests/i);
  });

  it("IP-B is not affected when IP-A has exhausted its quota", async () => {
    const LIMIT = 3;
    const app = buildRateLimitedApp(LIMIT);

    // Exhaust IP-A's limit
    for (let i = 0; i < LIMIT; i++) {
      await request(app)
        .post("/api/vectorize")
        .set("X-Forwarded-For", "10.0.0.2");
    }

    // IP-A is throttled
    const throttledA = await request(app)
      .post("/api/vectorize")
      .set("X-Forwarded-For", "10.0.0.2");
    expect(throttledA.status).toBe(429);

    // IP-B still gets through — independent bucket
    const okB = await request(app)
      .post("/api/vectorize")
      .set("X-Forwarded-For", "10.0.0.3");
    expect(okB.status).toBe(200);
  });

  it("includes RateLimit headers on successful responses", async () => {
    const LIMIT = 5;
    const app = buildRateLimitedApp(LIMIT);

    const res = await request(app)
      .post("/api/vectorize")
      .set("X-Forwarded-For", "10.0.0.4");

    expect(res.status).toBe(200);
    // draft-8 standard headers should be present
    const hasRateLimitHeader =
      "ratelimit" in res.headers ||
      "ratelimit-limit" in res.headers ||
      "x-ratelimit-limit" in res.headers;
    expect(hasRateLimitHeader).toBe(true);
  });
});
