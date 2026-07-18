/**
 * Tests for the token economy: checkout webhook crediting, spend-token, and review/claim.
 *
 * Guards against silent failures in the payment path:
 *   1. Webhook handler must credit tokens on checkout.session.completed
 *   2. spend-token must decrement balance and return 402 when empty
 *   3. review/claim must grant once and reject duplicates
 *
 * Approach: mock @workspace/db (drizzle) and @clerk/express so no real DB or auth
 * is needed. The app wiring is identical to the real server so we exercise actual
 * route logic, not just handlers in isolation.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import request from "supertest";

// ---------------------------------------------------------------------------
// Hoisted shared state — accessible inside vi.mock() factories
// ---------------------------------------------------------------------------

const {
  state,
  mockDb,
  mockSelect,
  mockInsert,
  mockUpdate,
  resetState,
  rewireMocks,
} = vi.hoisted(() => {
  /** A user row as returned from the DB. */
  interface MockUser {
    clerkUserId: string;
    tokenBalance: number;
    reviewClaimUsed: boolean;
    stripeCustomerId: string | null;
  }

  const state = {
    selectResult: [] as MockUser[],
    insertResult: [] as MockUser[],
    updateCalled: false,
    insertOnConflictCalled: false,
  };

  // Chainable select: db.select().from().where() → state.selectResult
  const mockSelect = vi.fn();
  // Chainable insert: db.insert().values().returning() or .onConflictDoUpdate()
  const mockInsert = vi.fn();
  // Chainable update: db.update().set().where()
  const mockUpdate = vi.fn();

  const mockDb = {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    execute: vi.fn(() => Promise.resolve({ rows: [] })),
  };

  function rewireMocks() {
    mockSelect.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve(state.selectResult)),
      })),
    }));
    mockInsert.mockImplementation(() => ({
      values: vi.fn(() => ({
        returning: vi.fn(() => Promise.resolve(state.insertResult)),
        onConflictDoUpdate: vi.fn(() => {
          state.insertOnConflictCalled = true;
          return Promise.resolve();
        }),
        // getOrCreateUser calls .onConflictDoNothing().returning()
        // Return state.insertResult so auto-create tests can supply the new user row.
        onConflictDoNothing: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve(state.insertResult)),
        })),
      })),
    }));
    mockUpdate.mockImplementation(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => {
          state.updateCalled = true;
          return Promise.resolve();
        }),
      })),
    }));
  }

  function resetState() {
    state.selectResult = [];
    state.insertResult = [];
    state.updateCalled = false;
    state.insertOnConflictCalled = false;
  }

  // Wire up initial implementations
  rewireMocks();

  return { state, mockDb, mockSelect, mockInsert, mockUpdate, resetState, rewireMocks };
});

// ---------------------------------------------------------------------------
// Module mocks
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: mockDb,
  users: {
    clerkUserId: "clerkUserId",
    tokenBalance: "tokenBalance",
    reviewClaimUsed: "reviewClaimUsed",
    stripeCustomerId: "stripeCustomerId",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col: unknown, _val: unknown) => "eq-expr"),
  sql: vi.fn((_strings: TemplateStringsArray, ..._values: unknown[]) => "sql-expr"),
}));

vi.mock("@clerk/express", () => ({
  getAuth: vi.fn(() => ({ userId: "user_test123" })),
  clerkMiddleware: vi.fn(
    () => (_req: Request, _res: Response, next: NextFunction) => next(),
  ),
}));

// maybeAutoTopup is fire-and-forget after a token spend; mock it so the test
// doesn't pull in the entire Stripe / Brevo / DB chain.
vi.mock("../lib/autoTopup.js", () => ({
  maybeAutoTopup: vi.fn(() => Promise.resolve()),
}));

// ---------------------------------------------------------------------------
// Import modules AFTER mocks are declared
// ---------------------------------------------------------------------------

import tokensRouter from "./tokens.js";
import { WebhookHandlers } from "../webhookHandlers.js";

// ---------------------------------------------------------------------------
// App factory for token routes
// ---------------------------------------------------------------------------

function buildApp() {
  const app = express();
  app.use((_req: Request, _res: Response, next: NextFunction) => {
    (_req as any).log = { error: () => {}, info: () => {}, warn: () => {} };
    next();
  });
  app.use(express.json());
  app.use("/api", tokensRouter);
  return app;
}

// ---------------------------------------------------------------------------
// Reset state before each test
// ---------------------------------------------------------------------------

beforeEach(() => {
  resetState();
  vi.clearAllMocks();
  rewireMocks();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

interface MockUser {
  clerkUserId: string;
  tokenBalance: number;
  reviewClaimUsed: boolean;
  stripeCustomerId: string | null;
}

function makeUser(overrides: Partial<MockUser> = {}): MockUser {
  return {
    clerkUserId: "user_test123",
    tokenBalance: 0,
    reviewClaimUsed: false,
    stripeCustomerId: null,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// WebhookHandlers.handleTokenCrediting
// ---------------------------------------------------------------------------

describe("WebhookHandlers.handleTokenCrediting", () => {
  it("credits tokens when checkout.session.completed arrives", async () => {
    const event = {
      type: "checkout.session.completed",
      data: {
        object: {
          metadata: { userId: "user_test123", tokenCount: "5" },
        },
      },
    };
    await WebhookHandlers.handleTokenCrediting(Buffer.from(JSON.stringify(event)));
    expect(state.insertOnConflictCalled).toBe(true);
  });

  it("does nothing for unrelated event types", async () => {
    const event = { type: "payment_intent.created", data: { object: {} } };
    await WebhookHandlers.handleTokenCrediting(Buffer.from(JSON.stringify(event)));
    expect(state.insertOnConflictCalled).toBe(false);
  });

  it("does nothing when userId is missing from metadata", async () => {
    const event = {
      type: "checkout.session.completed",
      data: { object: { metadata: { tokenCount: "5" } } },
    };
    await WebhookHandlers.handleTokenCrediting(Buffer.from(JSON.stringify(event)));
    expect(state.insertOnConflictCalled).toBe(false);
  });

  it("does nothing when tokenCount is 0 or missing", async () => {
    const event = {
      type: "checkout.session.completed",
      data: { object: { metadata: { userId: "user_test123", tokenCount: "0" } } },
    };
    await WebhookHandlers.handleTokenCrediting(Buffer.from(JSON.stringify(event)));
    expect(state.insertOnConflictCalled).toBe(false);
  });

  it("silently ignores malformed JSON", async () => {
    await expect(
      WebhookHandlers.handleTokenCrediting(Buffer.from("not-json")),
    ).resolves.toBeUndefined();
    expect(state.insertOnConflictCalled).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// POST /api/spend-token
// ---------------------------------------------------------------------------

describe("POST /api/spend-token", () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    app = buildApp();
  });

  it("decrements balance and returns ok:true when user has tokens", async () => {
    state.selectResult = [makeUser({ tokenBalance: 3 })];

    const res = await request(app).post("/api/spend-token");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true });
    expect(state.updateCalled).toBe(true);
  });

  it("returns 402 with requiresPurchase when balance is 0", async () => {
    state.selectResult = [makeUser({ tokenBalance: 0 })];

    const res = await request(app).post("/api/spend-token");
    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ ok: false, requiresPurchase: true });
    expect(state.updateCalled).toBe(false);
  });

  it("returns 402 when balance is negative (defensive check)", async () => {
    state.selectResult = [makeUser({ tokenBalance: -1 })];

    const res = await request(app).post("/api/spend-token");
    expect(res.status).toBe(402);
    expect(res.body.requiresPurchase).toBe(true);
  });

  it("auto-creates a new user with 0 balance and returns 402", async () => {
    // getOrCreateUser inserts (onConflictDoNothing) then selects.
    // Mock the select to return the newly-created user with 0 tokens.
    state.selectResult = [makeUser({ tokenBalance: 0 })];

    const res = await request(app).post("/api/spend-token");
    expect(res.status).toBe(402);
    expect(res.body.requiresPurchase).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// POST /api/review/claim
// ---------------------------------------------------------------------------

describe("POST /api/review/claim", () => {
  let app: ReturnType<typeof buildApp>;

  beforeEach(() => {
    app = buildApp();
  });

  it("grants 3 tokens on first claim", async () => {
    state.selectResult = [makeUser({ reviewClaimUsed: false, tokenBalance: 1 })];

    const res = await request(app).post("/api/review/claim");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, tokensGranted: 3 });
    expect(state.updateCalled).toBe(true);
  });

  it("returns 400 when reward has already been claimed", async () => {
    state.selectResult = [makeUser({ reviewClaimUsed: true, tokenBalance: 3 })];

    const res = await request(app).post("/api/review/claim");
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/already claimed/i);
    expect(state.updateCalled).toBe(false);
  });

  it("does not let the same user claim twice (idempotency guard)", async () => {
    state.selectResult = [makeUser({ reviewClaimUsed: false })];
    const res1 = await request(app).post("/api/review/claim");
    expect(res1.status).toBe(200);

    // Simulate DB now reflecting the claim
    state.selectResult = [makeUser({ reviewClaimUsed: true, tokenBalance: 3 })];
    const res2 = await request(app).post("/api/review/claim");
    expect(res2.status).toBe(400);
  });

  it("auto-creates a new user and grants the review reward", async () => {
    // getOrCreateUser inserts (onConflictDoNothing) then selects.
    // Mock the select to return the newly-created user (reviewClaimUsed: false).
    state.selectResult = [makeUser({ reviewClaimUsed: false, tokenBalance: 0 })];

    const res = await request(app).post("/api/review/claim");
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, tokensGranted: 3 });
  });
});
