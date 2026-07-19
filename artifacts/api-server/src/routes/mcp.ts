/**
 * MCP (Model Context Protocol) server routes, mounted at /api/mcp.
 *
 * Exposes two tools over HTTP+SSE:
 *   - vectorize_image: converts a base64-encoded image to SVG (costs 1 token)
 *   - check_balance:   returns the caller's remaining token count
 *
 * Authentication: Authorization: Bearer <api-key> header.
 * The key is validated by the global apiKeyAuthMiddleware in app.ts, which
 * sets req.apiUserId.  Clerk browser sessions are not accepted here — MCP
 * clients authenticate exclusively via API keys.
 *
 * Vectorization is executed in-process via the shared vectorizeCore module
 * rather than forwarded over HTTP, so it bypasses the IP-based rate limiter
 * that guards POST /api/vectorize (which would bucket all loopback traffic
 * into one shared IP bucket at modest concurrency).
 *
 * Session model: one SSEServerTransport per SSE connection, stored in a
 * module-level Map.  The client sends tool calls to POST /api/mcp/messages
 * with ?sessionId=<id>, and we route to the matching transport instance.
 */

import { Router, type Request, type Response } from "express";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { SSEServerTransport } from "@modelcontextprotocol/sdk/server/sse.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
  type CallToolResult,
} from "@modelcontextprotocol/sdk/types.js";
import { db, users } from "@workspace/db";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { deductToken, refundToken, processVectorize } from "../lib/vectorizeCore";

const router = Router();

// ---------------------------------------------------------------------------
// Session registry — maps sessionId → { transport, res }
// ---------------------------------------------------------------------------
interface SessionEntry {
  transport: SSEServerTransport;
  res: Response;
}
const sessions = new Map<string, SessionEntry>();

/**
 * Periodic sweep: remove sessions whose SSE response is already closed.
 * TCP-level drops may not fire the "close" event, so this catches strays.
 * Runs every 5 minutes; cleared on process exit via the returned handle.
 */
const SESSION_SWEEP_INTERVAL_MS = 5 * 60 * 1000;
const sweepInterval = setInterval(() => {
  for (const [sessionId, { res }] of sessions) {
    if (res.writableEnded || res.destroyed) {
      sessions.delete(sessionId);
    }
  }
}, SESSION_SWEEP_INTERVAL_MS);
// Allow the process to exit even while the interval is live.
sweepInterval.unref();

// ---------------------------------------------------------------------------
// Tool input schema
// ---------------------------------------------------------------------------
const VectorizeInput = z.object({
  image: z.string().describe("Base64-encoded image data (no data: URI prefix)."),
  mimeType: z
    .enum(["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/tiff"])
    .default("image/png"),
  palette: z.enum(["color", "grayscale", "blackwhite"]).default("color"),
  detail: z.enum(["low", "medium", "high", "ultra"]).default("high"),
  smoothingLevel: z.number().int().min(0).max(100).default(50),
  colorCount: z.number().int().min(1).max(32).default(16),
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function toolError(message: string): CallToolResult {
  return { content: [{ type: "text", text: `Error: ${message}` }], isError: true };
}

/**
 * Run vectorization in-process — no HTTP round-trip, no shared IP bucket.
 * Handles token deduction and refund on failure.
 */
async function runVectorize(
  userId: string,
  args: z.infer<typeof VectorizeInput>,
  req: Request,
): Promise<CallToolResult> {
  // Deduct token first (same contract as the REST route).
  const deducted = await deductToken(userId);
  if (!deducted) {
    return toolError(
      "Insufficient tokens. Visit the web app to purchase more tokens before vectorizing.",
    );
  }

  try {
    const imageBuffer = Buffer.from(args.image, "base64");
    const { svg } = await processVectorize(imageBuffer, args.mimeType, {
      palette: args.palette,
      detail: args.detail,
      smoothingLevel: args.smoothingLevel,
      colorCount: args.colorCount,
    });
    return { content: [{ type: "text", text: svg }] };
  } catch (err) {
    // Processing failed after the token was already deducted — refund it.
    await refundToken(userId);
    const message = err instanceof Error ? err.message : String(err);
    req.log.error({ err, userId }, "vectorize_image tool error");
    return toolError(`Vectorization failed: ${message}`);
  }
}

/**
 * Read the token balance directly from the database.
 */
async function runCheckBalance(userId: string, req: Request): Promise<CallToolResult> {
  try {
    const [user] = await db
      .select({ tokenBalance: users.tokenBalance })
      .from(users)
      .where(eq(users.clerkUserId, userId))
      .limit(1);

    if (!user) {
      return {
        content: [
          {
            type: "text",
            text: "No account found for this API key. Log in to the web app once to create your account.",
          },
        ],
      };
    }

    const bal = user.tokenBalance;
    return {
      content: [
        {
          type: "text",
          text:
            bal === 0
              ? "You have 0 tokens remaining. Visit the web app to purchase more."
              : `You have ${bal} token${bal === 1 ? "" : "s"} remaining.`,
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    req.log.error({ err, userId }, "check_balance tool error");
    return toolError(`Failed to retrieve balance: ${message}`);
  }
}

// ---------------------------------------------------------------------------
// MCP server factory — one per SSE connection / streamable-HTTP request
// ---------------------------------------------------------------------------
/**
 * userId may be null when Smithery's scanner sends an unauthenticated
 * `initialize` or `tools/list` to discover capabilities.  We allow those
 * through and return a clear auth error only when a tool is actually called.
 */
function createMcpServer(userId: string | null, req: Request): Server {
  const server = new Server(
    { name: "svg-vectorizer", version: "1.0.0" },
    { capabilities: { tools: {} } },
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: [
      {
        name: "vectorize_image",
        description:
          "Convert a raster image (PNG, JPEG, WebP, etc.) to a scalable SVG vector. " +
          "Costs 1 token per call. Returns the raw SVG markup on success.",
        inputSchema: {
          type: "object" as const,
          properties: {
            image: {
              type: "string",
              description: "Base64-encoded image data without the `data:` URI prefix.",
            },
            mimeType: {
              type: "string",
              enum: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/tiff"],
              default: "image/png",
              description: "MIME type of the input image.",
            },
            palette: {
              type: "string",
              enum: ["color", "grayscale", "blackwhite"],
              default: "color",
              description: "Color mode for the output SVG.",
            },
            detail: {
              type: "string",
              enum: ["low", "medium", "high", "ultra"],
              default: "high",
              description: "Tracing detail level (low/medium/high/ultra).",
            },
            smoothingLevel: {
              type: "number",
              minimum: 0,
              maximum: 100,
              default: 50,
              description: "Path smoothing: 0 = sharp detail, 100 = smooth curves.",
            },
            colorCount: {
              type: "number",
              minimum: 2,
              maximum: 32,
              default: 16,
              description: "Number of colors in color/grayscale mode.",
            },
          },
          required: ["image"],
        },
      },
      {
        name: "check_balance",
        description: "Return the number of vectorization tokens remaining on your account.",
        inputSchema: {
          type: "object" as const,
          properties: {},
          required: [],
        },
      },
    ],
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    // Require auth for any actual tool call.
    if (!userId) {
      return toolError(
        "Authentication required. Provide your API key as: " +
        "Authorization: Bearer <key>  (or ?apiKey=<key>). " +
        "Generate a key in the web app under Settings → API Keys.",
      );
    }

    const { name, arguments: args } = request.params;

    if (name === "vectorize_image") {
      const parsed = VectorizeInput.safeParse(args ?? {});
      if (!parsed.success) {
        return toolError(
          `Invalid arguments: ${parsed.error.issues.map((i) => i.message).join(", ")}`,
        );
      }
      return runVectorize(userId, parsed.data, req);
    }

    if (name === "check_balance") {
      return runCheckBalance(userId, req);
    }

    return toolError(`Unknown tool: ${name}`);
  });

  return server;
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------

/**
 * Shared handler for both GET and POST /api/mcp.
 *
 * Smithery-compatible Streamable HTTP transport (stateless).
 * Each request spins up a fresh Server + Transport, handles the JSON-RPC
 * call (POST) or opens an SSE stream (GET), and tears down.
 *
 * GET /api/mcp  — required by the MCP Streamable HTTP spec for server-to-client
 *                 SSE streaming.  Smithery sends a GET before POST; a 404 here
 *                 causes "Initialization failed with status 404".
 * POST /api/mcp — carries initialize / tools/list / tools/call JSON-RPC requests.
 *
 * Auth: userId may be null for unauthenticated initialize/tools/list so
 * Smithery's scanner can discover capabilities.  Auth is enforced inside
 * createMcpServer when a tool is actually called.
 */
async function handleMcpRequest(req: Request, res: Response): Promise<void> {
  const userId = ((req as any).apiUserId as string | undefined) ?? null;

  // StreamableHTTPServerTransport requires Accept to include both
  // application/json and text/event-stream.  Smithery (and some other clients)
  // omit the SSE type, which causes a 406.  Normalise the header so the SDK
  // is always satisfied regardless of what the client sends.
  //
  // IMPORTANT: the SDK uses Hono's getRequestListener to convert the Node.js
  // IncomingMessage to a Web Standard Request.  Hono reads req.rawHeaders
  // (the raw array), NOT the processed req.headers object.  We must update
  // both to ensure the SDK sees the normalised value.
  const accept = req.headers["accept"] ?? "";
  const needsJson = !accept.includes("application/json");
  const needsSse  = !accept.includes("text/event-stream");
  if (needsJson || needsSse) {
    const normalized = [
      accept,
      needsJson ? "application/json" : "",
      needsSse  ? "text/event-stream" : "",
    ].filter(Boolean).join(", ");

    // Update the processed headers object (used by Express middleware).
    req.headers["accept"] = normalized;

    // Update rawHeaders (used by Hono when building the Web Standard Request).
    const rawIdx = (req.rawHeaders as string[]).findIndex(
      (h, i) => i % 2 === 0 && h.toLowerCase() === "accept",
    );
    if (rawIdx !== -1) {
      (req.rawHeaders as string[])[rawIdx + 1] = normalized;
    } else {
      (req.rawHeaders as string[]).push("Accept", normalized);
    }
  }

  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined, // stateless — no session tracking
  });
  const server = createMcpServer(userId, req);
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
  // Clean up after the response is sent.
  res.on("finish", () => { server.close().catch(() => {}); });
}

router.get("/mcp", handleMcpRequest);
router.post("/mcp", handleMcpRequest);

/**
 * GET /api/mcp/sse
 * MCP clients connect here to open the SSE stream.
 * Requires: Authorization: Bearer <api-key>
 */
router.get("/mcp/sse", async (req: Request, res: Response): Promise<void> => {
  // apiKeyAuthMiddleware (in app.ts) already ran and set req.apiUserId if valid.
  const userId = (req as any).apiUserId as string | undefined;
  if (!userId) {
    res.status(401).json({
      error:
        "Unauthorized. Provide a valid API key: Authorization: Bearer <key>. " +
        "Generate a key at the web app under Settings → API Keys.",
    });
    return;
  }

  req.log.info({ userId }, "MCP SSE connection established");

  const server = createMcpServer(userId, req);
  const transport = new SSEServerTransport("/api/mcp/messages", res);

  sessions.set(transport.sessionId, { transport, res });
  res.on("close", () => {
    sessions.delete(transport.sessionId);
    req.log.info({ userId, sessionId: transport.sessionId }, "MCP SSE connection closed");
  });

  await server.connect(transport);
});

/**
 * POST /api/mcp/messages
 * MCP clients send tool-call messages here.
 * Query param: ?sessionId=<id>
 */
router.post("/mcp/messages", async (req: Request, res: Response): Promise<void> => {
  const sessionId = req.query["sessionId"] as string | undefined;
  if (!sessionId) {
    res.status(400).json({ error: "Missing sessionId query parameter." });
    return;
  }

  const entry = sessions.get(sessionId);
  if (!entry) {
    res.status(404).json({ error: `Session '${sessionId}' not found or already closed.` });
    return;
  }

  await entry.transport.handlePostMessage(req, res, req.body);
});

export default router;
