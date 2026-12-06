'use client';
import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ProductWithUnits } from '@/lib/api/contract';
import { Badge, Button, Chip, cx, EmptyState, inputCls, PageHeader, Skeleton } from '@/components/ui';
import { ProductThumb as Thumb } from '@/components/ProductThumb';
import { IconChevron, IconPlus, IconSearch, IconStar } from '@/components/icons';
import { formatMoney } from '@/lib/domain/money';
import { matchesProduct } from '@/lib/domain/products';
import { defaultSaleUnit, formatInBestUnit } from '@/lib/domain/units';
import { useCan, useLocalView, useSession } from '@/lib/hooks';

/** FE-06 Product list: search, filter by shelf, see stock at a glance. */
export default function ProductsPage() {
  const view = useLocalView();
  const canEdit = useCan('editProducts');
  const currency = useSession()?.business.currency ?? 'NGN';
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState('All');

  const categories = useMemo(() => [...new Set((view?.products ?? []).map((p) => p.category))].sort(), [view]);
  const list = useMemo(() => (view?.products ?? []).filter((p) => matchesProduct(p, query) && (query || cat === 'All' || p.category === cat)), [view, query, cat]);

  return (
    <div>
      <PageHeader
        title="Products"
        back="/more/"
        sub={view ? `${view.products.length} ${view.products.length === 1 ? 'product' : 'products'}` : undefined}
        action={canEdit ? <Link href="/products/edit/"><Button size="sm" data-testid="add-product"><IconPlus width={18} height={18} /> Add</Button></Link> : undefined}
      />

      <div className="sticky top-[60px] z-20 -mx-4 bg-surface px-4 pb-2 pt-1">
        <label className="relative block">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, shelf or code" className={cx(inputCls, 'pl-10')} aria-label="Search products" />
        </label>
        {!query && categories.length > 1 && (
          <div className="no-scrollbar -mx-4 mt-2 flex gap-2 overflow-x-auto px-4">
            {['All', ...categories].map((c) => <Chip key={c} active={cat === c} onClick={() => setCat(c)}>{c}</Chip>)}
          </div>
        )}
      </div>

      {!view ? (
        <div className="mt-2 space-y-2">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-16" />)}</div>
      ) : view.products.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No products yet"
            body="Add what you sell. The quickest way is to pick from common afro food items and fix the prices."
            action={canEdit ? (
              <div className="flex flex-col gap-2">
                <Link href="/products/catalogue/"><Button block>Pick from common items</Button></Link>
                <Link href="/products/edit/"><Button block variant="secondary">Add one myself</Button></Link>
              </div>
            ) : undefined}
          />
        </div>
      ) : list.length === 0 ? (
        <div className="mt-4"><EmptyState title={`Nothing called "${query}"`} body={canEdit ? 'Check the spelling, or add it as a new product.' : 'Check the spelling.'} /></div>
      ) : (
        <ul className="mt-2 divide-y divide-line overflow-hidden rounded-xl2 border border-line bg-white" data-testid="product-list">
          {list.map((p) => <Row key={p.id} p={p} qty={view.levels.get(p.id)?.qtyOnHandBase ?? 0} currency={currency} canEdit={canEdit} />)}
        </ul>
      )}

      {canEdit && view && view.products.length > 0 && (
        <Link href="/products/catalogue/" className="mt-4 block text-center text-sm font-semibold text-brand-700">Add more from common items</Link>
      )}
    </div>
  );
}

function Row({ p, qty, currency, canEdit }: { p: ProductWithUnits; qty: number; currency: Parameters<typeof formatMoney>[1]; canEdit: boolean }) {
  const unit = defaultSaleUnit(p.units);
  const low = p.reorderLevelBase > 0 && qty <= p.reorderLevelBase;
  const body = (
    <>
      <Thumb p={p} />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate font-semibold">{p.name}</span>
          {p.isFavourite && <IconStar width={14} height={14} className="shrink-0 fill-accent-400 text-accent-500" aria-label="Favourite" />}
        </span>
        <span className="block truncate text-xs text-ink-faint">
          {p.category}{unit ? ` · ${formatMoney(unit.sellPriceMinor!, currency)} / ${unit.name}` : ' · no price yet'}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm">
        {qty <= 0 ? <Badge tone="danger">None left</Badge> : <span className={cx('tabular-nums', low ? 'font-semibold text-warn-600' : 'text-ink-soft')}>{formatInBestUnit(qty, p.units)}</span>}
        {low && qty > 0 && <span className="block text-xs text-warn-600">Low</span>}
      </span>
      {canEdit && <IconChevron width={18} height={18} className="shrink-0 text-ink-faint" />}
    </>
  );
  return (
    <li>
      {canEdit
        ? <Link href={`/products/edit/?id=${p.id}`} className="flex min-h-[64px] items-center gap-3 px-3 py-2.5 hover:bg-surface-sunk">{body}</Link>
        : <div className="flex min-h-[64px] items-center gap-3 px-3 py-2.5">{body}</div>}
    </li>
  );
}
