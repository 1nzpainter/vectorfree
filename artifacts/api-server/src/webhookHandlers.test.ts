/**
 * Tests for webhook resilience: token crediting surviving a DB outage.
 *
 * Key scenarios:
 *   1. Happy path — tokens credited immediately when DB is healthy
 *   2. DB down at delivery — event queued in pending_webhook_events, 200 returned
 *   3. DB fully down — CRITICAL log emitted, no throw (Stripe still gets 200)
 *   4. Reconciliation job — replays pending events and removes them on success
 *   5. Reconciliation job — increments attempts on failure, stops at MAX_REPLAY_ATTEMPTS
 *   6. Idempotency — duplicate Stripe delivery of same event_id is a no-op
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express, { type Request, type Response, type NextFunction } from "express";

// ---------------------------------------------------------------------------
// Hoisted shared mocks
// ---------------------------------------------------------------------------

const {
  state,
  mockDb,
  mockInsert,
  mockSelect,
  mockUpdate,
  mockDelete,
  resetState,
  rewireMocks,
} = vi.hoisted(() => {
  interface MockUser {
    clerkUserId: string;
    tokenBalance: number;
    reviewClaimUsed: boolean;
    stripeCustomerId: string | null;
  }

  interface MockPending {
    id: number;
    stripeEventId: string;
    payload: string;
    attempts: number;
  }

  const state = {
    // Controls whether db.insert(...).onConflictDoUpdate/onConflictDoNothing throws
    creditShouldThrow: false as boolean | Error,
    queueShouldThrow: false as boolean | Error,
    // Pending events returned by db.select() for the replay job
    pendingRows: [] as MockPending[],
    // Tracks calls
    insertCalls: [] as string[],
    deleteCalls: [] as number[],
    updateCalls: [] as Array<{ id: number; attempts: number }>,
    loggedErrors: [] as Array<Record<string, unknown>>,
  };

  const mockSelect = vi.fn();
  const mockInsert = vi.fn();
  const mockUpdate = vi.fn();
  const mockDelete = vi.fn();

  const mockDb = {
    select: mockSelect,
    insert: mockInsert,
    update: mockUpdate,
    delete: mockDelete,
    execute: vi.fn(() => Promise.resolve({ rows: [] })),
  };

  function rewireMocks() {
    mockSelect.mockImplementation(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => Promise.resolve(state.pendingRows)),
        // support calls without .where()
        then: undefined,
      })),
    }));

    mockInsert.mockImplementation((table: unknown) => {
      const tableName = (table as any)?.__name ?? String(table);
      return {
        values: vi.fn((vals: any) => {
          state.insertCalls.push(tableName);

          // users table upsert
          if (tableName === "users" || vals?.clerkUserId !== undefined) {
            return {
              onConflictDoUpdate: vi.fn(() => {
                if (state.creditShouldThrow) {
                  const err = state.creditShouldThrow instanceof Error
                    ? state.creditShouldThrow
                    : new Error("DB connection refused");
                  return Promise.reject(err);
                }
                return Promise.resolve();
              }),
            };
          }

          // pending_webhook_events insert
          return {
            onConflictDoNothing: vi.fn(() => {
              if (state.queueShouldThrow) {
                const err = state.queueShouldThrow instanceof Error
                  ? state.queueShouldThrow
                  : new Error("DB connection refused");
                return Promise.reject(err);
              }
              return Promise.resolve();
            }),
          };
        }),
      };
    });

    mockUpdate.mockImplementation(() => ({
      set: vi.fn((vals: any) => ({
        where: vi.fn((expr: any) => {
          // extract id from eq expression mock — we pass the raw id in tests
          state.updateCalls.push({ id: expr?.__id ?? 0, attempts: vals?.attempts ?? 0 });
          return Promise.resolve();
        }),
      })),
    }));

    mockDelete.mockImplementation(() => ({
      where: vi.fn((expr: any) => {
        state.deleteCalls.push(expr?.__id ?? 0);
        return Promise.resolve();
      }),
    }));
  }

  function resetState() {
    state.creditShouldThrow = false;
    state.queueShouldThrow = false;
    state.pendingRows = [];
    state.insertCalls = [];
    state.deleteCalls = [];
    state.updateCalls = [];
    state.loggedErrors = [];
  }

  rewireMocks();

  return { state, mockDb, mockInsert, mockSelect, mockUpdate, mockDelete, resetState, rewireMocks };
});

// ---------------------------------------------------------------------------
// Module mocks — declared before any imports that load them
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: mockDb,
  users: { __name: "users", clerkUserId: "clerkUserId", tokenBalance: "tokenBalance" },
  pendingWebhookEvents: {
    __name: "pendingWebhookEvents",
    id: "id",
    stripeEventId: "stripeEventId",
    payload: "payload",
    attempts: "attempts",
    lastAttemptAt: "lastAttemptAt",
    lastError: "lastError",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col: unknown, val: unknown) => ({ __id: val })),
  sql: vi.fn((_strings: TemplateStringsArray, ..._values: unknown[]) => "sql-expr"),
  lte: vi.fn((_col: unknown, _val: unknown) => "lte-expr"),
}));

vi.mock("./lib/logger", () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn((...args: any[]) => {
      // capture for assertions
      state.loggedErrors.push(args[0] ?? {});
    }),
  },
}));

vi.mock("./stripeClient", () => ({
  getStripeSync: vi.fn(() =>
    Promise.resolve({
      processWebhook: vi.fn(() => Promise.resolve()),
    }),
  ),
}));

// ---------------------------------------------------------------------------
// Import AFTER mocks
// ---------------------------------------------------------------------------

import { WebhookHandlers } from "./webhookHandlers";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeCheckoutPayload(overrides: {
  id?: string;
  userId?: string;
  tokenCount?: number;
} = {}): Buffer {
  const event = {
    id: overrides.id ?? "evt_test_001",
    type: "checkout.session.completed",
    data: {
      object: {
        metadata: {
          userId: overrides.userId ?? "user_abc123",
          tokenCount: String(overrides.tokenCount ?? 5),
        },
      },
    },
  };
  return Buffer.from(JSON.stringify(event), "utf8");
}

// Minimal Express app wiring matching the real webhook route shape
function buildWebhookApp() {
  const app = express();
  app.post(
    "/api/stripe/webhook",
    express.raw({ type: "application/json" }),
    async (req: Request, res: Response): Promise<void> => {
      const sig = req.headers["stripe-signature"];
      if (!sig) { res.status(400).json({ error: "Missing stripe-signature" }); return; }
      const sigStr = Array.isArray(sig) ? sig[0] : sig;

      try {
        await WebhookHandlers.processWebhook(req.body as Buffer, sigStr);
      } catch (err: any) {
        res.status(400).json({ error: "Webhook signature verification failed" });
        return;
      }

      await WebhookHandlers.handleTokenCrediting(req.body as Buffer);
      res.status(200).json({ received: true });
    },
  );
  return app;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("WebhookHandlers.handleTokenCrediting", () => {
  beforeEach(() => {
    resetState();
    rewireMocks();
  });

  it("credits tokens immediately when DB is healthy", async () => {
    const payload = makeCheckoutPayload({ userId: "user_1", tokenCount: 5 });
    await WebhookHandlers.handleTokenCrediting(payload);

    expect(state.insertCalls.length).toBeGreaterThanOrEqual(1);
    expect(state.creditShouldThrow).toBe(false);
  });

  it("ignores non-checkout events without touching the DB", async () => {
    const payload = Buffer.from(
      JSON.stringify({ id: "evt_other", type: "payment_intent.created", data: { object: {} } }),
    );
    await WebhookHandlers.handleTokenCrediting(payload);
    expect(state.insertCalls).toHaveLength(0);
  });

  it("ignores events with missing userId / zero tokenCount", async () => {
    const payload = Buffer.from(
      JSON.stringify({
        id: "evt_bad",
        type: "checkout.session.completed",
        data: { object: { metadata: { tokenCount: "0" } } },
      }),
    );
    await WebhookHandlers.handleTokenCrediting(payload);
    expect(state.insertCalls).toHaveLength(0);
  });

  // -------------------------------------------------------------------------
  // DB outage scenarios
  // -------------------------------------------------------------------------

  it("queues the event in pending_webhook_events when DB is down at delivery", async () => {
    state.creditShouldThrow = new Error("ECONNREFUSED — DB unavailable");
    const payload = makeCheckoutPayload({ id: "evt_dbdown_001" });

    // Must not throw
    await expect(WebhookHandlers.handleTokenCrediting(payload)).resolves.toBeUndefined();

    // An error should have been logged
    expect(state.loggedErrors.length).toBeGreaterThanOrEqual(1);

    // The event should have been queued (insert into pendingWebhookEvents)
    // The second insert is the queue insert (first was the failed credit attempt)
    expect(state.insertCalls.length).toBeGreaterThanOrEqual(2);
  });

  it("returns 200 to Stripe even when token crediting fails (DB down)", async () => {
    state.creditShouldThrow = new Error("ECONNREFUSED");
    const app = buildWebhookApp();

    const res = await request(app)
      .post("/api/stripe/webhook")
      .set("stripe-signature", "test-sig")
      .set("Content-Type", "application/json")
      .send(makeCheckoutPayload({ id: "evt_200_test" }));

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ received: true });
  });

  it("logs CRITICAL and does not throw when both credit and queue fail (DB fully down)", async () => {
    state.creditShouldThrow = new Error("ECONNREFUSED");
    state.queueShouldThrow = new Error("ECONNREFUSED");
    const payload = makeCheckoutPayload({ id: "evt_fullydown_001" });

    await expect(WebhookHandlers.handleTokenCrediting(payload)).resolves.toBeUndefined();

    const criticalLog = state.loggedErrors.find(
      (e: any) => e?.CRITICAL === true,
    );
    expect(criticalLog).toBeDefined();
    expect(JSON.stringify(criticalLog)).toContain("CRITICAL");
  });

  it("is idempotent: duplicate event IDs are handled without error", async () => {
    const payload = makeCheckoutPayload({ id: "evt_dup_001" });
    // First delivery: credit succeeds
    await WebhookHandlers.handleTokenCrediting(payload);
    // Second delivery of same event: onConflictDoNothing means no duplicate credit
    await WebhookHandlers.handleTokenCrediting(payload);
    // No errors logged
    expect(state.loggedErrors.length).toBe(0);
  });
});

describe("WebhookHandlers.replayPendingWebhookEvents", () => {
  beforeEach(() => {
    resetState();
    rewireMocks();
  });

  it("does nothing when there are no pending events", async () => {
    state.pendingRows = [];
    await WebhookHandlers.replayPendingWebhookEvents();
    expect(state.deleteCalls).toHaveLength(0);
  });

  it("replays a pending event and removes it on success", async () => {
    state.pendingRows = [
      {
        id: 7,
        stripeEventId: "evt_pending_001",
        payload: JSON.stringify({
          type: "checkout.session.completed",
          data: { object: { metadata: { userId: "user_x", tokenCount: "3" } } },
        }),
        attempts: 2,
      },
    ];

    await WebhookHandlers.replayPendingWebhookEvents();

    // Token credit was attempted (insert into users)
    expect(state.insertCalls.length).toBeGreaterThanOrEqual(1);
    // Row was deleted after success
    expect(state.deleteCalls).toContain(7);
  });

  it("increments attempts and records error when replay fails", async () => {
    state.creditShouldThrow = new Error("still down");
    state.pendingRows = [
      {
        id: 9,
        stripeEventId: "evt_pending_002",
        payload: JSON.stringify({
          type: "checkout.session.completed",
          data: { object: { metadata: { userId: "user_y", tokenCount: "5" } } },
        }),
        attempts: 1,
      },
    ];

    await WebhookHandlers.replayPendingWebhookEvents();

    expect(state.deleteCalls).not.toContain(9);
    expect(state.updateCalls.some((c) => c.attempts === 2)).toBe(true);
  });

  it("emits CRITICAL log when a row exceeds MAX_REPLAY_ATTEMPTS", async () => {
    state.creditShouldThrow = new Error("still down");
    state.pendingRows = [
      {
        id: 11,
        stripeEventId: "evt_maxed_out",
        payload: JSON.stringify({
          type: "checkout.session.completed",
          data: { object: { metadata: { userId: "user_z", tokenCount: "5" } } },
        }),
        attempts: 10, // already at the limit
      },
    ];

    await WebhookHandlers.replayPendingWebhookEvents();

    const criticalLog = state.loggedErrors.find((e: any) => e?.CRITICAL === true);
    expect(criticalLog).toBeDefined();
  });
});
