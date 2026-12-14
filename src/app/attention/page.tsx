'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import type { CurrencyCode } from '@/lib/api/contract';
import { Badge, Button, Chip, cx, EmptyState, PageHeader, Skeleton, Stat } from '@/components/ui';
import { ProductThumb } from '@/components/ProductThumb';
import { expiringBatches, lowStock } from '@/lib/domain/attention';
import { expiryLabel, localDate } from '@/lib/domain/dates';
import { formatMoney } from '@/lib/domain/money';
import { formatInBestUnit } from '@/lib/domain/units';
import { useCan, useLocalView, useSession } from '@/lib/hooks';

/** FE-14 Expiring & running low: /attention/?tab=expiring|low. Reads the on-phone view, so works offline. */
export default function AttentionPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

const WINDOWS = [
  { days: -1, label: 'Expired' },
  { days: 3, label: '3 days' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
];

function Inner() {
  const params = useSearchParams();
  const [tab, setTab] = useState<'expiring' | 'low'>(params.get('tab') === 'low' ? 'low' : 'expiring');
  const [within, setWithin] = useState(7);
  const view = useLocalView();
  const canCost = useCan('viewCost');
  const canDeliver = useCan('recordDelivery');
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';
  const today = localDate();

  const expiring = useMemo(() => (view ? expiringBatches(view.products, view.batches, today, within) : []), [view, today, within]);
  const low = useMemo(() => (view ? lowStock(view.products, view.levels) : []), [view]);
  const expiringValue = expiring.reduce((t, x) => t + (x.valueMinor ?? 0), 0);
  const expiredCount = expiring.filter((x) => x.daysLeft < 0).length;

  return (
    <div className="space-y-4">
      <PageHeader title="Needs attention" back="/" />
      <div className="grid grid-cols-2 gap-2 lg:max-w-md" role="tablist">
        <Chip role="tab" aria-selected={tab === 'expiring'} active={tab === 'expiring'} onClick={() => setTab('expiring')} className="min-h-tap">Expiring</Chip>
        <Chip role="tab" aria-selected={tab === 'low'} active={tab === 'low'} onClick={() => setTab('low')} className="min-h-tap" data-testid="tab-low">Running low{view ? ` (${low.length})` : ''}</Chip>
      </div>

      {!view ? (
        <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
      ) : tab === 'expiring' ? (
        <>
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
            {WINDOWS.map((w) => <Chip key={w.days} active={within === w.days} onClick={() => setWithin(w.days)}>{w.label}</Chip>)}
          </div>
          {expiring.length > 0 && (
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <Stat label={within < 0 ? 'Expired' : 'Deliveries'} value={expiring.length} tone={expiredCount ? 'danger' : 'warn'} sub={expiredCount && within >= 0 ? `${expiredCount} already expired` : undefined} />
              {canCost && <Stat label="Worth" value={formatMoney(expiringValue, currency)} sub="at cost price" />}
            </div>
          )}
          {expiring.length === 0 ? (
            <EmptyState title={within < 0 ? 'Nothing has expired' : `Nothing expiring in ${within} days`} body="Add expiry dates when you record a delivery, and they will show here." />
          ) : (
            <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3" data-testid="expiring-list">
              {expiring.map(({ batch, product, daysLeft, valueMinor }) => {
                const lab = expiryLabel(batch.expiryDate, today);
                return (
                  <li key={batch.id} className={cx('rounded-xl2 border bg-white p-3', daysLeft < 0 ? 'border-danger-600/40' : daysLeft <= 3 ? 'border-warn-600/40' : 'border-line')}>
                    <div className="flex items-center gap-3">
                      <ProductThumb p={product} size={40} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{product.name}</p>
                        <p className="text-sm tabular-nums text-ink-soft">
                          {formatInBestUnit(batch.qtyRemainingBase, product.units)} left
                          {canCost && valueMinor != null && <span className="text-ink-faint"> · {formatMoney(valueMinor, currency)}</span>}
                        </p>
                      </div>
                      {lab && <Badge tone={lab.tone}>{lab.text}</Badge>}
                    </div>
                    <div className="mt-2 flex gap-2">
                      {daysLeft >= 0 && <Link href="/sale/" className="flex-1"><Button size="sm" variant="secondary" block>Sell first</Button></Link>}
                      <Link href={`/spoilage/?product=${product.id}&reason=${daysLeft < 0 ? 'expired' : 'spoiled'}`} className="flex-1">
                        <Button size="sm" variant={daysLeft < 0 ? 'danger' : 'ghost'} block>Throw away</Button>
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
          <p className="text-center text-xs text-ink-faint">When you sell, the app takes the earliest expiry first.</p>
        </>
      ) : low.length === 0 ? (
        <EmptyState title="Nothing is running low" body="Set “Warn me when stock falls to” on a product to be told here." action={<Link href="/products/"><Button variant="secondary">Go to products</Button></Link>} />
      ) : (
        <ul className="grid gap-2 lg:grid-cols-2 lg:gap-3" data-testid="low-list">
          {low.map(({ product, qtyBase, ratio }) => (
            <li key={product.id} className="rounded-xl2 border border-line bg-white p-3">
              <div className="flex items-center gap-3">
                <ProductThumb p={product} size={40} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold">{product.name}</p>
                  <p className={cx('text-sm tabular-nums', qtyBase <= 0 ? 'font-semibold text-danger-600' : 'text-ink-soft')}>
                    {qtyBase <= 0 ? 'None left' : `${formatInBestUnit(qtyBase, product.units)} left`}
                    <span className="font-normal text-ink-faint"> · warn at {formatInBestUnit(product.reorderLevelBase, product.units)}</span>
                  </p>
                </div>
                {canDeliver && <Link href={`/delivery/?product=${product.id}`}><Button size="sm" variant="secondary">Delivery</Button></Link>}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-surface-sunk" aria-hidden>
                <div className={cx('h-full rounded-full', ratio <= 0.25 ? 'bg-danger-600' : 'bg-warn-600')} style={{ width: `${Math.min(100, Math.max(3, ratio * 100))}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
