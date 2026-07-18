import { Router, type Request, type Response, type NextFunction } from "express";
import multer from "multer";
import Jimp from "jimp";
import potrace from "potrace";
import sharp from "sharp";
import { getAuth } from "@clerk/express";
import { db, users } from "@workspace/db";
import { eq, gt, and, sql } from "drizzle-orm";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

/**
 * requireAuth — accepts Clerk session OR API key (resolved by apiKeyAuthMiddleware).
 * Clerk takes priority so web-UI flows are unaffected.
 */
function requireAuth(req: Request, res: Response, next: NextFunction): void {
  // 1. Try Clerk session
  const auth = getAuth(req);
  const clerkUserId = auth?.userId;
  if (clerkUserId) {
    (req as any).userId = clerkUserId;
    next();
    return;
  }
  // 2. Fall back to API key auth (set by apiKeyAuthMiddleware)
  const apiUserId = (req as any).apiUserId as string | undefined;
  if (apiUserId) {
    (req as any).userId = apiUserId;
    next();
    return;
  }
  res.status(401).json({ error: "Unauthorized" });
}

/**
 * Atomically deduct 1 token from the user's balance (WHERE token_balance > 0).
 * Returns true if the deduction succeeded, false if the balance was already 0.
 */
async function deductToken(userId: string): Promise<boolean> {
  const updated = await db
    .update(users)
    .set({ tokenBalance: sql`${users.tokenBalance} - 1` })
    .where(and(eq(users.clerkUserId, userId), gt(users.tokenBalance, 0)))
    .returning({ tokenBalance: users.tokenBalance });
  return updated.length > 0;
}

/**
 * Refund 1 token — called when a valid, paid request fails during processing.
 * Best-effort: errors are swallowed so a refund failure doesn't mask the original error.
 */
async function refundToken(userId: string): Promise<void> {
  try {
    await db
      .update(users)
      .set({ tokenBalance: sql`${users.tokenBalance} + 1` })
      .where(eq(users.clerkUserId, userId));
  } catch {
    // intentionally swallowed — refund is best-effort
  }
}

type Palette = "color" | "grayscale" | "blackwhite";
type Detail  = "low" | "medium" | "high" | "ultra";

const DETAIL_OPTS: Record<Detail, { turdsize: number; alphamax: number; opttolerance: number }> = {
  low:   { turdsize: 10, alphamax: 1.3333, opttolerance: 0.8 },
  medium:{ turdsize: 4,  alphamax: 1.2,    opttolerance: 0.4 },
  high:  { turdsize: 2,  alphamax: 1.0,    opttolerance: 0.2 },
  ultra: { turdsize: 0,  alphamax: 0.7,    opttolerance: 0.1 },
};

/** smoothingLevel: 0 = sharp/detailed, 100 = maximum smooth curves */
function potraceOpts(detail: Detail, smoothingLevel: number) {
  const d = DETAIL_OPTS[detail];
  const t = smoothingLevel / 100; // 0–1
  // alphamax: 0 = all cusps, 1.3333 = all smooth curves — higher = smoother
  // opttolerance: how much path segments can deviate from optimal — higher = longer/smoother arcs
  return {
    turdsize:     d.turdsize,
    alphamax:     d.alphamax + (1.3333 - d.alphamax) * t,
    opticurve:    true,
    opttolerance: d.opttolerance + (2.0 - d.opttolerance) * t,
    threshold:    potrace.Potrace.THRESHOLD_AUTO,
  };
}

/**
 * Pre-blur the image before tracing. This is the primary mechanism for
 * smoothing — blurring the raster turns hard pixel-staircase edges into
 * soft gradients, so Potrace fits long smooth Bézier arcs instead of
 * tracing every pixel corner.
 * smoothingLevel 0 → no blur; smoothingLevel 100 → blur radius 6
 */
function applyPreBlur(img: Jimp, smoothingLevel: number): void {
  if (smoothingLevel <= 0) return;
  const radius = Math.max(1, Math.round((smoothingLevel / 100) * 6));
  img.blur(radius);
}

function hexColor(r: number, g: number, b: number) {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/** Extract just the <path> elements from a potrace SVG */
function extractPaths(svg: string): string {
  const match = svg.match(/<path[^>]*d="[^"]*"[^/]*/g);
  return match ? match.map(p => p + "/>").join("") : "";
}


/** Returns true when the image is predominantly dark (avg luminance < 128) */
function isDarkImage(img: Jimp): boolean {
  let total = 0, count = 0;
  const w = img.getWidth(), h = img.getHeight();
  img.scan(0, 0, w, h, (_x, _y, idx) => {
    const { data } = img.bitmap;
    if (data[idx + 3] < 16) return; // skip transparent
    total += data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
    count++;
  });
  return count > 0 && (total / count) < 110;
}

async function traceBlackWhite(buf: Buffer, detail: Detail, smoothingLevel: number): Promise<string> {
  const opts = potraceOpts(detail, smoothingLevel);
  return new Promise((res, rej) =>
    potrace.trace(buf, opts, (err: Error | null, svg: string) => err ? rej(err) : res(svg))
  );
}

async function traceGrayscale(img: Jimp, detail: Detail, smoothingLevel: number, steps: number): Promise<string> {
  const buf = await img.clone().greyscale().getBufferAsync(Jimp.MIME_PNG);
  const opts = {
    ...potraceOpts(detail, smoothingLevel),
    steps,
    fillStrategy: potrace.Posterizer.FILL_MEAN,
    rangeDistribution: potrace.Posterizer.RANGES_AUTO,
  };
  return new Promise((res, rej) =>
    potrace.posterize(buf, opts, (err: Error | null, svg: string) => err ? rej(err) : res(svg))
  );
}

/**
 * Morphological dilation — expands black (foreground) pixels outward by 1px.
 * Applied to each colour mask so adjacent regions overlap by ~1px, sealing
 * the hairline gaps that potrace leaves between independently-traced layers.
 */
function dilate1px(src: Jimp): Jimp {
  const w = src.getWidth();
  const h = src.getHeight();
  const srcData = src.bitmap.data;
  const out = src.clone();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (srcData[idx] < 128) continue; // already black foreground
      // If any 4-connected neighbour is black, make this pixel black too
      const neighbors = [
        x > 0     ? (y * w + x - 1) * 4 : -1,
        x < w - 1 ? (y * w + x + 1) * 4 : -1,
        y > 0     ? ((y - 1) * w + x) * 4 : -1,
        y < h - 1 ? ((y + 1) * w + x) * 4 : -1,
      ];
      for (const nIdx of neighbors) {
        if (nIdx >= 0 && srcData[nIdx] < 128) {
          out.setPixelColor(0x000000ff, x, y);
          break;
        }
      }
    }
  }
  return out;
}

async function traceColor(img: Jimp, detail: Detail, smoothingLevel: number, colorCount: number): Promise<string> {
  const w = img.getWidth();
  const h = img.getHeight();

  // Quantise to colorCount colours
  const posterized = img.clone().posterize(Math.max(2, Math.round(256 / colorCount)));

  // Collect unique colours
  const colorSet = new Set<number>();
  posterized.scan(0, 0, w, h, (_x, _y, idx) => {
    const { data } = posterized.bitmap;
    const a = data[idx + 3];
    if (a < 16) return; // skip near-transparent
    const key = (data[idx] << 16) | (data[idx + 1] << 8) | data[idx + 2];
    colorSet.add(key);
  });

  // Sort light→dark so darker layers paint on top
  const colors = [...colorSet].sort((a, b) => {
    const lum = (c: number) => ((c >> 16) & 0xff) * 0.299 + ((c >> 8) & 0xff) * 0.587 + (c & 0xff) * 0.114;
    return lum(b) - lum(a);
  });

  const opts = potraceOpts(detail, smoothingLevel);

  // Trace colour masks in batches of 4 — running all at once thrashes the CPU
  // (they're all compute-bound) and is actually slower than small batches.
  const BATCH = 4;
  const layerResults: string[] = [];
  for (let i = 0; i < colors.length; i += BATCH) {
    const batch = colors.slice(i, i + BATCH);
    const batchResults = await Promise.all(batch.map(async (color) => {
      const r = (color >> 16) & 0xff;
      const g = (color >> 8) & 0xff;
      const b = color & 0xff;

      // Build black-on-white mask for this colour (potrace traces dark pixels)
      const mask = new Jimp(w, h, 0xffffffff);
      posterized.scan(0, 0, w, h, (x, y, idx) => {
        const { data } = posterized.bitmap;
        const key = (data[idx] << 16) | (data[idx + 1] << 8) | data[idx + 2];
        if (key === color && data[idx + 3] >= 16) {
          mask.setPixelColor(0x000000ff, x, y);
        }
      });

      // Dilate the mask 1px so adjacent colour regions overlap slightly,
      // sealing the hairline gaps potrace leaves between independently-traced layers.
      const maskBuf = await dilate1px(mask).getBufferAsync(Jimp.MIME_PNG);
      const svg = await new Promise<string>((res, rej) =>
        potrace.trace(maskBuf, { ...opts, color: hexColor(r, g, b) }, (err: Error | null, s: string) =>
          err ? rej(err) : res(s)
        )
      );
      return extractPaths(svg)
        ? `<g fill="${hexColor(r, g, b)}">${extractPaths(svg)}</g>`
        : "";
    }));
    layerResults.push(...batchResults);
  }

  const layers = layerResults.filter(Boolean);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${layers.join("")}</svg>`;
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
  const deducted = await deductToken((req as any).userId);
  if (!deducted) {
    res.status(402).json({ ok: false, requiresPurchase: true });
    return;
  }

  const userId: string = (req as any).userId;
  try {
    // Alias so the body below doesn't need to repeat the guard.
    const file = req.file;

    const palette  = (req.body.palette  as Palette) ?? "color";
    const detail   = (req.body.detail   as Detail)  ?? "high";
    const smoothingLevel = Math.min(100, Math.max(0, parseInt(req.body.smoothingLevel ?? "50", 10)));
    const colorCountRaw = Math.min(32, Math.max(2, parseInt(req.body.colorCount ?? "16", 10)));
    // Ultra+Color: cap at 8 colours — beyond that the gains are invisible but
    // cost doubles per extra colour layer.
    const colorCount = (detail === "ultra" && palette === "color") ? Math.min(colorCountRaw, 8) : colorCountRaw;

    // Jimp 0.22 only supports PNG/JPEG/BMP/TIFF/GIF — convert anything else
    // (WebP, AVIF, etc.) to PNG first using sharp.
    const JIMP_SUPPORTED = ["image/png", "image/jpeg", "image/bmp", "image/tiff", "image/gif"];
    const rawBuffer = JIMP_SUPPORTED.includes(file.mimetype)
      ? file.buffer
      : await sharp(file.buffer).png().toBuffer();

    const img = await Jimp.read(rawBuffer);

    // Color mode is much more expensive (one Potrace call per color), so use a
    // lower resolution cap to keep processing time reasonable.
    // Ultra+Color is the worst case — drop further to 320px to stay under ~10s.
    const MAX = palette === "color" ? (detail === "ultra" ? 320 : 512) : 1024;
    if (img.getWidth() > MAX || img.getHeight() > MAX) img.scaleToFit(MAX, MAX);

    // Potrace traces dark regions — invert dark-background images so light
    // strokes/subjects become the foreground that gets traced.
    // Skip for colour mode: inversion corrupts hues and colour masks handle
    // polarity correctly on their own.
    const dark = palette !== "color" && isDarkImage(img);
    if (dark) img.invert();

    // Pre-blur converts hard pixel-staircase edges into soft gradients so
    // Potrace fits long smooth Bézier arcs rather than tracing every pixel corner.
    // Skip for colour mode: blur softens colour boundaries before posterization,
    // making the output look muddy. Smoothing in colour mode is handled by
    // opttolerance/alphamax in the potrace options instead.
    if (palette !== "color") applyPreBlur(img, smoothingLevel);

    let svg: string;

    if (palette === "blackwhite") {
      const buf = await img.clone().greyscale().getBufferAsync(Jimp.MIME_PNG);
      svg = await traceBlackWhite(buf, detail, smoothingLevel);
    } else if (palette === "grayscale") {
      svg = await traceGrayscale(img, detail, smoothingLevel, Math.min(colorCount, 5));
    } else {
      svg = await traceColor(img, detail, smoothingLevel, colorCount);
    }

    // Tell the client the image was pre-inverted so it can mirror that in the display.
    if (dark) res.setHeader("X-Was-Inverted", "true");

    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  } catch (err) {
    // 3. Processing failed after the token was already deducted — refund it so
    //    the user isn't charged for a result they never received.
    await refundToken(userId);
    req.log.error({ err }, "Vectorize failed");
    res.status(500).json({ error: "Vectorization failed" });
  }
});

export default router;
