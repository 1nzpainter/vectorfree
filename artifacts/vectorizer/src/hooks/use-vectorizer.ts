import { useState, useCallback, useRef } from 'react';

export type ColorPalette = 'color' | 'grayscale' | 'blackwhite';
export type DetailLevel = 'low' | 'medium' | 'high' | 'ultra';

export interface VectorizerOptions {
  palette: ColorPalette;
  detail: DetailLevel;
  colorCount: number;
  /** 0 = sharp/detailed, 100 = maximum smooth */
  smoothingLevel: number;
}

export interface VectorizerResult {
  svgString: string;
  originalFile: File;
  originalUrl: string;
  svgSizeKb: number;
  originalSizeKb: number;
  wasInverted: boolean;
  smoothingLevel: number;
  savedOptions: VectorizerOptions;
}

async function postVectorize(
  file: File,
  opts: VectorizerOptions,
  smoothingLevel: number,
  getToken?: () => Promise<string | null>,
  signal?: AbortSignal,
): Promise<{ svg: string; wasInverted: boolean }> {
  const form = new FormData();
  form.append('image', file);
  form.append('palette', opts.palette);
  form.append('detail', opts.detail);
  form.append('colorCount', String(opts.colorCount));
  form.append('smoothingLevel', String(smoothingLevel));

  const token = getToken ? await getToken() : null;
  const headers: Record<string, string> = {};
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch('/api/vectorize', { method: 'POST', body: form, signal, headers });

  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'Server error' }));
    // Surface 402 so callers can open the token shop
    if (response.status === 402) {
      const err: any = new Error(body.error ?? 'Insufficient tokens');
      err.requiresPurchase = true;
      throw err;
    }
    throw new Error(body.error ?? `Server returned ${response.status}`);
  }

  const wasInverted = response.headers.get('X-Was-Inverted') === 'true';
  const svg = await response.text();
  return { svg, wasInverted };
}

export function useVectorizer(getToken?: () => Promise<string | null>) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [isRetracing, setIsRetracing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [result, setResult] = useState<VectorizerResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [requiresPurchase, setRequiresPurchase] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const vectorize = useCallback(async (file: File, opts: VectorizerOptions) => {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    setIsProcessing(true);
    setError(null);
    setResult(null);
    setRequiresPurchase(false);
    setProgress(10);

    let fakeP = 10;
    const ticker = setInterval(() => {
      fakeP = Math.min(85, fakeP + (85 - fakeP) * 0.04);
      setProgress(Math.round(fakeP));
    }, 800);

    try {
      setProgress(30);
      const { svg, wasInverted } = await postVectorize(file, opts, opts.smoothingLevel, getToken, ctrl.signal);
      clearInterval(ticker);
      setProgress(100);

      const originalUrl = URL.createObjectURL(file);
      setResult({
        svgString: svg,
        originalFile: file,
        originalUrl,
        svgSizeKb: Math.round(svg.length / 1024),
        originalSizeKb: Math.round(file.size / 1024),
        wasInverted,
        smoothingLevel: opts.smoothingLevel,
        savedOptions: opts,
      });
    } catch (e) {
      clearInterval(ticker);
      if ((e as Error).name === 'AbortError') return;
      if ((e as any).requiresPurchase) {
        setRequiresPurchase(true);
        return;
      }
      setError(e instanceof Error ? e.message : 'Vectorization failed');
    } finally {
      setIsProcessing(false);
    }
  }, [getToken]);

  /** Re-trace with a new smoothing level only — does not reset the result view */
  const retrace = useCallback(async (smoothingLevel: number) => {
    if (!result) return;
    setIsRetracing(true);
    try {
      const { svg, wasInverted } = await postVectorize(result.originalFile, result.savedOptions, smoothingLevel, getToken);
      setResult(prev => prev ? {
        ...prev,
        svgString: svg,
        svgSizeKb: Math.round(svg.length / 1024),
        wasInverted,
        smoothingLevel,
      } : null);
    } catch {
      // silently ignore retrace errors
    } finally {
      setIsRetracing(false);
    }
  }, [result, getToken]);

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
    setRequiresPurchase(false);
    setProgress(0);
  }, [result]);

  return { isProcessing, isRetracing, progress, result, error, requiresPurchase, vectorize, retrace, downloadSvg, reset };
}
