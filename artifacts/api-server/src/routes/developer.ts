import { Router, type Request, type Response } from "express";
import { randomBytes } from "crypto";
import { getAuth } from "@clerk/express";
import { db, users } from "@workspace/db";
import { apiKeys } from "@workspace/db";
import { eq, and } from "drizzle-orm";
import { hashApiKey } from "../middlewares/apiKeyAuth.js";

const router = Router();

function requireClerkAuth(req: Request, res: Response, next: any): void {
  const auth = getAuth(req);
  const userId = auth?.userId;
  if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
  (req as any).userId = userId;
  next();
}

/**
 * POST /api/developer/keys
 * Generate a new API key. Returns the full plaintext key ONCE — never stored.
 */
router.post("/developer/keys", requireClerkAuth, async (req: any, res): Promise<void> => {
  try {
    const label = (req.body?.label as string | undefined)?.trim() || "My API Key";
    if (label.length > 80) {
      res.status(400).json({ error: "Label must be 80 characters or fewer" });
      return;
    }

    // Ensure user row exists
    await db.insert(users).values({ clerkUserId: req.userId }).onConflictDoNothing();

    // Generate: "svk_" prefix + 32 random bytes (hex) = 68 chars total
    const rawKey = "svk_" + randomBytes(32).toString("hex");
    const keyHash = hashApiKey(rawKey);
    const keyPrefix = rawKey.slice(0, 12); // "svk_" + first 8 hex chars

    const [inserted] = await db
      .insert(apiKeys)
      .values({
        clerkUserId: req.userId,
        label,
        keyHash,
        keyPrefix,
      })
      .returning();

    res.status(201).json({
      id: inserted.id,
      label: inserted.label,
      keyPrefix: inserted.keyPrefix,
      createdAt: inserted.createdAt,
      lastUsedAt: inserted.lastUsedAt,
      // Full key returned exactly once — never stored in plaintext
      key: rawKey,
    });
  } catch (err: any) {
    req.log?.error({ err }, "create api key error");
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * GET /api/developer/keys
 * List all API keys for the authenticated user (no plaintext keys).
 */
router.get("/developer/keys", requireClerkAuth, async (req: any, res): Promise<void> => {
  try {
    const rows = await db
      .select({
        id: apiKeys.id,
        label: apiKeys.label,
        keyPrefix: apiKeys.keyPrefix,
        createdAt: apiKeys.createdAt,
        lastUsedAt: apiKeys.lastUsedAt,
      })
      .from(apiKeys)
      .where(eq(apiKeys.clerkUserId, req.userId))
      .orderBy(apiKeys.createdAt);

    res.json({ keys: rows });
  } catch (err: any) {
    req.log?.error({ err }, "list api keys error");
    res.status(500).json({ error: "Internal server error" });
  }
});

/**
 * DELETE /api/developer/keys/:id
 * Revoke an API key. Scoped to the authenticated user so they can't revoke other users' keys.
 */
router.delete("/developer/keys/:id", requireClerkAuth, async (req: any, res): Promise<void> => {
  try {
    const id = parseInt(req.params.id, 10);
    if (isNaN(id)) { res.status(400).json({ error: "Invalid key ID" }); return; }

    const deleted = await db
      .delete(apiKeys)
      .where(and(eq(apiKeys.id, id), eq(apiKeys.clerkUserId, req.userId)))
      .returning({ id: apiKeys.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: "Key not found" });
      return;
    }

    res.json({ ok: true });
  } catch (err: any) {
    req.log?.error({ err }, "revoke api key error");
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
