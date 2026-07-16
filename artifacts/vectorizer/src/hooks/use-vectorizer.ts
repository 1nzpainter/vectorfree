import { useState, useCallback, useRef } from 'react';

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
  wasInverted: boolean;
}

export function useVectorizer() {
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<VectorizerResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const vectorize = useCallback(async (file: File, opts: VectorizerOptions) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsProcessing(true);
    setError(null);
    setResult(null);
    setProgress(10);

    try {
      const form = new FormData();
      form.append('image', file);
      form.append('palette', opts.palette);
      form.append('detail', opts.detail);
      form.append('colorCount', String(opts.colorCount));
      form.append('smoothing', String(opts.smoothing));

      setProgress(30);

      // Slowly advance progress while the server works (30 → 85 over ~60 s)
      let fakeP = 30;
      const ticker = setInterval(() => {
        fakeP = Math.min(85, fakeP + (85 - fakeP) * 0.04);
        setProgress(Math.round(fakeP));
      }, 800);

      const response = await fetch('/api/vectorize', {
        method: 'POST',
        body: form,
        signal: ctrl.signal,
      });

      clearInterval(ticker);
      setProgress(90);

      if (!response.ok) {
        const body = await response.json().catch(() => ({ error: 'Server error' }));
        throw new Error(body.error ?? `Server returned ${response.status}`);
      }

      const wasInverted = response.headers.get('X-Was-Inverted') === 'true';
      const svgString = await response.text();
      setProgress(100);

      const originalUrl = URL.createObjectURL(file);
      setResult({
        svgString,
        originalFile: file,
        originalUrl,
        svgSizeKb: Math.round(svgString.length / 1024),
        originalSizeKb: Math.round(file.size / 1024),
        wasInverted,
      });
    } catch (e) {
      clearInterval(ticker);
      if ((e as Error).name === 'AbortError') return;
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
    abortRef.current?.abort();
    if (result?.originalUrl) URL.revokeObjectURL(result.originalUrl);
    setResult(null);
    setError(null);
    setProgress(0);
  }, [result]);

  return { isProcessing, progress, result, error, vectorize, downloadSvg, reset };
}
