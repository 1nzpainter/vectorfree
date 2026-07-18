import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/react';

export interface TokenSession {
  tokenBalance: number;
  reviewClaimUsed: boolean;
}

async function fetchSession(): Promise<TokenSession> {
  const res = await fetch('/api/session');
  if (!res.ok) throw new Error('Failed to fetch session');
  return res.json();
}

export function useTokens() {
  const { isSignedIn } = useAuth();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<TokenSession>({
    queryKey: ['tokens'],
    queryFn: fetchSession,
    enabled: !!isSignedIn,
    staleTime: 5_000,
  });

  const refetch = () => queryClient.invalidateQueries({ queryKey: ['tokens'] });

  const spendToken = async (): Promise<{ ok: boolean; requiresPurchase?: boolean }> => {
    const res = await fetch('/api/spend-token', { method: 'POST' });
    const data = await res.json();
    await refetch();
    return data;
  };

  const startCheckout = async (pack: 'small' | 'large'): Promise<string | null> => {
    const basePath = import.meta.env.BASE_URL.replace(/\/$/, '');
    const origin = window.location.origin;
    const res = await fetch('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pack,
        // {CHECKOUT_SESSION_ID} is a Stripe template variable replaced with the actual
        // session ID before the redirect. Embedding it in the URL means the session ID
        // survives even when the browser clears sessionStorage (e.g. Safari ITP / private
        // browsing). The client reads it back from the query string on return.
        successUrl: `${origin}${basePath}/?payment=success&session_id={CHECKOUT_SESSION_ID}`,
        cancelUrl: `${origin}${basePath}/`,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? 'Checkout failed');
    return data.url as string;
  };

  const claimReview = async (): Promise<void> => {
    await fetch('/api/review/claim', { method: 'POST' });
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
