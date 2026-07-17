import React, { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  ScrollView,
  Platform,
  Alert,
  Image as RNImage,
} from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';
import * as Haptics from 'expo-haptics';
import { useColors } from '@/hooks/useColors';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather, Ionicons } from '@expo/vector-icons';
import { useAuth } from '@clerk/clerk-expo';
import { useTokens } from '@/hooks/useTokens';
import { useVectorizer, Palette, Detail } from '@/hooks/useVectorizer';

// ── Token badge shown in header ──────────────────────────────────────────────
function TokenBadge() {
  const colors = useColors();
  const { tokenBalance, isLoading } = useTokens();
  const { isSignedIn } = useAuth();
  if (!isSignedIn) return null;

  return (
    <View style={{
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: colors.primary + '22',
      borderRadius: 20,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderWidth: 1,
      borderColor: colors.primary + '55',
    }}>
      <Feather name="zap" size={13} color={colors.primary} />
      {isLoading ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : (
        <Text style={{ fontFamily: 'Inter_700Bold', fontSize: 13, color: colors.primary }}>
          {tokenBalance ?? 0}
        </Text>
      )}
    </View>
  );
}

// ── SVG preview using expo-image with data URI ────────────────────────────────
function SvgPreview({ svgString, colors }: { svgString: string; colors: ReturnType<typeof useColors> }) {
  // Convert SVG string → base64 data URI for expo-image
  const b64 = btoa(unescape(encodeURIComponent(svgString)));
  const dataUri = `data:image/svg+xml;base64,${b64}`;

  return (
    <View style={{
      flex: 1,
      borderRadius: colors.radius,
      overflow: 'hidden',
      backgroundColor: '#0b0f19',
      borderWidth: 1,
      borderColor: colors.border,
    }}>
      <Image
        source={{ uri: dataUri }}
        style={{ flex: 1, width: '100%', height: '100%' }}
        contentFit="contain"
      />
    </View>
  );
}

// ── Palette picker ────────────────────────────────────────────────────────────
function PaletteButton({ label, value, selected, onPress, colors }: {
  label: string; value: Palette; selected: boolean; onPress: () => void; colors: ReturnType<typeof useColors>;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        flex: 1,
        padding: 10,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary + '22' : colors.secondary,
        alignItems: 'center',
      }}
    >
      <Text style={{
        fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_400Regular',
        fontSize: 13,
        color: selected ? colors.primary : colors.mutedForeground,
      }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// ── Detail picker ─────────────────────────────────────────────────────────────
function DetailButton({ label, value, selected, onPress, colors }: {
  label: string; value: Detail; selected: boolean; onPress: () => void; colors: ReturnType<typeof useColors>;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={{
        flex: 1,
        padding: 10,
        borderRadius: colors.radius,
        borderWidth: 1,
        borderColor: selected ? colors.primary : colors.border,
        backgroundColor: selected ? colors.primary + '22' : colors.secondary,
        alignItems: 'center',
      }}
    >
      <Text style={{
        fontFamily: selected ? 'Inter_600SemiBold' : 'Inter_400Regular',
        fontSize: 12,
        color: selected ? colors.primary : colors.mutedForeground,
      }}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

// ── Main screen ───────────────────────────────────────────────────────────────
export default function VectorizeScreen() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { isSignedIn } = useAuth();
  const { tokenBalance, spendToken, refetch: refetchTokens } = useTokens();
  const {
    phase, imageUri, svgString, error,
    settings, setSettings, pickImage, vectorize, reset,
  } = useVectorizer();
  const [downloading, setDownloading] = useState(false);

  const topPad = Platform.OS === 'web' ? 67 : insets.top;
  const botPad = Platform.OS === 'web' ? 34 : 0;

  // ── Image picker ────────────────────────────────────────────────────────────
  const handlePickLibrary = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow access to your photo library.');
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      pickImage(result.assets[0].uri);
    }
  };

  const handlePickCamera = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission needed', 'Please allow camera access.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      quality: 0.9,
    });
    if (!result.canceled && result.assets[0]) {
      pickImage(result.assets[0].uri);
    }
  };

  // ── Vectorize ───────────────────────────────────────────────────────────────
  const handleVectorize = async () => {
    if (!isSignedIn) {
      Alert.alert('Sign in required', 'Please sign in from the Account tab to vectorize images.');
      return;
    }
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await vectorize();
    await refetchTokens();
  };

  // ── Download ────────────────────────────────────────────────────────────────
  const handleDownload = async () => {
    if (!svgString) return;
    if (!isSignedIn) {
      Alert.alert('Sign in required', 'Please sign in to download SVGs.');
      return;
    }

    // Gate: spend token
    const result = await spendToken();
    if (!result.ok) {
      Alert.alert(
        'No tokens left',
        'You need tokens to download. Go to the Account tab to buy more.',
      );
      return;
    }

    setDownloading(true);
    await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

    try {
      if (Platform.OS === 'web') {
        // Web: create a blob download
        const blob = new Blob([svgString], { type: 'image/svg+xml' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'vectorized.svg';
        a.click();
        URL.revokeObjectURL(url);
      } else {
        // Native: write to cache directory and share
        const filePath = `${FileSystem.cacheDirectory}vectorized-${Date.now()}.svg`;
        await FileSystem.writeAsStringAsync(filePath, svgString, {
          encoding: FileSystem.EncodingType.UTF8,
        });
        const canShare = await Sharing.isAvailableAsync();
        if (canShare) {
          await Sharing.shareAsync(filePath, {
            mimeType: 'image/svg+xml',
            dialogTitle: 'Save or share your SVG',
            UTI: 'public.svg-image',
          });
        } else {
          Alert.alert('Saved', `SVG saved to: ${filePath}`);
        }
      }
    } catch (e) {
      Alert.alert('Error', 'Could not save the SVG file.');
    } finally {
      setDownloading(false);
    }
  };

  // ── Styles ──────────────────────────────────────────────────────────────────
  const s = StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 20,
      paddingTop: topPad + 12,
      paddingBottom: 12,
    },
    brandRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    brandText: {
      fontFamily: 'Inter_700Bold',
      fontSize: 18,
      color: colors.foreground,
    },
    brandDot: {
      fontFamily: 'Inter_700Bold',
      fontSize: 18,
      color: colors.primary,
    },
    scroll: { flex: 1 },
    content: {
      paddingHorizontal: 20,
      paddingBottom: botPad + 100,
      gap: 16,
    },

    // Upload zone
    uploadZone: {
      height: 220,
      borderRadius: colors.radius + 4,
      borderWidth: 1.5,
      borderStyle: 'dashed',
      borderColor: colors.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.card,
      gap: 12,
    },
    uploadText: {
      fontFamily: 'Inter_500Medium',
      fontSize: 15,
      color: colors.mutedForeground,
    },
    pickRow: { flexDirection: 'row', gap: 12 },
    pickBtn: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 8,
      padding: 14,
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
    },
    pickBtnText: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 14,
      color: colors.foreground,
    },

    // Preview
    previewContainer: {
      height: 240,
      borderRadius: colors.radius,
      overflow: 'hidden',
      borderWidth: 1,
      borderColor: colors.border,
    },
    previewImage: { width: '100%', height: '100%' },

    // Settings section
    settingLabel: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 12,
      color: colors.mutedForeground,
      letterSpacing: 0.8,
      textTransform: 'uppercase',
      marginBottom: 8,
    },
    row: { flexDirection: 'row', gap: 8 },

    // Action buttons
    vectorizeBtn: {
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
      padding: 16,
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 8,
    },
    vectorizeBtnText: {
      fontFamily: 'Inter_700Bold',
      fontSize: 16,
      color: '#ffffff',
    },
    downloadBtn: {
      borderRadius: colors.radius,
      backgroundColor: colors.primary,
      padding: 16,
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 8,
    },
    downloadBtnText: {
      fontFamily: 'Inter_700Bold',
      fontSize: 15,
      color: '#ffffff',
    },
    resetBtn: {
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.secondary,
      padding: 14,
      alignItems: 'center',
      flexDirection: 'row',
      justifyContent: 'center',
      gap: 8,
    },
    resetBtnText: {
      fontFamily: 'Inter_600SemiBold',
      fontSize: 14,
      color: colors.foreground,
    },

    // Error
    errorCard: {
      backgroundColor: colors.destructive + '1a',
      borderRadius: colors.radius,
      borderWidth: 1,
      borderColor: colors.destructive + '44',
      padding: 16,
    },
    errorText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 14,
      color: colors.destructive,
    },

    // Info note
    noteText: {
      fontFamily: 'Inter_400Regular',
      fontSize: 12,
      color: colors.mutedForeground,
      textAlign: 'center',
    },
  });

  const isVectorizing = phase === 'vectorizing';

  return (
    <View style={s.container}>
      {/* Header */}
      <View style={s.header}>
        <View style={s.brandRow}>
          <Feather name="git-commit" size={20} color={colors.primary} />
          <Text style={s.brandText}>
            Vector<Text style={s.brandDot}>ize</Text>
          </Text>
        </View>
        <TokenBadge />
      </View>

      <ScrollView style={s.scroll} contentContainerStyle={s.content}>
        {/* Upload zone — shown when idle */}
        {(phase === 'idle') && (
          <View style={s.uploadZone}>
            <Feather name="upload-cloud" size={40} color={colors.border} />
            <Text style={s.uploadText}>Pick an image to vectorize</Text>
          </View>
        )}

        {/* Image picker buttons */}
        {(phase === 'idle' || phase === 'picked') && (
          <View style={s.pickRow}>
            <TouchableOpacity style={s.pickBtn} onPress={handlePickLibrary} activeOpacity={0.7}>
              <Feather name="image" size={18} color={colors.foreground} />
              <Text style={s.pickBtnText}>Library</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.pickBtn} onPress={handlePickCamera} activeOpacity={0.7}>
              <Feather name="camera" size={18} color={colors.foreground} />
              <Text style={s.pickBtnText}>Camera</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Picked image preview + settings */}
        {(phase === 'picked' || phase === 'vectorizing') && imageUri && (
          <>
            <View style={s.previewContainer}>
              <RNImage source={{ uri: imageUri }} style={s.previewImage} resizeMode="contain" />
            </View>

            {/* Settings */}
            <View>
              <Text style={s.settingLabel}>Style</Text>
              <View style={s.row}>
                {(['color', 'grayscale', 'blackwhite'] as Palette[]).map((p) => (
                  <PaletteButton
                    key={p}
                    label={p === 'blackwhite' ? 'B&W' : p.charAt(0).toUpperCase() + p.slice(1)}
                    value={p}
                    selected={settings.palette === p}
                    onPress={() => setSettings({ ...settings, palette: p })}
                    colors={colors}
                  />
                ))}
              </View>
            </View>

            <View>
              <Text style={s.settingLabel}>Detail</Text>
              <View style={s.row}>
                {(['low', 'medium', 'high', 'ultra'] as Detail[]).map((d) => (
                  <DetailButton
                    key={d}
                    label={d.charAt(0).toUpperCase() + d.slice(1)}
                    value={d}
                    selected={settings.detail === d}
                    onPress={() => setSettings({ ...settings, detail: d })}
                    colors={colors}
                  />
                ))}
              </View>
            </View>

            <TouchableOpacity
              style={[s.vectorizeBtn, isVectorizing && { opacity: 0.7 }]}
              onPress={handleVectorize}
              disabled={isVectorizing}
              activeOpacity={0.8}
            >
              {isVectorizing ? (
                <>
                  <ActivityIndicator color="#fff" />
                  <Text style={s.vectorizeBtnText}>Vectorizing…</Text>
                </>
              ) : (
                <>
                  <Feather name="cpu" size={18} color="#fff" />
                  <Text style={s.vectorizeBtnText}>Vectorize</Text>
                </>
              )}
            </TouchableOpacity>

            {!isVectorizing && (
              <TouchableOpacity style={s.resetBtn} onPress={reset} activeOpacity={0.7}>
                <Feather name="x" size={16} color={colors.foreground} />
                <Text style={s.resetBtnText}>Clear</Text>
              </TouchableOpacity>
            )}
          </>
        )}

        {/* SVG result */}
        {phase === 'result' && svgString && (
          <>
            <View style={{ height: 300 }}>
              <SvgPreview svgString={svgString} colors={colors} />
            </View>

            {isSignedIn ? (
              <>
                <TouchableOpacity
                  style={[s.downloadBtn, downloading && { opacity: 0.7 }]}
                  onPress={handleDownload}
                  disabled={downloading}
                  activeOpacity={0.8}
                >
                  {downloading ? (
                    <ActivityIndicator color="#fff" />
                  ) : (
                    <>
                      <Feather name="download" size={18} color="#fff" />
                      <Text style={s.downloadBtnText}>Download SVG</Text>
                      <View style={{
                        backgroundColor: 'rgba(0,0,0,0.2)',
                        borderRadius: 10,
                        paddingHorizontal: 7,
                        paddingVertical: 2,
                      }}>
                        <Text style={{ fontFamily: 'Inter_700Bold', fontSize: 11, color: '#fff' }}>
                          1 token
                        </Text>
                      </View>
                    </>
                  )}
                </TouchableOpacity>
                <Text style={s.noteText}>
                  {tokenBalance !== null ? `${tokenBalance} token${tokenBalance === 1 ? '' : 's'} remaining` : ''}
                </Text>
              </>
            ) : (
              <View style={{ backgroundColor: colors.card, borderRadius: colors.radius, borderWidth: 1, borderColor: colors.border, padding: 16, alignItems: 'center', gap: 8 }}>
                <Feather name="lock" size={22} color={colors.primary} />
                <Text style={{ fontFamily: 'Inter_600SemiBold', fontSize: 15, color: colors.foreground }}>Sign in to download</Text>
                <Text style={{ fontFamily: 'Inter_400Regular', fontSize: 13, color: colors.mutedForeground, textAlign: 'center' }}>
                  Create a free account to get tokens and download your SVG
                </Text>
              </View>
            )}

            <TouchableOpacity style={s.resetBtn} onPress={reset} activeOpacity={0.7}>
              <Feather name="refresh-cw" size={16} color={colors.foreground} />
              <Text style={s.resetBtnText}>Vectorize another</Text>
            </TouchableOpacity>
          </>
        )}

        {/* Error state */}
        {phase === 'error' && error && (
          <>
            <View style={s.errorCard}>
              <Text style={s.errorText}>{error}</Text>
            </View>
            <TouchableOpacity style={s.vectorizeBtn} onPress={handleVectorize} activeOpacity={0.8}>
              <Feather name="refresh-cw" size={16} color="#fff" />
              <Text style={s.vectorizeBtnText}>Retry</Text>
            </TouchableOpacity>
            <TouchableOpacity style={s.resetBtn} onPress={reset} activeOpacity={0.7}>
              <Feather name="x" size={16} color={colors.foreground} />
              <Text style={s.resetBtnText}>Start over</Text>
            </TouchableOpacity>
          </>
        )}
      </ScrollView>
    </View>
  );
}
