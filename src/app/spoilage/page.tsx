'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import type { AdjustmentReason, CurrencyCode, ProductWithUnits, SpoilageReason } from '@/lib/api/contract';
import { Badge, Button, Chip, cx, EmptyState, Field, inputCls, PageHeader, Skeleton, useToast } from '@/components/ui';
import { ProductPicker } from '@/components/ProductPicker';
import { ProductThumb } from '@/components/ProductThumb';
import { expiryLabel } from '@/lib/domain/dates';
import { formatMoney } from '@/lib/domain/money';
import { baseUnit, formatInBestUnit } from '@/lib/domain/units';
import { ADJUSTMENT_REASONS, checkWriteOff, SPOILAGE_REASONS } from '@/lib/domain/writeoff';
import { useCan, useLocalView, useSession } from '@/lib/hooks';
import { recordAdjustment, recordSpoilage } from '@/lib/sync/actions';
import type { LocalView } from '@/lib/sync/local-stock';

/**
 * FE-12 Spoiled / damaged, plus stock adjustments.
 *   /spoilage/?product=<id>&reason=expired   (linked from the expiring list, FE-14)
 * Anyone can record spoilage. Only owners/managers can adjust (server rejects attendants too).
 */
export default function SpoilagePage() {
  return <Suspense fallback={<Skeleton className="h-40" />}><Inner /></Suspense>;
}

function Inner() {
  const view = useLocalView();
  const params = useSearchParams();
  if (!view) return <Skeleton className="h-40" />;
  if (!view.products.length) {
    return (
      <div>
        <PageHeader title="Spoiled / damaged" back="/" />
        <EmptyState title="Add your products first" action={<Link href="/products/"><Button>Go to products</Button></Link>} />
      </div>
    );
  }
  return <WriteOffForm view={view} preselect={params.get('product')} initialReason={params.get('reason')} initialMode={params.get('mode') === 'adjust' ? 'adjustment' : 'spoilage'} />;
}

function WriteOffForm({ view, preselect, initialReason, initialMode }: { view: LocalView; preselect: string | null; initialReason: string | null; initialMode: 'spoilage' | 'adjustment' }) {
  const toast = useToast();
  const canAdjust = useCan('adjustStock');
  const canCost = useCan('viewCost');
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';

  const [mode, setMode] = useState<'spoilage' | 'adjustment'>(canAdjust ? initialMode : 'spoilage');
  const [product, setProduct] = useState<ProductWithUnits | undefined>(() => view.products.find((p) => p.id === preselect));
  const [unitId, setUnitId] = useState(() => (product ? baseUnit(product.units)?.id ?? '' : ''));
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState<SpoilageReason | AdjustmentReason | undefined>(() => (SPOILAGE_REASONS.some((r) => r.value === initialReason) ? (initialReason as SpoilageReason) : undefined));
  const [direction, setDirection] = useState<'add' | 'remove'>('add');
  const [note, setNote] = useState('');
  const [picking, setPicking] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  const [busy, setBusy] = useState(false);

  // keep the picked product fresh as stock changes
  const live = product ? view.products.find((p) => p.id === product.id) : undefined;
  const unit = live?.units.find((u) => u.id === unitId);
  const level = live ? view.levels.get(live.id) : undefined;
  const onHand = level?.qtyOnHandBase ?? 0;
  const result = checkWriteOff({ mode, unit, qty, reason, note, direction, onHandBase: onHand });
  const errs = showErrors && !result.ok ? result.errors : {};
  const cost = level?.lastCostPerBaseMinor;
  const reasons = mode === 'spoilage' ? SPOILAGE_REASONS : ADJUSTMENT_REASONS;
  const batches = live ? view.batches.filter((b) => b.productId === live.id && b.qtyRemainingBase > 0 && b.expiryDate).sort((a, b) => (a.expiryDate! < b.expiryDate! ? -1 : 1)).slice(0, 3) : [];

  const switchMode = (m: 'spoilage' | 'adjustment') => { setMode(m); setReason(undefined); setShowErrors(false); };
  const pick = (p: ProductWithUnits) => { setProduct(p); setUnitId(baseUnit(p.units)?.id ?? p.units[0]?.id ?? ''); setPicking(false); };

  const save = async () => {
    setShowErrors(true);
    if (!live) { toast({ text: 'Choose a product first.', tone: 'danger' }); return; }
    if (!result.ok) return;
    setBusy(true);
    try {
      if (mode === 'spoilage') await recordSpoilage(live, unit!, result.qty, reason as SpoilageReason, note.trim() || undefined);
      else await recordAdjustment(live.id, result.deltaBase, reason as AdjustmentReason, note.trim() || undefined);
      toast({ text: mode === 'spoilage' ? `Recorded: ${qty} ${unit!.name} of ${live.name} thrown away.` : `Stock ${result.deltaBase > 0 ? 'added' : 'taken away'}: ${qty} ${unit!.name} of ${live.name}.` });
      setQty(''); setNote(''); setReason(undefined); setShowErrors(false);
    } catch (e) {
      toast({ text: e instanceof Error ? e.message : 'Could not save', tone: 'danger' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 pb-24 lg:max-w-3xl">
      <PageHeader title={mode === 'spoilage' ? 'Spoiled / damaged' : 'Fix stock'} back="/" sub={mode === 'spoilage' ? 'Record stock you had to throw away or lost.' : 'Add found stock, or correct a mistake.'} />

      {canAdjust && (
        <div className="grid grid-cols-2 gap-2" role="tablist">
          <Chip active={mode === 'spoilage'} onClick={() => switchMode('spoilage')} className="min-h-tap" role="tab" aria-selected={mode === 'spoilage'}>Thrown away / lost</Chip>
          <Chip active={mode === 'adjustment'} onClick={() => switchMode('adjustment')} className="min-h-tap" role="tab" aria-selected={mode === 'adjustment'} data-testid="mode-adjust">Found / fix a mistake</Chip>
        </div>
      )}

      <section className="space-y-4 rounded-xl2 border border-line bg-white p-4">
        <div>
          <span className="mb-1 block text-sm font-semibold">Product</span>
          <button onClick={() => setPicking(true)} className="flex min-h-tap w-full items-center gap-3 rounded-xl border border-line px-3 py-2 text-left" data-testid="writeoff-pick-product">
            {live ? (
              <>
                <ProductThumb p={live} size={36} />
                <span className="flex-1">
                  <span className="block font-semibold">{live.name}</span>
                  <span className={cx('block text-xs', onHand <= 0 ? 'text-danger-600' : 'text-ink-faint')}>{onHand <= 0 ? 'None left' : `${formatInBestUnit(onHand, live.units)} in stock`}</span>
                </span>
              </>
            ) : <span className="text-ink-faint">Choose a product…</span>}
          </button>
        </div>

        {live && mode === 'spoilage' && batches.length > 0 && (
          <div className="rounded-xl bg-surface-sunk p-3 text-sm">
            <p className="font-semibold">Earliest expiry first</p>
            <ul className="mt-1 space-y-1">
              {batches.map((b) => {
                const lab = expiryLabel(b.expiryDate);
                return (
                  <li key={b.id} className="flex items-center justify-between gap-2">
                    <span className="tabular-nums text-ink-soft">{formatInBestUnit(b.qtyRemainingBase, live.units)}</span>
                    {lab && <Badge tone={lab.tone}>{lab.text}</Badge>}
                  </li>
                );
              })}
            </ul>
            <p className="mt-1 text-xs text-ink-faint">What you throw away comes off the oldest stock first.</p>
          </div>
        )}

        {live && (
          <>
            {mode === 'adjustment' && (
              <div className="flex gap-2">
                <Chip active={direction === 'add'} onClick={() => setDirection('add')}>+ Add to stock</Chip>
                <Chip active={direction === 'remove'} onClick={() => setDirection('remove')}>− Take from stock</Chip>
              </div>
            )}
            <div>
              <span className="mb-1 block text-sm font-semibold">How many</span>
              <div className="flex flex-wrap gap-2">
                {[...live.units].sort((a, b) => a.factor - b.factor).map((u) => <Chip key={u.id} active={unitId === u.id} onClick={() => setUnitId(u.id)}>{u.name}</Chip>)}
              </div>
              <input inputMode="decimal" value={qty} onChange={(e) => setQty(e.target.value)} placeholder="0" className={cx(inputCls, 'mt-2 text-lg font-semibold tabular-nums', errs.qty && 'border-danger-600')} aria-label={`Number of ${unit?.name ?? 'units'}`} data-testid="writeoff-qty" />
              {errs.qty && <p className="mt-1 text-xs font-medium text-danger-600">{errs.qty}</p>}
            </div>
          </>
        )}

        <div>
          <span className="mb-1 block text-sm font-semibold">Why?</span>
          <div className="flex flex-wrap gap-2">
            {reasons.map((r) => <Chip key={r.value} active={reason === r.value} onClick={() => setReason(r.value)}>{r.label}</Chip>)}
          </div>
          {errs.reason && <p className="mt-1 text-xs font-medium text-danger-600">{errs.reason}</p>}
        </div>

        <Field label={reason === 'other' ? 'What happened?' : 'Note (optional)'} error={errs.note}>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Bag got wet in the rain" className={cx(inputCls, errs.note && 'border-danger-600')} />
        </Field>

        {result.ok && result.warning && <p className="rounded-lg bg-warn-100 px-3 py-2 text-xs font-medium text-warn-600">{result.warning}</p>}
        {result.ok && canCost && cost != null && (
          <p className="text-sm text-ink-soft">
            {result.deltaBase < 0 ? 'Value lost' : 'Value added'}: <span className={cx('font-semibold', result.deltaBase < 0 ? 'text-danger-600' : 'text-ok-600')}>{formatMoney(Math.round(Math.abs(result.deltaBase) * cost), currency)}</span> <span className="text-xs text-ink-faint">at cost price</span>
          </p>
        )}
      </section>

      <div className="fixed inset-x-0 bottom-[60px] z-20 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur lg:bottom-0 lg:left-64 lg:px-8 xl:px-10">
        <div className="mx-auto max-w-2xl lg:mr-0 lg:max-w-md">
          <Button block size="lg" variant={mode === 'spoilage' ? 'danger' : 'primary'} onClick={save} disabled={busy || !live} data-testid="save-writeoff">
            {mode === 'spoilage' ? 'Record thrown away' : 'Save stock change'}
          </Button>
        </div>
      </div>

      <ProductPicker open={picking} products={view.products} onPick={pick} onClose={() => setPicking(false)} />
    </div>
  );
}
