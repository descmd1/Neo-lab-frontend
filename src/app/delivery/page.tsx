'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useMemo, useState } from 'react';
import type { CurrencyCode, ProductWithUnits } from '@/lib/api/contract';
import { Button, Chip, cx, EmptyState, Field, inputCls, PageHeader, Skeleton, useToast } from '@/components/ui';
import { ProductPicker } from '@/components/ProductPicker';
import { IconPlus, IconTrash } from '@/components/icons';
import { ProductThumb } from '@/components/ProductThumb';
import { db } from '@/lib/db/local-db';
import { localDate } from '@/lib/domain/dates';
import { checkDeliveryLine, deliveryTotal, deliveryUnit, type DeliveryLineArgs, type DeliveryLineDraft } from '@/lib/domain/delivery';
import { uuid } from '@/lib/domain/ids';
import { currencySymbol, formatMoney } from '@/lib/domain/money';
import { formatInBestUnit, formatQty, toBase } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';
import { recordStockIn } from '@/lib/sync/actions';
import type { LocalView } from '@/lib/sync/local-stock';
import { FirstRunTip } from '@/components/FirstRunTip';

/**
 * FE-11 Record a delivery. Several items per delivery; each line becomes one `stock_in` event
 * (its own batch, so FEFO sells the earliest expiry first). Works offline.
 * Attendants can record deliveries but never see or enter cost.
 */
export default function DeliveryPage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

function Inner() {
  const view = useLocalView();
  const canRecord = useCan('recordDelivery');
  const preselect = useSearchParams().get('product');
  if (!canRecord) return <div><PageHeader title="Record a delivery" back="/" /><EmptyState title="You can't record deliveries" /></div>;
  if (!view) return <Skeleton className="h-40" />;
  if (!view.products.length) {
    return (
      <div>
        <PageHeader title="Record a delivery" back="/" />
        <EmptyState title="Add your products first" body="Deliveries are recorded against your products." action={<Link href="/products/"><Button>Go to products</Button></Link>} />
      </div>
    );
  }
  return <DeliveryForm view={view} preselect={preselect} />;
}

const newLine = (p?: ProductWithUnits): DeliveryLineDraft => ({
  key: uuid(), productId: p?.id ?? '', unitId: p ? deliveryUnit(p.units)?.id ?? '' : '', qty: '', cost: '', costMode: 'unit', expiry: '',
});

function DeliveryForm({ view, preselect }: { view: LocalView; preselect: string | null }) {
  const toast = useToast();
  const canCost = useCan('viewCost');
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';
  const suppliers = useLive(() => db().suppliers.orderBy('name').toArray()) ?? [];
  const [supplierId, setSupplierId] = useState<string>();
  const [lines, setLines] = useState<DeliveryLineDraft[]>(() => [newLine(view.products.find((p) => p.id === preselect))]);
  const [picking, setPicking] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<DeliveryLineArgs[] | null>(null);
  const today = localDate();

  const checks = useMemo(() => lines.map((l) => checkDeliveryLine(l, view.products, today)), [lines, view.products, today]);
  const okLines = checks.flatMap((c) => (c.ok ? [c.args] : []));
  const total = deliveryTotal(okLines);

  const update = (key: string, patch: Partial<DeliveryLineDraft>) => setLines((x) => x.map((l) => (l.key === key ? { ...l, ...patch } : l)));

  const save = async () => {
    setShowErrors(true);
    if (checks.some((c) => !c.ok)) { toast({ text: 'Some lines need fixing.', tone: 'danger' }); return; }
    setBusy(true);
    try {
      for (const a of okLines) await recordStockIn({ ...a, costPerUnitMinor: canCost ? a.costPerUnitMinor : undefined, supplierId });
      setSaved(okLines);
      toast({ text: `Delivery saved: ${okLines.length} ${okLines.length === 1 ? 'item' : 'items'}. Stock updated.` });
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  if (saved) {
    return (
      <div className="space-y-4 lg:max-w-3xl">
        <PageHeader title="Delivery saved" sub={supplierId ? suppliers.find((s) => s.id === supplierId)?.name : undefined} />
        <ul className="divide-y divide-line overflow-hidden rounded-xl2 border border-line bg-white" data-testid="delivery-saved">
          {saved.map((a, i) => (
            <li key={i} className="flex items-center gap-3 px-4 py-3 text-sm">
              <span className="flex-1 font-medium">{a.product.name}</span>
              <span className="tabular-nums text-ink-soft">+{formatQty(a.qty)} {a.unit.name}</span>
            </li>
          ))}
        </ul>
        {canCost && total.totalMinor > 0 && <p className="text-center text-sm text-ink-soft">Total cost {formatMoney(total.totalMinor, currency)}</p>}
        <div className="flex gap-3">
          <Button variant="secondary" size="lg" className="flex-1" onClick={() => { setSaved(null); setShowErrors(false); setLines([newLine()]); setSupplierId(undefined); }}>Record another</Button>
          <Link href="/" className="flex-1"><Button size="lg" block>Done</Button></Link>
        </div>
      </div>
    );
  }

  const pickingLine = lines.find((l) => l.key === picking);

  return (
    <div className="space-y-4 pb-24 lg:max-w-3xl">
      <PageHeader title="Record a delivery" back="/" sub="What came in today. Works with no internet." />
      <FirstRunTip id="delivery" title="Record goods as they arrive">Pick the product, how much came, and the expiry date if it has one. The oldest stock is sold first, so dates help you throw away less.</FirstRunTip>

      {!!suppliers.length && (
        <section>
          <p className="mb-1.5 text-sm font-semibold">From (optional)</p>
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
            {suppliers.map((s) => <Chip key={s.id} active={supplierId === s.id} onClick={() => setSupplierId(supplierId === s.id ? undefined : s.id)}>{s.name}</Chip>)}
          </div>
        </section>
      )}

      <ul className="space-y-3" data-testid="delivery-lines">
        {lines.map((l, i) => {
          const c = checks[i];
          const errs = showErrors && !c.ok ? c.errors : {};
          const p = view.products.find((x) => x.id === l.productId);
          const unit = p?.units.find((u) => u.id === l.unitId);
          const qty = c.ok ? c.args.qty : null;
          return (
            <li key={l.key} className={cx('rounded-xl2 border bg-white p-3', Object.keys(errs).length ? 'border-danger-600/60' : 'border-line')}>
              <div className="flex items-center gap-2">
                <button onClick={() => setPicking(l.key)} className={cx('flex min-h-tap flex-1 items-center gap-3 rounded-xl border px-3 text-left', errs.product ? 'border-danger-600' : 'border-line')} data-testid="delivery-pick-product">
                  {p ? <><ProductThumb p={p} size={32} /><span className="font-semibold">{p.name}</span></> : <span className="text-ink-faint">Choose a product…</span>}
                </button>
                {lines.length > 1 && (
                  <button onClick={() => setLines((x) => x.filter((y) => y.key !== l.key))} className="grid min-h-tap min-w-tap place-items-center rounded-full text-ink-soft hover:bg-surface-sunk" aria-label="Remove this line">
                    <IconTrash width={20} height={20} />
                  </button>
                )}
              </div>
              {errs.product && <p className="mt-1 text-xs font-medium text-danger-600">{errs.product}</p>}

              {p && (
                <>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {[...p.units].sort((a, b) => b.factor - a.factor).map((u) => <Chip key={u.id} active={l.unitId === u.id} onClick={() => update(l.key, { unitId: u.id })}>{u.name}</Chip>)}
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <Field label="How many" error={errs.qty}>
                      <input inputMode="decimal" value={l.qty} onChange={(e) => update(l.key, { qty: e.target.value })} placeholder="0" className={cx(inputCls, 'text-lg font-semibold tabular-nums', errs.qty && 'border-danger-600')} data-testid="delivery-qty" />
                    </Field>
                    <Field label="Expiry date" error={errs.expiry}>
                      <input type="date" value={l.expiry} onChange={(e) => update(l.key, { expiry: e.target.value })} className={inputCls} />
                    </Field>
                  </div>
                  {qty != null && unit && unit.factor !== 1 && (
                    <p className="mt-1 text-xs text-ink-faint">= {formatInBestUnit(toBase(qty, unit), p.units.filter((u) => u.isBase))} in stock</p>
                  )}
                  {canCost && (
                    <div className="mt-3">
                      <div className="mb-1 flex items-center justify-between">
                        <span className="text-sm font-semibold">What you paid (optional)</span>
                        <div className="flex gap-1">
                          <Chip className="min-h-[32px] px-2.5 text-xs" active={l.costMode === 'unit'} onClick={() => update(l.key, { costMode: 'unit' })}>per {unit?.name ?? 'unit'}</Chip>
                          <Chip className="min-h-[32px] px-2.5 text-xs" active={l.costMode === 'total'} onClick={() => update(l.key, { costMode: 'total' })}>total</Chip>
                        </div>
                      </div>
                      <label className="relative block">
                        <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint">{currencySymbol(currency)}</span>
                        <input inputMode="decimal" value={l.cost} onChange={(e) => update(l.key, { cost: e.target.value })} placeholder="0" className={cx(inputCls, 'pl-10 tabular-nums', errs.cost && 'border-danger-600')} aria-label="Cost" />
                      </label>
                      {errs.cost && <p className="mt-1 text-xs font-medium text-danger-600">{errs.cost}</p>}
                      {c.ok && c.args.costPerUnitMinor != null && l.costMode === 'total' && <p className="mt-1 text-xs text-ink-faint">{formatMoney(c.args.costPerUnitMinor, currency)} per {unit?.name}</p>}
                    </div>
                  )}
                  {c.ok && c.warning && <p className="mt-2 rounded-lg bg-warn-100 px-2.5 py-1.5 text-xs font-medium text-warn-600">{c.warning}</p>}
                </>
              )}
            </li>
          );
        })}
      </ul>

      <Button variant="secondary" block onClick={() => setLines((x) => [...x, newLine()])} data-testid="delivery-add-line"><IconPlus width={20} height={20} /> Add another item</Button>

      {canCost && total.totalMinor > 0 && (
        <p className="text-center text-sm text-ink-soft">Total so far <span className="font-semibold text-ink">{formatMoney(total.totalMinor, currency)}</span>{total.unknown ? ` · ${total.unknown} without cost` : ''}</p>
      )}

      <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
        <div className="mx-auto max-w-2xl lg:mr-0 lg:max-w-md">
          <Button block size="lg" onClick={save} disabled={busy} data-testid="save-delivery">Save delivery ({lines.length} {lines.length === 1 ? 'item' : 'items'})</Button>
        </div>
      </div>

      <ProductPicker
        open={!!pickingLine}
        products={view.products}
        onClose={() => setPicking(null)}
        onPick={(p) => { if (pickingLine) update(pickingLine.key, { productId: p.id, unitId: deliveryUnit(p.units)?.id ?? '' }); setPicking(null); }}
      />
    </div>
  );
}
