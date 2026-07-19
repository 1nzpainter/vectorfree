/**
 * Account Settings page — payment method management and auto top-up config.
 *
 * Route: /account
 */
import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@clerk/react';
import { useLocation, Link } from 'wouter';
import { loadStripe } from '@stripe/stripe-js';
import {
  Elements,
  CardElement,
  useStripe,
  useElements,
} from '@stripe/react-stripe-js';
import { Seo } from '@/components/seo';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useToast } from '@/hooks/use-toast';
import {
  CreditCard,
  Trash2,
  Loader2,
  ArrowLeft,
  Zap,
  ShieldCheck,
  History,
  CheckCircle2,
  XCircle,
  AlertTriangle,
} from 'lucide-react';

const BASE_URL = import.meta.env.BASE_URL.replace(/\/$/, '');

const stripePromise = loadStripe(
  (import.meta.env.VITE_STRIPE_PUBLISHABLE_KEY as string | undefined) ?? '',
);

// ── Types ────────────────────────────────────────────────────────────────────

interface BillingSettings {
  paymentMethod: { brand: string; last4: string } | null;
  autoTopupEnabled: boolean;
  autoTopupThreshold: number | null;
  autoTopupAmount: number | null;
  monthlySpendCapCents: number | null;
  monthlyAutoSpentCents: number;
}

interface TopupEvent {
  id: number;
  amountCents: number;
  tokensAdded: number;
  status: string;
  stripePaymentIntentId: string | null;
  errorMessage: string | null;
  createdAt: string;
}

// ── Auth fetch helper ─────────────────────────────────────────────────────────

function useAuthFetch() {
  const { getToken } = useAuth();
  return useCallback(
    async (url: string, opts: RequestInit = {}) => {
      const token = await getToken();
      return fetch(url, {
        ...opts,
        headers: {
          ...(opts.headers as Record<string, string> | undefined ?? {}),
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
      });
    },
    [getToken],
  );
}

// ── Card setup form (rendered inside <Elements>) ──────────────────────────────

function CardSetupForm({
  onSuccess,
  onCancel,
}: {
  onSuccess: (pm: { brand: string; last4: string }) => void;
  onCancel: () => void;
}) {
  const stripe = useStripe();
  const elements = useElements();
  const authFetch = useAuthFetch();
  const { toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [cardReady, setCardReady] = useState(false);

  const cardStyle = {
    style: {
      base: {
        color: '#f0f0ff',
        fontFamily: 'Inter, sans-serif',
        fontSize: '15px',
        '::placeholder': { color: '#6b6b9a' },
        iconColor: '#ff8d00',
      },
      invalid: { color: '#f87171' },
    },
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe || !elements) return;

    const cardElement = elements.getElement(CardElement);
    if (!cardElement) return;

    setSaving(true);
    try {
      // Get SetupIntent client secret from backend
      const siRes = await authFetch(`${BASE_URL}/api/billing/setup-intent`, {
        method: 'POST',
      });
      if (!siRes.ok) throw new Error('Failed to initiate card setup');
      const { clientSecret, setupIntentId } = await siRes.json() as {
        clientSecret: string;
        setupIntentId: string;
      };

      // Confirm card setup with Stripe.js
      const { error } = await stripe.confirmCardSetup(clientSecret, {
        payment_method: { card: cardElement },
      });
      if (error) throw new Error(error.message ?? 'Card setup failed');

      // Tell backend to save the payment method
      const confirmRes = await authFetch(`${BASE_URL}/api/billing/confirm-setup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupIntentId }),
      });
      if (!confirmRes.ok) throw new Error('Failed to save card');
      const { paymentMethod } = await confirmRes.json() as {
        paymentMethod: { brand: string; last4: string } | null;
      };

      if (paymentMethod) {
        onSuccess(paymentMethod);
      }
      toast({ title: 'Card saved', description: 'Your payment method has been saved.' });
    } catch (err: any) {
      toast({
        title: 'Setup failed',
        description: err.message ?? 'Unable to save card. Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div
        className="rounded-md border border-border/60 px-4 py-3"
        style={{ background: '#1e1e3c' }}
      >
        <CardElement options={cardStyle} onChange={(e) => setCardReady(e.complete)} />
      </div>
      <div className="flex gap-2">
        <Button type="submit" disabled={!stripe || saving || !cardReady} size="sm">
          {saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
          Save card
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

// ── Status badge ──────────────────────────────────────────────────────────────

function StatusBadge({ status }: { status: string }) {
  if (status === 'success') {
    return (
      <span className="inline-flex items-center gap-1 text-green-400 text-xs font-medium">
        <CheckCircle2 className="w-3.5 h-3.5" /> Succeeded
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-red-400 text-xs font-medium">
        <XCircle className="w-3.5 h-3.5" /> Failed
      </span>
    );
  }
  if (status === 'cap_reached') {
    return (
      <span className="inline-flex items-center gap-1 text-amber-400 text-xs font-medium">
        <AlertTriangle className="w-3.5 h-3.5" /> Cap reached
      </span>
    );
  }
  return <span className="text-xs text-muted-foreground">{status}</span>;
}

// ── Card brand logo ───────────────────────────────────────────────────────────

function brandLabel(brand: string) {
  const map: Record<string, string> = {
    visa: 'Visa',
    mastercard: 'Mastercard',
    amex: 'American Express',
    discover: 'Discover',
    jcb: 'JCB',
    unionpay: 'UnionPay',
    diners: 'Diners Club',
  };
  return map[brand.toLowerCase()] ?? brand;
}

// ── Main page ─────────────────────────────────────────────────────────────────

export function AccountPage() {
  const { isSignedIn, isLoaded } = useAuth();
  const [, setLocation] = useLocation();
  const authFetch = useAuthFetch();
  const { toast } = useToast();

  const [settings, setSettings] = useState<BillingSettings | null>(null);
  const [events, setEvents] = useState<TopupEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCardForm, setShowCardForm] = useState(false);
  const [removingCard, setRemovingCard] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Form state (initialized from API)
  const [autoTopupEnabled, setAutoTopupEnabled] = useState(false);
  const [autoTopupThreshold, setAutoTopupThreshold] = useState(1);
  const [autoTopupAmount, setAutoTopupAmount] = useState<5 | 12>(5);
  const [monthlyCapDollars, setMonthlyCapDollars] = useState('');

  // Redirect unauthenticated users
  useEffect(() => {
    if (isLoaded && !isSignedIn) setLocation('/sign-in');
  }, [isLoaded, isSignedIn, setLocation]);

  // Load settings + history
  useEffect(() => {
    if (!isSignedIn) return;
    let cancelled = false;

    (async () => {
      try {
        const [settingsRes, eventsRes] = await Promise.all([
          authFetch(`${BASE_URL}/api/billing/settings`),
          authFetch(`${BASE_URL}/api/billing/auto-topup-events`),
        ]);

        if (!settingsRes.ok || !eventsRes.ok) throw new Error('Failed to load');

        const s = await settingsRes.json() as BillingSettings;
        const e = await eventsRes.json() as { events: TopupEvent[] };

        if (!cancelled) {
          setSettings(s);
          setEvents(e.events);
          setAutoTopupEnabled(s.autoTopupEnabled);
          setAutoTopupThreshold(s.autoTopupThreshold ?? 1);
          setAutoTopupAmount((s.autoTopupAmount as 5 | 12) ?? 5);
          setMonthlyCapDollars(
            s.monthlySpendCapCents != null
              ? (s.monthlySpendCapCents / 100).toFixed(0)
              : '',
          );
        }
      } catch {
        if (!cancelled) toast({ title: 'Failed to load settings', variant: 'destructive' });
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => { cancelled = true; };
  }, [isSignedIn]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleCardSaved = (pm: { brand: string; last4: string }) => {
    setSettings((prev) => prev ? { ...prev, paymentMethod: pm } : prev);
    setShowCardForm(false);
  };

  const handleRemoveCard = async () => {
    if (!confirm('Remove your saved card? Auto top-up will be disabled.')) return;
    setRemovingCard(true);
    try {
      const res = await authFetch(`${BASE_URL}/api/billing/payment-method`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Failed to remove card');
      setSettings((prev) => prev ? { ...prev, paymentMethod: null } : prev);
      setAutoTopupEnabled(false);
      toast({ title: 'Card removed', description: 'Your payment method has been removed.' });
    } catch {
      toast({ title: 'Failed to remove card', variant: 'destructive' });
    } finally {
      setRemovingCard(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      const capCents = monthlyCapDollars.trim()
        ? Math.round(parseFloat(monthlyCapDollars) * 100)
        : null;

      const res = await authFetch(`${BASE_URL}/api/billing/settings`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          autoTopupEnabled,
          autoTopupThreshold,
          autoTopupAmount,
          monthlySpendCapCents: capCents,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Failed to save');

      setSettings((prev) =>
        prev
          ? {
              ...prev,
              autoTopupEnabled,
              autoTopupThreshold,
              autoTopupAmount,
              monthlySpendCapCents: capCents,
            }
          : prev,
      );
      toast({ title: 'Settings saved' });
    } catch (err: any) {
      toast({
        title: 'Save failed',
        description: err.message ?? 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setSavingSettings(false);
    }
  };

  if (!isLoaded || loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="w-6 h-6 text-primary animate-spin" />
      </div>
    );
  }

  const hasCard = !!settings?.paymentMethod;
  const monthlySpentDollars =
    settings?.monthlyAutoSpentCents != null
      ? (settings.monthlyAutoSpentCents / 100).toFixed(2)
      : '0.00';

  return (
    <>
      <Seo title="Account Settings — VectorFree" />
      <div className="min-h-screen bg-background text-foreground">
        {/* Header */}
        <header className="sticky top-0 z-50 border-b border-border/40 bg-background/90 backdrop-blur-sm">
          <div className="max-w-2xl mx-auto px-4 py-3 flex items-center gap-3">
            <Link href="/" className="text-muted-foreground hover:text-foreground transition-colors">
              <ArrowLeft className="w-4 h-4" />
            </Link>
            <h1 className="text-base font-semibold">Account Settings</h1>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-4 py-8 space-y-8">

          {/* ── Payment Method ───────────────────────────────────────────── */}
          <section
            className="rounded-xl border border-border/50 p-6 space-y-4"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            <div className="flex items-center gap-2 mb-1">
              <CreditCard className="w-4 h-4 text-primary" />
              <h2 className="font-semibold text-sm uppercase tracking-wide text-muted-foreground">
                Payment Method
              </h2>
            </div>

            {hasCard ? (
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <ShieldCheck className="w-5 h-5 text-green-400 flex-shrink-0" />
                  <div>
                    <p className="text-sm font-medium">
                      {brandLabel(settings!.paymentMethod!.brand)} ····{' '}
                      {settings!.paymentMethod!.last4}
                    </p>
                    <p className="text-xs text-muted-foreground">Saved for auto top-up</p>
                  </div>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-red-400 hover:text-red-300 hover:bg-red-400/10"
                  onClick={handleRemoveCard}
                  disabled={removingCard}
                >
                  {removingCard ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Trash2 className="w-4 h-4" />
                  )}
                  <span className="ml-1.5 hidden sm:inline">Remove</span>
                </Button>
              </div>
            ) : (
              <>
                {!showCardForm && (
                  <div className="flex flex-col gap-3">
                    <p className="text-sm text-muted-foreground">
                      Save a card to enable automatic token top-ups.
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-fit"
                      onClick={() => setShowCardForm(true)}
                    >
                      <CreditCard className="w-4 h-4 mr-1.5" />
                      Add payment method
                    </Button>
                  </div>
                )}
                {showCardForm && (
                  <Elements stripe={stripePromise}>
                    <CardSetupForm
                      onSuccess={handleCardSaved}
                      onCancel={() => setShowCardForm(false)}
                    />
                  </Elements>
                )}
              </>
            )}
          </section>

          {/* ── Auto Top-up Settings ─────────────────────────────────────── */}
          <section
            className="rounded-xl border border-border/50 p-6 space-y-5"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            <div className="flex items-center gap-2 mb-1">
              <Zap className="w-4 h-4 text-primary" />
              <h2 className="font-semibold text-sm uppercase tracking-wide text-muted-foreground">
                Auto Top-up
              </h2>
            </div>

            {/* Enable toggle */}
            <div className="flex items-center justify-between">
              <div>
                <Label htmlFor="auto-topup-toggle" className="text-sm font-medium">
                  Enable auto top-up
                </Label>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Automatically refill your balance when it runs low.
                </p>
              </div>
              <Switch
                id="auto-topup-toggle"
                checked={autoTopupEnabled}
                onCheckedChange={(v) => {
                  if (v && !hasCard) {
                    toast({
                      title: 'Add a payment method first',
                      description: 'You need a saved card to enable auto top-up.',
                      variant: 'destructive',
                    });
                    return;
                  }
                  setAutoTopupEnabled(v);
                }}
                disabled={!hasCard}
              />
            </div>

            <div
              className={`space-y-4 transition-opacity duration-200 ${!autoTopupEnabled ? 'opacity-70 pointer-events-none' : ''}`}
            >
              {/* Threshold */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex-1">
                  <Label className="text-sm font-medium">Trigger threshold</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Top up when balance drops to or below this many tokens.
                  </p>
                </div>
                <Select
                  value={String(autoTopupThreshold)}
                  onValueChange={(v) => setAutoTopupThreshold(Number(v))}
                >
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {[0, 1, 2, 3, 5].map((n) => (
                      <SelectItem key={n} value={String(n)}>
                        {n} token{n !== 1 ? 's' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {/* Top-up amount */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex-1">
                  <Label className="text-sm font-medium">Top-up amount</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    How many tokens to purchase each time.
                  </p>
                </div>
                <Select
                  value={String(autoTopupAmount)}
                  onValueChange={(v) => setAutoTopupAmount(Number(v) as 5 | 12)}
                >
                  <SelectTrigger className="w-28">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5 tokens</SelectItem>
                    <SelectItem value="12">12 tokens</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {/* Monthly cap */}
              <div className="flex items-center justify-between gap-4">
                <div className="flex-1">
                  <Label htmlFor="monthly-cap" className="text-sm font-medium">
                    Monthly spending cap
                  </Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Auto top-ups stop when this dollar limit is reached in a calendar month.
                    Leave blank for no cap.
                  </p>
                </div>
                <div className="relative w-28">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground text-sm">
                    $
                  </span>
                  <input
                    id="monthly-cap"
                    type="number"
                    min={0}
                    step={1}
                    placeholder="None"
                    value={monthlyCapDollars}
                    onChange={(e) => setMonthlyCapDollars(e.target.value)}
                    className="w-full rounded-md border border-input bg-transparent pl-7 pr-3 py-2 text-sm text-right
                               focus:outline-none focus:ring-1 focus:ring-primary/60"
                  />
                </div>
              </div>
            </div>

            {/* Monthly spend tracker */}
            {settings && (
              <div className="text-xs text-muted-foreground pt-2 border-t border-border/30">
                Spent this month via auto top-up:{' '}
                <span className="font-medium text-foreground">${monthlySpentDollars}</span>
                {settings.monthlySpendCapCents != null && (
                  <>
                    {' '}/ ${(settings.monthlySpendCapCents / 100).toFixed(0)} cap
                  </>
                )}
              </div>
            )}

            <Button
              onClick={handleSaveSettings}
              disabled={savingSettings}
              size="sm"
              className="w-fit"
            >
              {savingSettings ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}
              Save settings
            </Button>
          </section>

          {/* ── Top-up History ───────────────────────────────────────────── */}
          <section
            className="rounded-xl border border-border/50 p-6"
            style={{ background: 'rgba(255,255,255,0.03)' }}
          >
            <div className="flex items-center gap-2 mb-4">
              <History className="w-4 h-4 text-primary" />
              <h2 className="font-semibold text-sm uppercase tracking-wide text-muted-foreground">
                Auto Top-up History
              </h2>
            </div>

            {events.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No auto top-ups yet.
              </p>
            ) : (
              <div className="divide-y divide-border/30">
                {events.map((ev) => {
                  const date = new Date(ev.createdAt).toLocaleDateString(undefined, {
                    year: 'numeric',
                    month: 'short',
                    day: 'numeric',
                  });
                  const amount =
                    ev.amountCents > 0 ? `$${(ev.amountCents / 100).toFixed(2)}` : '—';

                  return (
                    <div
                      key={ev.id}
                      className="flex items-center justify-between py-3 text-sm"
                    >
                      <div className="flex flex-col gap-0.5">
                        <StatusBadge status={ev.status} />
                        <span className="text-xs text-muted-foreground">{date}</span>
                      </div>
                      <div className="text-right">
                        {ev.tokensAdded > 0 && (
                          <p className="font-medium">+{ev.tokensAdded} tokens</p>
                        )}
                        <p className="text-xs text-muted-foreground">{amount}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </main>
      </div>
    </>
  );
}
