import React, { useState, useRef, useCallback, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Seo } from '@/components/seo';
import { 
  Upload, 
  Settings2, 
  Image as ImageIcon,
  Wand2,
  Download,
  RotateCcw,
  Plus,
  AlertCircle,
  ZoomIn,
  ZoomOut,
  Maximize2,
  SunMoon,
  ChevronDown,
  Code,
  FileDown,
  Coins,
  Star,
  ExternalLink,
  LogIn,
  Loader2,
  ShoppingCart,
  ShoppingBag,
  HelpCircle,
  Zap,
  Key,
} from 'lucide-react';
import { useAuth, UserButton } from '@clerk/react';
import { PurchaseHistory } from '@/components/PurchaseHistory';
import { ReviewReward } from '@/components/ReviewReward';
import { TokenSpentBurst } from '@/components/TokenSpentBurst';
import { CropModal } from '@/components/CropModal';
import { useLocation, Link } from 'wouter';
import { useTokens } from '@/hooks/use-tokens';
import { trackSvgDownload, trackTokenPurchase, extractStripeSessionId } from '@/lib/gtag';
import { LogoTracer } from '@/components/logo-tracer';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { 
  useVectorizer, 
  VectorizerOptions, 
  ColorPalette, 
  DetailLevel 
} from '@/hooks/use-vectorizer';

import { Button } from '@/components/ui/button';
import { Slider } from '@/components/ui/slider';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Progress } from '@/components/ui/progress';
import { Label } from '@/components/ui/label';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

// States: 'upload' | 'settings' | 'processing' | 'result'
type AppState = 'upload' | 'settings' | 'processing' | 'result';

export function Home() {
  // ── Auth & token state — must be before useVectorizer so we can pass getToken ──
  const { isSignedIn, getToken } = useAuth();

  const { 
    isProcessing, 
    isRetracing,
    progress, 
    result, 
    error,
    requiresPurchase: vectorizeRequiresPurchase,
    vectorize,
    retrace,
    downloadSvg, 
    reset 
  } = useVectorizer(getToken);
  const [, setLocation] = useLocation();
  const { tokenBalance, reviewClaimUsed, startCheckout, claimReview, refetch: refetchTokens, spendToken } = useTokens();

  const { toast } = useToast();
  const [showTokenShop, setShowTokenShop] = useState(false);
  const [showReviewBanner, setShowReviewBanner] = useState(false);
  const [reviewPending, setReviewPending] = useState(false);
  const [showReviewReward, setShowReviewReward] = useState(false);
  const [isSpending, setIsSpending] = useState(false);
  // Tracks whether a token has been spent for the current result so we never
  // charge twice for the same vectorization (e.g. download then copy).
  const tokenSpentRef = useRef(false);
  const tokenPillRef = useRef<HTMLButtonElement>(null);
  const [burstKey, setBurstKey] = useState(0);
  const [cropPending, setCropPending] = useState<{ file: File; url: string } | null>(null);
  const [isCheckingOut, setIsCheckingOut] = useState<'small' | 'large' | null>(null);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  // Balance snapshot saved before checkout; non-null means we're waiting for webhook credit
  const [waitingForPayment, setWaitingForPayment] = useState<number | null>(null);
  // Pack type saved before checkout so we can fire a value-based purchase conversion on return
  const [pendingPack, setPendingPack] = useState<'small' | 'large' | null>(null);
  // Stripe session ID saved before checkout so Google Ads can deduplicate the conversion event
  const [pendingSessionId, setPendingSessionId] = useState<string | undefined>(undefined);
  // True while an ITP fallback fetch is in-flight. Step 3 must not finalise until this is false,
  // otherwise tokenBalance > waitingForPayment can clear waitingForPayment before pendingPack is set.
  const [packFetchPending, setPackFetchPending] = useState(false);

  // Step 1 — Detect Stripe redirect, record pre-checkout balance from sessionStorage
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('payment') === 'success') {
      window.history.replaceState({}, '', window.location.pathname);
      const saved = sessionStorage.getItem('preCheckoutBalance');
      sessionStorage.removeItem('preCheckoutBalance');
      const pack = sessionStorage.getItem('checkoutPack') as 'small' | 'large' | null;
      sessionStorage.removeItem('checkoutPack');

      // Prefer the session ID from the URL query param: the success URL embeds
      // {CHECKOUT_SESSION_ID} which Stripe replaces before redirecting, so this
      // value is always present even when the browser clears sessionStorage
      // (e.g. Safari ITP in private-browsing mode). sessionStorage is kept as a
      // fallback for browsers that don't clear storage across navigations but
      // where the URL param might be stripped by a proxy.
      const sessionIdFromUrl = params.get('session_id') ?? undefined;
      const sessionIdFromStorage = sessionStorage.getItem('checkoutSessionId') ?? undefined;
      sessionStorage.removeItem('checkoutSessionId');
      const sessionId = sessionIdFromUrl ?? sessionIdFromStorage;

      setWaitingForPayment(saved !== null ? parseInt(saved, 10) : 0);
      // Guard: only arm the conversion for this session ID if it hasn't already been
      // tracked in a previous page load. The 'conversionTracked:<id>' key is written
      // in Step 3 immediately before trackTokenPurchase fires, so a refresh that still
      // has ?payment=success in the URL (race before replaceState) or any other
      // re-mount cannot double-fire the event for the same Stripe session.
      if (pack === 'small' || pack === 'large') {
        const alreadyTracked = sessionId
          ? sessionStorage.getItem(`conversionTracked:${sessionId}`) === '1'
          : false;
        if (!alreadyTracked) {
          setPendingPack(pack);
          if (sessionId) setPendingSessionId(sessionId);
        }
      } else if (sessionId) {
        // ITP / private-browsing fallback: sessionStorage was cleared before we
        // could read it back, but the session ID is always present in the URL
        // (Stripe replaces the {CHECKOUT_SESSION_ID} template before redirecting).
        // Ask the API for the pack type so we can still fire a value-based
        // conversion. The guard key check prevents double-firing on refresh.
        const alreadyTracked = sessionStorage.getItem(`conversionTracked:${sessionId}`) === '1';
        if (!alreadyTracked) {
          // Block Step 3 from finalising until we know the pack. Without this flag,
          // Step 3 can see tokenBalance > waitingForPayment and clear waitingForPayment
          // before the fetch resolves, leaving pendingPack permanently null and the
          // conversion unfired.
          setPackFetchPending(true);
          fetch(`/api/checkout/session/${encodeURIComponent(sessionId)}`, {
            credentials: 'include',
          })
            .then(r => (r.ok ? r.json() : null))
            .then((data: { pack?: string } | null) => {
              const fetchedPack = data?.pack as 'small' | 'large' | undefined;
              if (fetchedPack === 'small' || fetchedPack === 'large') {
                setPendingPack(fetchedPack);
                setPendingSessionId(sessionId);
              }
            })
            .catch(() => { /* conversion tracking is best-effort; swallow network errors */ })
            .finally(() => setPackFetchPending(false));
        }
      }
    }
    return undefined;
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 2 — Poll /api/session while waiting for the webhook to credit tokens
  useEffect(() => {
    if (waitingForPayment === null) return undefined;
    let cancelled = false;
    (async () => {
      for (let i = 0; i < 8 && !cancelled; i++) {
        await new Promise<void>((r) => setTimeout(r, 1500));
        if (!cancelled) refetchTokens();
      }
    })();
    return () => { cancelled = true; };
  }, [waitingForPayment]); // eslint-disable-line react-hooks/exhaustive-deps

  // Step 3 — Show confirmed success once the balance actually increases
  useEffect(() => {
    if (waitingForPayment === null || tokenBalance === null) return undefined;
    // If an ITP fallback fetch is still in-flight, hold off: the balance may already
    // exceed waitingForPayment (e.g. user had a positive balance before checkout), but
    // pendingPack hasn't been set yet. Clearing waitingForPayment now would drop the
    // conversion permanently. Re-runs when packFetchPending flips to false.
    if (packFetchPending) return undefined;
    if (tokenBalance > waitingForPayment) {
      setWaitingForPayment(null);
      setPaymentSuccess(true);
      // Fire Google Ads purchase conversion with the pack value and session ID for deduplication.
      // Write the guard key first so that any concurrent or subsequent page load (e.g. a fast
      // refresh before replaceState clears ?payment=success) sees the marker and skips arming
      // the conversion in Step 1. This makes trackTokenPurchase fire at most once per session ID.
      if (pendingPack) {
        if (pendingSessionId) {
          sessionStorage.setItem(`conversionTracked:${pendingSessionId}`, '1');
        }
        trackTokenPurchase(pendingPack, pendingSessionId);
        setPendingPack(null);
        setPendingSessionId(undefined);
      }
      const t = setTimeout(() => setPaymentSuccess(false), 6000);
      return () => clearTimeout(t);
    }
    return undefined;
  }, [tokenBalance, waitingForPayment, pendingPack, pendingSessionId, packFetchPending]);

  // Reset the "token already spent" flag whenever a new vectorization result arrives.
  useEffect(() => { tokenSpentRef.current = false; }, [result]);

  /** Spend 1 token for this result (only on the first download or copy). */
  const ensureTokenSpent = useCallback(async (): Promise<boolean> => {
    if (!isSignedIn) return false;
    if (tokenSpentRef.current) return true; // already charged for this result
    setIsSpending(true);
    try {
      const resp = await spendToken();
      if (!resp.ok) {
        setShowTokenShop(true);
        return false;
      }
      tokenSpentRef.current = true;
      refetchTokens();
      setBurstKey(k => k + 1);
      return true;
    } finally {
      setIsSpending(false);
    }
  }, [isSignedIn, spendToken, refetchTokens]);

  const handleGatedDownload = useCallback(async (downloadFn: () => void, svgString?: string, filename?: string) => {
    if (!isSignedIn) {
      if (svgString && filename) {
        sessionStorage.setItem('pendingDownload', JSON.stringify({ svgString, filename }));
      }
      setLocation('/sign-in');
      return;
    }
    const ok = await ensureTokenSpent();
    if (!ok) return;
    downloadFn();
    trackSvgDownload();
  }, [isSignedIn, setLocation, ensureTokenSpent]);

  const handleGatedCopy = useCallback(async (svgString: string) => {
    if (!isSignedIn) {
      setLocation('/sign-in');
      return;
    }
    const ok = await ensureTokenSpent();
    if (!ok) return;
    try {
      await navigator.clipboard.writeText(svgString);
      toast({ title: 'SVG code copied', description: 'Paste it anywhere you need it.' });
    } catch {
      toast({ title: 'Copy failed', description: 'Could not copy to clipboard.', variant: 'destructive' });
    }
  }, [isSignedIn, setLocation, ensureTokenSpent, toast]);

  const handleCheckout = async (pack: 'small' | 'large') => {
    // Save current balance and pack so we can verify webhook credit and track purchase on return
    if (tokenBalance !== null) {
      sessionStorage.setItem('preCheckoutBalance', String(tokenBalance));
    }
    sessionStorage.setItem('checkoutPack', pack);
    setIsCheckingOut(pack);
    try {
      const url = await startCheckout(pack);
      if (url) {
        // Extract the Stripe session ID from the checkout URL for Google Ads deduplication.
        // See extractStripeSessionId in gtag.ts for the documented URL format and regex.
        const sessionId = extractStripeSessionId(url);
        if (sessionId) {
          sessionStorage.setItem('checkoutSessionId', sessionId);
        }
        window.location.href = url;
      }
    } catch { /* error surfaced by startCheckout */ }
    finally { setIsCheckingOut(null); }
  };

  // SVG recovered from sessionStorage after a sign-up redirect mid-flow
  const [restoredSvg, setRestoredSvg] = useState<{ svgString: string; filename: string } | null>(null);

  const [appState, setAppState] = useState<AppState>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Settings State
  const [options, setOptions] = useState<VectorizerOptions>({
    palette: 'color',
    detail: 'high',
    colorCount: 16,
    smoothingLevel: 50,
  });

  const applyFile = useCallback((selectedFile: File) => {
    setFile(selectedFile);
    const url = URL.createObjectURL(selectedFile);
    setPreviewUrl(url);
    setAppState('settings');
  }, []);

  const handleFileSelect = useCallback((selectedFile: File) => {
    if (!selectedFile.type.startsWith('image/')) return;
    const url = URL.createObjectURL(selectedFile);
    setCropPending({ file: selectedFile, url });
  }, []);

  // Global paste handler
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (appState === 'processing') return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            handleFileSelect(pastedFile);
            break;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [appState, handleFileSelect]);

  const onDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
  }, []);

  const onDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      handleFileSelect(e.dataTransfer.files[0]);
    }
  }, [handleFileSelect]);

  const handleVectorize = async () => {
    if (!file) return;
    setAppState('processing');
    await vectorize(file, options);
  };

  // Auto-download pending SVG after sign-in / sign-up redirect
  useEffect(() => {
    if (!isSignedIn) return;
    const raw = sessionStorage.getItem('pendingDownload');
    if (!raw) return;
    sessionStorage.removeItem('pendingDownload');
    try {
      const { svgString, filename } = JSON.parse(raw) as { svgString: string; filename: string };
      if (svgString && filename) {
        // Show the SVG so the user isn't left staring at a blank upload screen
        setRestoredSvg({ svgString, filename });
        handleGatedDownload(() => downloadSvg(svgString, filename));
      }
    } catch { /* ignore malformed entry */ }
  }, [isSignedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sync state transitions with hook results
  useEffect(() => {
    if (result && !isProcessing) {
      setAppState('result');
      // Token was spent at vectorize time — refresh balance and optionally show review banner
      refetchTokens();
      if (!reviewClaimUsed) setShowReviewBanner(true);
    } else if ((error || vectorizeRequiresPurchase) && !isProcessing) {
      setAppState('settings'); // Fallback to settings on error
    }
  }, [result, error, vectorizeRequiresPurchase, isProcessing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Show token shop when vectorize is rejected for insufficient tokens
  useEffect(() => {
    if (vectorizeRequiresPurchase) setShowTokenShop(true);
  }, [vectorizeRequiresPurchase]);

  const handleReset = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setFile(null);
    setPreviewUrl(null);
    reset();
    setAppState('upload');
  };

  const handleTryAgain = () => {
    setAppState('settings');
  };

  // ── Invert state ─────────────────────────────────────────────────────────
  const [svgInverted, setSvgInverted] = useState(false);

  // Auto-enable invert when the server flagged the image as dark; reset otherwise
  useEffect(() => {
    if (result) setSvgInverted(result.wasInverted);
  }, [result]);

  // ── Post-process smoothing slider ─────────────────────────────────────────
  const [resultSmoothing, setResultSmoothing] = useState(50);
  const retraceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Seed the slider from whatever smoothingLevel was used for the trace
  useEffect(() => {
    if (result) setResultSmoothing(result.smoothingLevel);
  }, [result?.smoothingLevel]); // eslint-disable-line react-hooks/exhaustive-deps

  const onSmoothingSliderChange = useCallback((val: number) => {
    setResultSmoothing(val);
    if (retraceTimerRef.current) clearTimeout(retraceTimerRef.current);
    retraceTimerRef.current = setTimeout(() => retrace(val), 600);
  }, [retrace]);

  /** Return an SVG string with colours inverted for download (black↔white fills, black background) */
  function svgWithInvert(svg: string): string {
    // Swap fill="black" ↔ fill="white" so dark-on-transparent becomes light-on-dark
    const swapped = svg
      .replace(/fill="black"/g, 'fill="__WHITE__"')
      .replace(/fill="white"/g, 'fill="black"')
      .replace(/fill="__WHITE__"/g, 'fill="white"');
    // Inject a black background rect after the opening <svg ...> tag
    return swapped.replace(/<svg([^>]*)>/, (_, attrs) =>
      `<svg${attrs}><rect width="100%" height="100%" fill="black"/>`
    );
  }

  // ── Zoom / pan state (shared across both result panels) ──────────────────
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const isPanning = useRef(false);
  const panStart = useRef({ mx: 0, my: 0, px: 0, py: 0 });

  // Reset zoom whenever we enter the result view
  useEffect(() => {
    if (appState === 'result') { setZoom(1); setPan({ x: 0, y: 0 }); }
  }, [appState]);

  const MIN_ZOOM = 1;
  const MAX_ZOOM = 10;

  const changeZoom = useCallback((next: number, origin?: { x: number; y: number }) => {
    setZoom(prev => {
      const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, next));
      if (clamped === MIN_ZOOM) { setPan({ x: 0, y: 0 }); return clamped; }
      if (origin) {
        // Keep the point under the cursor fixed while zooming
        setPan(p => ({
          x: origin.x + (p.x - origin.x) * (clamped / prev),
          y: origin.y + (p.y - origin.y) * (clamped / prev),
        }));
      }
      return clamped;
    });
  }, []);

  const onWheel = useCallback((e: React.WheelEvent<HTMLDivElement>) => {
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const origin = {
      x: e.clientX - rect.left - rect.width / 2,
      y: e.clientY - rect.top - rect.height / 2,
    };
    setZoom(prev => {
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, prev * factor));
      if (next === MIN_ZOOM) { setPan({ x: 0, y: 0 }); return next; }
      setPan(p => ({
        x: origin.x + (p.x - origin.x) * (next / prev),
        y: origin.y + (p.y - origin.y) * (next / prev),
      }));
      return next;
    });
  }, []);

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (zoom <= 1) return;
    isPanning.current = true;
    panStart.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setAttribute('data-panning', 'true');
  }, [zoom, pan]);

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isPanning.current) return;
    setPan({
      x: panStart.current.px + (e.clientX - panStart.current.mx),
      y: panStart.current.py + (e.clientY - panStart.current.my),
    });
  }, []);

  const onMouseUp = useCallback((e: React.MouseEvent) => {
    isPanning.current = false;
    e.currentTarget.removeAttribute('data-panning');
  }, []);

  const siteUrl = (import.meta.env.VITE_SITE_URL as string | undefined) ?? 'https://vector.free';
  const homeSeoJsonLd = [
    {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          '@id': `${siteUrl}/#website`,
          name: 'VectorFree',
          url: siteUrl,
          potentialAction: {
            '@type': 'SearchAction',
            target: { '@type': 'EntryPoint', urlTemplate: `${siteUrl}/blog?q={search_term_string}` },
            'query-input': 'required name=search_term_string',
          },
        },
        {
          '@type': 'Organization',
          '@id': `${siteUrl}/#organization`,
          name: 'VectorFree',
          url: siteUrl,
          logo: { '@type': 'ImageObject', url: `${siteUrl}/logo.svg` },
        },
      ],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'SoftwareApplication',
      name: 'VectorFree',
      applicationCategory: 'GraphicsApplication',
      operatingSystem: 'Web',
      offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      url: siteUrl,
      description: 'Free online tool to convert PNG, JPG, GIF, and WEBP images to clean scalable SVG vectors. No software download required.',
      featureList: ['PNG to SVG conversion', 'Color vectorization', 'Black & white tracing', 'Adjustable detail level', 'Path smoothing'],
    },
    {
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        {
          '@type': 'Question',
          name: 'How do I convert a PNG to SVG?',
          acceptedAnswer: { '@type': 'Answer', text: 'Upload your PNG on this page, choose your color mode and detail level, click "Vectorize Image", and download the resulting SVG file. The whole process takes under 10 seconds.' },
        },
        {
          '@type': 'Question',
          name: 'Is this image vectorizer free?',
          acceptedAnswer: { '@type': 'Answer', text: 'Yes. Vectorizing and previewing is free. Downloading the SVG file requires a free account and uses one token. New accounts receive one free token on sign-up.' },
        },
        {
          '@type': 'Question',
          name: 'What image formats can I convert to SVG?',
          acceptedAnswer: { '@type': 'Answer', text: 'You can upload PNG, JPG, GIF, and WEBP images. PNG and high-contrast images generally produce the best vectorization results.' },
        },
        {
          '@type': 'Question',
          name: 'What is the difference between SVG and PNG?',
          acceptedAnswer: { '@type': 'Answer', text: 'PNG stores a fixed grid of pixels and becomes blurry when scaled up. SVG stores shapes as mathematical paths and scales to any size without losing quality — ideal for logos, icons, and illustrations.' },
        },
      ],
    },
  ];

  return (
    <div className="min-h-[100dvh] flex flex-col">
      <Seo
        description="Convert PNG, JPG, GIF, and WEBP images to clean scalable SVG vectors free online. No software needed — upload, trace, and download in seconds."
        canonical={siteUrl}
        jsonLd={homeSeoJsonLd}
      />
      {/* ── Sticky top bar ─────────────────────────────────────────────── */}
      <header className="sticky top-0 z-50 w-full border-b border-border/40 bg-background/90 backdrop-blur-sm">
        <div className="flex h-14 items-center justify-between px-4 md:px-8 max-w-5xl mx-auto w-full">
          <div className="flex items-center gap-2.5">
            <LogoTracer className="w-7 h-7" alt="" />
            <span className="font-semibold text-foreground">VectorFree</span>
          </div>
          <div className="flex items-center gap-3">
            {isSignedIn ? (
              <>
                <button
                  ref={tokenPillRef}
                  className="flex items-center gap-1.5 bg-primary/10 border border-primary/20 rounded-full px-3 py-1 hover:bg-primary/20 transition-colors"
                  onClick={() => setShowTokenShop(true)}
                  title="Buy more tokens"
                >
                  <Coins className="w-3.5 h-3.5 text-primary" />
                  <span className="text-sm font-medium text-primary tabular-nums">
                    {tokenBalance ?? '—'}
                  </span>
                </button>
                <Button size="sm" variant="outline" className="gap-1.5 text-xs" onClick={() => setShowTokenShop(true)}>
                  <ShoppingCart className="w-3.5 h-3.5" />
                  Buy tokens
                </Button>
                <Link href="/help" className="text-sm text-muted-foreground hover:text-foreground transition-colors hidden sm:block">
                  Help
                </Link>
                <Link href="/account" className="text-sm text-muted-foreground hover:text-foreground transition-colors hidden sm:block">
                  Auto top-up
                </Link>
                <Link href="/developer" className="text-sm text-muted-foreground hover:text-foreground transition-colors hidden sm:block">
                  API
                </Link>
                <UserButton>
                  <UserButton.MenuItems>
                    <UserButton.Link
                      label="Help"
                      labelIcon={<HelpCircle className="w-4 h-4" />}
                      href="/help"
                    />
                    <UserButton.Link
                      label="Auto Top-up"
                      labelIcon={<Zap className="w-4 h-4" />}
                      href="/account"
                    />
                    <UserButton.Link
                      label="Developer API"
                      labelIcon={<Key className="w-4 h-4" />}
                      href="/developer"
                    />
                  </UserButton.MenuItems>
                  <UserButton.UserProfilePage
                    label="Purchases"
                    url="purchases"
                    labelIcon={<ShoppingBag className="w-4 h-4" />}
                  >
                    <PurchaseHistory />
                  </UserButton.UserProfilePage>
                </UserButton>
              </>
            ) : (
              <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setLocation('/sign-in')}>
                <LogIn className="w-3.5 h-3.5" />
                Sign in
              </Button>
            )}
          </div>
        </div>
      </header>
      {waitingForPayment !== null && !paymentSuccess && (
        <div className="w-full bg-primary/10 border-b border-primary/20 text-primary text-sm text-center py-2.5 px-4">
          ⏳ Payment received — confirming token credit…
        </div>
      )}
      {paymentSuccess && (
        <div className="w-full bg-success/10 border-b border-success/20 text-success text-sm text-center py-2.5 px-4">
          ✅ Tokens confirmed — your balance has been updated.
        </div>
      )}
      <div className="flex-1 flex flex-col items-center justify-center p-4 md:p-8">
        <div className="w-full max-w-5xl mx-auto flex flex-col items-center">

          {/* Title */}
          <motion.div
            layout
            className="mb-8 text-center"
          >
            <h1 className="mt-2 text-[25px] text-[#ff8d01]">
              Convert raster images to clean SVG vectors
            </h1>
          </motion.div>

        <main className="w-full relative">
          <AnimatePresence mode="wait">
            
            {/* UPLOAD STATE — restored SVG after sign-up redirect */}
            {appState === 'upload' && restoredSvg && (
              <motion.div
                key="restored"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="w-full max-w-2xl mx-auto space-y-4"
              >
                <div className="bg-card border-2 border-primary/30 rounded-xl p-6 flex flex-col items-center gap-5">
                  <p className="text-sm text-muted-foreground">Your vectorized SVG — account created</p>
                  <div className="w-full aspect-video checkerboard rounded-lg overflow-hidden flex items-center justify-center bg-black/30">
                    <div
                      className="[&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:w-auto [&>svg]:h-auto pointer-events-none max-w-full max-h-full"
                      dangerouslySetInnerHTML={{ __html: restoredSvg.svgString }}
                    />
                  </div>
                  <div className="flex gap-3 w-full">
                    <Button
                      size="lg"
                      className="flex-1 font-semibold"
                      disabled={isSpending}
                      onClick={() => handleGatedDownload(() => downloadSvg(restoredSvg.svgString, restoredSvg.filename))}
                    >
                      {isSpending
                        ? <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        : <FileDown className="w-4 h-4 mr-2" />}
                      {isSpending ? 'Downloading…' : 'Download SVG'}
                    </Button>
                    <Button
                      size="lg"
                      variant="outline"
                      onClick={() => setRestoredSvg(null)}
                    >
                      <Plus className="w-4 h-4 mr-2" /> New image
                    </Button>
                  </div>
                </div>
              </motion.div>
            )}

            {/* UPLOAD STATE */}
            {appState === 'upload' && !restoredSvg && (
              <motion.div
                key="upload"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95 }}
                transition={{ duration: 0.3 }}
                className="w-full max-w-2xl mx-auto"
              >
                <div 
                  className="border-2 border-dashed border-muted-foreground/30 rounded-xl p-12 flex flex-col items-center justify-center bg-card hover:bg-accent/50 hover:border-primary/50 transition-colors cursor-pointer group"
                  role="button"
                  tabIndex={0}
                  aria-label="Upload image"
                  onDragOver={onDragOver}
                  onDrop={onDrop}
                  onClick={() => fileInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                >
                  <input 
                    type="file" 
                    ref={fileInputRef} 
                    className="hidden" 
                    aria-label="Upload image"
                    accept="image/png, image/jpeg, image/gif, image/webp"
                    onChange={(e) => {
                      if (e.target.files?.[0]) handleFileSelect(e.target.files[0]);
                    }}
                  />
                  <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center mb-6 group-hover:scale-110 transition-transform">
                    <Upload className="w-8 h-8 text-primary" />
                  </div>
                  <h3 className="text-xl font-semibold mb-2 text-center">Drag & drop your image here</h3>
                  <p className="text-muted-foreground mb-6 text-center">or click to browse, or <kbd className="px-1.5 py-0.5 text-xs font-mono rounded bg-background border border-border">Ctrl+V</kbd> to paste</p>
                  <div className="flex gap-2 text-xs text-muted-foreground font-mono">
                    <span className="px-2 py-1 bg-background rounded-md">PNG</span>
                    <span className="px-2 py-1 bg-background rounded-md">JPG</span>
                    <span className="px-2 py-1 bg-background rounded-md">GIF</span>
                    <span className="px-2 py-1 bg-background rounded-md">WEBP</span>
                  </div>
                </div>
              </motion.div>
            )}

            {/* SETTINGS / PROCESSING STATE */}
            {(appState === 'settings' || appState === 'processing') && (
              <motion.div
                key="settings"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.3 }}
                className="w-full max-w-4xl mx-auto grid grid-cols-1 md:grid-cols-2 gap-8"
              >
                {/* Image Preview */}
                <div className="bg-card border border-border rounded-xl p-4 flex flex-col">
                  <div className="flex items-center gap-2 mb-4 text-sm font-medium text-muted-foreground">
                    <ImageIcon className="w-4 h-4" />
                    Original Image
                  </div>
                  <div className="flex-1 bg-black/40 rounded-lg overflow-hidden flex items-center justify-center checkerboard relative min-h-[300px]">
                    {previewUrl && (
                      <img 
                        src={previewUrl} 
                        alt="Preview" 
                        className="max-w-full max-h-full object-contain"
                      />
                    )}
                    {appState === 'processing' && (
                      <div className="absolute inset-0 bg-background/80 backdrop-blur-sm flex flex-col items-center justify-center p-8">
                        <div className="w-full max-w-xs space-y-4">
                          <div className="flex justify-between text-sm font-medium">
                            <span className="flex items-center gap-2">
                              <svg className="w-4 h-4 animate-spin text-primary" viewBox="0 0 24 24" fill="none">
                                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"/>
                              </svg>
                              Processing…
                            </span>
                            <span>{Math.round(progress)}%</span>
                          </div>
                          <Progress value={progress} className="h-2" />
                          <p className="text-xs text-center text-muted-foreground">
                            Tracing paths — this can take a few seconds
                          </p>
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                {/* Settings Panel */}
                <div className="bg-card border border-border rounded-xl p-6 flex flex-col justify-between">
                  <div>
                    <div className="flex items-center gap-2 mb-6">
                      <Settings2 className="w-5 h-5 text-primary" />
                      <h2 className="text-xl font-semibold">Vectorization Settings</h2>
                    </div>

                    {error && (
                      <div className="mb-6 p-4 bg-destructive/10 border border-destructive/20 rounded-lg flex items-start gap-3 text-destructive">
                        <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                        <div className="text-sm">
                          <p className="font-semibold">Error processing image</p>
                          <p className="opacity-90">{error}</p>
                        </div>
                      </div>
                    )}

                    <div className="space-y-8">
                      {/* Palette */}
                      <div className="space-y-3">
                        <Label>Color Palette</Label>
                        <ToggleGroup 
                          type="single" 
                          value={options.palette} 
                          onValueChange={(v) => v && setOptions({...options, palette: v as ColorPalette})}
                          className="justify-start bg-black/20 p-1 rounded-lg"
                          disabled={appState === 'processing'}
                        >
                          <ToggleGroupItem value="color" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Color</ToggleGroupItem>
                          <ToggleGroupItem value="grayscale" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Grayscale</ToggleGroupItem>
                          <ToggleGroupItem value="blackwhite" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">B&W</ToggleGroupItem>
                        </ToggleGroup>
                      </div>

                      {/* Detail */}
                      <div className="space-y-3">
                        <Label>Detail Level</Label>
                        <ToggleGroup 
                          type="single" 
                          value={options.detail} 
                          onValueChange={(v) => v && setOptions({...options, detail: v as DetailLevel})}
                          className="justify-start bg-black/20 p-1 rounded-lg"
                          disabled={appState === 'processing'}
                        >
                          <ToggleGroupItem value="low" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Low</ToggleGroupItem>
                          <ToggleGroupItem value="medium" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Medium</ToggleGroupItem>
                          <ToggleGroupItem value="high" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">High</ToggleGroupItem>
                          <ToggleGroupItem value="ultra" className="flex-1 data-[state=on]:bg-primary data-[state=on]:text-primary-foreground">Ultra</ToggleGroupItem>
                        </ToggleGroup>
                      </div>

                      {/* Colors count */}
                      <div className={`space-y-4 transition-opacity duration-200 ${options.palette === 'blackwhite' ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}>
                        <div className="flex justify-between items-center">
                          <Label>Max Colors: {options.colorCount}</Label>
                        </div>
                        <Slider 
                          value={[options.colorCount]} 
                          min={1} 
                          max={32} 
                          step={1}
                          onValueChange={([val]) => setOptions({...options, colorCount: val})}
                          disabled={appState === 'processing'}
                        />
                      </div>

                      {/* Smoothing */}
                      <div className="flex items-center justify-between p-3 bg-black/20 rounded-lg">
                        <div className="space-y-0.5">
                          <Label>Path Smoothing</Label>
                          <p className="text-xs text-muted-foreground">Applies anti-aliasing to rough edges</p>
                        </div>
                        <Switch 
                          checked={options.smoothingLevel > 0}
                          onCheckedChange={(checked) => setOptions({...options, smoothingLevel: checked ? 50 : 0})}
                          disabled={appState === 'processing'}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-8 pt-6 border-t border-border">
                    <Button 
                      size="lg" 
                      className="w-full text-base font-semibold shadow-[0_0_20px_rgba(79,70,229,0.3)] hover:shadow-[0_0_30px_rgba(79,70,229,0.5)] transition-all"
                      disabled={appState === 'processing'}
                      onClick={handleVectorize}
                    >
                      {appState === 'processing' ? 'Processing...' : 'Vectorize Image'}
                    </Button>
                    <div className="mt-4 flex justify-center">
                      <Button variant="ghost" size="sm" onClick={handleReset} disabled={appState === 'processing'}>
                        Cancel
                      </Button>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {/* RESULT STATE */}
            {appState === 'result' && result && (
              <motion.div
                key="result"
                initial={{ opacity: 0, scale: 0.98 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
                className="w-full space-y-4"
              >
                {/* Zoom toolbar */}
                <div className="flex items-center justify-between bg-card border border-border rounded-xl px-4 py-2">
                  <span className="text-xs text-muted-foreground select-none">
                    Scroll to zoom · Drag to pan
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      className="p-1.5 rounded-md hover:bg-muted transition-colors disabled:opacity-40"
                      onClick={() => changeZoom(zoom / 1.3)}
                      disabled={zoom <= MIN_ZOOM}
                      title="Zoom out"
                    >
                      <ZoomOut className="w-4 h-4" />
                    </button>
                    <span className="text-sm font-mono w-14 text-center tabular-nums">
                      {Math.round(zoom * 100)}%
                    </span>
                    <button
                      className="p-1.5 rounded-md hover:bg-muted transition-colors disabled:opacity-40"
                      onClick={() => changeZoom(zoom * 1.3)}
                      disabled={zoom >= MAX_ZOOM}
                      title="Zoom in"
                    >
                      <ZoomIn className="w-4 h-4" />
                    </button>
                    <div className="w-px h-4 bg-border mx-1" />
                    <button
                      className="p-1.5 rounded-md hover:bg-muted transition-colors disabled:opacity-40"
                      onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
                      disabled={zoom === 1}
                      title="Reset zoom"
                    >
                      <Maximize2 className="w-4 h-4" />
                    </button>
                    <div className="w-px h-4 bg-border mx-1" />
                    <button
                      className={`p-1.5 rounded-md transition-colors ${svgInverted ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                      onClick={() => setSvgInverted(v => !v)}
                      title="Invert SVG colours"
                    >
                      <SunMoon className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  {/* Original */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-muted-foreground">Original Raster</Label>
                      <span className="text-xs font-mono text-muted-foreground bg-secondary px-2 py-1 rounded">
                        {result.originalSizeKb} KB
                      </span>
                    </div>
                    <div
                      className="bg-card border border-border rounded-xl aspect-square md:aspect-video checkerboard overflow-hidden flex items-center justify-center relative select-none"
                      style={{ cursor: zoom > 1 ? 'grab' : 'default' }}
                      onWheel={onWheel}
                      onMouseDown={onMouseDown}
                      onMouseMove={onMouseMove}
                      onMouseUp={onMouseUp}
                      onMouseLeave={onMouseUp}
                    >
                      <div
                        style={{
                          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                          transformOrigin: 'center center',
                          transition: isPanning.current ? 'none' : 'transform 0.05s ease-out',
                          willChange: 'transform',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                        }}
                      >
                        <img
                          src={result.originalUrl}
                          alt="Original"
                          className="max-w-full max-h-full object-contain pointer-events-none"
                          draggable={false}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Vector SVG */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-primary font-semibold flex items-center gap-2">
                        <Wand2 className="w-4 h-4" /> Vector SVG
                      </Label>
                      <span className="text-xs font-mono text-primary bg-primary/10 px-2 py-1 rounded">
                        {result.svgSizeKb} KB
                      </span>
                    </div>
                    <div
                      className="bg-card border-2 border-primary/30 rounded-xl aspect-square md:aspect-video checkerboard overflow-hidden flex items-center justify-center relative select-none"
                      style={{ cursor: zoom > 1 ? 'grab' : 'default' }}
                      onWheel={onWheel}
                      onMouseDown={onMouseDown}
                      onMouseMove={onMouseMove}
                      onMouseUp={onMouseUp}
                      onMouseLeave={onMouseUp}
                    >
                      <div
                        style={{
                          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                          transformOrigin: 'center center',
                          transition: isPanning.current ? 'none' : 'transform 0.05s ease-out',
                          willChange: 'transform',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: '100%',
                          height: '100%',
                          filter: svgInverted ? 'invert(1)' : undefined,
                        }}
                        className="[&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:w-auto [&>svg]:h-auto pointer-events-none"
                        dangerouslySetInnerHTML={{ __html: result.svgString }}
                      />
                    </div>
                  </div>
                </div>

                {/* Post-process smoothing slider */}
                <div className="bg-card border border-border rounded-xl px-5 py-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <Label className="text-sm">Path Smoothing</Label>
                    <div className="flex items-center gap-2">
                      {isRetracing && (
                        <svg className="w-3.5 h-3.5 animate-spin text-primary" viewBox="0 0 24 24" fill="none">
                          <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"/>
                          <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v4a4 4 0 00-4 4H4z"/>
                        </svg>
                      )}
                      <span className="text-xs font-mono text-muted-foreground w-8 text-right">{resultSmoothing}%</span>
                    </div>
                  </div>
                  <Slider
                    value={[resultSmoothing]}
                    min={0}
                    max={100}
                    step={5}
                    onValueChange={([val]) => onSmoothingSliderChange(val)}
                    disabled={isRetracing}
                  />
                  <div className="flex justify-between text-xs text-muted-foreground">
                    <span>Sharp</span>
                    <span>Smooth</span>
                  </div>
                </div>

                {/* Actions */}
                <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-6 mt-2 border-t border-border/50">
                  <div className="flex w-full sm:w-auto">
                    <Button
                      size="lg"
                      className="flex-1 sm:flex-none sm:min-w-[180px] text-base font-semibold rounded-r-none border-r border-primary-border/40"
                      onClick={() => { const svg = svgInverted ? svgWithInvert(result.svgString) : result.svgString; handleGatedDownload(() => downloadSvg(svg, result.originalFile.name), svg, result.originalFile.name); }}
                      disabled={isSpending}
                    >
                      {isSpending
                        ? <Loader2 className="w-5 h-5 mr-2 animate-spin" />
                        : <FileDown className="w-5 h-5 mr-2" />}
                      {isSpending ? 'Downloading…' : 'Download SVG'}
                    </Button>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button size="lg" className="rounded-l-none px-3 text-base font-semibold">
                          <ChevronDown className="w-4 h-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-52">
                        <DropdownMenuItem onClick={() => { const svg = svgInverted ? svgWithInvert(result.svgString) : result.svgString; handleGatedDownload(() => downloadSvg(svg, result.originalFile.name), svg, result.originalFile.name); }}>
                          <FileDown className="w-4 h-4 mr-2" />
                          Download .svg file
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={() => handleGatedCopy(svgInverted ? svgWithInvert(result.svgString) : result.svgString)}>
                          <Code className="w-4 h-4 mr-2" />
                          Copy SVG code
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <Button
                    variant="secondary"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={handleTryAgain}
                  >
                    <RotateCcw className="w-4 h-4 mr-2" />
                    Tweak Settings
                  </Button>
                  <Button
                    variant="ghost"
                    size="lg"
                    className="w-full sm:w-auto"
                    onClick={handleReset}
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    New Image
                  </Button>
                </div>
              </motion.div>
            )}

          </AnimatePresence>
        </main>
      </div>
    </div>{/* /flex-1 center */}
      {/* ── Google review banner ───────────────────────────────────────── */}
      {showReviewBanner && (
        <div className="fixed bottom-4 inset-x-4 md:inset-x-auto md:right-4 md:left-auto md:w-[22rem] z-50 bg-card border border-border shadow-2xl rounded-xl p-4 space-y-3 animate-in slide-in-from-bottom-4 fade-in duration-300">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <Star className="w-4 h-4 text-primary fill-primary" />
              Enjoying VectorFree?
            </div>
            <button
              className="text-muted-foreground hover:text-foreground transition-colors text-lg leading-none"
              onClick={() => setShowReviewBanner(false)}
              aria-label="Dismiss"
            >
              ×
            </button>
          </div>
          {!reviewClaimUsed ? (
            <>
              <p className="text-sm text-muted-foreground">
                Leave us a Google review and earn{' '}
                <strong className="text-foreground">3 free tokens</strong>.
              </p>
              <Button
                size="sm"
                className="w-full gap-1.5"
                onClick={() => {
                  const url = import.meta.env.VITE_GOOGLE_REVIEW_URL as string | undefined;
                  if (url) window.open(url, '_blank', 'noopener');
                  setShowReviewBanner(false);
                  setReviewPending(true);
                }}
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Leave a review &amp; claim tokens
              </Button>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Thanks for your support! Keep creating amazing vectors. ✨
            </p>
          )}
        </div>
      )}
      {/* ── Image crop modal ───────────────────────────────────────────── */}
      {cropPending && (
        <CropModal
          imageUrl={cropPending.url}
          originalFile={cropPending.file}
          onCrop={(croppedFile) => {
            URL.revokeObjectURL(cropPending.url);
            setCropPending(null);
            applyFile(croppedFile);
          }}
          onSkip={() => {
            URL.revokeObjectURL(cropPending.url);
            setCropPending(null);
            applyFile(cropPending.file);
          }}
          onClose={() => {
            URL.revokeObjectURL(cropPending.url);
            setCropPending(null);
          }}
        />
      )}

      {/* ── Token spent burst animation ────────────────────────────────── */}
      {burstKey > 0 && <TokenSpentBurst key={burstKey} anchorRef={tokenPillRef} />}

      {/* ── Review reward confetti ─────────────────────────────────────── */}
      <ReviewReward
        pending={reviewPending}
        open={showReviewReward}
        onConfirm={async () => {
          await claimReview();
          setReviewPending(false);
          setShowReviewReward(true);
        }}
        onClose={() => setShowReviewReward(false)}
        reviewUrl={import.meta.env.VITE_GOOGLE_REVIEW_URL as string | undefined}
      />

      {/* ── Token shop dialog ──────────────────────────────────────────── */}
      <Dialog open={showTokenShop} onOpenChange={setShowTokenShop}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Coins className="w-5 h-5 text-primary" />
              Get More Tokens
            </DialogTitle>
            <DialogDescription>
              Each SVG download costs 1 token. You currently have{' '}
              <strong className="text-foreground">{tokenBalance ?? 0}</strong>{' '}
              {tokenBalance === 1 ? 'token' : 'tokens'}.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 pt-2">
            {/* Small pack */}
            <button
              className="w-full flex items-center justify-between p-4 rounded-lg border border-border hover:border-primary/50 hover:bg-primary/5 transition-colors text-left disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={() => handleCheckout('small')}
              disabled={!!isCheckingOut}
            >
              <div>
                <p className="font-semibold text-sm">5 Tokens</p>
                <p className="text-xs text-muted-foreground mt-0.5">5 image downloads</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="text-right">
                  <p className="font-bold text-primary text-lg leading-none">$4</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">$0.80 / token</p>
                </div>
                {isCheckingOut === 'small' && (
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                )}
              </div>
            </button>

            {/* Large pack */}
            <button
              className="w-full flex items-center justify-between p-4 rounded-lg border-2 border-primary/40 bg-primary/5 hover:border-primary/70 hover:bg-primary/10 transition-colors text-left relative disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={() => handleCheckout('large')}
              disabled={!!isCheckingOut}
            >
              <span className="absolute -top-2.5 right-3 text-[11px] bg-primary text-primary-foreground font-semibold px-2 py-0.5 rounded-full">
                Best value
              </span>
              <div>
                <p className="font-semibold text-sm">12 Tokens</p>
                <p className="text-xs text-muted-foreground mt-0.5">12 image downloads</p>
              </div>
              <div className="flex items-center gap-2">
                <div className="text-right">
                  <p className="font-bold text-primary text-lg leading-none">$8</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">$0.67 / token</p>
                </div>
                {isCheckingOut === 'large' && (
                  <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />
                )}
              </div>
            </button>

            {/* Free option: Google review */}
            {!reviewClaimUsed && (
              <>
                <div className="relative flex items-center gap-2 py-1">
                  <div className="flex-1 h-px bg-border" />
                  <span className="text-xs text-muted-foreground">or get tokens free</span>
                  <div className="flex-1 h-px bg-border" />
                </div>
                <button
                  className="w-full flex items-center justify-between p-4 rounded-lg border border-border hover:border-primary/50 hover:bg-primary/5 transition-colors text-left"
                  onClick={() => {
                    const url = import.meta.env.VITE_GOOGLE_REVIEW_URL as string | undefined;
                    if (url) window.open(url, '_blank', 'noopener');
                    setShowTokenShop(false);
                    setReviewPending(true);
                  }}
                >
                  <div>
                    <p className="font-semibold text-sm flex items-center gap-1.5">
                      <Star className="w-3.5 h-3.5 text-primary fill-primary" />
                      Leave a Google review
                    </p>
                    <p className="text-xs text-muted-foreground mt-0.5">Earn 3 free tokens instantly</p>
                  </div>
                  <div className="text-right">
                    <p className="font-bold text-primary text-lg leading-none">Free</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">3 tokens</p>
                  </div>
                </button>
              </>
            )}

            <p className="text-xs text-muted-foreground text-center pt-1">
              Secured by Stripe · No subscription · Pay as you go
            </p>
          </div>
        </DialogContent>
      </Dialog>
      {/* ── Blog / Learn more footer ───────────────────────────────────── */}
      <footer className="w-full border-t border-border/40 mt-8 py-10 bg-background/50">
        <div className="max-w-5xl mx-auto px-4 md:px-8">
          <div className="flex flex-col md:flex-row md:items-start gap-8">
            <div className="flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Learn</p>
              <ul className="space-y-2 text-sm">
                <li><Link href="/blog/how-to-convert-png-to-svg" className="text-muted-foreground hover:text-foreground transition-colors">How to convert PNG to SVG</Link></li>
                <li><Link href="/blog/svg-vs-png-for-logos" className="text-muted-foreground hover:text-foreground transition-colors">SVG vs PNG for logos</Link></li>
                <li><Link href="/blog/how-to-vectorize-a-logo" className="text-muted-foreground hover:text-foreground transition-colors">How to vectorize a logo</Link></li>
                <li><Link href="/blog" className="text-primary hover:text-primary/80 transition-colors font-medium">View all guides →</Link></li>
              </ul>
            </div>
            <div className="flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Resources</p>
              <ul className="space-y-2 text-sm">
                <li><Link href="/blog/what-is-image-vectorization" className="text-muted-foreground hover:text-foreground transition-colors">What is image vectorization?</Link></li>
                <li><Link href="/blog/color-vs-blackwhite-vectorization" className="text-muted-foreground hover:text-foreground transition-colors">Color vs B&W vectorization</Link></li>
                <li><Link href="/blog/use-svg-in-canva-figma" className="text-muted-foreground hover:text-foreground transition-colors">Use SVG in Canva & Figma</Link></li>
              </ul>
            </div>
            <div className="flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">About</p>
              <p className="text-sm text-muted-foreground leading-relaxed">
                Free browser-based image vectorizer. Convert raster images to clean SVG vectors using open-source path-tracing technology.
              </p>
            </div>
          </div>
          <div className="mt-8 pt-6 border-t border-border/40 text-xs text-muted-foreground/60 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span>© {new Date().getFullYear()} VectorFree. Free online image to SVG converter.</span>
            <span>Powered by Potrace · No data stored · SVGs downloaded instantly</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
