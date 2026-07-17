import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TextInput,
  ActivityIndicator,
  ScrollView,
  Platform,
  Alert,
} from 'react-native';
import { useAuth, useUser, useSignIn, useSignUp, useSSO } from '@clerk/clerk-expo';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import * as Linking from 'expo-linking';
import { useTokens } from '@/hooks/useTokens';
import { useQueryClient } from '@tanstack/react-query';
import { AppState } from 'react-native';
import { useEffect, useRef } from 'react';

type AuthMode = 'signin' | 'signup';

function TokenCard() {
  const colors = useColors();
  const { tokenBalance, isLoading, startCheckout } = useTokens();
  const [buying, setBuying] = useState<'small' | 'large' | null>(null);
  const queryClient = useQueryClient();

  // Refetch tokens when app comes back to foreground (after Stripe checkout)
  const appState = useRef(AppState.currentState);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (appState.current.match(/inactive|background/) && nextState === 'active') {
        queryClient.invalidateQueries({ queryKey: ['tokens'] });
      }
      appState.current = nextState;
    });
    return () => sub.remove();
  }, [queryClient]);

  const handleBuy = async (pack: 'small' | 'large') => {
    setBuying(pack);
    try {
      await startCheckout(pack);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Checkout failed';
      Alert.alert('Error', msg);
    } finally {
      setBuying(null);
    }
  };

  const s = StyleSheet.create({
    card: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 20,
      marginBottom: 16,
    },
    cardTitle: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      color: colors.mutedForeground,
      letterSpacing: 1,
      textTransform: 'uppercase',
      marginBottom: 12,
    },
    balanceRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      marginBottom: 4,
    },
    balanceNumber: {
      fontFamily: 'Inter_700Bold',
      fontSize: 48,
      color: colors.primary,
      lineHeight: 56,
    },
    balanceLabel: {
      fontFamily: 'Inter_400Regular',
      fontSize: 16,
      color: colors.mutedForeground,
      alignSelf: 'flex-end',
      marginBottom: 8,
    },
    packRow: {
      flexDirection: 'row',
      gap: 12,
      marginTop: 16,
    },
    packButton: {
      flex: 1,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      alignItems: 'center',
      backgroundColor: colors.secondary,
    },
    packButtonPrimary: {
      borderColor: colors.primary,
      backgroundColor: colors.primary + '1a',
    },
    packTokens: {
      fontFamily: 'Inter_700Bold',
      fontSize: 22,
      color: colors.foreground,
    },
    packName: {
      fontFamily: 'Inter_500Medium',
      fontSize: 12,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    packPrice: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 14,
      color: colors.primary,
      marginTop: 6,
    },
  });

  return (
    <View style={s.card}>
      <Text style={s.cardTitle}>Token Balance</Text>
      <View style={s.balanceRow}>
        {isLoading ? (
          <ActivityIndicator color={colors.primary} />
        ) : (
          <>
            <Text style={s.balanceNumber}>{tokenBalance ?? 0}</Text>
            <Text style={s.balanceLabel}>tokens</Text>
          </>
        )}
      </View>
      <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.mutedForeground }}>
        Each vectorization uses 1 token
      </Text>

      <View style={s.packRow}>
        <TouchableOpacity
          style={s.packButton}
          onPress={() => handleBuy('small')}
          disabled={!!buying}
          activeOpacity={0.7}
        >
          {buying === 'small' ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <Text style={s.packTokens}>5</Text>
              <Text style={s.packName}>Starter</Text>
              <Text style={s.packPrice}>$0.99</Text>
            </>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[s.packButton, s.packButtonPrimary]}
          onPress={() => handleBuy('large')}
          disabled={!!buying}
          activeOpacity={0.7}
        >
          {buying === 'large' ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <>
              <Text style={[s.packTokens, { color: colors.primary }]}>12</Text>
              <Text style={[s.packName, { color: colors.primary + 'cc' }]}>Pro Pack</Text>
              <Text style={s.packPrice}>$1.99</Text>
            </>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

function SignInForm() {
  const colors = useColors();
  const [mode, setMode] = useState<AuthMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pendingVerification, setPendingVerification] = useState(false);
  const [code, setCode] = useState('');

  const { signIn, setActive: setActiveSignIn } = useSignIn();
  const { signUp, setActive: setActiveSignUp } = useSignUp();
  const { startSSOFlow } = useSSO();

  const handleGoogleSSO = async () => {
    setLoading(true);
    setError('');
    try {
      const redirectUrl = Linking.createURL('sso-callback');
      const result = await startSSOFlow({ strategy: 'oauth_google', redirectUrl });
      if (result.createdSessionId) {
        await result.setActive!({ session: result.createdSessionId });
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignIn = async () => {
    if (!signIn) return;
    setLoading(true);
    setError('');
    try {
      const result = await signIn.create({ identifier: email, password });
      if (result.status === 'complete') {
        await setActiveSignIn!({ session: result.createdSessionId });
      }
    } catch (e: unknown) {
      const err = e as { errors?: Array<{ message: string }> };
      setError(err.errors?.[0]?.message ?? 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailSignUp = async () => {
    if (!signUp) return;
    setLoading(true);
    setError('');
    try {
      await signUp.create({ emailAddress: email, password });
      await signUp.prepareEmailAddressVerification({ strategy: 'email_code' });
      setPendingVerification(true);
    } catch (e: unknown) {
      const err = e as { errors?: Array<{ message: string }> };
      setError(err.errors?.[0]?.message ?? 'Sign up failed');
    } finally {
      setLoading(false);
    }
  };

  const handleVerify = async () => {
    if (!signUp) return;
    setLoading(true);
    setError('');
    try {
      const result = await signUp.attemptEmailAddressVerification({ code });
      if (result.status === 'complete') {
        await setActiveSignUp!({ session: result.createdSessionId });
      }
    } catch (e: unknown) {
      const err = e as { errors?: Array<{ message: string }> };
      setError(err.errors?.[0]?.message ?? 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const s = StyleSheet.create({
    container: {
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 24,
    },
    title: {
      fontFamily: 'Inter_700Bold',
      fontSize: 22,
      color: colors.foreground,
      marginBottom: 4,
    },
    subtitle: {
      fontFamily: 'Inter_400Regular',
      fontSize: 14,
      color: colors.mutedForeground,
      marginBottom: 24,
    },
    googleBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 10,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
      padding: 14,
      marginBottom: 16,
    },
    googleBtnText: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 15,
      color: colors.foreground,
    },
    divider: {
      flexDirection: 'row',
      alignItems: 'center',
      marginVertical: 16,
      gap: 12,
    },
    dividerLine: {
      flex: 1,
      height: 1,
      backgroundColor: colors.border,
    },
    dividerText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      color: colors.mutedForeground,
    },
    input: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: colors.radius,
      backgroundColor: colors.input,
      paddingHorizontal: 14,
      paddingVertical: 12,
      fontFamily: 'Inter_400Regular',
      fontSize: 15,
      color: colors.foreground,
      marginBottom: 12,
    },
    submitBtn: {
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
      padding: 14,
      alignItems: 'center',
      marginBottom: 16,
    },
    submitBtnText: {
      fontFamily: 'Inter_700Bold',
      fontSize: 15,
      color: '#ffffff',
    },
    switchRow: {
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 4,
    },
    switchText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 14,
      color: colors.mutedForeground,
    },
    switchLink: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 14,
      color: colors.primary,
    },
    errorText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 13,
      color: colors.destructive,
      marginBottom: 12,
    },
  });

  if (pendingVerification) {
    return (
      <View style={s.container}>
        <Text style={s.title}>Check your email</Text>
        <Text style={s.subtitle}>Enter the 6-digit code we sent to {email}</Text>
        <TextInput
          style={s.input}
          value={code}
          onChangeText={setCode}
          placeholder="000000"
          placeholderTextColor={colors.mutedForeground}
          keyboardType="number-pad"
          maxLength={6}
        />
        {!!error && <Text style={s.errorText}>{error}</Text>}
        <TouchableOpacity style={s.submitBtn} onPress={handleVerify} disabled={loading} activeOpacity={0.8}>
          {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.submitBtnText}>Verify</Text>}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={s.container}>
      <Text style={s.title}>{mode === 'signin' ? 'Welcome back' : 'Create account'}</Text>
      <Text style={s.subtitle}>
        {mode === 'signin' ? 'Sign in to access your tokens' : 'Get 3 free tokens to start'}
      </Text>

      <TouchableOpacity style={s.googleBtn} onPress={handleGoogleSSO} disabled={loading} activeOpacity={0.7}>
        {loading ? (
          <ActivityIndicator color={colors.foreground} />
        ) : (
          <>
            <Ionicons name="logo-google" size={18} color={colors.foreground} />
            <Text style={s.googleBtnText}>Continue with Google</Text>
          </>
        )}
      </TouchableOpacity>

      <View style={s.divider}>
        <View style={s.dividerLine} />
        <Text style={s.dividerText}>or</Text>
        <View style={s.dividerLine} />
      </View>

      <TextInput
        style={s.input}
        value={email}
        onChangeText={setEmail}
        placeholder="Email address"
        placeholderTextColor={colors.mutedForeground}
        keyboardType="email-address"
        autoCapitalize="none"
        autoCorrect={false}
      />
      <TextInput
        style={s.input}
        value={password}
        onChangeText={setPassword}
        placeholder="Password"
        placeholderTextColor={colors.mutedForeground}
        secureTextEntry
      />

      {!!error && <Text style={s.errorText}>{error}</Text>}

      <TouchableOpacity
        style={s.submitBtn}
        onPress={mode === 'signin' ? handleEmailSignIn : handleEmailSignUp}
        disabled={loading}
        activeOpacity={0.8}
      >
        {loading ? (
          <ActivityIndicator color="#fff" />
        ) : (
          <Text style={s.submitBtnText}>{mode === 'signin' ? 'Sign in' : 'Create account'}</Text>
        )}
      </TouchableOpacity>

      <View style={s.switchRow}>
        <Text style={s.switchText}>
          {mode === 'signin' ? "Don't have an account?" : 'Already have an account?'}
        </Text>
        <TouchableOpacity onPress={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); }}>
          <Text style={s.switchLink}>{mode === 'signin' ? 'Sign up' : 'Sign in'}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const GOOGLE_REVIEW_URL =
  (process.env.EXPO_PUBLIC_GOOGLE_REVIEW_URL as string | undefined) ?? '';

export default function AccountScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isSignedIn, signOut } = useAuth();
  const { user } = useUser();
  const { tokenBalance, reviewClaimUsed, claimReview } = useTokens();
  const [claiming, setClaiming] = useState(false);

  const handleSignOut = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await signOut();
  };

  const handleClaimReview = async () => {
    setClaiming(true);
    try {
      if (GOOGLE_REVIEW_URL) {
        await Linking.openURL(GOOGLE_REVIEW_URL);
      }
      await claimReview();
    } catch (e: unknown) {
      Alert.alert('Error', e instanceof Error ? e.message : 'Could not claim reward');
    } finally {
      setClaiming(false);
    }
  };

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const botPad = Platform.OS === 'web' ? 34 : 0;

  const s = StyleSheet.create({
    container: {
      flex: 1,
      backgroundColor: colors.background,
    },
    scroll: {
      flex: 1,
    },
    content: {
      paddingHorizontal: 20,
      paddingTop: topPad + 16,
      paddingBottom: botPad + 100,
    },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 14,
      marginBottom: 28,
    },
    avatar: {
      width: 52,
      height: 52,
      borderRadius: 26,
      backgroundColor: colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: {
      fontFamily: 'Inter_700Bold',
      fontSize: 22,
      color: '#ffffff',
    },
    userName: {
      fontFamily: 'Inter_700Bold',
      fontSize: 18,
      color: colors.foreground,
    },
    userEmail: {
      fontFamily: 'Inter_400Regular',
      fontSize: 13,
      color: colors.mutedForeground,
      marginTop: 2,
    },
    sectionTitle: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      color: colors.mutedForeground,
      letterSpacing: 1,
      textTransform: 'uppercase',
      marginBottom: 12,
      marginTop: 8,
    },
    signOutBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
      padding: 14,
      marginTop: 8,
    },
    signOutText: {
      fontFamily: 'Inter_500Medium',
      fontSize: 15,
      color: colors.destructive,
    },
    reviewBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.card,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.primary + '33',
      padding: 14,
      marginBottom: 16,
    },
    reviewText: {
      flex: 1,
      fontFamily: 'Inter_400Regular',
      fontSize: 13,
      color: colors.foreground,
    },
    reviewLink: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 13,
      color: colors.primary,
    },
  });

  const initials = user?.firstName?.[0]?.toUpperCase() ?? user?.emailAddresses?.[0]?.emailAddress?.[0]?.toUpperCase() ?? '?';
  const displayName = user?.fullName ?? user?.emailAddresses?.[0]?.emailAddress ?? 'User';
  const email = user?.emailAddresses?.[0]?.emailAddress ?? '';

  return (
    <View style={s.container}>
      <ScrollView style={s.scroll} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        {isSignedIn ? (
          <>
            <View style={s.header}>
              <View style={s.avatar}>
                <Text style={s.avatarText}>{initials}</Text>
              </View>
              <View>
                <Text style={s.userName}>{displayName}</Text>
                {!!email && <Text style={s.userEmail}>{email}</Text>}
              </View>
            </View>

            <Text style={s.sectionTitle}>Tokens</Text>
            <TokenCard />

            {tokenBalance === 0 && !reviewClaimUsed && (
              <TouchableOpacity
                style={s.reviewBanner}
                onPress={handleClaimReview}
                disabled={claiming}
                activeOpacity={0.8}
              >
                <Ionicons name="star" size={20} color={colors.primary} />
                <Text style={s.reviewText}>
                  Leave a Google review and get{' '}
                  <Text style={{ fontFamily: 'Inter_700Bold' }}>3 free tokens</Text>
                </Text>
                {claiming ? (
                  <ActivityIndicator color={colors.primary} size="small" />
                ) : (
                  <Text style={s.reviewLink}>Claim</Text>
                )}
              </TouchableOpacity>
            )}

            <TouchableOpacity style={s.signOutBtn} onPress={handleSignOut} activeOpacity={0.7}>
              <Feather name="log-out" size={18} color={colors.destructive} />
              <Text style={s.signOutText}>Sign out</Text>
            </TouchableOpacity>
          </>
        ) : (
          <SignInForm />
        )}
      </ScrollView>
    </View>
  );
}
