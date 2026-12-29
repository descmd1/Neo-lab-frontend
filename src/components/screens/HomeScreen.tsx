'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState, type ComponentType, type SVGProps } from 'react';
import { api } from '@/lib/api';
import type { CurrencyCode, ReportSummary } from '@/lib/api/contract';
import { Badge, Card, cx, EmptyState, Skeleton, Stat } from '@/components/ui';
import { IconAlert, IconChevron, IconCount, IconSell, IconTrash, IconTruck } from '@/components/icons';
import { ProductThumb } from '@/components/ProductThumb';
import { expiringBatches, lowStock } from '@/lib/domain/attention';
import { expiryLabel, localDate } from '@/lib/domain/dates';
import { stockValue } from '@/lib/domain/report-figures';
import { formatMoney } from '@/lib/domain/money';
import { formatInBestUnit } from '@/lib/domain/units';
import { db } from '@/lib/db/local-db';
import { useCan, useLive, useLocalView, useOutboxCounts, useSession } from '@/lib/hooks';

/** Home: what to do now and what needs attention. Reads the on-device view, so it works offline. */
export default function HomePage() {
  const session = useSession();
  const view = useLocalView();
  const counts = useOutboxCounts();
  const canCost = useCan('viewCost');
  const canDeliver = useCan('recordDelivery');
  const canReports = useCan('viewReports');
  const currency: CurrencyCode = session?.business.currency ?? 'NGN';
  const today = localDate();
  const [todayReport, setTodayReport] = useState<ReportSummary | null>(null);
  // sales recorded on THIS device today: works offline and for every role
  const journal = useLive(() => db().journal.where('occurredAt').aboveOrEqual(new Date(`${today}T00:00:00`).toISOString()).toArray(), [today]);
  const soldHere = (journal ?? []).filter((j) => !j.voided);
  const soldHereMinor = soldHere.reduce((t, j) => t + j.totalMinor, 0);

  useEffect(() => {
    if (!canReports) return;
    let live = true;
    api().getReportSummary({ from: today, to: today }).then((r) => live && setTodayReport(r)).catch(() => { /* offline: tile shows a dash */ });
    return () => { live = false; };
  }, [canReports, today]);

  const expiring = useMemo(() => (view ? expiringBatches(view.products, view.batches, today, 7) : []), [view, today]);
  const low = useMemo(() => (view ? lowStock(view.products, view.levels) : []), [view]);
  const stock = useMemo(() => stockValue(view?.levels.values() ?? []), [view]);
  const urgent = expiring.filter((x) => x.daysLeft <= 3).length;

  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const firstName = session?.user.name.split(' ')[0] ?? '';

  const actions: Array<{ href: string; label: string; sub: string; icon: ComponentType<SVGProps<SVGSVGElement>>; primary?: boolean; show: boolean }> = [
    { href: '/sale/', label: 'Sell', sub: 'Record a sale', icon: IconSell, primary: true, show: true },
    { href: '/delivery/', label: 'Record delivery', sub: 'Stock that came in', icon: IconTruck, show: canDeliver },
    { href: '/spoilage/', label: 'Throw away', sub: 'Spoiled or expired', icon: IconTrash, show: true },
    { href: '/count/', label: 'Count stock', sub: 'Check the shelves', icon: IconCount, show: true },
  ];

  return (
    <div className="space-y-6 lg:space-y-8">
      <div>
        <h1 className="text-xl font-bold lg:text-[1.75rem]">{greeting}{firstName ? `, ${firstName}` : ''}</h1>
        <p className="mt-0.5 text-sm text-ink-soft lg:mt-1 lg:text-base">Here is how {session?.business.name ?? 'the shop'} is doing today.</p>
      </div>

      {counts.pending > 0 && (
        <Link href="/sync/" className="flex items-center gap-3 rounded-xl2 border border-accent-400/50 bg-accent-100 px-4 py-3 text-sm font-medium text-accent-700">
          <IconAlert width={18} height={18} /> {counts.pending} record{counts.pending === 1 ? '' : 's'} saved on this device, waiting to sync.
        </Link>
      )}

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4" aria-label="Quick actions">
        {actions.filter((a) => a.show).map(({ href, label, sub, icon: Icon, primary }) => (
          <Link
            key={href}
            href={href}
            className={cx(
              'group flex flex-col gap-3 rounded-xl2 border p-4 transition lg:p-5',
              primary
                ? 'border-brand-700 bg-brand-700 text-white shadow-lift hover:bg-brand-600'
                : 'border-line bg-white shadow-card hover:-translate-y-0.5 hover:border-brand-100 hover:shadow-lift',
            )}
          >
            <span className={cx('grid h-10 w-10 place-items-center rounded-xl', primary ? 'bg-white/15' : 'bg-brand-50 text-brand-700')}>
              <Icon width={20} height={20} />
            </span>
            <span>
              <span className="block font-bold lg:text-lg">{label}</span>
              <span className={cx('block text-xs lg:text-sm', primary ? 'text-brand-100' : 'text-ink-soft')}>{sub}</span>
            </span>
          </Link>
        ))}
      </section>

      {!view ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-28" />)}</div>
      ) : (
        <section className={cx('grid grid-cols-2 gap-3 lg:gap-4', STAT_COLS[4 + Number(canCost)])} aria-label="Today at a glance">
          {canReports && todayReport ? (
            <Stat label="Sales today" value={formatMoney(todayReport.salesMinor, currency, { compact: true })} sub={`${todayReport.salesCount} sale${todayReport.salesCount === 1 ? '' : 's'} · whole shop`} />
          ) : (
            <Stat label="Sold on this device" value={formatMoney(soldHereMinor, currency, { compact: true })} sub={`${soldHere.length} sale${soldHere.length === 1 ? '' : 's'} today`} />
          )}
          <Stat label="Products" value={view.products.length} sub={`${[...view.levels.values()].filter((l) => l.qtyOnHandBase > 0).length} in stock`} />
          {canCost && <Stat label="Stock value" value={stock.valueMinor == null ? '–' : formatMoney(stock.valueMinor, currency, { compact: true })} sub={stock.partly ? 'at cost price · some have no cost recorded' : 'at cost price'} />}
          <Stat label="Expiring ≤ 3 days" value={urgent} tone={urgent ? 'danger' : undefined} sub={`${expiring.length} within a week`} />
          <Stat label="Running low" value={low.length} tone={low.length ? 'warn' : undefined} sub="at or below reorder level" />
        </section>
      )}

      {view && (
        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          <Panel title="Expiring soon" href="/attention/?tab=expiring" count={expiring.length}>
            {expiring.length === 0 ? (
              <EmptyState title="Nothing expiring this week" body="Add expiry dates when you record deliveries." />
            ) : (
              <ul className="divide-y divide-line">
                {expiring.slice(0, 6).map(({ batch, product, valueMinor }) => {
                  const lab = expiryLabel(batch.expiryDate, today);
                  return (
                    <li key={batch.id} className="flex items-center gap-3 px-4 py-3 lg:px-5">
                      <ProductThumb p={product} size={36} />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{product.name}</p>
                        <p className="text-xs tabular-nums text-ink-soft">
                          {formatInBestUnit(batch.qtyRemainingBase, product.units)} left
                          {canCost && valueMinor != null && <> · {formatMoney(valueMinor, currency)}</>}
                        </p>
                      </div>
                      {lab && <Badge tone={lab.tone}>{lab.text}</Badge>}
                    </li>
                  );
                })}
              </ul>
            )}
            {expiring.length > 0 && <p className="border-t border-line px-4 py-2.5 text-xs text-ink-faint lg:px-5">Sell these first — the app already takes the earliest expiry when you sell.</p>}
          </Panel>

          <Panel title="Running low" href="/attention/?tab=low" count={low.length}>
            {low.length === 0 ? (
              <EmptyState title="Nothing is running low" body="Set a reorder level on products to be warned here." />
            ) : (
              <ul className="divide-y divide-line">
                {low.slice(0, 6).map(({ product, qtyBase, ratio }) => (
                  <li key={product.id} className="flex items-center gap-3 px-4 py-3 lg:px-5">
                    <ProductThumb p={product} size={36} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">{product.name}</p>
                      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-sunk" aria-hidden>
                        <div className={cx('h-full rounded-full', ratio <= 0.25 ? 'bg-danger-600' : 'bg-warn-600')} style={{ width: `${Math.min(100, Math.max(3, ratio * 100))}%` }} />
                      </div>
                    </div>
                    <span className={cx('w-24 text-right text-xs tabular-nums', qtyBase <= 0 ? 'font-semibold text-danger-600' : 'text-ink-soft')}>
                      {qtyBase <= 0 ? 'None left' : formatInBestUnit(qtyBase, product.units)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}

/** Full class names so Tailwind keeps them (one column per tile on desktop). */
const STAT_COLS: Record<number, string> = { 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4', 5: 'lg:grid-cols-5' };

function Panel({ title, href, count, children }: { title: string; href: string; count: number; children: React.ReactNode }) {
  return (
    <Card className="overflow-hidden p-0 lg:p-0">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3 lg:px-5 lg:py-4">
        <h2 className="flex-1 font-bold lg:text-lg">{title}</h2>
        {count > 0 && <Badge tone="neutral">{count}</Badge>}
        <Link href={href} className="flex items-center gap-0.5 text-sm font-semibold text-brand-700 hover:text-brand-600">
          See all <IconChevron width={16} height={16} />
        </Link>
      </div>
      <div className={count === 0 ? 'p-4 lg:p-5' : undefined}>{children}</div>
    </Card>
  );
}
