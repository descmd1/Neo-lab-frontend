'use client';
import Link from 'next/link';
import { useState } from 'react';
import type { Conflict, ProductWithUnits, StockEvent } from '@/lib/api/contract';
import { ApiError, NetworkError } from '@/lib/api/contract';
import { api } from '@/lib/api';
import { Badge, Button, Card, ConfirmSheet, cx, EmptyState, PageHeader, useToast } from '@/components/ui';
import { IconAlert, IconCheck, IconCloudOff, IconSync } from '@/components/icons';
import { db, type OutboxEntry } from '@/lib/db/local-db';
import { conflictTitle } from '@/lib/domain/conflicts';
import { relativeTime } from '@/lib/domain/dates';
import { formatQty } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useOnline, useSession, useSyncStatus, useTick } from '@/lib/hooks';
import { retryRejected } from '@/lib/sync/actions';
import { isPutOff } from '@/lib/sync/discard-records';
import { dependentsOf, productsCreatedBy, unacceptedProducts } from '@/lib/sync/holds';
import { discardRejected, moveToExistingProduct, planUseExisting, throwAwayList, type UseExistingPlan } from '@/lib/sync/refused';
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
  const view = useLocalView();
  const canFix = useCan('adjustStock');
  useTick(10_000);
  const me = useSession()?.user.id;
  // Only the signed-in person's changes (FE-04.5); anyone else's are shown in the held-changes banner.
  const outbox = useLive(async () => (await db().outbox.orderBy('seq').reverse().toArray()).filter((o) => o.userId === me), [me]);
  const conflicts = useLive(() => db().conflicts.where('status').equals('open').toArray());
  const names = new Map(view?.products.map((p) => [p.id, p]) ?? []);
  // Changes for a new product the shop refused wait under that product, not in the "will send by themselves" list.
  const held = new Set(dependentsOf(unacceptedProducts(outbox ?? [], { refusedOnly: true }), outbox ?? []).map((o) => o.seq));
  const waiting = (outbox ?? []).filter((o) => o.status !== 'rejected' && !held.has(o.seq));
  const sendable = waiting.filter((o) => !isPutOff(o)).length;
  const rejected = (outbox ?? []).filter((o) => o.status === 'rejected');

  const headline = !online
    ? { icon: <IconCloudOff />, tone: 'bg-surface-sunk text-ink', title: 'No internet', body: sendable ? `${sendable} changes are saved on this phone and will send by themselves when you are back online.` : 'Everything you do is saved on this phone and sends when you are back online.' }
    : status.phase === 'syncing'
      ? { icon: <IconSync className="animate-spin" />, tone: 'bg-brand-50 text-brand-700', title: 'Sending…', body: 'Keep working — this happens in the background.' }
      : status.phase === 'offline' || status.phase === 'error'
        ? { icon: <IconAlert />, tone: 'bg-warn-100 text-warn-600', title: 'Could not reach the server', body: `Trying again ${status.nextRetryAt ? `in ${Math.max(1, Math.round((status.nextRetryAt - Date.now()) / 1000))} s` : 'soon'}. Nothing is lost.` }
        : sendable
          ? { icon: <IconSync />, tone: 'bg-accent-100 text-accent-700', title: `${sendable} waiting to send`, body: 'They will send in a moment.' }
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
          {rejected.map((o) => <RejectedCard key={o.id} o={o} outbox={outbox ?? []} productNames={(id) => names.get(id)?.name} productName={o.event ? names.get(o.event.productId)?.name : o.mutation?.kind === 'product.create' ? o.mutation.product.name : o.mutation?.kind === 'products.createMany' ? `${o.mutation.products.length} new products` : o.mutation && 'productId' in o.mutation ? names.get(o.mutation.productId)?.name : undefined} />)}
          {!conflicts?.length && !rejected.length && <EmptyState title="Nothing to check" body="When two phones disagree, or the server refuses something, it shows up here." />}
        </div>
      </section>

      <section>
        <h2 className="mb-2 font-bold">Waiting on this phone ({waiting.length})</h2>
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
          <p className="font-bold">{conflictTitle(c.kind)}{productName ? ` · ${productName}` : ''}</p>
          <p className="mt-0.5 text-sm text-ink-soft">{c.message}</p>
          {onHand != null && <p className="mt-1 text-sm">Stock now shows <b className={onHand < 0 ? 'text-danger-600' : ''}>{formatQty(onHand)} {baseUnit}</b>.</p>}
          <p className="mt-1 text-xs text-ink-faint">Found {relativeTime(c.detectedAt)}</p>
        </div>
      </div>
      {canFix ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {c.kind === 'expired_stock' && <>
            <Link href={`/expired/?product=${c.productId}`}><Button size="sm" disabled={busy} data-testid="conflict-expired">See the expired stock</Button></Link>
            <Link href={`/spoilage/?product=${c.productId}&reason=expired`}><Button size="sm" variant="secondary" disabled={busy}>Throw it away</Button></Link>
          </>}
          {(c.kind === 'negative_stock' || c.kind === 'unit_mismatch') && (
            <Link href={`/count/?product=${c.productId}`}><Button size="sm" disabled={busy}>Count it now</Button></Link>
          )}
          {c.kind === 'negative_stock' && c.eventId && <Button size="sm" variant="secondary" disabled={busy} onClick={() => resolve({ action: 'void' })}>Cancel that sale</Button>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => resolve({ action: 'accept' })}>It’s fine — keep it</Button>
        </div>
      ) : <p className="mt-3 text-xs text-ink-soft">The owner or admin will sort this out.</p>}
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
  if (isPutOff(o)) return <Badge tone="neutral">will send later</Badge>;
  const s = STATE_LABEL[o.status];
  return <Badge tone={s.tone}>{s.text}{o.status === 'pending' && o.attempts > 0 ? ` · tried ${o.attempts}×` : ''}</Badge>;
}

function RejectedCard({ o, outbox, productName, productNames }: { o: OutboxEntry; outbox: OutboxEntry[]; productName?: string; productNames: (id: string) => string | undefined }) {
  const toast = useToast();
  const canEdit = useCan('editProducts');
  const [asking, setAsking] = useState<'discard' | UseExistingPlan>();
  const [busy, setBusy] = useState(false);
  const created = productsCreatedBy(o);
  const lost = throwAwayList(o, outbox);
  const waiting = lost.length - 1;
  const line = (x: OutboxEntry) => describe(x, (id) => created.find((p) => p.id === id)?.name ?? productNames(id));

  const run = async (work: () => Promise<void>, done: string) => {
    setBusy(true);
    try {
      await work();
      toast({ text: done }, 2500);
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Something went wrong', tone: 'danger' });
    } finally { setBusy(false); setAsking(undefined); }
  };
  const askUseExisting = async () => {
    const plan = await planUseExisting(o.seq!);
    if (plan.ok) setAsking(plan); else toast({ text: plan.reason, tone: 'danger' });
  };

  return (
    <div data-testid="refused-change"><Card className="border-warn-600/30">
      <div className="flex items-center gap-2"><p className="flex-1 font-bold">Not accepted{productName ? ` · ${productName}` : ''}</p><ItemState o={o} /></div>
      <p className="mt-0.5 text-sm text-ink-soft">{line(o)} — {(o.lastError ?? 'the server refused it').replace(/\.$/, '')}.</p>
      {waiting > 0 && <p className="mt-1 text-sm" data-testid="refused-waiting">{waiting} {waiting === 1 ? 'change' : 'changes'} for {created.length === 1 ? 'this product' : 'these products'} will be sent once this is sorted. Nothing is lost.</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        {canEdit && o.mutation?.kind === 'product.create' && <Link href={`/products/edit/?id=${o.mutation.productId}`}><Button size="sm" disabled={busy} data-testid="refused-rename">Change name or code</Button></Link>}
        {canEdit && o.refusal?.existingProductId && <Button size="sm" variant="secondary" disabled={busy} onClick={() => void askUseExisting()} data-testid="refused-use-existing">Use the one you have</Button>}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void retryRejected(o.seq!)}>Try again</Button>
        {o.mutation?.kind !== 'audit.record' && <Button size="sm" variant="ghost" disabled={busy} onClick={() => setAsking('discard')} data-testid="refused-discard">Throw away</Button>}
      </div>

      <ConfirmSheet open={asking === 'discard'} title={lost.length === 1 ? 'Throw this away?' : `Throw away ${lost.length} changes?`} confirmLabel="Throw away" busy={busy} testid="refused-discard-confirm"
        onCancel={() => setAsking(undefined)} onConfirm={() => void run(() => discardRejected(o.seq!), 'Thrown away')}
        body={<><p className="mb-2">The shop never received {lost.length === 1 ? 'this. It' : 'these. They'} will be lost for good:</p><ChangeList entries={lost} line={line} /></>} />

      {typeof asking === 'object' && asking.ok && (
        <ConfirmSheet open title={`Use the ${asking.existing.name} you already have?`} confirmLabel="Yes, it is the same product" cancelLabel="Keep separate" busy={busy} testid="refused-use-existing-confirm"
          onCancel={() => setAsking(undefined)} onConfirm={() => void run(() => moveToExistingProduct(o.seq!), 'Moved')}
          body={
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <ProductUnits title="Added on this phone" p={asking.local} />
                <ProductUnits title="Already in the shop" p={asking.existing} />
              </div>
              {asking.move.length > 0
                ? <div><p className="mb-1 font-semibold text-ink">Will be recorded for the one in the shop:</p><ChangeList entries={asking.move} line={line} /></div>
                : <p>Nothing has been recorded for the one on this phone.</p>}
              {asking.recount.length > 0 && <div><p className="mb-1 font-semibold text-danger-600">Will not be carried over. Please count again:</p><ChangeList entries={asking.recount} line={line} /></div>}
            </div>
          } />
      )}
    </Card></div>
  );
}

function ChangeList({ entries, line }: { entries: OutboxEntry[]; line: (o: OutboxEntry) => string }) {
  return (
    <ul className="max-h-60 space-y-1 overflow-y-auto">
      {entries.map((x) => <li key={x.id} className="flex justify-between gap-3"><span>{line(x)}</span><span className="shrink-0 text-xs text-ink-faint">{relativeTime(x.event?.occurredAt ?? x.createdAt)}</span></li>)}
    </ul>
  );
}

function ProductUnits({ title, p }: { title: string; p: ProductWithUnits }) {
  const base = p.units.find((u) => u.isBase)?.name;
  return (
    <div>
      <p className="text-xs text-ink-faint">{title}</p>
      <p className="font-semibold text-ink">{p.name}</p>
      <ul>{p.units.map((u) => <li key={u.id}>{u.name}{u.isBase ? '' : ` = ${formatQty(u.factor)} ${base ?? ''}`}</li>)}</ul>
    </div>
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
