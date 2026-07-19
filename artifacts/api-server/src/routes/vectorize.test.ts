/**
 * Regression tests for /vectorize route.
 *
 * Guards against two previously-silent bugs:
 *   1. Mask-polarity inversion in colour mode (paths filled black instead of the actual hue)
 *   2. Dark-image inversion applied in colour mode (corrupts hues)
 *
 * Test images are generated programmatically with Jimp — no fixture files needed.
 */

import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import express, { type Request, type Response, type NextFunction } from "express";
import request from "supertest";
import Jimp from "jimp";

// ---------------------------------------------------------------------------
// Hoisted mock state shared between vi.mock factories and test bodies
// ---------------------------------------------------------------------------
const { mockDeductResult, mockDb } = vi.hoisted(() => {
  // By default deductToken succeeds (returns a row = balance was > 0).
  const mockDeductResult = { rows: [{ tokenBalance: 4 }] };

  const mockUpdate = vi.fn();
  const mockDb = { update: mockUpdate };

  // Wire up the drizzle chain: db.update().set().where().returning()
  function rewire() {
    mockUpdate.mockImplementation(() => ({
      set: vi.fn(() => ({
        where: vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve(mockDeductResult.rows)),
        })),
      })),
    }));
  }
  rewire();

  return { mockDeductResult, mockDb };
});

// ---------------------------------------------------------------------------
// Module mocks — must be declared before any imports that pull in the mocked modules
// ---------------------------------------------------------------------------

vi.mock("@clerk/express", () => ({
  getAuth: vi.fn(() => ({ userId: "user_test123" })),
}));

vi.mock("@workspace/db", () => ({
  db: mockDb,
  users: {
    clerkUserId: "clerkUserId",
    tokenBalance: "tokenBalance",
  },
}));

vi.mock("drizzle-orm", async (importOriginal) => {
  // Keep real helpers we don't need to stub
  return {
    eq: vi.fn(() => "eq-expr"),
    gt: vi.fn(() => "gt-expr"),
    and: vi.fn(() => "and-expr"),
    sql: vi.fn((_strings: TemplateStringsArray, ..._values: unknown[]) => "sql-expr"),
  };
});

// ---------------------------------------------------------------------------
// Import the router AFTER mocks are declared
// ---------------------------------------------------------------------------
import vectorizeRouter from "./vectorize.js";

// ---------------------------------------------------------------------------
// Minimal test app
// pino-http attaches req.log; stub it so the route's error handler works
// ---------------------------------------------------------------------------
function buildApp() {
  const app = express();
  // Stub req.log (normally added by pino-http)
  app.use((_req: Request, _res: Response, next: NextFunction) => {
    (_req as any).log = { error: () => {}, info: () => {}, warn: () => {} };
    next();
  });
  // multer reads multipart from the raw request; no body-parser needed before it
  app.use("/api", vectorizeRouter);
  return app;
}

// ---------------------------------------------------------------------------
// Supertest returns Buffer in res.body for image/svg+xml (not res.text).
// This helper normalises whichever is populated.
// ---------------------------------------------------------------------------
function svgText(res: request.Response): string {
  if (res.text) return res.text;
  if (Buffer.isBuffer(res.body)) return res.body.toString("utf8");
  if (typeof res.body === "string") return res.body;
  return "";
}

// ---------------------------------------------------------------------------
// Image helpers
// ---------------------------------------------------------------------------

/** Create a solid-colour PNG buffer (all pixels = the given RGBA int). */
async function solidColorBuffer(
  width: number,
  height: number,
  rgbaInt: number
): Promise<Buffer> {
  const img = new Jimp(width, height, rgbaInt);
  return img.getBufferAsync(Jimp.MIME_PNG);
}

/**
 * Red solid image  — dominant hue is red (#ff0000 family).
 * 32×32 is large enough for Potrace to produce real paths.
 */
async function redImageBuffer() {
  return solidColorBuffer(32, 32, 0xff0000ff); // RGBA: r=255 g=0 b=0 a=255
}

/** Blue solid image. */
async function blueImageBuffer() {
  return solidColorBuffer(32, 32, 0x0000ffff); // RGBA: r=0 g=0 b=255 a=255
}

/**
 * Dark image (near-black) — average luminance well below 110.
 * Verifies dark-image inversion fires for B&W but NOT for colour.
 */
async function darkImageBuffer() {
  return solidColorBuffer(32, 32, 0x101010ff); // lum ≈ 16
}

/** Light image (near-white) — average luminance above 128. */
async function lightImageBuffer() {
  return solidColorBuffer(32, 32, 0xf0f0f0ff); // lum ≈ 240
}

// ---------------------------------------------------------------------------
// SVG assertions
// ---------------------------------------------------------------------------

/** Returns true when the SVG contains at least one fill that is NOT black. */
function containsNonBlackFill(svg: string): boolean {
  const fillMatches = [
    ...svg.matchAll(/fill="(#[0-9a-fA-F]{3,6}|rgb[^"]+)"/g),
    ...svg.matchAll(/fill:\s*(#[0-9a-fA-F]{3,6}|rgb[^;]+)/g),
  ];
  return fillMatches.some(([, val]) => {
    const v = val.trim().toLowerCase();
    return v !== "#000000" && v !== "#000" && v !== "black";
  });
}

/**
 * Returns the set of unique hex fill colours found in the SVG (lower-case, #rrggbb).
 * Ignores black and white.
 */
function extractColorFills(svg: string): Set<string> {
  const result = new Set<string>();
  for (const [, hex] of svg.matchAll(/fill="(#[0-9a-fA-F]{3,8})"/g)) {
    const norm = hex.toLowerCase();
    if (!["#000000", "#000", "#ffffff", "#fff"].includes(norm)) {
      result.add(norm);
    }
  }
  return result;
}

/** Returns true when the SVG looks like a valid SVG document. */
function isValidSvg(svg: string): boolean {
  return svg.includes("<svg") && svg.includes("</svg>");
}

/**
 * Returns true when all fill colours in the SVG are achromatic
 * (R≈G≈B within ±threshold, or the named keywords black/white/none).
 */
function isMonochromeSvg(svg: string, threshold = 20): boolean {
  const fills = [...svg.matchAll(/fill="(#[0-9a-fA-F]{3,6}|black|white|none)"/g)];
  if (fills.length === 0) return true; // no fills at all → no colour problem
  return fills.every(([, val]) => {
    const v = val.toLowerCase();
    if (["black", "white", "none", "#000", "#fff", "#000000", "#ffffff"].includes(v)) return true;
    let hex = v.replace("#", "");
    if (hex.length === 3) hex = hex.split("").map(c => c + c).join("");
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return Math.abs(r - g) <= threshold && Math.abs(g - b) <= threshold && Math.abs(r - b) <= threshold;
  });
}

// ---------------------------------------------------------------------------
// Setup
// ---------------------------------------------------------------------------

let app: ReturnType<typeof buildApp>;
let redBuf: Buffer;
let blueBuf: Buffer;
let darkBuf: Buffer;
let lightBuf: Buffer;

beforeAll(async () => {
  app = buildApp();
  [redBuf, blueBuf, darkBuf, lightBuf] = await Promise.all([
    redImageBuffer(),
    blueImageBuffer(),
    darkImageBuffer(),
    lightImageBuffer(),
  ]);
});

// ---------------------------------------------------------------------------
describe("Colour mode", () => {
  it("returns a valid SVG for a red image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "color")
      .field("detail", "low")
      .field("colorCount", "4")
      .attach("image", redBuf, { filename: "red.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toMatch(/svg/);
    expect(isValidSvg(svgText(res))).toBe(true);
  });

  it("fills contain red-family hues, not black, for a red image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "color")
      .field("detail", "low")
      .field("colorCount", "4")
      .attach("image", redBuf, { filename: "red.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    const svg = svgText(res);
    // Must have at least one non-black fill
    expect(containsNonBlackFill(svg)).toBe(true);
    // Every coloured fill must be reddish (R channel > G + B)
    const colors = extractColorFills(svg);
    for (const hex of colors) {
      const h = hex.replace("#", "");
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      expect(r).toBeGreaterThan(g + b); // red dominates
    }
  });

  it("fills contain blue-family hues for a blue image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "color")
      .field("detail", "low")
      .field("colorCount", "4")
      .attach("image", blueBuf, { filename: "blue.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    const svg = svgText(res);
    expect(containsNonBlackFill(svg)).toBe(true);
    const colors = extractColorFills(svg);
    for (const hex of colors) {
      const h = hex.replace("#", "");
      const r = parseInt(h.slice(0, 2), 16);
      const g = parseInt(h.slice(2, 4), 16);
      const b = parseInt(h.slice(4, 6), 16);
      expect(b).toBeGreaterThan(r + g); // blue dominates
    }
  });

  it("does NOT invert dark images — no X-Was-Inverted header", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "color")
      .field("detail", "low")
      .attach("image", darkBuf, { filename: "dark.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["x-was-inverted"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
describe("Black-and-white mode", () => {
  it("returns a valid SVG for a light image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isValidSvg(svgText(res))).toBe(true);
  });

  it("returns monochrome fills only for a light image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isMonochromeSvg(svgText(res))).toBe(true);
  });

  it("sets X-Was-Inverted header for a dark image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", darkBuf, { filename: "dark.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["x-was-inverted"]).toBe("true");
  });

  it("does NOT set X-Was-Inverted for a light image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["x-was-inverted"]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
describe("Grayscale mode", () => {
  it("returns a valid SVG", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "grayscale")
      .field("detail", "low")
      .attach("image", redBuf, { filename: "red.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isValidSvg(svgText(res))).toBe(true);
  });

  it("returns monochrome fills — no saturated colour", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "grayscale")
      .field("detail", "low")
      .attach("image", redBuf, { filename: "red.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isMonochromeSvg(svgText(res))).toBe(true);
  });

  it("sets X-Was-Inverted header for a dark image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "grayscale")
      .field("detail", "low")
      .attach("image", darkBuf, { filename: "dark.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["x-was-inverted"]).toBe("true");
  });
});

// ---------------------------------------------------------------------------
describe("Posterized mode", () => {
  it("returns a valid SVG", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "posterized")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isValidSvg(svgText(res))).toBe(true);
  });

  it("returns monochrome fills", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "posterized")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(isMonochromeSvg(svgText(res))).toBe(true);
  });

  it("sets X-Was-Inverted header for a dark image", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "posterized")
      .field("detail", "low")
      .attach("image", darkBuf, { filename: "dark.png", contentType: "image/png" });

    expect(res.status).toBe(200);
    expect(res.headers["x-was-inverted"]).toBe("true");
  });
});

// ---------------------------------------------------------------------------
describe("Input validation", () => {
  it("returns 400 when no image is provided", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "color");

    expect(res.status).toBe(400);
  });
});

// ---------------------------------------------------------------------------
describe("Token billing guarantees", () => {
  beforeEach(() => {
    // Clear call counts while keeping the mock implementation
    (mockDb.update as ReturnType<typeof vi.fn>).mockClear();
    mockDeductResult.rows = [{ tokenBalance: 4 }]; // reset to success
  });

  it("does not charge for a missing-image request (400 → 0 db.update calls)", async () => {
    const res = await request(app).post("/api/vectorize").field("palette", "color");
    expect(res.status).toBe(400);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("tries deductToken but does not refund when balance is 0 (402 → 1 db.update call)", async () => {
    mockDeductResult.rows = [];
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });
    expect(res.status).toBe(402);
    // deductToken tried once (update called), but failed → no refund call
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it("deducts exactly one token on successful vectorization (200 → 1 db.update call)", async () => {
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });
    expect(res.status).toBe(200);
    expect(mockDb.update).toHaveBeenCalledTimes(1); // deduct only, no refund
  });

  it("refunds the token when vectorization throws (500 → 2 db.update calls)", async () => {
    const readSpy = vi.spyOn(Jimp, "read").mockRejectedValueOnce(new Error("forced Jimp failure"));
    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });
    expect(res.status).toBe(500);
    // deductToken (1st call) + refundToken (2nd call)
    expect(mockDb.update).toHaveBeenCalledTimes(2);
    readSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------
describe("Authentication and token gate", () => {
  it("allows guest (no auth session) to vectorize for free — returns 200 SVG", async () => {
    const { getAuth } = await import("@clerk/express");
    (getAuth as ReturnType<typeof vi.fn>).mockReturnValueOnce({ userId: null });

    // Clear any update calls made by earlier tests before we assert on it.
    mockDb.update.mockClear();

    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    // Guests are allowed to vectorize for free; no token is deducted.
    expect(res.status).toBe(200);
    expect(res.type).toMatch(/svg/);
    // deductToken must NOT be called for unauthenticated requests.
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("returns 402 when the user has no tokens", async () => {
    // Simulate deductToken returning empty array (balance was 0, WHERE token_balance > 0 matched nothing)
    mockDeductResult.rows = [];

    const res = await request(app)
      .post("/api/vectorize")
      .field("palette", "blackwhite")
      .field("detail", "low")
      .attach("image", lightBuf, { filename: "light.png", contentType: "image/png" });

    expect(res.status).toBe(402);
    expect(res.body).toMatchObject({ ok: false, requiresPurchase: true });

    // Restore for subsequent tests
    mockDeductResult.rows = [{ tokenBalance: 4 }];
  });
});
