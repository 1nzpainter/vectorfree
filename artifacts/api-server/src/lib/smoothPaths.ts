/**
 * Post-process a Potrace SVG by running each path through:
 *   1. Point extraction (all commands converted to absolute coordinates)
 *   2. Ramer–Douglas–Peucker simplification via `simplify-js`
 *   3. Cubic-bezier refitting via `fit-curve`
 *
 * This converts the dozens of short, pixel-grid-hugging segments that Potrace
 * emits into a small number of smooth cubic bezier curves.
 */

import simplify from "simplify-js";
import fitCurve from "fit-curve";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface Pt {
  x: number;
  y: number;
}

// ---------------------------------------------------------------------------
// SVG path tokenizer
// ---------------------------------------------------------------------------

/**
 * Tokenize an SVG `d` attribute value into a flat list of command letters
 * and numeric arguments.
 */
function tokenize(d: string): Array<string | number> {
  const tokens: Array<string | number> = [];
  // Match command letters or numbers (including sign, decimal, exponent)
  const re = /([MmZzLlHhVvCcSsQqTtAa])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(d)) !== null) {
    if (m[1] !== undefined) {
      tokens.push(m[1]);
    } else {
      tokens.push(parseFloat(m[2]));
    }
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Bezier sampling helpers
// ---------------------------------------------------------------------------

/** Sample a cubic bezier at parameter t. */
function cubicBezierPt(
  p0: Pt, p1: Pt, p2: Pt, p3: Pt, t: number
): Pt {
  const mt = 1 - t;
  return {
    x: mt * mt * mt * p0.x + 3 * mt * mt * t * p1.x + 3 * mt * t * t * p2.x + t * t * t * p3.x,
    y: mt * mt * mt * p0.y + 3 * mt * mt * t * p1.y + 3 * mt * t * t * p2.y + t * t * t * p3.y,
  };
}

/** Sample a quadratic bezier at parameter t. */
function quadBezierPt(p0: Pt, p1: Pt, p2: Pt, t: number): Pt {
  const mt = 1 - t;
  return {
    x: mt * mt * p0.x + 2 * mt * t * p1.x + t * t * p2.x,
    y: mt * mt * p0.y + 2 * mt * t * p1.y + t * t * p2.y,
  };
}

/** Adaptive samples along a cubic bezier — more samples for longer segments. */
function sampleCubic(p0: Pt, p1: Pt, p2: Pt, p3: Pt): Pt[] {
  const dx = p3.x - p0.x;
  const dy = p3.y - p0.y;
  const chord = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(4, Math.ceil(chord / 4));
  const pts: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    pts.push(cubicBezierPt(p0, p1, p2, p3, i / steps));
  }
  return pts;
}

/** Adaptive samples along a quadratic bezier. */
function sampleQuad(p0: Pt, p1: Pt, p2: Pt): Pt[] {
  const dx = p2.x - p0.x;
  const dy = p2.y - p0.y;
  const chord = Math.sqrt(dx * dx + dy * dy);
  const steps = Math.max(3, Math.ceil(chord / 4));
  const pts: Pt[] = [];
  for (let i = 1; i <= steps; i++) {
    pts.push(quadBezierPt(p0, p1, p2, i / steps));
  }
  return pts;
}

// ---------------------------------------------------------------------------
// Path → sub-paths of points
// ---------------------------------------------------------------------------

/**
 * Parse a `d` attribute value into an array of sub-paths, where each
 * sub-path is an array of 2-D points in absolute image coordinates.
 * The first point of each sub-path is the M anchor; the last point is
 * the point just before Z (or end-of-data).
 */
function extractSubPaths(d: string): { pts: Pt[]; closed: boolean }[] {
  const tokens = tokenize(d);
  const subPaths: { pts: Pt[]; closed: boolean }[] = [];

  let i = 0;
  let cx = 0, cy = 0;         // current point
  let mx = 0, my = 0;         // most-recent moveto
  let lastCmd = "";
  let pts: Pt[] = [];
  let closed = false;

  // Reflection helpers for smooth curves
  let lastCtrl: Pt = { x: 0, y: 0 };

  const n = (offset = 0) => tokens[i + offset] as number;

  function finishSubPath() {
    if (pts.length >= 2) {
      subPaths.push({ pts, closed });
    }
    pts = [];
    closed = false;
  }

  function addPt(p: Pt) {
    // Avoid consecutive duplicate points
    if (pts.length === 0 || pts[pts.length - 1].x !== p.x || pts[pts.length - 1].y !== p.y) {
      pts.push(p);
    }
  }

  while (i < tokens.length) {
    const tok = tokens[i];
    if (typeof tok === "string") {
      lastCmd = tok;
      i++;
    }

    const cmd = lastCmd;

    switch (cmd) {
      case "M": {
        if (pts.length >= 2) finishSubPath();
        cx = n(); cy = n(1); i += 2;
        mx = cx; my = cy;
        addPt({ x: cx, y: cy });
        lastCmd = "L"; // subsequent coords are implicit L
        break;
      }
      case "m": {
        if (pts.length >= 2) finishSubPath();
        cx += n(); cy += n(1); i += 2;
        mx = cx; my = cy;
        addPt({ x: cx, y: cy });
        lastCmd = "l";
        break;
      }
      case "L": {
        const x = n(), y = n(1); i += 2;
        addPt({ x: x, y: y });
        cx = x; cy = y;
        break;
      }
      case "l": {
        cx += n(); cy += n(1); i += 2;
        addPt({ x: cx, y: cy });
        break;
      }
      case "H": {
        cx = n(); i++;
        addPt({ x: cx, y: cy });
        break;
      }
      case "h": {
        cx += n(); i++;
        addPt({ x: cx, y: cy });
        break;
      }
      case "V": {
        cy = n(); i++;
        addPt({ x: cx, y: cy });
        break;
      }
      case "v": {
        cy += n(); i++;
        addPt({ x: cx, y: cy });
        break;
      }
      case "C": {
        const x1 = n(), y1 = n(1), x2 = n(2), y2 = n(3), ex = n(4), ey = n(5);
        i += 6;
        const p0: Pt = { x: cx, y: cy };
        const p1: Pt = { x: x1, y: y1 };
        const p2: Pt = { x: x2, y: y2 };
        const p3: Pt = { x: ex, y: ey };
        for (const p of sampleCubic(p0, p1, p2, p3)) addPt(p);
        lastCtrl = p2;
        cx = ex; cy = ey;
        break;
      }
      case "c": {
        const x1 = cx + n(), y1 = cy + n(1), x2 = cx + n(2), y2 = cy + n(3), ex = cx + n(4), ey = cy + n(5);
        i += 6;
        const p0: Pt = { x: cx, y: cy };
        const p1: Pt = { x: x1, y: y1 };
        const p2: Pt = { x: x2, y: y2 };
        const p3: Pt = { x: ex, y: ey };
        for (const p of sampleCubic(p0, p1, p2, p3)) addPt(p);
        lastCtrl = p2;
        cx = ex; cy = ey;
        break;
      }
      case "S": {
        const rx = 2 * cx - lastCtrl.x;
        const ry = 2 * cy - lastCtrl.y;
        const x2 = n(), y2 = n(1), ex = n(2), ey = n(3); i += 4;
        const p0: Pt = { x: cx, y: cy };
        for (const p of sampleCubic(p0, { x: rx, y: ry }, { x: x2, y: y2 }, { x: ex, y: ey })) addPt(p);
        lastCtrl = { x: x2, y: y2 };
        cx = ex; cy = ey;
        break;
      }
      case "s": {
        const rx = 2 * cx - lastCtrl.x;
        const ry = 2 * cy - lastCtrl.y;
        const x2 = cx + n(), y2 = cy + n(1), ex = cx + n(2), ey = cy + n(3); i += 4;
        const p0: Pt = { x: cx, y: cy };
        for (const p of sampleCubic(p0, { x: rx, y: ry }, { x: x2, y: y2 }, { x: ex, y: ey })) addPt(p);
        lastCtrl = { x: x2, y: y2 };
        cx = ex; cy = ey;
        break;
      }
      case "Q": {
        const x1 = n(), y1 = n(1), ex = n(2), ey = n(3); i += 4;
        for (const p of sampleQuad({ x: cx, y: cy }, { x: x1, y: y1 }, { x: ex, y: ey })) addPt(p);
        lastCtrl = { x: x1, y: y1 };
        cx = ex; cy = ey;
        break;
      }
      case "q": {
        const x1 = cx + n(), y1 = cy + n(1), ex = cx + n(2), ey = cy + n(3); i += 4;
        for (const p of sampleQuad({ x: cx, y: cy }, { x: x1, y: y1 }, { x: ex, y: ey })) addPt(p);
        lastCtrl = { x: x1, y: y1 };
        cx = ex; cy = ey;
        break;
      }
      case "T": {
        const rx = 2 * cx - lastCtrl.x;
        const ry = 2 * cy - lastCtrl.y;
        const ex = n(), ey = n(1); i += 2;
        for (const p of sampleQuad({ x: cx, y: cy }, { x: rx, y: ry }, { x: ex, y: ey })) addPt(p);
        lastCtrl = { x: rx, y: ry };
        cx = ex; cy = ey;
        break;
      }
      case "t": {
        const rx = 2 * cx - lastCtrl.x;
        const ry = 2 * cy - lastCtrl.y;
        cx += n(); cy += n(1); i += 2;
        for (const p of sampleQuad({ x: cx, y: cy }, { x: rx, y: ry }, { x: cx, y: cy })) addPt(p);
        lastCtrl = { x: rx, y: ry };
        break;
      }
      case "Z":
      case "z": {
        closed = true;
        cx = mx; cy = my;
        finishSubPath();
        break;
      }
      default: {
        // Unknown command or stray number — skip one token
        i++;
        break;
      }
    }

    // Reset lastCtrl after non-curve commands
    if (!["C","c","S","s","Q","q","T","t"].includes(cmd)) {
      if (cmd !== "Z" && cmd !== "z") {
        lastCtrl = { x: cx, y: cy };
      }
    }
  }

  if (pts.length >= 2) finishSubPath();
  return subPaths;
}

// ---------------------------------------------------------------------------
// Rebuild d attribute from simplified + refitted curves
// ---------------------------------------------------------------------------

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildD(subPaths: { pts: Pt[]; closed: boolean }[], tolerance: number): string {
  const parts: string[] = [];

  for (const { pts, closed } of subPaths) {
    if (pts.length < 2) continue;

    // Simplify with RDP
    const simplified = simplify(pts, tolerance, true);
    if (simplified.length < 2) continue;

    // Refit as cubic beziers
    const ptArr = simplified.map(p => [p.x, p.y] as [number, number]);

    // fitCurve maxError: square of the tolerance in pixels
    const curves = fitCurve(ptArr, tolerance * tolerance);

    if (curves.length === 0) {
      // Fallback: polyline
      const first = simplified[0];
      parts.push(`M${round2(first.x)},${round2(first.y)}`);
      for (let j = 1; j < simplified.length; j++) {
        parts.push(`L${round2(simplified[j].x)},${round2(simplified[j].y)}`);
      }
      if (closed) parts.push("Z");
      continue;
    }

    const firstPt = curves[0][0];
    parts.push(`M${round2(firstPt[0])},${round2(firstPt[1])}`);

    for (const curve of curves) {
      const [, cp1, cp2, end] = curve;
      parts.push(
        `C${round2(cp1[0])},${round2(cp1[1])} ${round2(cp2[0])},${round2(cp2[1])} ${round2(end[0])},${round2(end[1])}`
      );
    }

    if (closed) parts.push("Z");
  }

  return parts.join(" ");
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Post-process a raw Potrace SVG string by simplifying and refitting every
 * path to smooth cubic bezier curves.
 *
 * @param svg            Raw SVG string from Potrace / Posterizer.
 * @param smoothingLevel 0–100 (maps to RDP tolerance 0.5 – 4.5 px).
 * @returns              SVG string with all `d` attributes replaced by
 *                       smoother, more compact equivalents.
 */
export function smoothPaths(svg: string, smoothingLevel: number): string {
  // Map smoothingLevel [0, 100] → tolerance [0.5, 4.5]
  const tolerance = 0.5 + (smoothingLevel / 100) * 4;

  return svg.replace(/\bd="([^"]*)"/g, (_match, d: string) => {
    try {
      const subPaths = extractSubPaths(d);
      if (subPaths.length === 0) return _match;
      const newD = buildD(subPaths, tolerance);
      if (!newD) return _match;
      return `d="${newD}"`;
    } catch {
      // Never break the pipeline — return original path on any error
      return _match;
    }
  });
}
