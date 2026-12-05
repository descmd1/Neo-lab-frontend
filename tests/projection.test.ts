import { describe, expect, it } from 'vitest';
import type { StockEvent } from '@/lib/api/contract';
import { project, onHand, stockLevels, costOfAllocations } from '@/lib/domain/projection';

let n = 0;
const base = (productId = 'p1') => ({ businessId: 'b', productId, deviceId: 'd', userId: 'u' });
const stockIn = (at: string, qtyBase: number, expiry?: string, cost = 100): StockEvent => ({ ...base(), id: `e${++n}`, type: 'stock_in', occurredAt: at, payload: { batchId: `b${n}`, unitId: 'kg', qty: qtyBase, qtyBase, costPerUnitMinor: cost, totalCostMinor: cost * qtyBase, expiryDate: expiry } });
const sale = (at: string, qtyBase: number, id = `e${++n}`): StockEvent => ({ ...base(), id, type: 'sale', occurredAt: at, payload: { unitId: 'kg', qty: qtyBase, qtyBase, unitPriceMinor: 200, totalMinor: 200 * qtyBase } });
const count = (at: string, countedBase: number): StockEvent => ({ ...base(), id: `e${++n}`, type: 'count', occurredAt: at, payload: { countSessionId: 'c', expectedBase: 0, countedBase, unitId: 'kg', countedQty: countedBase } });

describe('FEFO (BE-16)', () => {
  it('sells from the earliest-expiring batch first, regardless of delivery order', () => {
    const s = project([
      stockIn('2026-12-01T08:00:00Z', 10, '2026-12-20', 100),
      stockIn('2026-12-02T08:00:00Z', 10, '2026-12-05', 150), // arrived later, expires sooner
      sale('2026-12-03T10:00:00Z', 12),
    ]);
    const p = s.products.get('p1')!;
    expect(onHand(p)).toBe(8);
    const byBatch = Object.fromEntries(p.batches.map((b) => [b.expiryDate, b.qtyRemainingBase]));
    expect(byBatch).toEqual({ '2026-12-20': 8 });
  });
  it('costs a sale from the batches it drew on', () => {
    const e = sale('2026-12-03T10:00:00Z', 12);
    const s = project([stockIn('2026-12-01T08:00:00Z', 10, '2026-12-20', 100), stockIn('2026-12-02T08:00:00Z', 10, '2026-12-05', 150), e]);
    expect(costOfAllocations(s.allocations.get(e.id))).toBe(10 * 150 + 2 * 100);
  });
});

describe('offline merge rules (BE-11 / BE-13)', () => {
  it('flags negative stock instead of hiding it', () => {
    const s = project([stockIn('2026-12-01T08:00:00Z', 5), sale('2026-12-01T09:00:00Z', 4), sale('2026-12-01T09:01:00Z', 3)]);
    expect(onHand(s.products.get('p1'))).toBe(-2);
    expect(s.issues).toHaveLength(1);
    expect(s.issues[0].shortByBase).toBe(2);
  });
  it('a late-recorded delivery covers stock already sold', () => {
    const s = project([sale('2026-12-01T09:00:00Z', 3), stockIn('2026-12-01T10:00:00Z', 10)]);
    expect(onHand(s.products.get('p1'))).toBe(7);
    expect(stockLevels(s)[0].looseQtyBase).toBe(0);
  });
  it('count sets stock as of when it was counted; later sales apply on top', () => {
    const events = [
      stockIn('2026-12-01T08:00:00Z', 20),
      sale('2026-12-01T12:00:00Z', 2), // device B, synced late
      count('2026-12-01T11:00:00Z', 15),
    ];
    expect(onHand(project(events).products.get('p1'))).toBe(13);
  });
  it('replay is deterministic regardless of arrival order', () => {
    const events = [stockIn('2026-12-01T08:00:00Z', 20, '2026-12-09'), sale('2026-12-01T12:00:00Z', 2), count('2026-12-01T11:00:00Z', 15), sale('2026-12-01T09:00:00Z', 1)];
    const a = stockLevels(project(events));
    const b = stockLevels(project([...events].reverse()));
    expect(a).toEqual(b);
  });
  it('voiding a sale puts stock back into the same batch', () => {
    const sid = 'sale-x';
    const s = project([
      stockIn('2026-12-01T08:00:00Z', 10, '2026-12-09'),
      sale('2026-12-01T09:00:00Z', 4, sid),
      { ...base(), id: 'v1', type: 'sale_void', occurredAt: '2026-12-01T09:01:00Z', payload: { saleEventId: sid } },
    ]);
    expect(onHand(s.products.get('p1'))).toBe(10);
    expect(s.voidedSales.has(sid)).toBe(true);
  });
});
