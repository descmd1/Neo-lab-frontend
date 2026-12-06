'use client';
import { useState } from 'react';
import type { ProductWithUnits } from '@/lib/api/contract';
import { matchesProduct } from '@/lib/domain/products';
import { IconSearch } from './icons';
import { ProductThumb } from './ProductThumb';
import { cx, inputCls, Sheet } from './ui';

/** Searchable product chooser in a bottom sheet (delivery, spoilage). */
export function ProductPicker({ open, products, onPick, onClose }: { open: boolean; products: ProductWithUnits[]; onPick: (p: ProductWithUnits) => void; onClose: () => void }) {
  const [q, setQ] = useState('');
  const list = products.filter((p) => matchesProduct(p, q));
  return (
    <Sheet open={open} onClose={onClose} title="Choose a product">
      <label className="relative mb-3 block">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" width={20} height={20} />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" className={cx(inputCls, 'pl-10')} aria-label="Search products" />
      </label>
      <ul className="divide-y divide-line">
        {list.map((p) => (
          <li key={p.id}>
            <button onClick={() => onPick(p)} className="flex min-h-[56px] w-full items-center gap-3 py-2 text-left">
              <ProductThumb p={p} size={36} />
              <span className="flex-1"><span className="block font-medium">{p.name}</span><span className="block text-xs text-ink-faint">{p.category}</span></span>
            </button>
          </li>
        ))}
        {!list.length && <li className="py-6 text-center text-sm text-ink-soft">Nothing called &quot;{q}&quot;</li>}
      </ul>
    </Sheet>
  );
}
