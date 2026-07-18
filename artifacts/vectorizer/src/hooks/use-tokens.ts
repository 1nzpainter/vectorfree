import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';

export interface TokenSession {
  tokenBalance: number;
  reviewClaimUsed: boolean;
}

export function useTokens() {
  const { isSignedIn, getToken } = useAuth();
  const queryClient = useQueryClient();

  /**
   * Fetch wrapper that attaches the Clerk JWT as a Bearer token.
   * Works in both dev (direct Clerk) and prod (proxied Clerk) because it
   * reads the token from Clerk's in-memory session rather than relying on
   * cookies, which are not automatically set for SPA auth.
   */
  const authFetch = async (url: string, options: RequestInit = {}): Promise<Response> => {
    const token = await getToken();
    return fetch(url, {
      ...options,
      headers: {
        ...(options.headers as Record<string, string> | undefined ?? {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });
  };

  const { data, isLoading } = useQuery<TokenSession>({
    queryKey: ['tokens'],
    queryFn: async () => {
      const res = await authFetch('/api/session');
      if (!res.ok) throw new Error('Failed to fetch session');
      return res.json() as Promise<TokenSession>;
    },
    enabled: !!isSignedIn,
    staleTime: 5_000,
  });

  const refetch = () => queryClient.invalidateQueries({ queryKey: ['tokens'] });

  const spendToken = async (): Promise<{ ok: boolean; requiresPurchase?: boolean }> => {
    const res = await authFetch('/api/spend-token', { method: 'POST' });
    // 401 means the Clerk session expired between page load and click — treat
    // as unauthenticated so the caller can redirect to sign-in.
    if (res.status === 401) return { ok: false, unauthorized: true } as any;
    const json = await res.json();
    await refetch();
    return json;
  };

  const startCheckout = async (pack: 'small' | 'large'): Promise<string | null> => {
    const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
    const origin = window.location.origin;
    const res = await authFetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pack,
        successUrl: `${origin}${basePath}/?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}${basePath}/`,
      }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? 'Checkout failed');
    return json.url as string;
  };

  const claimReview = async (): Promise<void> => {
    await authFetch('/api/review/claim', { method: 'POST' });
    await refetch();
  };

  return {
    tokenBalance: data?.tokenBalance ?? null,
    reviewClaimUsed: data?.reviewClaimUsed ?? false,
    isLoading,
    spendToken,
    startCheckout,
    claimReview,
    refetch,
  };
}
