import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import { getAuth } from "@clerk/express";
import { deductToken, refundToken, processVectorize } from "../lib/vectorizeCore";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * resolveOptionalUser — attaches req.userId when a Clerk session or API key
 * is present, but never rejects the request. Guests (no auth) pass through
 * with req.userId undefined and vectorize for free.
 */
function resolveOptionalUser(req: Request, _res: Response, next: NextFunction): void {
  const clerkUserId = getAuth(req)?.userId;
  if (clerkUserId) { (req as any).userId = clerkUserId; next(); return; }
  const apiUserId = (req as any).apiUserId as string | undefined;
  if (apiUserId) { (req as any).userId = apiUserId; next(); return; }
  next(); // guest — no userId set
}

// Auth optional: guests vectorize for free; signed-in users spend one token.
// Order of operations:
//   1. Validate input              (400 if invalid  — no charge)
//   2. Deduct token (auth'd only)  (402 if no tokens — no work done)
//   3. Process image               (500 if fails    — token refunded)
//   4. Send SVG                    (200             — token consumed or free)
router.post("/vectorize", resolveOptionalUser, upload.single("image"), async (req, res) => {
  // 1. Validate BEFORE charging — bad requests are free.
  if (!req.file) { res.status(400).json({ error: "No image provided" }); return; }

  // 2. Deduct token only for authenticated users.
  const userId: string | undefined = (req as any).userId;
  if (userId) {
    const deducted = await deductToken(userId);
    if (!deducted) {
      res.status(402).json({ ok: false, requiresPurchase: true });
      return;
    }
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
    // Only refund if a token was actually deducted (authenticated user).
    if (userId) await refundToken(userId);
    req.log.error({ err }, "Vectorize failed");
    res.status(500).json({ error: "Vectorization failed" });
  }
});

export default router;
