import express, { type Express } from "express";
import cors from "cors";
import pinoHttp from "pino-http";
import { clerkMiddleware } from "@clerk/express";
import { publishableKeyFromHost } from "@clerk/shared/keys";
import { rateLimit } from "express-rate-limit";
import {
  CLERK_PROXY_PATH,
  clerkProxyMiddleware,
  getClerkProxyHost,
} from "./middlewares/clerkProxyMiddleware";
import { apiKeyAuthMiddleware } from "./middlewares/apiKeyAuth";
import { WebhookHandlers } from "./webhookHandlers";
import router from "./routes";
import { logger } from "./lib/logger";

/** 10 requests per minute per IP — unauthenticated CPU-bound endpoint */
const vectorizeRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests — please wait before vectorizing again." },
});

/** 30 requests per minute per IP — authenticated token/checkout endpoints */
const apiRateLimit = rateLimit({
  windowMs: 60 * 1000,
  limit: 30,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Too many requests — please slow down." },
});

const app: Express = express();

// Trust the first proxy hop so req.ip resolves to the real client IP
// from X-Forwarded-For (set by Replit's reverse proxy / load balancer).
// Without this, all requests appear to come from the proxy address and
// the per-IP rate limiter collapses everyone into one shared bucket.
app.set("trust proxy", 1);

app.use(
  pinoHttp({
    logger,
    serializers: {
      req(req) {
        return { id: req.id, method: req.method, url: req.url?.split("?")[0] };
      },
      res(res) {
        return { statusCode: res.statusCode };
      },
    },
  }),
);

// Clerk proxy must be before body parsers (streams raw bytes)
app.use(CLERK_PROXY_PATH, clerkProxyMiddleware());

// Stripe webhook must be before express.json() so it receives the raw Buffer
app.post(
  "/api/stripe/webhook",
  express.raw({ type: "application/json" }),
  async (req, res): Promise<void> => {
    const signature = req.headers["stripe-signature"];
    if (!signature) { res.status(400).json({ error: "Missing stripe-signature" }); return; }

    const sig = Array.isArray(signature) ? signature[0] : signature;

    // Signature verification — failure means the request is invalid; return 400
    // so Stripe knows we rejected it (not a transient error on our side).
    try {
      await WebhookHandlers.processWebhook(req.body as Buffer, sig);
    } catch (err: any) {
      logger.error({ err }, "Webhook signature verification failed");
      res.status(400).json({ error: "Webhook signature verification failed" });
      return;
    }

    // Token crediting — handleTokenCrediting never throws; it queues failures
    // for the reconciliation job. Always return 200 so Stripe stops retrying:
    // retries can't help while the DB is down, and the queue is the safety net.
    await WebhookHandlers.handleTokenCrediting(req.body as Buffer);
    res.status(200).json({ received: true });
  },
);

// Build an explicit allowlist from ALLOWED_ORIGINS (comma-separated) and the
// Replit-injected REPLIT_DOMAINS so the dev preview always works without
// echoing arbitrary origins back with credentials enabled.
const ALLOWED_ORIGINS: Set<string> = new Set([
  ...(process.env.ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  ...(process.env.REPLIT_DOMAINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((d) => `https://${d}`),
]);

app.use(
  cors({
    credentials: true,
    origin: (origin, callback) => {
      // No Origin header = same-origin or server-to-server — allow.
      if (!origin) { callback(null, true); return; }
      if (ALLOWED_ORIGINS.has(origin)) { callback(null, true); return; }
      callback(new Error(`CORS: origin '${origin}' not in allowlist`));
    },
  }),
);
// MCP endpoints carry base64-encoded images — allow up to 50 MB.
// Must come BEFORE the global express.json() (body-parser skips re-parsing).
// Covers both the legacy SSE path (/api/mcp/messages) and the Smithery-
// compatible streamable HTTP path (/api/mcp).
app.use("/api/mcp", express.json({ limit: "50mb" }));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

app.use(
  clerkMiddleware((req) => ({
    publishableKey: publishableKeyFromHost(
      getClerkProxyHost(req) ?? "",
      process.env.CLERK_PUBLISHABLE_KEY,
    ),
  })),
);

// Resolve API key auth early (non-blocking — attaches req.apiUserId when a
// valid Bearer key is present; routes decide whether to require it).
app.use(apiKeyAuthMiddleware);

app.use("/api/vectorize", vectorizeRateLimit);
app.use("/api/spend-token", apiRateLimit);
app.use("/api/review/claim", apiRateLimit);
app.use("/api/checkout", apiRateLimit);
app.use("/api/help", apiRateLimit);
app.use("/api/billing", apiRateLimit);
app.use("/api", router);

// ── Smithery / MCP discovery ────────────────────────────────────────────────
// Served without auth so Smithery's scanner can read metadata even though
// the actual MCP tools require a Bearer API key.
app.get("/.well-known/mcp/server-card.json", (_req, res) => {
  res.json({
    serverInfo: { name: "SVG Vectorizer", version: "1.0.0" },
    authentication: {
      required: true,
      schemes: ["bearer"],
      description:
        "Pass your API key as a Bearer token: Authorization: Bearer <key>. " +
        "Generate a key in the web app under Settings → API Keys.",
    },
    tools: [
      {
        name: "vectorize_image",
        description:
          "Convert a raster image (PNG, JPEG, WebP, etc.) to a scalable SVG vector. " +
          "Costs 1 token per call. Returns the raw SVG markup on success.",
        inputSchema: {
          type: "object",
          properties: {
            image: {
              type: "string",
              description: "Base64-encoded image data without the `data:` URI prefix.",
            },
            mimeType: {
              type: "string",
              enum: ["image/png", "image/jpeg", "image/webp", "image/gif", "image/bmp", "image/tiff"],
              default: "image/png",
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
              description: "Tracing detail level.",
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
        inputSchema: { type: "object", properties: {}, required: [] },
      },
    ],
    resources: [],
    prompts: [],
  });
});

export default app;
