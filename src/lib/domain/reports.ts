import type { CurrencyCode, ProductWithUnits, ReportSummary, SpoilageReason, StockEvent } from '../api/contract';
import { addDays, daysBetween, localDate } from './dates';
import { costIsKnown, costOfAllocations, onHand, type ProjectionState, stockLevels } from './projection';
import { baseUnit, round4 } from './units';

/**
 * Report figures from the event log + projection. Used by the mock server; mirrors what BE-19
 * must return. tests/reports.test.ts holds a hand-calculated test shop (BE-19's "done when").
 */
export function buildReport(args: {
  from: string;
  to: string;
  currency: CurrencyCode;
  events: StockEvent[];
  products: ProductWithUnits[];
  state: ProjectionState;
  now?: Date;
}): ReportSummary {
  const { from, to, currency, events, products, state } = args;
  const inRange = (iso: string) => {
    const d = localDate(new Date(iso));
    return d >= from && d <= to;
  };
  const byId = new Map(products.map((p) => [p.id, p]));
  const daily = new Map<string, number>();
  for (let i = 0; i <= daysBetween(from, to); i++) daily.set(addDays(from, i), 0);

  let salesMinor = 0;
  let salesCount = 0;
  let costOfSales = 0;
  // profit covers only the sales whose cost is known, as on the real server
  let costedSales = 0;
  let costedCount = 0;
  let waste = 0;
  const perProduct = new Map<string, { qty: number; sales: number }>();
  const wasteByReason = new Map<SpoilageReason, { valueMinor: number; count: number }>();

  for (const e of events) {
    if (!inRange(e.occurredAt)) continue;
    if (e.type === 'sale' && !state.voidedSales.has(e.id)) {
      salesMinor += e.payload.totalMinor;
      salesCount += 1;
      const allocs = state.allocations.get(e.id);
      if (costIsKnown(allocs)) {
        costOfSales += costOfAllocations(allocs);
        costedSales += e.payload.totalMinor;
        costedCount += 1;
      }
      const d = localDate(new Date(e.occurredAt));
      daily.set(d, (daily.get(d) ?? 0) + e.payload.totalMinor);
      const pp = perProduct.get(e.productId) ?? { qty: 0, sales: 0 };
      pp.qty = round4(pp.qty + e.payload.qtyBase);
      pp.sales += e.payload.totalMinor;
      perProduct.set(e.productId, pp);
    }
    if (e.type === 'spoilage') {
      const v = costOfAllocations(state.allocations.get(e.id));
      waste += v;
      const w = wasteByReason.get(e.payload.reason) ?? { valueMinor: 0, count: 0 };
      w.valueMinor += v;
      w.count += 1;
      wasteByReason.set(e.payload.reason, w);
    }
  }

  const live = products.filter((p) => !p.deletedAt);
  const fig = (id: string) => {
    const p = byId.get(id)!;
    const pp = perProduct.get(id) ?? { qty: 0, sales: 0 };
    return { productId: id, name: p.name, qtyBase: pp.qty, baseUnitName: baseUnit(p.units)?.name ?? '', salesMinor: pp.sales };
  };
  const topSellers = [...perProduct.keys()].filter((id) => byId.has(id)).map(fig).sort((a, b) => b.salesMinor - a.salesMinor).slice(0, 5);
  const slowMovers = live
    .filter((p) => onHand(state.products.get(p.id)) > 0)
    .map((p) => fig(p.id))
    .sort((a, b) => a.salesMinor - b.salesMinor)
    .slice(0, 5);
  const reorder = live
    .map((p) => ({ p, qty: onHand(state.products.get(p.id)) }))
    .filter(({ p, qty }) => p.reorderLevelBase > 0 && qty <= p.reorderLevelBase)
    .sort((a, b) => a.qty / a.p.reorderLevelBase - b.qty / b.p.reorderLevelBase)
    .map(({ p, qty }) => ({ productId: p.id, name: p.name, onHandBase: qty, reorderLevelBase: p.reorderLevelBase, baseUnitName: baseUnit(p.units)?.name ?? '' }));

  const liveIds = new Set(live.map((p) => p.id));
  const stockValue = stockLevels(state).filter((l) => liveIds.has(l.productId)).reduce((t, l) => t + (l.valueMinor ?? 0), 0);
  const gross = costedSales - costOfSales;
  const marginBps = costedSales ? Math.round((gross / costedSales) * 1000) * 10 : null;

  return {
    from,
    to,
    currency,
    salesMinor,
    salesCount,
    costOfSalesMinor: costOfSales,
    ...(costedCount || !salesCount ? { grossProfitMinor: gross } : {}),
    ...(marginBps == null ? {} : { marginPct: marginBps / 100 }),
    margin: { salesCount, costedSalesCount: costedCount, grossMarginMinor: gross, grossMarginBps: marginBps, coverageBps: salesMinor ? Math.floor((costedSales / salesMinor) * 10_000) : null },
    wasteValueMinor: waste,
    stockValueMinor: stockValue,
    daily: [...daily.entries()].map(([date, v]) => ({ date, salesMinor: v })),
    topSellers,
    slowMovers,
    wasteByReason: [...wasteByReason.entries()].map(([reason, w]) => ({ reason, ...w })).sort((a, b) => b.valueMinor - a.valueMinor),
    reorder,
    generatedAt: (args.now ?? new Date()).toISOString(),
  };
}

function csvCell(v: unknown): string {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows: unknown[][]): string {
  // BOM so Excel opens UTF-8 (₦, £) correctly — BE-20 "opens cleanly in Excel/Sheets"
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
