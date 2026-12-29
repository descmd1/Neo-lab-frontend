import type { ReportSummary, StockLevel } from '../api/contract';

/**
 * Cost figures for the screens, where "not known" is never shown as 0. Newer backends send flat figures
 * (`grossProfitMinor`, `stockValueMinor`); older ones only the `margin` and `stockValue` groups they are copied from.
 */
export interface ReportFigures {
  /** undefined = not known */
  profitMinor?: number;
  profitPct?: number;
  /** share of the sales value the profit covers, when some of it has no known cost */
  profitCoversPct?: number;
  stockMinor?: number;
  /** true = some stock has no known cost and is not in the value */
  stockPartly: boolean;
}

export function reportFigures(r: ReportSummary): ReportFigures {
  const m = r.margin;
  const known = !m || m.costedSalesCount > 0 || m.salesCount === 0;
  const bps = m?.coverageBps;
  return {
    profitMinor: known ? r.grossProfitMinor ?? m?.grossMarginMinor : undefined,
    profitPct: known ? r.marginPct ?? (m?.grossMarginBps != null ? m.grossMarginBps / 100 : undefined) : undefined,
    // Rounded down, so a small gap never reads as 100%.
    profitCoversPct: known && bps != null && bps < 10_000 ? Math.floor(bps / 100) : undefined,
    stockMinor: r.stockValueMinor ?? r.stockValue?.valueMinor,
    stockPartly: r.stockValue?.complete === false,
  };
}

/** Value of what is in stock. A product in stock with no value has no recorded cost: it is unknown, not worth 0. */
export function stockValue(levels: Iterable<StockLevel>): { valueMinor?: number; partly: boolean } {
  let value = 0;
  let known = 0;
  let unknown = 0;
  for (const l of levels) {
    value += l.valueMinor ?? 0;
    if (l.valueMinor) known += 1;
    else if (l.qtyOnHandBase > 0) unknown += 1;
  }
  return { valueMinor: unknown && !known ? undefined : value, partly: unknown > 0 };
}
