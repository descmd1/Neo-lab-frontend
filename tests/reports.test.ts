import { describe, expect, it } from 'vitest';
import type { ProductWithUnits, StockEvent } from '@/lib/api/contract';
import { buildReport } from '@/lib/domain/reports';
import { project } from '@/lib/domain/projection';

const product = (id: string, name: string, reorder: number): ProductWithUnits => ({
  id, name, category: 'x', reorderLevelBase: reorder, isFavourite: false, updatedAt: '',
  units: [{ id: `${id}-kg`, productId: id, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 1000, isDefaultSale: true, allowFraction: true }],
});
const env = (id: string, productId: string, at: string) => ({ id, productId, businessId: 'b', deviceId: 'd', userId: 'u', occurredAt: at });

describe('reports match a hand-calculated test shop (BE-19 done-when)', () => {
  const products = [product('rice', 'Rice', 5), product('egusi', 'Egusi', 1)];
  const events: StockEvent[] = [
    { ...env('1', 'rice', '2026-12-01T08:00:00'), type: 'stock_in', payload: { batchId: 'r1', unitId: 'rice-kg', qty: 10, qtyBase: 10, costPerUnitMinor: 600, totalCostMinor: 6000 } },
    { ...env('2', 'egusi', '2026-12-01T08:00:00'), type: 'stock_in', payload: { batchId: 'e1', unitId: 'egusi-kg', qty: 4, qtyBase: 4, costPerUnitMinor: 2000, totalCostMinor: 8000, expiryDate: '2026-12-30' } },
    { ...env('3', 'rice', '2026-12-02T10:00:00'), type: 'sale', payload: { unitId: 'rice-kg', qty: 3, qtyBase: 3, unitPriceMinor: 1000, totalMinor: 3000 } },
    { ...env('4', 'rice', '2026-12-03T10:00:00'), type: 'sale', payload: { unitId: 'rice-kg', qty: 3, qtyBase: 3, unitPriceMinor: 1000, totalMinor: 3000 } },
    { ...env('5', 'egusi', '2026-12-03T11:00:00'), type: 'sale', payload: { unitId: 'egusi-kg', qty: 1, qtyBase: 1, unitPriceMinor: 3000, totalMinor: 3000 } },
    { ...env('6', 'egusi', '2026-12-04T18:00:00'), type: 'spoilage', payload: { unitId: 'egusi-kg', qty: 0.5, qtyBase: 0.5, reason: 'pests' } },
    { ...env('7', 'rice', '2026-12-04T19:00:00'), type: 'sale', payload: { unitId: 'rice-kg', qty: 1, qtyBase: 1, unitPriceMinor: 1000, totalMinor: 1000 } },
    { ...env('8', 'rice', '2026-12-04T19:01:00'), type: 'sale_void', payload: { saleEventId: '7' } },
  ];
  const r = buildReport({ from: '2026-12-01', to: '2026-12-07', currency: 'NGN', events, products, state: project(events) });

  it('sales, cost, profit', () => {
    expect(r.salesMinor).toBe(9000); // 3000 + 3000 + 3000; voided sale excluded
    expect(r.salesCount).toBe(3);
    expect(r.costOfSalesMinor).toBe(6 * 600 + 1 * 2000); // 5600
    expect(r.grossProfitMinor).toBe(3400);
    expect(r.marginPct).toBe(37.8);
  });
  it('waste and stock value', () => {
    expect(r.wasteValueMinor).toBe(1000); // 0.5 kg egusi at 2000
    expect(r.wasteByReason).toEqual([{ reason: 'pests', valueMinor: 1000, count: 1 }]);
    expect(r.stockValueMinor).toBe(4 * 600 + 2.5 * 2000); // 7400
  });
  it('top sellers and reorder list', () => {
    expect(r.topSellers.map((t) => [t.name, t.salesMinor])).toEqual([['Rice', 6000], ['Egusi', 3000]]);
    expect(r.reorder.map((x) => x.name)).toEqual(['Rice']); // 4 kg <= 5
    expect(r.daily.find((d) => d.date === '2026-12-03')?.salesMinor).toBe(6000);
  });
});
