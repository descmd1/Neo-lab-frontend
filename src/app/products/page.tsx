'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import type { CurrencyCode, ProductWithUnits, StockLevel } from '@/lib/api/contract';
import { Badge, Button, Chip, cx, EmptyState, inputCls, PageHeader, Skeleton } from '@/components/ui';
import { IconChevron, IconPlus, IconSearch, IconStar } from '@/components/icons';
import { ProductThumb } from '@/components/ProductThumb';
import { expiryLabel, localDate } from '@/lib/domain/dates';
import { formatMoney } from '@/lib/domain/money';
import { matchesProduct } from '@/lib/domain/products';
import { defaultSaleUnit, formatInBestUnit } from '@/lib/domain/units';
import { useCan, useLocalView, useRefusedProducts, useSession } from '@/lib/hooks';
import { FirstRunTip } from '@/components/FirstRunTip';

/** FE-06 product list: search, filter by category, open a product to edit. Works offline. */
export default function ProductsPage() {
  const view = useLocalView();
  const router = useRouter();
  const canEdit = useCan('editProducts');
  const canCost = useCan('viewCost');
  const currency: CurrencyCode = useSession()?.business.currency ?? 'NGN';
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('All');
  const today = localDate();
  const refused = useRefusedProducts();

  const categories = useMemo(() => [...new Set((view?.products ?? []).map((p) => p.category).filter(Boolean))].sort(), [view]);
  // a search looks across every category; the chips filter only when not searching
  const products = useMemo(() => {
    if (!view) return [];
    return view.products.filter((p) => matchesProduct(p, query) && (query.trim() !== '' || category === 'All' || p.category === category));
  }, [view, query, category]);

  // only people who can edit open a product (attendants see the list read-only)
  const open = (p: ProductWithUnits) => { if (canEdit) router.push(`/products/edit/?id=${p.id}`); };

  const actions = canEdit ? (
    <div className="flex gap-2">
      <Link href="/products/catalogue/" className="hidden sm:block"><Button variant="secondary">Pick from common items</Button></Link>
      <Link href="/products/edit/"><Button data-testid="add-product"><IconPlus width={18} height={18} /> Add product</Button></Link>
    </div>
  ) : undefined;

  return (
    <div>
      <PageHeader title="Products" back="/more/" sub={view ? `${view.products.length} product${view.products.length === 1 ? '' : 's'}` : undefined} action={actions} />
      <FirstRunTip id="products" title="Adding your products">Tick common items from the list to add many at once, or add one yourself. Give each a price for the way you sell it: by the cup, the derica, the kg or the bag.</FirstRunTip>

      <div className="sticky top-[60px] z-20 -mx-4 space-y-2 bg-surface px-4 pb-3 pt-1 lg:static lg:mx-0 lg:flex lg:items-center lg:gap-4 lg:space-y-0 lg:bg-transparent lg:px-0">
        <label className="relative block lg:w-80">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, category or code" className={cx(inputCls, 'pl-10')} aria-label="Search products" />
        </label>
        {!query && categories.length > 1 && (
          <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
            {['All', ...categories].map((c) => <Chip key={c} active={category === c} onClick={() => setCategory(c)}>{c}</Chip>)}
          </div>
        )}
      </div>

      {!view ? (
        <div className="mt-4 space-y-2"><Skeleton className="h-16" /><Skeleton className="h-16" /><Skeleton className="h-16" /></div>
      ) : view.products.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No products yet"
            body="Add what you sell. The quickest way is to pick from common afro food items and fix the prices."
            action={canEdit ? (
              <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
                <Link href="/products/catalogue/"><Button block>Pick from common items</Button></Link>
                <Link href="/products/edit/"><Button block variant="secondary">Add one myself</Button></Link>
              </div>
            ) : undefined}
          />
        </div>
      ) : products.length === 0 ? (
        <div className="mt-4"><EmptyState title={`Nothing called "${query}"`} body={canEdit ? 'Check the spelling, or add it as a new product.' : 'Check the spelling.'} /></div>
      ) : (
        <>
          {/* phones: cards */}
          <ul className="mt-2 space-y-2 lg:hidden" data-testid="product-list">
            {products.map((p) => {
              const level = view.levels.get(p.id);
              return (
                <li key={p.id}>
                  <button onClick={() => open(p)} disabled={!canEdit} className="flex w-full items-center gap-3 rounded-xl2 border border-line bg-white p-3 text-left shadow-card disabled:cursor-default">
                    <ProductThumb p={p} size={44} />
                    <div className="min-w-0 flex-1">
                      <p className="flex items-center gap-1 truncate font-semibold">
                        {p.isFavourite && <IconStar width={14} height={14} className="shrink-0 fill-accent-400 text-accent-500" aria-label="Favourite" />}{p.name}
                      </p>
                      <p className="truncate text-sm text-ink-soft">{p.category || 'No category'} · {defaultSaleUnit(p.units) ? formatInBestUnit(level?.qtyOnHandBase ?? 0, p.units) : 'no price yet'}</p>
                    </div>
                    {refused?.has(p.id) ? <Badge tone="danger">Not accepted</Badge> : <StatusBadge p={p} level={level} today={today} />}
                    {canEdit && <IconChevron width={18} height={18} className="text-ink-faint" />}
                  </button>
                </li>
              );
            })}
          </ul>

          {/* desktop: table */}
          <div className="mt-5 hidden overflow-hidden rounded-xl2 border border-line bg-white shadow-card lg:block">
            <table className="w-full text-sm">
              <thead className="border-b border-line bg-surface-sunk/60 text-left text-xs uppercase tracking-wide text-ink-faint">
                <tr>
                  <th className="px-5 py-3 font-semibold">Product</th>
                  <th className="px-4 py-3 font-semibold">Category</th>
                  <th className="px-4 py-3 text-right font-semibold">In stock</th>
                  <th className="px-4 py-3 text-right font-semibold">Selling price</th>
                  {canCost && <th className="px-4 py-3 text-right font-semibold">Stock value</th>}
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="w-10 px-4 py-3" aria-label="Open" />
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {products.map((p) => {
                  const level = view.levels.get(p.id);
                  const unit = defaultSaleUnit(p.units);
                  return (
                    <tr key={p.id} onClick={() => open(p)} className={cx('transition', canEdit && 'cursor-pointer hover:bg-brand-50/50')}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <ProductThumb p={p} size={36} />
                          <div className="min-w-0">
                            <p className="flex items-center gap-1 font-semibold text-ink">
                              {p.isFavourite && <IconStar width={14} height={14} className="fill-accent-400 text-accent-500" aria-label="Favourite" />}{p.name}
                            </p>
                            {p.sku && <p className="text-xs text-ink-faint">{p.sku}</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-ink-soft">{p.category || '—'}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatInBestUnit(level?.qtyOnHandBase ?? 0, p.units)}</td>
                      <td className="px-4 py-3 text-right tabular-nums">
                        {unit?.sellPriceMinor != null ? <>{formatMoney(unit.sellPriceMinor, currency)} <span className="text-ink-faint">/ {unit.name}</span></> : <span className="text-ink-faint">no price yet</span>}
                      </td>
                      {canCost && <td className="px-4 py-3 text-right tabular-nums text-ink-soft">{level?.valueMinor != null ? formatMoney(level.valueMinor, currency) : '—'}</td>}
                      <td className="px-4 py-3">{refused?.has(p.id) ? <Badge tone="danger">Not accepted</Badge> : <StatusBadge p={p} level={level} today={today} />}</td>
                      <td className="px-4 py-3 text-ink-faint">{canEdit && <IconChevron width={18} height={18} />}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canEdit && view && view.products.length > 0 && (
        <Link href="/products/catalogue/" className="mt-5 block text-center text-sm font-semibold text-brand-700 hover:text-brand-600">Add more from common items</Link>
      )}
    </div>
  );
}

function StatusBadge({ p, level, today }: { p: ProductWithUnits; level?: StockLevel; today: string }) {
  const qty = level?.qtyOnHandBase ?? 0;
  if (qty <= 0) return <Badge tone="danger">Out of stock</Badge>;
  const exp = expiryLabel(level?.nearestExpiry, today);
  if (exp && exp.tone !== 'ok') return <Badge tone={exp.tone}>{exp.text}</Badge>;
  if (p.reorderLevelBase > 0 && qty <= p.reorderLevelBase) return <Badge tone="warn">Running low</Badge>;
  return <Badge tone="ok">In stock</Badge>;
}
