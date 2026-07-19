/**
 * Core image-to-SVG vectorization logic, shared between the REST route
 * (routes/vectorize.ts) and the MCP route (routes/mcp.ts).
 *
 * Keeping this in a separate module lets MCP calls bypass the Express
 * IP-based rate limiter (which would mis-bucket all loopback traffic) while
 * still sharing a single implementation with the REST API.
 */

import Jimp from "jimp";
import potrace from "potrace";
import sharp from "sharp";
import { db, users } from "@workspace/db";
import { eq, gt, and, sql } from "drizzle-orm";


// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
export type Palette = "color" | "grayscale" | "blackwhite";
export type Detail = "low" | "medium" | "high" | "ultra";

export interface VectorizeOptions {
  palette: Palette;
  detail: Detail;
  smoothingLevel: number; // 0–100
  colorCount: number;     // 2–32
}

// ---------------------------------------------------------------------------
// Token accounting
// ---------------------------------------------------------------------------

/**
 * Atomically deduct 1 token (WHERE token_balance > 0).
 * Returns true if the deduction succeeded, false if the balance was already 0.
 */
export async function deductToken(userId: string): Promise<boolean> {
  const updated = await db
    .update(users)
    .set({ tokenBalance: sql`${users.tokenBalance} - 1` })
    .where(and(eq(users.clerkUserId, userId), gt(users.tokenBalance, 0)))
    .returning({ tokenBalance: users.tokenBalance });
  return updated.length > 0;
}

/**
 * Refund 1 token — called when processing fails after the token was deducted.
 * Best-effort: errors are swallowed so a refund failure doesn't mask the original error.
 */
export async function refundToken(userId: string): Promise<void> {
  try {
    await db
      .update(users)
      .set({ tokenBalance: sql`${users.tokenBalance} + 1` })
      .where(eq(users.clerkUserId, userId));
  } catch {
    // intentionally swallowed — refund is best-effort
  }
}

// ---------------------------------------------------------------------------
// Potrace helpers
// ---------------------------------------------------------------------------

const DETAIL_OPTS: Record<Detail, { turdsize: number; alphamax: number; opttolerance: number }> = {
  low:    { turdsize: 10, alphamax: 1.3333, opttolerance: 0.8 },
  medium: { turdsize: 4,  alphamax: 1.2,    opttolerance: 0.4 },
  high:   { turdsize: 2,  alphamax: 1.0,    opttolerance: 0.2 },
  ultra:  { turdsize: 0,  alphamax: 0.7,    opttolerance: 0.1 },
};

function potraceOpts(detail: Detail, smoothingLevel: number) {
  const d = DETAIL_OPTS[detail];
  const t = smoothingLevel / 100;
  return {
    turdsize:     d.turdsize,
    // alphamax 1.3333 = fully rounded corners; interpolate toward it as smoothing rises
    alphamax:     d.alphamax + (1.3333 - d.alphamax) * t,
    opticurve:    true,
    // opttolerance: higher = fewer nodes, simpler curves. Capped at 1.0 —
    // beyond that potrace drops Bézier control points and smooth curves lose their shape.
    opttolerance: d.opttolerance + (1.0 - d.opttolerance) * t,
    threshold:    potrace.Potrace.THRESHOLD_AUTO,
  };
}

function applyPreBlur(img: Jimp, smoothingLevel: number): void {
  if (smoothingLevel <= 0) return;
  const radius = Math.max(1, Math.round((smoothingLevel / 100) * 6));
  img.blur(radius);
}

function hexColor(r: number, g: number, b: number) {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function extractPaths(svg: string): string {
  const match = svg.match(/<path[^>]*d="[^"]*"[^/]*/g);
  return match ? match.map(p => p + "/>").join("") : "";
}

/**
 * Prepend a white background rect to an SVG string.
 * Potrace treats the lightest tonal band as transparent background, so bright
 * areas (white shirt, white paper) show through as transparent against the
 * dark preview background. A white rect behind the paths fixes this.
 */
function withWhiteBackground(svg: string): string {
  return svg.replace(/(<svg[^>]*>)/, '$1<rect width="100%" height="100%" fill="white"/>');
}

function isDarkImage(img: Jimp): boolean {
  let total = 0, count = 0;
  const w = img.getWidth(), h = img.getHeight();
  img.scan(0, 0, w, h, (_x, _y, idx) => {
    const { data } = img.bitmap;
    if (data[idx + 3] < 16) return;
    total += data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114;
    count++;
  });
  // Threshold 80: only genuinely dark images (e.g. white text on black)
  // should be inverted. Photos with dark backgrounds but bright subjects sit
  // around 110–130 and must NOT be inverted — inversion makes the bright areas
  // trace as opaque black paths and renders the image almost invisible.
  return count > 0 && (total / count) < 80;
}

function dilate1px(src: Jimp): Jimp {
  const w = src.getWidth();
  const h = src.getHeight();
  const srcData = src.bitmap.data;
  const out = src.clone();
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = (y * w + x) * 4;
      if (srcData[idx] < 128) continue;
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

// ---------------------------------------------------------------------------
// Tracing strategies
// ---------------------------------------------------------------------------

async function traceBlackWhite(buf: Buffer, detail: Detail, smoothingLevel: number): Promise<string> {
  const opts = potraceOpts(detail, smoothingLevel);
  return new Promise((res, rej) =>
    potrace.trace(buf, opts, (err: Error | null, svg: string) =>
      err ? rej(err) : res(withWhiteBackground(svg))
    )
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
    potrace.posterize(buf, opts, (err: Error | null, svg: string) =>
      err ? rej(err) : res(withWhiteBackground(svg))
    )
  );
}

async function traceColor(img: Jimp, detail: Detail, smoothingLevel: number, colorCount: number): Promise<string> {
  const w = img.getWidth();
  const h = img.getHeight();
  const opts = potraceOpts(detail, smoothingLevel);
  // Blur radius capped at 1 px so adjacent colour masks don't bleed into each other.
  const blurRadius = smoothingLevel >= 50 ? 1 : 0;

  // colorCount=1: find the single dominant non-white colour and trace one clean mask.
  if (colorCount === 1) {
    const freq = new Map<number, number>();
    img.scan(0, 0, w, h, (_x, _y, idx) => {
      const { data } = img.bitmap;
      if (data[idx + 3] < 16) return;
      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      // Skip near-white pixels (background)
      if (r > 230 && g > 230 && b > 230) return;
      const key = (r << 16) | (g << 8) | b;
      freq.set(key, (freq.get(key) ?? 0) + 1);
    });
    // Pick the most frequent colour as the representative fill colour.
    let dominant = 0x000000;
    let best = 0;
    for (const [key, count] of freq) {
      if (count > best) { best = count; dominant = key; }
    }
    const dr = (dominant >> 16) & 0xff;
    const dg = (dominant >> 8)  & 0xff;
    const db =  dominant        & 0xff;

    // Build a single binary mask: any non-white opaque pixel → black.
    const mask = new Jimp(w, h, 0xffffffff);
    img.scan(0, 0, w, h, (x, y, idx) => {
      const { data } = img.bitmap;
      if (data[idx + 3] < 16) return;
      const r = data[idx], g = data[idx + 1], b = data[idx + 2];
      if (r > 230 && g > 230 && b > 230) return;
      mask.setPixelColor(0x000000ff, x, y);
    });

    // No dilation or blur for single-colour mode — the input mask is already
    // pixel-perfect for a clean logo; blur shifts the traced threshold and
    // distorts convex corners.
    const maskBuf = await mask.getBufferAsync(Jimp.MIME_PNG);
    const svg = await new Promise<string>((res, rej) =>
      potrace.trace(maskBuf, { ...opts, color: hexColor(dr, dg, db) }, (err: Error | null, s: string) =>
        err ? rej(err) : res(s)
      )
    );
    const paths = extractPaths(svg);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${
      paths ? `<g fill="${hexColor(dr, dg, db)}">${paths}</g>` : ""
    }</svg>`;
  }

  // Use Sharp's libimagequant palette quantizer for accurate color reduction.
  // This is far more accurate than Jimp's blunt posterize — it minimises
  // perceptual error across the whole image rather than snapping each channel
  // independently.
  const imgBuf = await img.getBufferAsync(Jimp.MIME_PNG);
  // Quantize with libimagequant, then decode to raw RGBA via Sharp.
  // Bypasses Jimp entirely for reading the palette PNG — Jimp cannot reliably
  // expand palette-indexed PNGs and leaves unresolved entries as transparent
  // 0,0,0,0, producing random transparency holes in the output.
  const palettePng = await sharp(imgBuf)
    .png({ palette: true, colors: colorCount, dither: 0 })
    .toBuffer();
  const { data: rawQ, info: qInfo } = await sharp(palettePng)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const qw = qInfo.width;
  const qh = qInfo.height;

  // Collect every unique colour present after quantization, sorted light→dark.
  const freq = new Map<number, number>();
  for (let i = 0; i < rawQ.length; i += 4) {
    if (rawQ[i + 3] < 16) continue; // skip transparent
    const key = (rawQ[i] << 16) | (rawQ[i + 1] << 8) | rawQ[i + 2];
    freq.set(key, (freq.get(key) ?? 0) + 1);
  }

  // Sort light→dark so layers are painted in the right stacking order.
  const lum = (c: number) => ((c >> 16) & 0xff) * 0.299 + ((c >> 8) & 0xff) * 0.587 + (c & 0xff) * 0.114;
  const colors = [...freq.keys()].sort((a, b) => lum(b) - lum(a));

  // Build one mask per palette colour. Every opaque pixel maps to exactly one
  // colour (the quantizer already made that assignment), so no pixel is left
  // uncovered → no transparency gaps.
  const masks = new Map<number, Jimp>();
  for (const color of colors) masks.set(color, new Jimp(qw, qh, 0xffffffff));

  for (let i = 0; i < rawQ.length; i += 4) {
    if (rawQ[i + 3] < 16) continue;
    const key = (rawQ[i] << 16) | (rawQ[i + 1] << 8) | rawQ[i + 2];
    const x = (i / 4) % qw;
    const y = Math.floor(i / 4 / qw);
    masks.get(key)!.setPixelColor(0x000000ff, x, y);
  }

  // A tiny blur softens the pixel-sharp region boundaries just enough for
  // potrace to fit smoother curves — but only 1 px, or adjacent colour masks
  // bleed into each other and text/detail gets smeared.
  const maskBlur = smoothingLevel >= 50 ? 1 : 0;

  const BATCH = 4;
  const layerResults: string[] = [];
  for (let i = 0; i < colors.length; i += BATCH) {
    const batch = colors.slice(i, i + BATCH);
    const batchResults = await Promise.all(batch.map(async (color) => {
      const r = (color >> 16) & 0xff;
      const g = (color >> 8)  & 0xff;
      const b =  color        & 0xff;

      const mask = masks.get(color)!;
      const dilated = dilate1px(mask);
      if (maskBlur > 0) dilated.blur(maskBlur);
      const maskBuf = await dilated.getBufferAsync(Jimp.MIME_PNG);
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
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${qw} ${qh}" width="${qw}" height="${qh}">${layers.join("")}</svg>`;
}

// ---------------------------------------------------------------------------
// Main processing function
// ---------------------------------------------------------------------------

/**
 * Result of a successful vectorization.
 */
export interface VectorizeResult {
  svg: string;
  /** True when the image was dark and was inverted before tracing. */
  wasInverted: boolean;
}

/**
 * Convert a raw image buffer to SVG.
 * Does NOT handle token deduction — callers are responsible for calling
 * deductToken() before and refundToken() on failure.
 *
 * @param rawBuffer  Raw image bytes (any supported format).
 * @param mimeType   MIME type of the input image.
 * @param opts       Vectorization options.
 */
export async function processVectorize(
  rawBuffer: Buffer,
  mimeType: string,
  opts: VectorizeOptions,
): Promise<VectorizeResult> {
  const { palette, detail, smoothingLevel, colorCount } = opts;

  // Jimp 0.22 only supports PNG/JPEG/BMP/TIFF/GIF — convert anything else via sharp.
  const JIMP_SUPPORTED = ["image/png", "image/jpeg", "image/bmp", "image/tiff", "image/gif"];
  const buf = JIMP_SUPPORTED.includes(mimeType)
    ? rawBuffer
    : await sharp(rawBuffer).png().toBuffer();

  const img = await Jimp.read(buf);

  // Color mode is more expensive; cap resolution to keep processing time reasonable.
  const MAX = palette === "color" ? (detail === "ultra" ? 640 : 768) : 1024;
  if (img.getWidth() > MAX || img.getHeight() > MAX) img.scaleToFit(MAX, MAX);

  // Invert dark-background images so light subjects become traceable foreground.
  // Skip for colour mode: inversion corrupts hues.
  const wasInverted = palette !== "color" && isDarkImage(img);
  if (wasInverted) img.invert();

  // Pre-blur converts hard pixel edges into soft gradients for smoother curves.
  // Skip for colour mode: blur softens boundaries before posterization → muddy output.
  if (palette !== "color") applyPreBlur(img, smoothingLevel);

  let svg: string;

  if (palette === "blackwhite") {
    const pbuf = await img.clone().greyscale().getBufferAsync(Jimp.MIME_PNG);
    svg = await traceBlackWhite(pbuf, detail, smoothingLevel);
  } else if (palette === "grayscale") {
    svg = await traceGrayscale(img, detail, smoothingLevel, Math.min(colorCount, 5));
  } else {
    // Ultra+Color: cap at 24 colours to keep tracing time reasonable.
    const cc = (detail === "ultra") ? Math.min(colorCount, 24) : colorCount;
    svg = await traceColor(img, detail, smoothingLevel, cc);
  }

  return { svg, wasInverted };
}
