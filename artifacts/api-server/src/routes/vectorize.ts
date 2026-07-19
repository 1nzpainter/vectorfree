import { Router } from "express";
import multer from "multer";
import { processVectorize } from "../lib/vectorizeCore";

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });

// Vectorize is free — token is deducted later at download/copy time via
// POST /api/spend-token. This lets users preview and tweak settings without
// being charged until they actually export the result.
router.post("/vectorize", upload.single("image"), async (req, res) => {
  if (!req.file) { res.status(400).json({ error: "No image provided" }); return; }

  try {
    const file = req.file;
    const palette  = (req.body.palette  ?? "color") as "color" | "grayscale" | "blackwhite";
    const detail   = (req.body.detail   ?? "high")  as "low" | "medium" | "high" | "ultra";
    const smoothingLevel = Math.min(100, Math.max(0, parseInt(req.body.smoothingLevel ?? "50", 10)));
    const colorCount     = Math.min(32,  Math.max(1, parseInt(req.body.colorCount    ?? "16", 10)));

    const { svg, wasInverted } = await processVectorize(
      file.buffer,
      file.mimetype,
      { palette, detail, smoothingLevel, colorCount },
    );

    if (wasInverted) res.setHeader("X-Was-Inverted", "true");
    res.setHeader("Content-Type", "image/svg+xml");
    res.send(svg);
  } catch (err) {
    req.log.error({ err }, "Vectorize failed");
    res.status(500).json({ error: "Vectorization failed" });
  }
});

export default router;
