'use client';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { Alert } from '@/lib/api/contract';
import { loadAlerts, markAlertsRead, readAlertIds, savedAlerts, type AlertsResult } from '@/lib/alerts/alerts';
import { relativeTime } from '@/lib/domain/dates';
import { Badge, Button, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui';
import { NotificationSettings } from '@/components/NotificationSettings';
import { FEATURES } from '@/lib/features';
import { useCan, useOnline, useSession } from '@/lib/hooks';

/**
 * FE-15.1 Alerts centre. Current alerts from the shop when online; when offline, alerts worked out on this
 * phone from the data saved here, clearly labelled, with the time of the last check with the shop.
 * Only the signed-in person's shop; messages never contain cost.
 */
export default function AlertsPage() {
  const online = useOnline();
  const me = useSession()?.user.id;
  const canDeliver = useCan('recordDelivery');
  const [res, setRes] = useState<AlertsResult | null>(null);
  const [read, setRead] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRead(await readAlertIds());
      // Show the phone's own alerts at once (labelled), then the shop's current ones when they arrive.
      const saved = await savedAlerts();
      setRes((prev) => (prev && prev.source === 'current' ? prev : saved));
      const r = await loadAlerts();
      setRes(r);
      await markAlertsRead(r.alerts.map((a) => a.id)); // seen now; shown as "new" until the next visit
    } finally { setLoading(false); }
  }, []);
  // Reload when coming back online, and when the person changes.
  useEffect(() => { void load(); }, [load, online, me]);

  const low = res?.alerts.filter((a) => a.kind === 'low_stock') ?? [];
  const exp = res?.alerts.filter((a) => a.kind === 'near_expiry') ?? [];

  return (
    <div className="space-y-4">
      <PageHeader title="Alerts" back="/" action={<Button size="sm" variant="secondary" onClick={load} disabled={loading} data-testid="alerts-refresh">Refresh</Button>} />
      {!res ? <Skeleton className="h-24" /> : (
        <div className={res.source === 'current' ? 'rounded-xl bg-ok-100 px-3 py-2 text-sm text-ok-600' : 'rounded-xl bg-warn-100 px-3 py-2 text-sm text-warn-600'} role="status" data-testid="alerts-source" data-source={res.source}>
          {res.source === 'current'
            ? <p><b>Current</b> · from the shop, checked {relativeTime(res.checkedAt!)}.</p>
            : res.checking
              ? <p><b>Saved on this phone</b> · checking with the shop… Meanwhile these are worked out from the data on this phone.</p>
              : <p><b>Saved on this phone</b> · {res.reason === 'offline' ? "you're offline, so" : "the shop couldn't be reached, so"} these are worked out from the data on this phone. Changes made on other phones {res.checkedAt ? `since ${relativeTime(res.checkedAt)}` : ''} may be missing.</p>}
        </div>
      )}

      {res && (res.alerts.length === 0 ? (
        <EmptyState title="Nothing needs attention" body="Nothing is running low or about to expire." />
      ) : (
        <>
          <AlertSection title="Running low" alerts={low} read={read} action={canDeliver ? (a) => ({ href: `/delivery/?product=${a.productId}`, label: 'Record delivery' }) : undefined} testid="alerts-low" />
          <AlertSection title="Expiring soon" alerts={exp} read={read} action={(a) => ({ href: `/spoilage/?product=${a.productId}&reason=expired`, label: 'Throw away' })} testid="alerts-expiring" />
        </>
      ))}

      {FEATURES.pushNotifications && <NotificationSettings />}
    </div>
  );
}

function AlertSection({ title, alerts, read, action, testid }: { title: string; alerts: Alert[]; read: Set<string>; action?: (a: Alert) => { href: string; label: string }; testid: string }) {
  if (!alerts.length) return null;
  return (
    <section>
      <h2 className="mb-2 flex items-center gap-2 font-bold">{title} <Badge tone="warn">{alerts.length}</Badge></h2>
      <Card className="p-0">
        <ul className="divide-y divide-line" data-testid={testid}>
          {alerts.map((a) => {
            const act = action?.(a);
            return (
              <li key={a.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                {!read.has(a.id) && <span className="h-2 w-2 shrink-0 rounded-full bg-accent-500" aria-label="New" data-testid="alert-new" />}
                <span className="min-w-0 flex-1">{a.message}</span>
                {act && <Link href={act.href} className="shrink-0 font-semibold text-brand-700">{act.label}</Link>}
              </li>
            );
          })}
        </ul>
      </Card>
    </section>
  );
}
