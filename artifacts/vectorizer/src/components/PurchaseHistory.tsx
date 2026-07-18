import { useEffect, useState } from 'react';
import { useAuth } from '@clerk/react';
import { ShoppingBag, Loader2, PackageCheck } from 'lucide-react';

const BASE_URL = import.meta.env.BASE_URL.replace(/\/$/, '');

interface Purchase {
  id: string;
  amount_total: number | null;
  currency: string | null;
  created: number;
  metadata: { pack?: string; tokenCount?: string } | null;
}

export function PurchaseHistory() {
  const { getToken } = useAuth();
  const [purchases, setPurchases] = useState<Purchase[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getToken();
        const res = await fetch(`${BASE_URL}/api/purchases`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) throw new Error('Failed to load');
        const data = await res.json();
        if (!cancelled) setPurchases(data.purchases);
      } catch {
        if (!cancelled) setError('Could not load purchase history.');
      }
    })();
    return () => { cancelled = true; };
  }, [getToken]);

  if (error) {
    return <p className="p-6 text-sm" style={{ color: '#f87171' }}>{error}</p>;
  }

  if (!purchases) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '3rem' }}>
        <Loader2 style={{ width: 20, height: 20, color: '#9ca3af', animation: 'spin 1s linear infinite' }} />
      </div>
    );
  }

  if (purchases.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem', padding: '4rem 0', color: '#9ca3af' }}>
        <ShoppingBag style={{ width: 32, height: 32 }} />
        <p style={{ fontSize: '0.875rem' }}>No purchases yet.</p>
      </div>
    );
  }

  return (
    <div>
      <h2 style={{ fontSize: '1.25rem', fontWeight: 700, marginBottom: '1rem' }}>Purchase history</h2>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem' }}>
        {purchases.map((p) => {
          const date = new Date(p.created * 1000).toLocaleDateString(undefined, {
            year: 'numeric', month: 'short', day: 'numeric',
          });
          const tokens = p.metadata?.tokenCount ?? '?';
          const amount = p.amount_total != null ? (p.amount_total / 100).toFixed(2) : '—';
          const currency = p.currency?.toUpperCase() ?? 'USD';

          return (
            <div
              key={p.id}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: '0.75rem 1rem',
                borderRadius: '0.5rem',
                transition: 'background 0.15s',
              }}
              onMouseEnter={e => (e.currentTarget.style.background = 'rgba(255,255,255,0.06)')}
              onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                <PackageCheck style={{ width: 16, height: 16, color: '#fb923c', flexShrink: 0 }} />
                <div>
                  <p style={{ fontSize: '0.875rem', fontWeight: 500 }}>{tokens} tokens</p>
                  <p style={{ fontSize: '0.75rem', color: '#9ca3af' }}>{date}</p>
                </div>
              </div>
              <span style={{ fontSize: '0.875rem', color: '#d1d5db' }}>
                {currency} {amount}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
