/**
 * MCP route integration tests.
 *
 * Covers:
 *   1. check_balance — returns the seeded token count for a valid Bearer key
 *   2. vectorize_image — returns a valid SVG string for a base64-encoded PNG
 *
 * Uses a real Express app with the actual MCP router mounted.  The database
 * and vectorizeCore are mocked so no live DB or image-processing pipeline is
 * required.  Tool calls travel over a real HTTP+SSE connection so the
 * transport layer is exercised end-to-end.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import express from "express";
import http from "node:http";

// ---------------------------------------------------------------------------
// Hoisted mutable state (shared between mock factories and assertions)
// ---------------------------------------------------------------------------

const { mockState, resetMockState } = vi.hoisted(() => {
  const mockState = {
    tokenBalance: 42,
    svgResult:
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">' +
      '<rect width="1" height="1" fill="red"/></svg>',
    deductShouldSucceed: true,
    processShouldThrow: false as boolean | string,
  };
  function resetMockState() {
    mockState.tokenBalance = 42;
    mockState.svgResult =
      '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1">' +
      '<rect width="1" height="1" fill="red"/></svg>';
    mockState.deductShouldSucceed = true;
    mockState.processShouldThrow = false;
  }
  return { mockState, resetMockState };
});

// ---------------------------------------------------------------------------
// Module mocks — must be declared before the import that loads them
// ---------------------------------------------------------------------------

vi.mock("@workspace/db", () => ({
  db: {
    select: vi.fn(() => ({
      from: vi.fn(() => ({
        where: vi.fn(() => ({
          limit: vi.fn(() =>
            Promise.resolve([{ tokenBalance: mockState.tokenBalance }]),
          ),
        })),
      })),
    })),
  },
  users: {
    clerkUserId: "clerkUserId",
    tokenBalance: "tokenBalance",
  },
}));

vi.mock("drizzle-orm", () => ({
  eq: vi.fn((_col: unknown, _val: unknown) => "eq-expr"),
}));

vi.mock("./lib/vectorizeCore", () => ({
  deductToken: vi.fn(() => Promise.resolve(mockState.deductShouldSucceed)),
  refundToken: vi.fn(() => Promise.resolve()),
  processVectorize: vi.fn(() => {
    if (mockState.processShouldThrow) {
      return Promise.reject(
        new Error(
          typeof mockState.processShouldThrow === "string"
            ? mockState.processShouldThrow
            : "Potrace failed",
        ),
      );
    }
    return Promise.resolve({ svg: mockState.svgResult, wasInverted: false });
  }),
}));

// ---------------------------------------------------------------------------
// Import router AFTER mocks are registered
// ---------------------------------------------------------------------------

import mcpRouter from "./routes/mcp";

// ---------------------------------------------------------------------------
// App factory
// ---------------------------------------------------------------------------

/**
 * Minimal Express app that mirrors the production setup just enough to
 * exercise the MCP router:
 *   - injects req.apiUserId  (normally set by apiKeyAuthMiddleware)
 *   - injects req.log        (normally set by pino-http)
 *   - mounts the MCP router at /api
 */
function buildApp(userId = "user_test_abc") {
  const app = express();

  app.use((req, _res, next) => {
    (req as any).apiUserId = userId;
    (req as any).log = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
    };
    next();
  });

  app.use(express.json());
  app.use("/api", mcpRouter);

  return app;
}

// ---------------------------------------------------------------------------
// SSE reader — event queue so arrivals before await are never dropped
// ---------------------------------------------------------------------------

interface SseEvent {
  event: string;
  data: string;
}

class SseReader {
  private queue: SseEvent[] = [];
  private waiters: Array<(evt: SseEvent) => void> = [];

  push(evt: SseEvent) {
    if (this.waiters.length > 0) {
      this.waiters.shift()!(evt);
    } else {
      this.queue.push(evt);
    }
  }

  next(): Promise<SseEvent> {
    if (this.queue.length > 0) {
      return Promise.resolve(this.queue.shift()!);
    }
    return new Promise((resolve) => this.waiters.push(resolve));
  }
}

// ---------------------------------------------------------------------------
// MCP session helper
// ---------------------------------------------------------------------------

interface McpSession {
  /** Send a JSON-RPC message to the MCP server via POST /api/mcp/messages. */
  send(msg: object): Promise<void>;
  /** Wait for the next JSON-RPC response over the SSE stream. */
  nextMessage(): Promise<unknown>;
  /** Close the SSE stream and shut down the server. */
  close(): Promise<void>;
}

let _rpcId = 10;
function nextId() {
  return ++_rpcId;
}

/**
 * Open an MCP session:
 *   1. Opens GET /api/mcp/sse → reads the `endpoint` SSE event for sessionId.
 *   2. Performs the MCP initialize / initialized handshake.
 *   3. Returns helpers to send further calls and read responses.
 */
async function openMcpSession(server: http.Server): Promise<McpSession> {
  const { port } = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${port}`;

  const reader = new SseReader();
  let sseRawBuf = "";
  let sseReq!: http.ClientRequest;

  // --- 1. Open SSE connection and start streaming --------------------------
  await new Promise<void>((resolve, reject) => {
    sseReq = http.get(
      `${baseUrl}/api/mcp/sse`,
      {
        headers: {
          Authorization: "Bearer test-key",
          Accept: "text/event-stream",
        },
      },
      (res) => {
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => {
          sseRawBuf += chunk;
          // Flush complete events (double-newline delimited)
          const parts = sseRawBuf.split("\n\n");
          sseRawBuf = parts.pop() ?? ""; // keep incomplete tail
          for (const block of parts) {
            if (!block.trim()) continue;
            let event = "message";
            let data = "";
            for (const line of block.split("\n")) {
              if (line.startsWith("event:")) event = line.slice(6).trim();
              else if (line.startsWith("data:")) data = line.slice(5).trim();
            }
            if (data) reader.push({ event, data });
          }
        });
        res.on("error", reject);
        // Resolve once the response headers arrive — the SSE stream is live.
        resolve();
      },
    );
    sseReq.on("error", reject);
  });

  // --- 2. Parse the `endpoint` event to get the sessionId -----------------
  const endpointEvt = await reader.next();
  if (endpointEvt.event !== "endpoint") {
    throw new Error(`Expected 'endpoint' event, got '${endpointEvt.event}'`);
  }
  // data looks like "/api/mcp/messages?sessionId=abc123"
  const qs = endpointEvt.data.split("?")[1] ?? "";
  const rawSessionId = new URLSearchParams(qs).get("sessionId");
  if (!rawSessionId) {
    throw new Error(`Could not parse sessionId from: ${endpointEvt.data}`);
  }
  // Capture as a non-nullable const so TypeScript is happy inside closures.
  const sessionId: string = rawSessionId;

  // --- Helper: POST a JSON-RPC message to the MCP messages endpoint --------
  async function send(msg: object): Promise<void> {
    const body = JSON.stringify(msg);
    await new Promise<void>((resolve, reject) => {
      const req = http.request(
        {
          hostname: "127.0.0.1",
          port,
          path: `/api/mcp/messages?sessionId=${encodeURIComponent(sessionId)}`,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(body),
            Authorization: "Bearer test-key",
          },
        },
        (res) => {
          res.resume(); // drain body — we only care about status
          res.on("end", resolve);
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      req.write(body);
      req.end();
    });
  }

  /** Wait for the next `message` SSE event and parse it as JSON-RPC. */
  async function nextMessage(): Promise<unknown> {
    while (true) {
      const evt = await reader.next();
      if (evt.event === "message") return JSON.parse(evt.data);
      // Skip non-message events (ping, etc.)
    }
  }

  // --- 3. MCP initialize handshake -----------------------------------------
  const initId = nextId();
  await send({
    jsonrpc: "2.0",
    id: initId,
    method: "initialize",
    params: {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "vitest-client", version: "1.0.0" },
    },
  });

  const initResp = (await nextMessage()) as any;
  if (initResp.error) {
    throw new Error(`MCP initialize failed: ${JSON.stringify(initResp.error)}`);
  }

  // Notify the server that the client is ready (no response expected).
  await send({ jsonrpc: "2.0", method: "notifications/initialized", params: {} });

  return {
    send,
    nextMessage,
    async close() {
      sseReq.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("MCP tools", () => {
  let server: http.Server;
  let session: McpSession | null = null;

  beforeEach(() => {
    resetMockState();
    session = null;
  });

  afterEach(async () => {
    if (session) {
      await session.close().catch(() => {/* swallow teardown errors */});
      session = null;
    } else if (server) {
      await new Promise<void>((r) => server.close(() => r()));
    }
  });

  // ─── check_balance ─────────────────────────────────────────────────────────

  it("check_balance returns the correct token count", async () => {
    mockState.tokenBalance = 7;

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: { name: "check_balance", arguments: {} },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    expect(resp.result.isError).toBeFalsy();
    const text: string = resp.result.content[0].text;
    expect(text).toMatch(/7/);
    expect(text).toMatch(/token/i);
  });

  it("check_balance uses singular 'token' when balance is 1", async () => {
    mockState.tokenBalance = 1;

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: { name: "check_balance", arguments: {} },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    const text: string = resp.result.content[0].text;
    expect(text).toMatch(/1 token remaining/i);
    expect(text).not.toMatch(/1 tokens/i);
  });

  it("check_balance reports 0-token exhaustion message", async () => {
    mockState.tokenBalance = 0;

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: { name: "check_balance", arguments: {} },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    const text: string = resp.result.content[0].text;
    expect(text).toMatch(/0 tokens/i);
  });

  // ─── vectorize_image ───────────────────────────────────────────────────────

  it("vectorize_image returns a valid SVG string for a base64-encoded PNG", async () => {
    // Minimal 1×1 transparent PNG — 67 bytes, the smallest well-formed PNG
    const tinyPng =
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVQI12NgAAIABQ" +
      "AABjkB6QAAAABJRU5ErkJggg==";

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: {
        name: "vectorize_image",
        arguments: {
          image: tinyPng,
          mimeType: "image/png",
          palette: "color",
          detail: "high",
          smoothingLevel: 50,
          colorCount: 16,
        },
      },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    expect(resp.result.isError).toBeFalsy();

    const svgText: string = resp.result.content[0].text;
    // Well-formed SVG must open and close the root element and declare the namespace
    expect(svgText).toMatch(/^<svg/i);
    expect(svgText).toMatch(/<\/svg>\s*$/i);
    expect(svgText).toContain("xmlns");
  });

  it("vectorize_image returns isError when the user has no tokens", async () => {
    const { deductToken } = await import("./lib/vectorizeCore");
    vi.mocked(deductToken).mockResolvedValueOnce(false);

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: { name: "vectorize_image", arguments: { image: "dGVzdA==" } },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    expect(resp.result.isError).toBe(true);
    expect(resp.result.content[0].text).toMatch(/insufficient tokens/i);
  });

  it("vectorize_image refunds the token and returns isError when processing fails", async () => {
    mockState.processShouldThrow = "Potrace blew up";

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: { name: "vectorize_image", arguments: { image: "dGVzdA==" } },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.result.isError).toBe(true);
    expect(resp.result.content[0].text).toMatch(/vectorization failed/i);

    const { refundToken } = await import("./lib/vectorizeCore");
    expect(vi.mocked(refundToken)).toHaveBeenCalled();
  });

  // ─── tools/list ────────────────────────────────────────────────────────────

  it("tools/list returns exactly vectorize_image and check_balance with correct inputSchema", async () => {
    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/list",
      params: {},
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    const tools: Array<{ name: string; inputSchema: any }> = resp.result.tools;

    // Exactly two tools
    expect(tools).toHaveLength(2);
    const toolNames = tools.map((t) => t.name);
    expect(toolNames).toContain("vectorize_image");
    expect(toolNames).toContain("check_balance");

    // vectorize_image must declare `image` as a required property
    const vectorizeTool = tools.find((t) => t.name === "vectorize_image")!;
    expect(vectorizeTool.inputSchema.required).toContain("image");

    // check_balance must have no required properties
    const balanceTool = tools.find((t) => t.name === "check_balance")!;
    const balanceRequired = balanceTool.inputSchema.required ?? [];
    expect(balanceRequired).toHaveLength(0);
  });

  it("vectorize_image rejects an invalid mimeType without deducting a token", async () => {
    const { deductToken } = await import("./lib/vectorizeCore");
    vi.mocked(deductToken).mockClear();

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: {
        name: "vectorize_image",
        arguments: {
          image: "dGVzdA==",
          mimeType: "image/svg+xml", // not in the enum
        },
      },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    expect(resp.result.isError).toBe(true);
    // Token must NOT have been deducted
    expect(vi.mocked(deductToken)).not.toHaveBeenCalled();
  });

  it("unknown tool name returns isError without deducting a token", async () => {
    const { deductToken } = await import("./lib/vectorizeCore");
    vi.mocked(deductToken).mockClear();

    server = http.createServer(buildApp());
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    session = await openMcpSession(server);

    await session.send({
      jsonrpc: "2.0",
      id: nextId(),
      method: "tools/call",
      params: {
        name: "does_not_exist",
        arguments: {},
      },
    });
    const resp = (await session.nextMessage()) as any;

    expect(resp.error).toBeUndefined();
    expect(resp.result.isError).toBe(true);
    expect(resp.result.content[0].text).toMatch(/unknown tool/i);
    // Token must NOT have been deducted
    expect(vi.mocked(deductToken)).not.toHaveBeenCalled();
  });

  // ─── Auth ──────────────────────────────────────────────────────────────────

  it("SSE endpoint returns 401 when no API key is set", async () => {
    // App without injected apiUserId — simulates a request with no Bearer key
    const app = express();
    app.use(express.json());
    app.use("/api", mcpRouter);

    server = http.createServer(app);
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));

    const { port } = server.address() as { port: number };

    const status = await new Promise<number>((resolve, reject) => {
      const req = http.get(
        `http://127.0.0.1:${port}/api/mcp/sse`,
        { headers: { Accept: "text/event-stream" } },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
    });

    expect(status).toBe(401);
  });
});
