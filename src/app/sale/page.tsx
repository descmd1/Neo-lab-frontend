'use client';
import { useMemo, useState } from 'react';
import type { ProductWithUnits, Unit } from '@/lib/api/contract';
import { Button, Chip, cx, EmptyState, inputCls, PageHeader, Sheet, Skeleton, useToast } from '@/components/ui';
import { IconMinus, IconPlus, IconSearch, IconUndo, IconStar } from '@/components/icons';
import { db } from '@/lib/db/local-db';
import { relativeTime } from '@/lib/domain/dates';
import { formatMoney } from '@/lib/domain/money';
import { defaultSaleUnit, formatInBestUnit, formatQty, fromBase, parseQuantity, round4 } from '@/lib/domain/units';
import { useCan, useLive, useLocalView, useSession } from '@/lib/hooks';
import { recordSale, undoMessage, undoSale } from '@/lib/sync/actions';
import { FirstRunTip } from '@/components/FirstRunTip';

/**
 * FE-09 Quick Sale. Target: a sale in ≤3 taps / <5 s on a 2 GB Android, fully offline.
 *   tap 1: product tile   → sheet opens with the usual unit and qty 1 pre-selected
 *   tap 2: (optional) another unit or quantity
 *   tap 3: "Sell"
 */
export default function SalePage() {
  const view = useLocalView();
  const session = useSession();
  const currency = session?.business.currency ?? 'NGN';
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('Favourites');
  const [selected, setSelected] = useState<ProductWithUnits | null>(null);

  const categories = useMemo(() => [...new Set((view?.products ?? []).map((p) => p.category))].sort(), [view]);
  const products = useMemo(() => {
    if (!view) return [];
    const q = query.trim().toLowerCase();
    let list = view.products.filter((p) => defaultSaleUnit(p.units));
    if (q) return list.filter((p) => p.name.toLowerCase().includes(q) || p.sku?.toLowerCase() === q);
    if (filter === 'Favourites') list = list.filter((p) => p.isFavourite);
    else if (filter !== 'All') list = list.filter((p) => p.category === filter);
    return list;
  }, [view, query, filter]);

  return (
    <div>
      <PageHeader title="Sell" />
      <FirstRunTip id="sell" title="Selling takes two taps">Tap a product, check how much, then tap <b>Sell</b>. It works without internet: sales are sent when you are back online. Made a mistake? Tap <b>Undo</b>.</FirstRunTip>
      <div className="sticky top-[60px] lg:top-[72px] z-20 -mx-4 lg:-mx-8 lg:px-8 xl:-mx-10 xl:px-10 bg-surface px-4 pb-2 pt-1">
        <label className="relative block">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search products" className={cx(inputCls, 'pl-10')} aria-label="Search products" />
        </label>
        {!query && (
          <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4">
            {['Favourites', 'All', ...categories].map((c) => (
              <Chip key={c} active={filter === c} onClick={() => setFilter(c)}>
                {c === 'Favourites' && <IconStar width={14} height={14} className="mr-1 inline -translate-y-px" />}{c}
              </Chip>
            ))}
          </div>
        )}
      </div>

      {!view ? (
        <div className="mt-2 grid grid-cols-2 gap-2.5 min-[400px]:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 lg:gap-3">{Array.from({ length: 9 }, (_, i) => <Skeleton key={i} className="h-[104px]" />)}</div>
      ) : products.length === 0 ? (
        <div className="mt-4"><EmptyState title={query ? `Nothing called "${query}"` : 'No products here yet'} body={query ? 'Check the spelling, or add it in Products.' : 'Star products you sell most to keep them here.'} /></div>
      ) : (
        <ul className="mt-2 grid grid-cols-2 gap-2.5 min-[400px]:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 lg:gap-3" data-testid="sale-grid">
          {products.map((p) => {
            const unit = defaultSaleUnit(p.units)!;
            const qty = view.levels.get(p.id)?.qtyOnHandBase ?? 0;
            const low = p.reorderLevelBase > 0 && qty <= p.reorderLevelBase;
            return (
              <li key={p.id}>
                <button
                  onClick={() => setSelected(p)}
                  className={cx('flex h-[104px] w-full flex-col justify-between rounded-xl2 border bg-white p-3 text-left active:scale-[.97] active:bg-brand-50', qty <= 0 ? 'border-danger-600/40' : low ? 'border-warn-600/40' : 'border-line')}
                >
                  <span className="line-clamp-2 text-[15px] font-semibold leading-snug text-ink">{p.name}</span>
                  <span>
                    <span className="block text-sm font-bold text-brand-700">{formatMoney(unit.sellPriceMinor!, currency)}<span className="font-medium text-ink-faint"> / {unit.name}</span></span>
                    <span className={cx('block text-xs', qty <= 0 ? 'font-semibold text-danger-600' : low ? 'text-warn-600' : 'text-ink-faint')}>{qty <= 0 ? 'None left' : `${formatInBestUnit(qty, p.units)} left`}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <RecentSales currency={currency} />

      {selected && view && (
        <SaleSheet product={selected} onHandBase={view.levels.get(selected.id)?.qtyOnHandBase ?? 0} currency={currency} onClose={() => setSelected(null)} />
      )}
    </div>
  );
}

function SaleSheet({ product, onHandBase, currency, onClose }: { product: ProductWithUnits; onHandBase: number; currency: 'NGN' | 'GHS' | 'GBP' | 'USD' | 'EUR'; onClose: () => void }) {
  const toast = useToast();
  const priced = product.units.filter((u) => u.sellPriceMinor != null).sort((a, b) => a.factor - b.factor);
  const [unit, setUnit] = useState<Unit>(defaultSaleUnit(product.units)!);
  const [qtyText, setQtyText] = useState('1');
  const [busy, setBusy] = useState(false);
  const qty = parseQuantity(qtyText);
  const fractionOk = unit.allowFraction || (qty != null && Number.isInteger(qty));
  const valid = qty != null && qty > 0 && fractionOk;
  const total = valid ? Math.round(unit.sellPriceMinor! * qty!) : 0;
  const after = valid ? round4(onHandBase - qty! * unit.factor) : onHandBase;

  const step = (d: number) => {
    const cur = qty ?? 0;
    const inc = unit.allowFraction && cur < 1 && d < 0 ? 0.5 : 1;
    setQtyText(formatQty(Math.max(unit.allowFraction ? 0.5 : 1, round4(cur + d * inc))));
  };

  const sell = async () => {
    if (!valid || busy) return;
    setBusy(true);
    try {
      const e = await recordSale(product, unit, qty!);
      onClose();
      toast({
        text: `Sold ${formatQty(qty!)} ${unit.name} ${product.name} · ${formatMoney(total, currency)}`,
        action: { label: 'Undo', onClick: () => void undoSale(e.id, product.id).then((how) => toast({ text: undoMessage(how) }, 3500)) },
      }, 6000);
    } catch (err) {
      toast({ text: (err as Error).message, tone: 'danger' });
      setBusy(false);
    }
  };

  const quick = unit.allowFraction ? ['½', '1', '2', '3', '5'] : ['1', '2', '3', '5', '10'];

  return (
    <Sheet
      open
      onClose={onClose}
      title={product.name}
      footer={
        <Button size="lg" block onClick={sell} disabled={!valid || busy} data-testid="sell-button">
          Sell · {formatMoney(total, currency)}
        </Button>
      }
    >
      {priced.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold text-ink-soft">Selling by</legend>
          <div className="flex flex-wrap gap-2">
            {priced.map((u) => (
              <button
                key={u.id}
                onClick={() => { setUnit(u); if (!u.allowFraction && qty != null && !Number.isInteger(qty)) setQtyText('1'); }}
                className={cx('min-h-tap rounded-xl border-2 px-3 py-1.5 text-left', u.id === unit.id ? 'border-brand-600 bg-brand-50' : 'border-line bg-white')}
                aria-pressed={u.id === unit.id}
              >
                <span className="block text-sm font-semibold">{u.name}</span>
                <span className="block text-xs text-ink-soft">{formatMoney(u.sellPriceMinor!, currency)}</span>
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="mt-5">
        <p className="mb-2 text-sm font-semibold text-ink-soft">How many {unit.name}?</p>
        <div className="flex items-center gap-3">
          <button onClick={() => step(-1)} className="grid h-14 w-14 place-items-center rounded-xl border border-line bg-white" aria-label="Less"><IconMinus /></button>
          <input
            value={qtyText}
            onChange={(e) => setQtyText(e.target.value)}
            onFocus={(e) => e.target.select()}
            inputMode="decimal"
            className={cx(inputCls, 'h-14 flex-1 text-center text-2xl font-bold tabular-nums')}
            aria-label="Quantity"
            onKeyDown={(e) => e.key === 'Enter' && sell()}
          />
          <button onClick={() => step(1)} className="grid h-14 w-14 place-items-center rounded-xl border border-line bg-white" aria-label="More"><IconPlus /></button>
        </div>
        <div className="mt-2 flex gap-2">
          {quick.map((q) => <Chip key={q} active={qtyText === q} onClick={() => setQtyText(q)} className="flex-1">{q}</Chip>)}
        </div>
        {!fractionOk && <p className="mt-2 text-sm text-danger-600">{unit.name} is sold whole — no fractions.</p>}
        {qty == null && qtyText.trim() !== '' && <p className="mt-2 text-sm text-danger-600">Type a number, like 2 or 1½.</p>}
      </div>

      <div className={cx('mt-5 rounded-xl px-3 py-2.5 text-sm', after < 0 ? 'bg-warn-100 text-warn-600' : 'bg-surface-sunk text-ink-soft')}>
        {after < 0
          ? <>Stock shows only {formatInBestUnit(Math.max(onHandBase, 0), product.units)}. You can still sell — we’ll ask you to check the count later.</>
          : <>Leaves {formatInBestUnit(after, product.units)} ({formatQty(fromBase(after, unit))} {unit.name})</>}
      </div>
    </Sheet>
  );
}

function RecentSales({ currency }: { currency: 'NGN' | 'GHS' | 'GBP' | 'USD' | 'EUR' }) {
  const toast = useToast();
  const canDelete = useCan('deleteRecords');
  const recent = useLive(() => db().journal.orderBy('occurredAt').reverse().limit(6).toArray());
  if (!recent?.length) return null;
  return (
    <section className="mt-6">
      <h2 className="mb-2 text-sm font-bold text-ink-soft">Recent sales on this phone</h2>
      <ul className="divide-y divide-line rounded-xl2 border border-line bg-white">
        {recent.map((r) => {
          const undoable = !r.voided && (canDelete || Date.now() - Date.parse(r.occurredAt) < 10 * 60_000);
          return (
            <li key={r.id} className={cx('flex items-center gap-3 px-4 py-2.5 text-sm', r.voided && 'opacity-50')}>
              <div className="min-w-0 flex-1">
                <p className={cx('truncate font-medium', r.voided && 'line-through')}>{formatQty(r.qty)} {r.unitName} · {r.productName}</p>
                <p className="text-xs text-ink-faint">{relativeTime(r.occurredAt)}{r.voided ? ' · undone' : ''}</p>
              </div>
              <span className="font-semibold tabular-nums">{formatMoney(r.totalMinor, currency)}</span>
              {undoable && (
                <button className="grid min-h-[40px] min-w-[40px] place-items-center rounded-lg text-ink-soft hover:bg-surface-sunk" aria-label={`Undo sale of ${r.productName}`} onClick={() => void undoSale(r.id, r.productId).then((how) => toast({ text: undoMessage(how) }, 3500))}>
                  <IconUndo width={18} height={18} />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
