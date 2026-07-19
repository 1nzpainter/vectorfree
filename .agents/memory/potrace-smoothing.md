---
name: Potrace smoothing lessons
description: What works and what breaks when tuning potrace path quality for the vectorizer
---

## Rules

**Never blur a single-colour mask before tracing.**
Even 1px of Jimp blur creates a gradient at the edge. Potrace traces the gradient at its auto threshold, which erodes convex corners inward and produces the wrong corner shape for clean logos. For single-colour mode the mask is already pixel-perfect — no blur, no dilation.

**Keep `opttolerance` ceiling at or below 1.0.**
The potrace default is 0.2. Raising it simplifies paths (fewer nodes) but also allows potrace to approximate smooth curves as straight lines. At 2.5 or 5.0 the tolerance is large enough to completely lose rounded corners on small shapes. 1.0 is about the safe maximum for logos.

**`dilate1px` fattens single-colour shapes — skip it.**
The per-colour dilation used in multi-colour mode (to close gaps between adjacent colour layers) adds 1px to the outline. For single-colour mode there are no adjacent layers, so dilation just makes the traced shape thicker than the original.

**Multi-colour mask blur cap: 1px.**
Blurring per-colour masks up to 3px causes adjacent colour masks to bleed into each other, producing fringing where colours overlap. Cap at 1px (applied only when smoothingLevel ≥ 50).

**Post-processing SVG path data is fragile — don't do it.**
Task #101 added simplify-js + fit-curve post-processing on SVG `d` attributes. It produced severe jagged black artifacts on colour-mode SVGs. Potrace's own `opttolerance` + `alphamax` parameters are the right levers for path simplification.

## Current parameter mapping (potraceOpts)

```
alphamax:     preset + (1.3333 - preset) * (smoothingLevel/100)
opttolerance: preset + (1.0    - preset) * (smoothingLevel/100)
```

Detail presets:
- low:    turdsize=10, alphamax=1.3333, opttolerance=0.8
- medium: turdsize=4,  alphamax=1.2,    opttolerance=0.4
- high:   turdsize=2,  alphamax=1.0,    opttolerance=0.2
- ultra:  turdsize=0,  alphamax=0.7,    opttolerance=0.1

## colorCount=1 single-colour mode

- Find dominant non-white, non-transparent pixel colour by frequency
- Build one binary mask: any non-white opaque pixel → black
- No dilation, no blur
- Trace once with potrace using dominant colour as fill
- Produces a single clean filled shape — ideal for simple logos
