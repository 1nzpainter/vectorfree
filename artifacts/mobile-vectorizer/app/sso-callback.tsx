import { useAuth } from '@clerk/clerk-expo';
import { useEffect } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';

/**
 * Landing screen for OAuth redirect callbacks.
 * Clerk completes the session exchange automatically via the app scheme URL.
 * This screen just waits for the auth state to settle, then navigates home.
 */
export default function SSOCallback() {
  const { isLoaded } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoaded) return;
    // Auth state has settled — navigate to main tabs
    router.replace('/(tabs)');
  }, [isLoaded]);

  return (
    <View style={{ flex: 1, backgroundColor: '#030711', alignItems: 'center', justifyContent: 'center' }}>
      <ActivityIndicator size="large" color="#ff8d00" />
    </View>
  );
}
