'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Conflict, StockEvent } from '@/lib/api/contract';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { api } from '@/lib/api';
import { Badge, Button, Card, cx, EmptyState, PageHeader, useToast } from '@/components/ui';
import { IconAlert, IconCheck, IconCloudOff, IconSync } from '@/components/icons';
import { db, type OutboxEntry } from '@/lib/db/local-db';
import { relativeTime } from '@/lib/domain/dates';
import { formatQty } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useOnline, useOutboxCounts, useSession, useSyncStatus, useTick } from '@/lib/hooks';
import { discardRejected, retryRejected } from '@/lib/sync/actions';
import { ClockSkewWarning } from '@/components/ClockSkewWarning';
import { pullChanges, syncNow } from '@/lib/sync/engine';

/**
 * FE-17 Sync status + conflict review.
 * - What is waiting on this phone (pending count visible).
 * - Items the server refused (with retry / discard).
 * - Conflicts flagged by the server (BE-13) — resolvable here.
 */
export default function SyncPage() {
  const online = useOnline();
  const status = useSyncStatus();
  const counts = useOutboxCounts();
  const view = useLocalView();
  const canFix = useCan('adjustStock');
  useTick(10_000);
  const me = useSession()?.user.id;
  // Only the signed-in person's changes (FE-04.5); anyone else's are shown in the held-changes banner.
  const outbox = useLive(async () => (await db().outbox.orderBy('seq').reverse().toArray()).filter((o) => o.userId === me), [me]);
  const conflicts = useLive(() => db().conflicts.where('status').equals('open').toArray());
  const names = new Map(view?.products.map((p) => [p.id, p]) ?? []);
  const waiting = (outbox ?? []).filter((o) => o.status !== 'rejected');
  const rejected = (outbox ?? []).filter((o) => o.status === 'rejected');

  const headline = !online
    ? { icon: <IconCloudOff />, tone: 'bg-surface-sunk text-ink', title: 'No internet', body: waiting.length ? `${waiting.length} changes are saved on this phone and will send by themselves when you are back online.` : 'Everything you do is saved on this phone and sends when you are back online.' }
    : status.phase === 'syncing'
      ? { icon: <IconSync className="animate-spin" />, tone: 'bg-brand-50 text-brand-700', title: 'Sending…', body: 'Keep working — this happens in the background.' }
      : status.phase === 'offline' || status.phase === 'error'
        ? { icon: <IconAlert />, tone: 'bg-warn-100 text-warn-600', title: 'Could not reach the server', body: `Trying again ${status.nextRetryAt ? `in ${Math.max(1, Math.round((status.nextRetryAt - Date.now()) / 1000))} s` : 'soon'}. Nothing is lost.` }
        : waiting.length
          ? { icon: <IconSync />, tone: 'bg-accent-100 text-accent-700', title: `${waiting.length} waiting to send`, body: 'They will send in a moment.' }
          : { icon: <IconCheck />, tone: 'bg-ok-100 text-ok-600', title: 'All up to date', body: status.lastSyncAt ? `Last synced ${relativeTime(status.lastSyncAt)}.` : 'This phone matches the shop.' };

  return (
    <div className="space-y-4 lg:max-w-4xl">
      <PageHeader title="Sync" back="/" />
      <div className={cx('flex gap-3 rounded-xl2 p-4', headline.tone)} data-testid="sync-headline">
        <span className="mt-0.5">{headline.icon}</span>
        <div className="flex-1"><p className="font-bold">{headline.title}</p><p className="text-sm opacity-90">{headline.body}</p></div>
      </div>
      <ClockSkewWarning />
      <Button block variant="secondary" disabled={!online || status.phase === 'syncing'} onClick={() => void syncNow()}>
        <IconSync width={18} height={18} /> Sync now
      </Button>

      <section>
        <h2 className="mb-2 flex items-center gap-2 font-bold">Needs checking <Badge tone={(conflicts?.length ?? 0) + rejected.length ? 'danger' : 'ok'}>{(conflicts?.length ?? 0) + rejected.length}</Badge></h2>
        <div className="space-y-2">
          {conflicts?.map((c) => <ConflictCard key={c.id} c={c} productName={names.get(c.productId)?.name} canFix={canFix} baseUnit={names.get(c.productId)?.units.find((u) => u.isBase)?.name} onHand={view?.levels.get(c.productId)?.qtyOnHandBase} />)}
          {rejected.map((o) => <RejectedCard key={o.id} o={o} productName={o.event ? names.get(o.event.productId)?.name : o.mutation?.kind === 'product.create' ? o.mutation.product.name : o.mutation?.kind === 'products.createMany' ? `${o.mutation.products.length} new products` : o.mutation && 'productId' in o.mutation ? names.get(o.mutation.productId)?.name : undefined} />)}
          {!conflicts?.length && !rejected.length && <EmptyState title="Nothing to check" body="When two phones disagree, or the server refuses something, it shows up here." />}
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-bold">Waiting on this phone ({counts.waiting})</h2>
        {waiting.length ? (
          <ul className="divide-y divide-line rounded-xl2 border border-line bg-white" data-testid="outbox-list">
            {waiting.slice(0, 50).map((o) => (
              <li key={o.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="flex-1 truncate">{describe(o, (id) => names.get(id)?.name)}</span>
                <span className="text-xs text-ink-faint">{relativeTime(o.createdAt)}</span>
                <ItemState o={o} />
              </li>
            ))}
          </ul>
        ) : <p className="text-sm text-ink-soft">Nothing waiting.</p>}
      </section>
      <p className="text-center text-xs text-ink-faint">Device {typeof window !== 'undefined' ? (sessionStorage.getItem('afroinv.deviceOverride') ?? 'this phone') : ''}</p>
    </div>
  );
}

const KIND_TITLE: Record<Conflict['kind'], string> = {
  negative_stock: 'Sold more than we had',
  product_deleted: 'Sale for a deleted product',
  out_of_order: 'Changes arrived out of order',
};

function ConflictCard({ c, productName, canFix, baseUnit, onHand }: { c: Conflict; productName?: string; canFix: boolean; baseUnit?: string; onHand?: number }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const resolve = async (r: Parameters<ReturnType<typeof api>['resolveConflict']>[1]) => {
    setBusy(true);
    try {
      await api().resolveConflict(c.id, r);
      await pullChanges();
      toast({ text: 'Sorted' }, 2500);
    } catch (e) {
      toast({ text: e instanceof NetworkError ? 'Needs internet to sort this out.' : e instanceof ApiError ? e.message : 'Something went wrong', tone: 'danger' });
    } finally { setBusy(false); }
  };
  return (
    <Card className="border-danger-600/30">
      <div className="flex items-start gap-2">
        <IconAlert width={20} height={20} className="mt-0.5 shrink-0 text-danger-600" />
        <div className="flex-1">
          <p className="font-bold">{KIND_TITLE[c.kind]}{productName ? ` · ${productName}` : ''}</p>
          <p className="mt-0.5 text-sm text-ink-soft">{c.message}</p>
          {onHand != null && <p className="mt-1 text-sm">Stock now shows <b className={onHand < 0 ? 'text-danger-600' : ''}>{formatQty(onHand)} {baseUnit}</b>.</p>}
          <p className="mt-1 text-xs text-ink-faint">Found {relativeTime(c.detectedAt)}</p>
        </div>
      </div>
      {canFix ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {c.kind === 'negative_stock' && (
            <Link href={`/count/?product=${c.productId}`}><Button size="sm" disabled={busy}>Count it now</Button></Link>
          )}
          {c.kind === 'negative_stock' && c.eventId && <Button size="sm" variant="secondary" disabled={busy} onClick={() => resolve({ action: 'void' })}>Cancel that sale</Button>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => resolve({ action: 'accept' })}>It’s fine — keep it</Button>
        </div>
      ) : <p className="mt-3 text-xs text-ink-soft">The owner or manager will sort this out.</p>}
    </Card>
  );
}

/** Per-item sync state (FE-17.1): waiting → sending → sent; refused items are listed under "Needs checking" as failed. */
const STATE_LABEL: Record<OutboxEntry['status'], { text: string; tone: 'neutral' | 'brand' | 'ok' | 'danger' }> = {
  pending: { text: 'waiting', tone: 'neutral' },
  sending: { text: 'sending', tone: 'brand' },
  acked: { text: 'sent', tone: 'ok' },
  rejected: { text: 'failed', tone: 'danger' },
};
function ItemState({ o }: { o: OutboxEntry }) {
  const s = STATE_LABEL[o.status];
  return <Badge tone={s.tone}>{s.text}{o.status === 'pending' && o.attempts > 0 ? ` · tried ${o.attempts}×` : ''}</Badge>;
}

function RejectedCard({ o, productName }: { o: OutboxEntry; productName?: string }) {
  return (
    <Card className="border-warn-600/30">
      <div className="flex items-center gap-2"><p className="flex-1 font-bold">Not accepted{productName ? ` · ${productName}` : ''}</p><ItemState o={o} /></div>
      <p className="mt-0.5 text-sm text-ink-soft">{describe(o, () => productName)} — {o.lastError ?? 'the server refused it'}.</p>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" onClick={() => retryRejected(o.seq!)}>Try again</Button>
        <Button size="sm" variant="ghost" onClick={() => discardRejected(o.seq!)}>Throw away</Button>
      </div>
    </Card>
  );
}

function describe(o: OutboxEntry, name: (id: string) => string | undefined): string {
  if (o.kind === 'mutation') {
    const m = o.mutation!;
    if (m.kind === 'units.replace') return `Units changed · ${name(m.productId) ?? 'product'}`;
    if (m.kind === 'product.update') return `Product changed · ${name(m.productId) ?? ''}`;
    if (m.kind === 'audit.record') return `Note: ${Object.values(m.record.counts).reduce((a, b) => a + b, 0)} unsent changes thrown away`;
    if (m.kind === 'product.create') return `New product · ${m.product.name}`;
    if (m.kind === 'products.createMany') return m.products.length === 1 ? `New product · ${m.products[0].name}` : `${m.products.length} new products · ${m.products.slice(0, 3).map((p) => p.name).join(', ')}${m.products.length > 3 ? '…' : ''}`;
    if (m.kind === 'product.delete') return `Product deleted · ${name(m.productId) ?? 'product'}`;
    if (m.kind === 'supplier.upsert') return `Supplier saved · ${m.supplier.name}`;
    return 'Purchase order saved';
  }
  const e = o.event as StockEvent;
  const n = name(e.productId) ?? 'item';
  switch (e.type) {
    case 'sale': return `Sale · ${formatQty(e.payload.qty)} × ${n}`;
    case 'sale_void': return `Undo sale · ${n}`;
    case 'stock_in': return `Delivery · ${formatQty(e.payload.qty)} × ${n}`;
    case 'spoilage': return `Thrown away · ${formatQty(e.payload.qty)} × ${n}`;
    case 'adjustment': return `Correction · ${n}`;
    case 'count': return `Counted · ${n}`;
  }
}
