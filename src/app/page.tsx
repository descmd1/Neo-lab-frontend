'use client';
import Link from 'next/link';
import { useMemo } from 'react';
import { Badge, Card, cx, Skeleton } from '@/components/ui';
import { IconAlert, IconBox, IconChevron, IconCount, IconSell, IconTrash, IconTruck } from '@/components/icons';
import { db } from '@/lib/db/local-db';
import { localDate, daysBetween, expiryLabel } from '@/lib/domain/dates';
import { formatMoney } from '@/lib/domain/money';
import { formatInBestUnit } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

export default function HomePage() {
  const session = useSession();
  const view = useLocalView();
  const canReports = useCan('viewReports');
  const today = localDate();
  const journal = useLive(() => db().journal.where('occurredAt').aboveOrEqual(new Date(`${today}T00:00:00`).toISOString()).toArray(), [today]);
  const sold = (journal ?? []).filter((j) => !j.voided);
  const currency = session?.business.currency ?? 'NGN';

  const attention = useMemo(() => {
    if (!view) return null;
    const byId = new Map(view.products.map((p) => [p.id, p]));
    const expiring = view.batches
      .filter((b) => b.expiryDate && b.qtyRemainingBase > 0 && daysBetween(today, b.expiryDate) <= 3 && byId.has(b.productId))
      .sort((a, b) => (a.expiryDate! < b.expiryDate! ? -1 : 1));
    const low = view.products
      .map((p) => ({ p, qty: view.levels.get(p.id)?.qtyOnHandBase ?? 0 }))
      .filter(({ p, qty }) => p.reorderLevelBase > 0 && qty <= p.reorderLevelBase)
      .sort((a, b) => a.qty / a.p.reorderLevelBase - b.qty / b.p.reorderLevelBase);
    return { expiring, low, byId };
  }, [view, today]);

  return (
    <div className="space-y-5">
      <section>
        <p className="text-sm text-ink-soft">{greeting()}, {session?.user.name}</p>
        <div className="mt-2 rounded-xl2 bg-brand-600 p-4 text-white">
          <p className="text-sm text-brand-100">Sold on this phone today</p>
          <p className="mt-0.5 text-3xl font-bold tabular-nums">{formatMoney(sold.reduce((t, j) => t + j.totalMinor, 0), currency)}</p>
          <p className="text-sm text-brand-100">{sold.length} {sold.length === 1 ? 'sale' : 'sales'}</p>
          {canReports && (
            <Link href="/reports/" className="mt-3 inline-flex min-h-[40px] items-center gap-1 rounded-lg bg-white/15 px-3 text-sm font-semibold">
              Whole shop this week <IconChevron width={16} height={16} />
            </Link>
          )}
        </div>
      </section>

      <section className="grid grid-cols-2 gap-3">
        <Link href="/sale/" className="col-span-2 flex min-h-[72px] items-center gap-3 rounded-xl2 bg-accent-400 px-4 text-lg font-bold text-ink active:scale-[.99]">
          <IconSell width={28} height={28} /> Record a sale
        </Link>
        <QuickLink href="/count/" icon={<IconCount />} label="Count stock" />
        <QuickLink href="/todo/?task=FE-11" icon={<IconTruck />} label="Record delivery" />
        <QuickLink href="/todo/?task=FE-12" icon={<IconTrash />} label="Spoiled / damaged" />
        <QuickLink href="/todo/?task=FE-06" icon={<IconBox />} label="Products" />
      </section>

      <section>
        <h2 className="mb-2 flex items-center gap-2 text-base font-bold"><IconAlert width={18} height={18} className="text-warn-600" /> Needs attention</h2>
        {!attention ? (
          <div className="space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
        ) : (
          <div className="space-y-3">
            <Card className="p-0">
              <div className="flex items-center justify-between px-4 pt-3">
                <p className="font-semibold">Expiring in 3 days</p>
                <Badge tone={attention.expiring.length ? 'warn' : 'ok'}>{attention.expiring.length}</Badge>
              </div>
              <ul className="divide-y divide-line">
                {attention.expiring.slice(0, 4).map((b) => {
                  const p = attention.byId.get(b.productId)!;
                  const lab = expiryLabel(b.expiryDate);
                  return (
                    <li key={b.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                      <span className="flex-1 truncate">{p.name}</span>
                      <span className="tabular-nums text-ink-soft">{formatInBestUnit(b.qtyRemainingBase, p.units)}</span>
                      {lab && <Badge tone={lab.tone}>{lab.text}</Badge>}
                    </li>
                  );
                })}
                {!attention.expiring.length && <li className="px-4 py-3 text-sm text-ink-soft">Nothing expiring soon.</li>}
              </ul>
              <p className="px-4 pb-3 pt-1 text-xs text-ink-faint">Sell these first — the app already takes them first when you sell.</p>
            </Card>
            <Card className="p-0">
              <div className="flex items-center justify-between px-4 pt-3">
                <p className="font-semibold">Running low</p>
                <Badge tone={attention.low.length ? 'danger' : 'ok'}>{attention.low.length}</Badge>
              </div>
              <ul className="divide-y divide-line">
                {attention.low.slice(0, 5).map(({ p, qty }) => (
                  <li key={p.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="flex-1 truncate">{p.name}</span>
                    <span className={cx('tabular-nums', qty <= 0 ? 'font-semibold text-danger-600' : 'text-ink-soft')}>{qty <= 0 ? 'None left' : `${formatInBestUnit(qty, p.units)} left`}</span>
                  </li>
                ))}
                {!attention.low.length && <li className="px-4 py-3 text-sm text-ink-soft">Everything is above its reorder level.</li>}
              </ul>
            </Card>
          </div>
        )}
      </section>
    </div>
  );
}

function QuickLink({ href, icon, label }: { href: string; icon: React.ReactNode; label: string }) {
  return (
    <Link href={href} className="flex min-h-[64px] items-center gap-3 rounded-xl2 border border-line bg-white px-4 font-semibold text-ink active:scale-[.99]">
      <span className="text-brand-600">{icon}</span>{label}
    </Link>
  );
}
