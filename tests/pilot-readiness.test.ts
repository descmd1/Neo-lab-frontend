import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Batch, ProductWithUnits, ReportSummary, Session, StockEvent, StockLevel } from '@/lib/api/contract';
import { HttpApiClient } from '@/lib/api/http-client';
import { setSession } from '@/lib/auth/session';
import { expiredBatches } from '@/lib/domain/attention';
import { conflictTitle } from '@/lib/domain/conflicts';
import { project } from '@/lib/domain/projection';
import { reportFigures, stockValue } from '@/lib/domain/report-figures';
import { buildReport } from '@/lib/domain/reports';

describe('stock warnings', () => {
  it('every kind the backend sends has its own title, and one it adds later still gets a title', () => {
    const kinds = ['negative_stock', 'product_deleted', 'out_of_order', 'clock_suspect', 'unit_mismatch', 'expired_stock'];
    const titles = kinds.map(conflictTitle);
    expect(new Set(titles).size).toBe(kinds.length);
    for (const k of ['something_new', 'constructor']) {
      expect(conflictTitle(k)).toBe('Something to check');
      expect(titles).not.toContain(conflictTitle(k));
    }
  });
});

describe('expired deliveries', () => {
  const batch = (id: string, expiryDate: string | undefined, qtyRemainingBase = 1): Batch => ({ id, productId: 'p', receivedAt: '2026-12-01T08:00:00Z', expiryDate, qtyReceivedBase: 5, qtyRemainingBase });
  it('lists only what is past its date and still in stock, oldest first; the expiry day itself has not expired', () => {
    const list = [batch('today', '2026-12-28'), batch('late', '2026-12-27'), batch('later', '2026-12-29'), batch('none', undefined), batch('empty', '2026-12-01', 0), batch('oldest', '2026-12-02')];
    expect(expiredBatches(list, '2026-12-28').map((b) => b.id)).toEqual(['oldest', 'late']);
  });
});

describe('approving an expired delivery (HTTP client)', () => {
  const realFetch = globalThis.fetch;
  let sent: Array<{ url: string; method?: string; body?: string }>;
  beforeEach(() => {
    sent = [];
    globalThis.fetch = (async (url: RequestInfo | URL, init?: RequestInit) => {
      sent.push({ url: String(url), method: init?.method, body: init?.body as string | undefined });
      return new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;
    setSession({ accessToken: 't', refreshToken: 'r', expiresAt: Date.now() + 3_600_000, user: { id: 'u1', name: 'Owner', role: 'owner' }, business: { id: 'b1', name: 'Shop', currency: 'NGN' } } as unknown as Session);
  });
  afterEach(() => { globalThis.fetch = realFetch; setSession(null); });

  it('sends the note only when there is one, and nothing else (the backend refuses unknown fields)', async () => {
    const c = new HttpApiClient('http://b.test');
    await c.approveExpiredBatch('p1', 'x1', 'Checked, still good');
    await c.approveExpiredBatch('p1', 'x1');
    const url = 'http://b.test/stock/p1/batches/x1/approve-expired';
    expect(sent).toEqual([{ url, method: 'POST', body: '{"note":"Checked, still good"}' }, { url, method: 'POST', body: '{}' }]);
  });
});

describe('unknown cost is never shown as 0', () => {
  const base = { from: '', to: '', currency: 'NGN', salesMinor: 1000, salesCount: 1, daily: [], topSellers: [], slowMovers: [], wasteByReason: [], reorder: [], generatedAt: '' } as ReportSummary;
  const margin = { salesCount: 2, costedSalesCount: 1, grossMarginMinor: 300, grossMarginBps: 3000, coverageBps: 6666 };

  it('no profit figure from the server: not known', () => {
    expect(reportFigures(base)).toEqual({ stockPartly: false });
    expect(reportFigures({ ...base, margin: { salesCount: 2, costedSalesCount: 0, grossMarginMinor: 0, grossMarginBps: null, coverageBps: 0 } })).toEqual({ stockPartly: false });
  });
  it('a real zero stays a zero', () => {
    expect(reportFigures({ ...base, grossProfitMinor: 0, marginPct: 0 })).toMatchObject({ profitMinor: 0, profitPct: 0 });
    expect(reportFigures({ ...base, margin: { salesCount: 0, costedSalesCount: 0, grossMarginMinor: 0, grossMarginBps: null, coverageBps: null } }).profitMinor).toBe(0);
  });
  it('a backend without the flat figures: read from the groups, with how much of the sales they cover', () => {
    expect(reportFigures({ ...base, margin, stockValue: { valueMinor: 500, complete: false } }))
      .toEqual({ profitMinor: 300, profitPct: 30, profitCoversPct: 66, stockMinor: 500, stockPartly: true });
    expect(reportFigures({ ...base, margin: { ...margin, coverageBps: 9999 } }).profitCoversPct).toBe(99);
    expect(reportFigures({ ...base, margin: { ...margin, coverageBps: 10_000 } }).profitCoversPct).toBeUndefined();
  });
  it('stock value on Home', () => {
    const level = (qtyOnHandBase: number, valueMinor?: number): StockLevel => ({ productId: 'p', qtyOnHandBase, looseQtyBase: 0, valueMinor });
    expect(stockValue([])).toEqual({ valueMinor: 0, partly: false });
    expect(stockValue([level(0, 0)])).toEqual({ valueMinor: 0, partly: false });
    expect(stockValue([level(5, 0)])).toEqual({ valueMinor: undefined, partly: true });
    expect(stockValue([level(5, 0), level(2, 700)])).toEqual({ valueMinor: 700, partly: true });
  });

  it('the demo report covers only sales whose cost is known', () => {
    const product = (id: string) => ({ id, name: id, category: 'x', reorderLevelBase: 0, isFavourite: false, updatedAt: '', units: [{ id: `${id}-kg`, productId: id, name: 'kg', factor: 1, isBase: true, sellPriceMinor: 1000, isDefaultSale: true, allowFraction: true }] }) as ProductWithUnits;
    const ev = (id: string, productId: string, h: string) => ({ id, productId, businessId: 'b', deviceId: 'd', userId: 'u', occurredAt: `2026-12-02T${h}:00:00` });
    const sale = (id: string, p: string, h: string): StockEvent => ({ ...ev(id, p, h), type: 'sale', payload: { unitId: `${p}-kg`, qty: 1, qtyBase: 1, unitPriceMinor: 1000, totalMinor: 1000 } });
    const report = (events: StockEvent[]) => buildReport({ from: '2026-12-02', to: '2026-12-02', currency: 'NGN', products: [product('rice'), product('yam')], events, state: project(events) });
    const delivery: StockEvent = { ...ev('1', 'rice', '08'), type: 'stock_in', payload: { batchId: 'r', unitId: 'rice-kg', qty: 5, qtyBase: 5, totalCostMinor: 3000 } };

    const none = report([sale('2', 'yam', '09')]);
    expect(none).not.toHaveProperty('grossProfitMinor');
    expect(none).not.toHaveProperty('marginPct');
    const half = report([delivery, sale('2', 'yam', '09'), sale('3', 'rice', '10')]);
    expect(half).toMatchObject({ salesMinor: 2000, grossProfitMinor: 400, marginPct: 40, costOfSalesMinor: 600 });
    expect(reportFigures(half).profitCoversPct).toBe(50);
  });
});
