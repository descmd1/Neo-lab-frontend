'use client';
import { useCallback, useEffect, useState } from 'react';
import type { ProductWithUnits } from '@/lib/api/contract';
import { Badge, Button, cx, Field, inputCls, Sheet, useToast } from '@/components/ui';
import { confirmCount, listCounts, returnCount, type CountReviewItem, type CountReviewState } from '@/lib/counts/review';
import { fromDecimalString } from '@/lib/domain/decimal';
import { relativeTime } from '@/lib/domain/dates';
import { baseUnit, formatQty } from '@/lib/domain/units';
import { useCan, useOutboxCounts, useSession, useSyncStatus } from '@/lib/hooks';

/**
 * DEF-028: counts sent for review, on the Count screen. What each person sees comes from the service layer
 * (listCounts): owners and managers the shop's, attendants their own. Confirming and returning are owner/manager
 * actions on counts that are on the server; a held count (unsent, someone else's) is shown read-only.
 */

const STATE: Record<Exclude<CountReviewState, 'draft'>, { text: (i: CountReviewItem) => string; tone: 'neutral' | 'ok' | 'warn' | 'danger' | 'brand' }> = {
  waiting_to_send: { text: () => 'Waiting to send', tone: 'neutral' },
  held: { text: (i) => `Held: not yet sent by ${i.countedBy.name}`, tone: 'warn' },
  awaiting_confirmation: { text: () => 'Awaiting confirmation', tone: 'brand' },
  confirmed: { text: (i) => `Confirmed by ${i.confirmedBy?.name ?? 'someone'}`, tone: 'ok' },
  returned: { text: (i) => `Returned by ${i.returnedBy?.name ?? 'someone'}`, tone: 'danger' },
};

const at = (iso?: string) => (iso ? new Date(iso).toLocaleString() : '—');

export function CountReviews({ products }: { products: ProductWithUnits[] }) {
  const session = useSession();
  const sync = useSyncStatus();
  const outbox = useOutboxCounts();
  const [items, setItems] = useState<CountReviewItem[]>();
  const [error, setError] = useState<string>();
  const [open, setOpen] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try { setItems(await listCounts()); setError(undefined); } catch (e) { setError((e as Error).message); }
  }, []);
  // Re-read after every sync and whenever the outbox changes (sent for review, sent, signed-in person changed).
  // Not while a sync is running: the list is read again when it finishes, so the two never compete.
  const syncing = sync.phase === 'syncing';
  useEffect(() => { if (!syncing) void refresh(); }, [refresh, syncing, session?.user.id, sync.lastSyncAt, outbox.waiting, outbox.rejected]);

  const shown = (items ?? []).filter((i) => i.state !== 'draft');
  if (!shown.length && !error) return null;
  const current = shown.find((i) => i.id === open);

  return (
    <section data-testid="count-reviews">
      <h2 className="mb-2 text-sm font-bold text-ink-soft">Counts sent for review</h2>
      {error && <p className="mb-2 text-sm text-danger-600">Could not load counts from the server: {error}</p>}
      <ul className="divide-y divide-line rounded-xl2 border border-line bg-white">
        {shown.map((i) => {
          const s = STATE[i.state as keyof typeof STATE];
          return (
            <li key={i.id}>
              <button className="flex w-full items-center gap-3 px-4 py-3 text-left text-sm" onClick={() => setOpen(i.id)} data-testid={`count-review-${i.state}`}>
                <div className="flex-1">
                  <p className="font-medium">{i.label || 'Stock count'}</p>
                  <p className="text-xs text-ink-faint">Counted by {i.countedBy.name}{i.submittedAt ? ` · sent ${relativeTime(i.submittedAt)}` : ''} · {i.lines.length} items</p>
                </div>
                {i.stale && i.state === 'awaiting_confirmation' && <Badge tone="warn">Old count</Badge>}
                <Badge tone={s.tone}>{s.text(i)}</Badge>
              </button>
            </li>
          );
        })}
      </ul>
      {current && <ReviewSheet item={current} products={products} onClose={() => setOpen(null)} onChanged={refresh} />}
    </section>
  );
}

function ReviewSheet({ item, products, onClose, onChanged }: { item: CountReviewItem; products: ProductWithUnits[]; onClose: () => void; onChanged: () => Promise<void> }) {
  const toast = useToast();
  const canSubmit = useCan('submitCount');
  const [busy, setBusy] = useState(false);
  const [ack, setAck] = useState(false);
  const [returning, setReturning] = useState(false);
  const [reason, setReason] = useState('');
  const byId = new Map(products.map((p) => [p.id, p]));
  const stale = !!item.stale && item.state === 'awaiting_confirmation';

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      toast({ text: done });
      await onChanged();
      onClose();
    } catch (e) {
      toast({ text: (e as Error).message, tone: 'danger' });
      await onChanged();
    } finally {
      setBusy(false);
    }
  };

  const footer = item.canConfirm && canSubmit ? (
    returning ? (
      <div className="space-y-3">
        <Field label="Why are you sending it back?"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} data-testid="return-reason" /></Field>
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setReturning(false)} disabled={busy}>Cancel</Button>
          <Button variant="danger" className="flex-[2]" disabled={busy || !reason.trim()} onClick={() => run(() => returnCount(item.id, reason), 'Count sent back. Stock was not changed.')} data-testid="return-count-send">Send back</Button>
        </div>
      </div>
    ) : (
      <div className="space-y-3">
        {stale && (
          <label className="flex items-start gap-2 text-sm">
            <input type="checkbox" className="mt-1 h-5 w-5" checked={ack} onChange={(e) => setAck(e.target.checked)} data-testid="stale-acknowledge" />
            <span>I have checked the counting date and the changes since. Confirm this old count anyway.</span>
          </label>
        )}
        <div className="flex gap-3">
          <Button variant="secondary" className="flex-1" onClick={() => setReturning(true)} disabled={busy} data-testid="return-count">Send back</Button>
          <Button className="flex-[2]" disabled={busy || (stale && !ack)} onClick={() => run(() => confirmCount(item.id, stale ? { acknowledgeChangesSinceCount: true } : {}), 'Count confirmed. Stock updated.')} data-testid="confirm-review">Confirm count</Button>
        </div>
      </div>
    )
  ) : undefined;

  return (
    <Sheet open onClose={onClose} title={item.label || 'Stock count'} footer={footer}>
      <dl className="mb-4 grid grid-cols-2 gap-x-3 gap-y-1 text-sm" data-testid="review-people">
        <dt className="text-ink-soft">Counted by</dt><dd className="font-semibold" data-testid="review-counted-by">{item.countedBy.name}</dd>
        <dt className="text-ink-soft">Counted</dt><dd>{at(item.lines[0]?.countedAt ?? item.startedAt)}</dd>
        <dt className="text-ink-soft">Sent</dt><dd>{at(item.submittedAt)}</dd>
        {item.confirmedBy && <><dt className="text-ink-soft">Confirmed by</dt><dd className="font-semibold" data-testid="review-confirmed-by">{item.confirmedBy.name}</dd><dt className="text-ink-soft">Confirmed</dt><dd>{at(item.confirmedAt)}</dd></>}
        {item.returnedBy && <><dt className="text-ink-soft">Returned by</dt><dd className="font-semibold">{item.returnedBy.name}</dd><dt className="text-ink-soft">Reason</dt><dd data-testid="review-return-reason">{item.returnReason}</dd></>}
      </dl>

      {item.state === 'held' && <p className="mb-3 rounded-xl bg-warn-100 p-3 text-sm text-warn-600" data-testid="review-held-note">{item.countedBy.name} has not sent this count yet. Only they can send it, by signing in on this phone. It can be confirmed once it has been sent.</p>}
      {item.state === 'waiting_to_send' && <p className="mb-3 rounded-xl bg-surface-sunk p-3 text-sm">This count will be sent for review the next time this phone is online.</p>}
      {item.state === 'awaiting_confirmation' && !item.canConfirm && <p className="mb-3 rounded-xl bg-surface-sunk p-3 text-sm">Waiting for an owner or manager to confirm it.</p>}

      {stale && (
        <div className="mb-3 rounded-xl border border-warn-600/40 bg-warn-100 p-3 text-sm" data-testid="stale-warning">
          <p className="font-semibold text-warn-600">This count may be out of date.</p>
          <ul className="mt-1 list-disc pl-5">
            {item.staleReasons?.includes('age_threshold_exceeded') && <li>It was counted more than {item.staleThresholdHours ?? '?'} hours ago.</li>}
            {item.staleReasons?.includes('stock_movement_detected') && <li>Stock of some items changed after they were counted (shown below).</li>}
          </ul>
          <p className="mt-1 text-xs">Confirming sets each item to what was counted, as of when it was counted. Changes after that still apply.</p>
        </div>
      )}

      <table className="w-full text-sm">
        <thead className="text-left text-xs uppercase tracking-wide text-ink-faint">
          <tr><th className="py-1 font-semibold">Item</th><th className="py-1 text-right font-semibold">Expected</th><th className="py-1 text-right font-semibold">Counted</th></tr>
        </thead>
        <tbody className="divide-y divide-line">
          {item.lines.map((l) => {
            const p = byId.get(l.productId);
            const unit = p ? baseUnit(p.units)?.name : '';
            const ch = l.changesSinceCount;
            return (
              <tr key={l.productId}>
                <td className="py-2 font-medium">
                  {p?.name ?? 'Item'}
                  {ch && ch.movementCount > 0 && (
                    <span className="block text-xs font-normal text-warn-600">
                      Since counting: {formatQty(fromDecimalString(ch.salesBase))} sold{fromDecimalString(ch.otherMovementsBase) ? `, ${formatQty(fromDecimalString(ch.otherMovementsBase))} other` : ''} ({ch.movementCount} {ch.movementCount === 1 ? 'change' : 'changes'})
                    </span>
                  )}
                </td>
                <td className="py-2 text-right tabular-nums text-ink-soft">{formatQty(fromDecimalString(l.expectedBase))}</td>
                <td className={cx('py-2 text-right tabular-nums')}>{formatQty(fromDecimalString(l.countedBase))} <span className="text-ink-faint">{unit}</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Sheet>
  );
}
