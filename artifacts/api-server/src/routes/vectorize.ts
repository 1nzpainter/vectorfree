import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { getAuth } from "@clerk/express";
import { deductToken, refundToken, processVectorize } from "../lib/vectorizeCore";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * requireAuth — accepts Clerk session OR API key (resolved by apiKeyAuthMiddleware).
 * Clerk takes priority so web-UI flows are unaffected.
 */
function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (clerkUserId) {
    (req as any).userId = clerkUserId;
    next();
    return;
  }
  const apiUserId = (req as any).apiUserId as string | undefined;
  if (apiUserId) {
    (req as any).userId = apiUserId;
    next();
    return;
  }
  res.status(401).json({ error: "Unauthorized" });
}

// Auth required: Clerk session OR API key Bearer token.
// One token is deducted per successful vectorize call. Order of operations:
//   1. Validate input  (400 if invalid — no charge)
//   2. Deduct token    (402 if empty  — no work done)
//   3. Process image   (500 if fails  — token refunded)
//   4. Send SVG        (200           — token consumed)
router.post("/vectorize", requireAuth, upload.single("image"), async (req, res) => {
  // 1. Validate BEFORE charging — bad requests are free.
  if (!req.file) { res.status(400).json({ error: "No image provided" }); return; }

  // 2. Deduct token after validation succeeds.
  const userId: string = (req as any).userId;
  const deducted = await deductToken(userId);
  if (!deducted) {
    res.status(402).json({ ok: false, requiresPurchase: true });
    return;
  }

  try {
    const file = req.file;
    const palette  = (req.body.palette  ?? "color") as "color" | "grayscale" | "blackwhite";
    const detail   = (req.body.detail   ?? "high")  as "low" | "medium" | "high" | "ultra";
    const smoothingLevel = Math.min(100, Math.max(0, parseInt(req.body.smoothingLevel ?? "50", 10)));
    const colorCount     = Math.min(32,  Math.max(2, parseInt(req.body.colorCount    ?? "16", 10)));

    const { svg, wasInverted } = await processVectorize(
      file.buffer,
      file.mimetype,
      { palette, detail, smoothingLevel, colorCount },
    );

    if (wasInverted) res.setHeader("X-Was-Inverted", "true");
    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  } catch (err) {
    // Processing failed after the token was already deducted — refund it.
    await refundToken(userId);
    req.log.error({ err }, "Vectorize failed");
    res.status(500).json({ error: "Vectorization failed" });
  }
});

export default router;
