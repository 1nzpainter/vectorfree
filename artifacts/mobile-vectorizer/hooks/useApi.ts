import { useAuth } from '@clerk/clerk-expo';

const BASE_URL = `https://${process.env.EXPO_PUBLIC_DOMAIN}`;

export function useApi() {
  const { getToken } = useAuth();

  const apiRequest = async (
    path: string,
    options: RequestInit = {},
  ): Promise<Response> => {
    const token = await getToken();
    const headers: Record<string, string> = {
      ...(options.headers as Record<string, string> | undefined),
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    return fetch(`${BASE_URL}${path}`, { ...options, headers });
  };

  return { apiRequest, BASE_URL };
}
