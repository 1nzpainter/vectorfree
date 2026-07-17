import { useState } from 'react';
import { useAuth } from '@clerk/clerk-expo';

const BASE_URL = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export type Palette = 'color' | 'grayscale' | 'blackwhite';
export type Detail = 'low' | 'medium' | 'high' | 'ultra';

export interface VectorizeSettings {
  palette: Palette;
  detail: Detail;
  smoothingLevel: number;
  colorCount: number;
}

export const DEFAULT_SETTINGS: VectorizeSettings = {
  palette: 'color',
  detail: 'medium',
  smoothingLevel: 50,
  colorCount: 12,
};

type Phase = 'idle' | 'picked' | 'vectorizing' | 'result' | 'error';

export function useVectorizer() {
  const { getToken } = useAuth();
  const [phase, setPhase] = useState<Phase>('idle');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [svgString, setSvgString] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<VectorizeSettings>(DEFAULT_SETTINGS);

  const pickImage = (uri: string) => {
    setImageUri(uri);
    setSvgString(null);
    setError(null);
    setPhase('picked');
  };

  const reset = () => {
    setPhase('idle');
    setImageUri(null);
    setSvgString(null);
    setError(null);
  };

  const vectorize = async (): Promise<void> => {
    if (!imageUri) return;
    setPhase('vectorizing');
    setError(null);

    try {
      const token = await getToken();
      const formData = new FormData();
      // React Native FormData file object
      formData.append('image', {
        uri: imageUri,
        type: 'image/jpeg',
        name: 'photo.jpg',
      } as unknown as Blob);
      formData.append('palette', settings.palette);
      formData.append('detail', settings.detail);
      formData.append('smoothingLevel', String(settings.smoothingLevel));
      formData.append('colorCount', String(settings.colorCount));

      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`${BASE_URL}/api/vectorize`, {
        method: 'POST',
        headers,
        body: formData,
      });

      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error ?? `Server error ${res.status}`);
      }

      const svg = await res.text();
      setSvgString(svg);
      setPhase('result');
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Vectorization failed';
      setError(msg);
      setPhase('error');
    }
  };

  return {
    phase,
    imageUri,
    svgString,
    error,
    settings,
    setSettings,
    pickImage,
    vectorize,
    reset,
  };
}
