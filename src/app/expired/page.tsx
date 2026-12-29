'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { ApiError, NetworkError, type Batch } from '@/lib/api/contract';
import { Badge, Button, Card, ConfirmSheet, EmptyState, Field, inputCls, PageHeader, Skeleton, useToast } from '@/components/ui';
import { expiredBatches } from '@/lib/domain/attention';
import { expiryLabel, localDate } from '@/lib/domain/dates';
import { formatInBestUnit, formatQty } from '@/lib/domain/units';
import { useCan, useLocalView, useOnline } from '@/lib/hooks';
import { pullChanges } from '@/lib/sync/engine';

/**
 * Expired stock of one product: allow it to be sold, or throw it away.
 *   /expired/?product=<id>   (linked from an "Expired stock was needed" item on the Sync screen)
 * The shop's server never sells from an expired delivery until an owner or admin allows it. Needs internet.
 */
export default function ExpiredStockPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

function Inner() {
  const productId = useSearchParams().get('product');
  const canAllow = useCan('adjustStock');
  return (
    <div className="space-y-4 lg:max-w-3xl">
      <PageHeader title="Expired stock" back="/sync/" />
      {!canAllow ? <EmptyState title="Ask the owner or admin" body="Only they can allow expired stock to be sold." />
        : !productId ? <EmptyState title="No product chosen" body="Open this from an item that needs checking on the Sync screen." />
          : <ExpiredStock key={productId} productId={productId} />}
    </div>
  );
}

function ExpiredStock({ productId }: { productId: string }) {
  const toast = useToast();
  const online = useOnline();
  const product = useLocalView()?.products.find((p) => p.id === productId);
  const [stock, setStock] = useState<Batch[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [asking, setAsking] = useState<Batch | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState<ReadonlySet<string>>(new Set());

  const load = useCallback(async () => {
    setFailed(null);
    try {
      setStock(expiredBatches(await api().listBatches(productId), localDate()));
    } catch (e) {
      setFailed(e instanceof NetworkError ? 'This needs internet. Connect and try again.' : e instanceof ApiError && e.status === 404 ? 'This product is no longer in the shop.' : (e as Error).message);
    }
  }, [productId]);
  useEffect(() => { void load(); }, [load, online]);

  const amount = (b: Batch) => (product ? formatInBestUnit(b.qtyRemainingBase, product.units) : formatQty(b.qtyRemainingBase));
  const ask = (b: Batch | null) => { setNote(''); setAsking(b); };

  const allow = async (b: Batch) => {
    setBusy(true);
    try {
      await api().approveExpiredBatch(productId, b.id, note.trim() || undefined);
      setAllowed((prev) => new Set(prev).add(b.id));
      toast({ text: 'Allowed. It can be sold now.' });
      // The approval is saved whatever happens to this pull: the next sync brings the cleared warning.
      await pullChanges().catch(() => undefined);
    } catch (e) {
      const status = e instanceof ApiError ? e.status : 0;
      toast({
        text: e instanceof NetworkError ? 'Could not reach the shop. Try again when you have internet.'
          : status === 404 ? 'None of this delivery is left.'
            : status === 409 ? 'The shop says this has not expired yet, so it can already be sold.'
              : (e as Error).message,
        tone: 'danger',
      });
      if (status === 404 || status === 409) await load();
    } finally { setBusy(false); ask(null); }
  };

  if (failed && !stock) return <EmptyState title="Could not show expired stock" body={failed} action={<Button variant="secondary" onClick={() => void load()}>Try again</Button>} />;
  if (!stock) return <Skeleton className="h-40" />;
  return (
    <>
      {product && <p className="text-lg font-bold">{product.name}</p>}
      {stock.length === 0 ? <EmptyState title="No expired stock left" body="Nothing here is past its expiry date." /> : (
        <>
          <p className="text-sm text-ink-soft">Expired stock is not used for sales until you allow it. Check it first. If it is not safe to sell, throw it away.</p>
          <ul className="space-y-2" data-testid="expired-list">
            {stock.map((b) => {
              const lab = expiryLabel(b.expiryDate, localDate());
              return (
                <li key={b.id}><Card>
                  <div className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-semibold tabular-nums">{amount(b)} left</p>
                      <p className="text-sm text-ink-soft">Expired on {day(b.expiryDate!)} · came in {day(b.receivedAt.slice(0, 10))}</p>
                    </div>
                    {allowed.has(b.id) ? <Badge tone="ok">Allowed</Badge> : lab && <Badge tone={lab.tone}>{lab.text}</Badge>}
                  </div>
                  {!allowed.has(b.id) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link href={`/spoilage/?product=${productId}&reason=expired`}><Button size="sm" disabled={busy}>Throw away</Button></Link>
                      <Button size="sm" variant="secondary" disabled={busy || !online} onClick={() => ask(b)} data-testid="expired-allow">Allow selling</Button>
                    </div>
                  )}
                </Card></li>
              );
            })}
          </ul>
          {!online && <p className="text-sm text-warn-600">Allowing expired stock needs internet.</p>}
        </>
      )}
      {asking && (
        <ConfirmSheet open title="Allow selling expired stock?" confirmLabel="Allow selling" cancelLabel="Not now" busy={busy} testid="expired-confirm"
          onCancel={() => ask(null)} onConfirm={() => void allow(asking)}
          body={
            <div className="space-y-3">
              <p>{amount(asking)}{product ? ` of ${product.name}` : ''} passed its date on {day(asking.expiryDate!)}. Your name is saved with this decision, and it cannot be undone here.</p>
              <Field label="Why is it fine to sell? (optional)">
                <input className={inputCls} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} data-testid="expired-note" />
              </Field>
            </div>
          } />
      )}
    </>
  );
}

function day(d: string): string {
  return new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}
