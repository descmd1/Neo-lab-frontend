import { describe, expect, it } from 'vitest';
import type { Batch, ProductWithUnits, StockLevel } from '@/lib/api/contract';
import { expiringBatches, lowStock } from '@/lib/domain/attention';

const prod = (id: string, name: string, reorderLevelBase = 0, deletedAt?: string): ProductWithUnits => ({ id, name, category: 'c', reorderLevelBase, isFavourite: false, updatedAt: '', units: [], deletedAt });
const batch = (id: string, productId: string, expiryDate: string | undefined, qtyRemainingBase = 5, costPerBaseMinor?: number): Batch => ({ id, productId, receivedAt: '', expiryDate, qtyReceivedBase: 10, qtyRemainingBase, costPerBaseMinor });

describe('expiring list (FE-14)', () => {
  const products = [prod('a', 'Ugu'), prod('b', 'Pepper'), prod('gone', 'Deleted', 0, 'x')];
  const batches = [
    batch('1', 'a', '2026-12-08', 4, 300),
    batch('2', 'b', '2026-12-05'),
    batch('3', 'a', '2026-12-20'),
    batch('4', 'a', undefined),
    batch('5', 'b', '2026-12-06', 0),
    batch('6', 'gone', '2026-12-06'),
  ];

  it('includes expired, filters by window, skips empty/undated/deleted, soonest first', () => {
    const r = expiringBatches(products, batches, '2026-12-06', 3);
    expect(r.map((x) => [x.batch.id, x.daysLeft])).toEqual([['2', -1], ['1', 2]]);
    expect(expiringBatches(products, batches, '2026-12-06', 30).map((x) => x.batch.id)).toEqual(['2', '1', '3']);
    expect(expiringBatches(products, batches, '2026-12-06', -1).map((x) => x.batch.id)).toEqual(['2']);
  });

  it('values stock at cost only when cost is known', () => {
    const r = expiringBatches(products, batches, '2026-12-06', 3);
    expect(r.find((x) => x.batch.id === '1')?.valueMinor).toBe(1200);
    expect(r.find((x) => x.batch.id === '2')?.valueMinor).toBeUndefined();
  });
});

describe('low stock list (FE-14)', () => {
  it('lists items at or below reorder level, emptiest first, ignoring those without a level', () => {
    const products = [prod('a', 'Rice', 20), prod('b', 'Beans', 10), prod('c', 'Salt', 0), prod('d', 'Oil', 10), prod('e', 'Yam', 10)];
    const levels = new Map<string, StockLevel>([
      ['a', { productId: 'a', qtyOnHandBase: 5, looseQtyBase: 0 }],
      ['b', { productId: 'b', qtyOnHandBase: 10, looseQtyBase: 0 }],
      ['c', { productId: 'c', qtyOnHandBase: 0, looseQtyBase: 0 }],
      ['d', { productId: 'd', qtyOnHandBase: 11, looseQtyBase: 0 }],
      ['e', { productId: 'e', qtyOnHandBase: -2, looseQtyBase: -2 }],
    ]);
    expect(lowStock(products, levels).map((x) => [x.product.id, x.ratio])).toEqual([['e', 0], ['a', 0.25], ['b', 1]]);
  });
});
