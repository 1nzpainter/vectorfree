import { useState, useCallback, useRef } from 'react';
import ImageTracer from 'imagetracerjs';

export type ColorPalette = 'color' | 'grayscale' | 'blackwhite' | 'posterized';
export type DetailLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface VectorizerOptions {
  palette: ColorPalette;
  detail: DetailLevel;
  colorCount: number;
  smoothing: boolean;
}

export interface VectorizerResult {
  svgString: string;
  originalFile: File;
  originalUrl: string;
  svgSizeKb: number;
  originalSizeKb: number;
}

const DETAIL_MAP: Record<DetailLevel, { ltres: number; qtres: number; pathomit: number }> = {
  low:    { ltres: 5,    qtres: 5,    pathomit: 16 },
  medium: { ltres: 1,    qtres: 1,    pathomit: 8  },
  high:   { ltres: 0.5,  qtres: 0.5,  pathomit: 4  },
  ultra:  { ltres: 0.1,  qtres: 0.1,  pathomit: 2  },
};

function buildTracerOptions(opts: VectorizerOptions) {
  const detail = DETAIL_MAP[opts.detail];

  // When smoothing is on, relax path-fitting thresholds so curves have fewer
  // anchor points and flow more organically, and blur before tracing to reduce
  // pixel noise. Right-angle enhancement is disabled because it artificially
  // sharpens corners that should be rounded.
  const smoothMult = opts.smoothing ? 3 : 1;

  const base = {
    ltres: detail.ltres * smoothMult,
    qtres: detail.qtres * smoothMult,
    pathomit: detail.pathomit,
    numberofcolors: opts.colorCount,
    colorsampling: 2,
    colorquantcycles: 3,
    roundcoords: opts.smoothing ? 0 : 1,   // 0 = more decimal places = smoother curves
    viewbox: true,
    desc: false,
    blurradius: opts.smoothing ? 3 : 0,    // stronger pre-blur when smoothing
    blurdelta: opts.smoothing ? 64 : 0,    // wider colour-difference window for blur
    strokewidth: 0,
    linefilter: opts.smoothing,             // filter out tiny noisy path segments
    rightangleenhance: !opts.smoothing,     // sharp corners only when smoothing is off
  };

  if (opts.palette === 'blackwhite') {
    return { ...base, numberofcolors: 2, pal: [
      { r: 0, g: 0, b: 0, a: 255 },
      { r: 255, g: 255, b: 255, a: 255 },
    ] };
  }
  if (opts.palette === 'grayscale') {
    return { ...base, colorsampling: 0, pal: Array.from({ length: Math.min(opts.colorCount, 8) }, (_, i) => {
      const v = Math.round((i / (Math.min(opts.colorCount, 8) - 1)) * 255);
      return { r: v, g: v, b: v, a: 255 };
    }) };
  }
  if (opts.palette === 'posterized') {
    return { ...base, numberofcolors: Math.min(opts.colorCount, 8), colorquantcycles: 1 };
  }
  return base;
}

async function fileToImageData(file: File): Promise<ImageData> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      const canvas = document.createElement('canvas');
      // Cap at 2048 to avoid memory issues
      const maxDim = 2048;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        const scale = Math.min(maxDim / w, maxDim / h);
        w = Math.round(w * scale);
        h = Math.round(h * scale);
      }
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      URL.revokeObjectURL(url);
      resolve(imageData);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Failed to load image'));
    };
    img.src = url;
  });
}

export function useVectorizer() {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<VectorizerResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const workerRef = useRef<number | null>(null);

  const vectorize = useCallback(async (file: File, opts: VectorizerOptions) => {
    setIsProcessing(true);
    setError(null);
    setResult(null);
    setProgress(10);

    try {
      const imageData = await fileToImageData(file);
      setProgress(40);

      // Run tracer in a microtask to not block paint
      await new Promise(r => setTimeout(r, 16));
      setProgress(60);

      const tracerOpts = buildTracerOptions(opts);
      const svgString = ImageTracer.imagedataToSVG(imageData, tracerOpts as never);
      setProgress(90);

      const originalUrl = URL.createObjectURL(file);
      setResult({
        svgString,
        originalFile: file,
        originalUrl,
        svgSizeKb: Math.round(svgString.length / 1024),
        originalSizeKb: Math.round(file.size / 1024),
      });
      setProgress(100);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Vectorization failed');
    } finally {
      setIsProcessing(false);
    }
  }, []);

  const downloadSvg = useCallback((svgString: string, filename: string) => {
    const blob = new Blob([svgString], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename.replace(/\.[^.]+$/, '') + '.svg';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, []);

  const reset = useCallback(() => {
    if (result?.originalUrl) URL.revokeObjectURL(result.originalUrl);
    setResult(null);
    setError(null);
    setProgress(0);
  }, [result]);

  return { isProcessing, progress, result, error, vectorize, downloadSvg, reset };
}
