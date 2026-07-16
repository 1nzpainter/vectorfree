import { Router } from "express";
import multer from "multer";
import Jimp from "jimp";
import potrace from "potrace";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

type Palette = "color" | "grayscale" | "blackwhite" | "posterized";
type Detail  = "low" | "medium" | "high" | "ultra";

const DETAIL_OPTS: Record<Detail, { turdsize: number; alphamax: number; opttolerance: number }> = {
  low:   { turdsize: 10, alphamax: 1.3333, opttolerance: 0.8 },
  medium:{ turdsize: 4,  alphamax: 1.2,    opttolerance: 0.4 },
  high:  { turdsize: 2,  alphamax: 1.0,    opttolerance: 0.2 },
  ultra: { turdsize: 0,  alphamax: 0.7,    opttolerance: 0.1 },
};

function potraceOpts(detail: Detail, smoothing: boolean) {
  const d = DETAIL_OPTS[detail];
  return {
    turdsize:    d.turdsize,
    alphamax:    smoothing ? Math.max(0, d.alphamax - 0.4) : d.alphamax,
    opticurve:   true,
    opttolerance: smoothing ? d.opttolerance * 1.8 : d.opttolerance,
    threshold:   potrace.Potrace.THRESHOLD_AUTO,
  };
}

function hexColor(r: number, g: number, b: number) {
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

/** Extract just the <path> elements from a potrace SVG */
function extractPaths(svg: string): string {
  const match = svg.match(/<path[^>]*d="[^"]*"[^/]*/g);
  return match ? match.map(p => p + "/>").join("") : "";
}

/** Invert all hex fill colours in an SVG and inject a black background rect.
 *  Used to restore the original dark-background appearance after we inverted
 *  the source image so potrace could find light strokes. */
function invertSvgColors(svg: string): string {
  // Insert black background rect right after the opening <svg ...> tag
  const withBg = svg.replace(/<svg([^>]*)>/, (_, attrs) =>
    `<svg${attrs}><rect width="100%" height="100%" fill="#000000"/>`
  );
  // Invert every hex fill colour (#rrggbb)
  return withBg.replace(/fill="(#[0-9a-fA-F]{6})"/g, (_, hex) => {
    const r = (255 - parseInt(hex.slice(1, 3), 16)).toString(16).padStart(2, "0");
    const g = (255 - parseInt(hex.slice(3, 5), 16)).toString(16).padStart(2, "0");
    const b = (255 - parseInt(hex.slice(5, 7), 16)).toString(16).padStart(2, "0");
    return `fill="#${r}${g}${b}"`;
  });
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

async function traceBlackWhite(buf: Buffer, detail: Detail, smoothing: boolean): Promise<string> {
  const opts = potraceOpts(detail, smoothing);
  return new Promise((res, rej) =>
    potrace.trace(buf, opts, (err: Error | null, svg: string) => err ? rej(err) : res(svg))
  );
}

async function traceGrayscale(img: Jimp, detail: Detail, smoothing: boolean, steps: number): Promise<string> {
  const buf = await img.clone().greyscale().getBufferAsync(Jimp.MIME_PNG);
  const opts = {
    ...potraceOpts(detail, smoothing),
    steps,
    fillStrategy: potrace.Posterizer.FILL_MEAN,
    rangeDistribution: potrace.Posterizer.RANGES_AUTO,
  };
  return new Promise((res, rej) =>
    potrace.posterize(buf, opts, (err: Error | null, svg: string) => err ? rej(err) : res(svg))
  );
}

async function traceColor(img: Jimp, detail: Detail, smoothing: boolean, colorCount: number): Promise<string> {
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

  const opts = potraceOpts(detail, smoothing);
  const layers: string[] = [];

  for (const color of colors) {
    const r = (color >> 16) & 0xff;
    const g = (color >> 8) & 0xff;
    const b = color & 0xff;

    // Build white-on-black mask for this colour
    const mask = new Jimp(w, h, 0x000000ff);
    posterized.scan(0, 0, w, h, (x, y, idx) => {
      const { data } = posterized.bitmap;
      const key = (data[idx] << 16) | (data[idx + 1] << 8) | data[idx + 2];
      if (key === color && data[idx + 3] >= 16) {
        mask.setPixelColor(0xffffffff, x, y);
      }
    });

    const maskBuf = await mask.getBufferAsync(Jimp.MIME_PNG);
    const svg = await new Promise<string>((res, rej) =>
      potrace.trace(maskBuf, { ...opts, color: hexColor(r, g, b) }, (err: Error | null, s: string) =>
        err ? rej(err) : res(s)
      )
    );
    const paths = extractPaths(svg);
    if (paths) layers.push(`<g fill="${hexColor(r, g, b)}">${paths}</g>`);
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${layers.join("")}</svg>`;
}

router.post("/vectorize", upload.single("image"), async (req, res) => {
  try {
    if (!req.file) { res.status(400).json({ error: "No image provided" }); return; }

    const palette  = (req.body.palette  as Palette) ?? "color";
    const detail   = (req.body.detail   as Detail)  ?? "high";
    const smoothing = req.body.smoothing === "true";
    const colorCount = Math.min(32, Math.max(2, parseInt(req.body.colorCount ?? "16", 10)));

    const img = await Jimp.read(req.file.buffer);

    // Cap resolution to keep tracing fast
    const MAX = 1024;
    if (img.getWidth() > MAX || img.getHeight() > MAX) img.scaleToFit(MAX, MAX);

    // Potrace traces dark regions — invert dark-background images so light
    // strokes/subjects become the foreground that gets traced.
    const dark = isDarkImage(img);
    if (dark) img.invert();

    let svg: string;

    if (palette === "blackwhite") {
      const buf = await img.clone().greyscale().getBufferAsync(Jimp.MIME_PNG);
      svg = await traceBlackWhite(buf, detail, smoothing);
    } else if (palette === "grayscale") {
      svg = await traceGrayscale(img, detail, smoothing, Math.min(colorCount, 5));
    } else if (palette === "posterized") {
      svg = await traceGrayscale(img, detail, smoothing, Math.min(colorCount, 4));
    } else {
      svg = await traceColor(img, detail, smoothing, colorCount);
    }

    // Restore original appearance: when we inverted the image so potrace could
    // find light-on-dark strokes, flip the output colours back so the SVG
    // matches the source (e.g. white strokes on black background).
    if (dark) svg = invertSvgColors(svg);

    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  } catch (err) {
    req.log.error({ err }, "Vectorize failed");
    res.status(500).json({ error: "Vectorization failed" });
  }
});

export default router;
