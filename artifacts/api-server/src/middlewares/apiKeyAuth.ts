import { type Request, type Response, type NextFunction } from "express";
import { createHash, timingSafeEqual } from "crypto";
import { db } from "@workspace/db";
import { apiKeys } from "@workspace/db";
import { eq } from "drizzle-orm";

/**
 * Hash an API key the same way we store it — SHA-256, hex-encoded.
 * API keys are high-entropy random strings so SHA-256 is sufficient.
 */
export function hashApiKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

/**
 * Middleware that reads `Authorization: Bearer <api-key>` and, if a matching
 * hashed key exists in the DB, attaches `req.apiUserId` (the owning clerk
 * user ID) and updates `last_used_at` in the background.
 *
 * Does NOT reject the request — call `requireApiKeyAuth` for that. This
 * middleware is intentionally permissive so routes can fall back to Clerk auth
 * when no Bearer header is present.
 */
export async function apiKeyAuthMiddleware(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  // Accept the key from Authorization: Bearer <key> header OR ?apiKey= query
  // param.  Smithery's gateway passes it as a query parameter.
  const authHeader = req.headers["authorization"];
  let key: string | undefined;
  if (authHeader?.startsWith("Bearer ")) {
    key = authHeader.slice(7).trim() || undefined;
  } else if (typeof req.query["apiKey"] === "string") {
    key = (req.query["apiKey"] as string).trim() || undefined;
  }
  if (!key) { next(); return; }

  try {
    const hash = hashApiKey(key);
    const [row] = await db
      .select()
      .from(apiKeys)
      .where(eq(apiKeys.keyHash, hash))
      .limit(1);

    if (row) {
      (req as any).apiUserId = row.clerkUserId;
      (req as any).apiKeyId = row.id;
      // Fire-and-forget last_used_at update — don't delay the request
      db.update(apiKeys)
        .set({ lastUsedAt: new Date() })
        .where(eq(apiKeys.id, row.id))
        .catch(() => {/* ignore update errors */});
    }
  } catch {
    // DB error — fall through, let Clerk auth handle it
  }

  next();
}

/**
 * Middleware that requires a valid API key (from `apiKeyAuthMiddleware`).
 * Rejects with 401 if no key was resolved.
 */
export function requireApiKeyAuth(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  const userId = (req as any).apiUserId as string | undefined;
  if (!userId) { res.status(401).json({ error: "Unauthorized" }); return; }
  (req as any).userId = userId;
  next();
}
