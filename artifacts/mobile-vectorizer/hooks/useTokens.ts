import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@clerk/clerk-expo';
import { Linking } from 'react-native';
import { useApi } from './useApi';

export interface TokenSession {
  tokenBalance: number;
  reviewClaimUsed: boolean;
}

export function useTokens() {
  const { isSignedIn } = useAuth();
  const { apiRequest, BASE_URL } = useApi();
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery<TokenSession>({
    queryKey: ['tokens'],
    queryFn: async () => {
      const res = await apiRequest('/api/session');
      if (!res.ok) throw new Error('Failed to fetch session');
      return res.json();
    },
    enabled: !!isSignedIn,
    staleTime: 5_000,
  });

  const refetch = () => queryClient.invalidateQueries({ queryKey: ['tokens'] });

  const spendToken = async (): Promise<{ ok: boolean; requiresPurchase?: boolean }> => {
    const res = await apiRequest('/api/spend-token', { method: 'POST' });
    const json = await res.json();
    await refetch();
    return json;
  };

  const startCheckout = async (pack: 'small' | 'large'): Promise<void> => {
    const successUrl = `${BASE_URL}/?payment=success`;
    const cancelUrl = `${BASE_URL}/`;
    const res = await apiRequest('/api/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pack, successUrl, cancelUrl }),
    });
    const json = await res.json();
    if (!res.ok) throw new Error(json.error ?? 'Checkout failed');
    if (json.url) {
      await Linking.openURL(json.url);
    }
  };

  const claimReview = async (): Promise<void> => {
    await apiRequest('/api/review/claim', { method: 'POST' });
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
