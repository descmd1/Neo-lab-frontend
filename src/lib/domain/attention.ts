import type { Batch, ProductWithUnits, StockLevel } from '../api/contract';
import { daysBetween } from './dates';

/** FE-14: what needs attention. Pure, so Home and the full lists show the same numbers. */

export interface ExpiringItem {
  batch: Batch;
  product: ProductWithUnits;
  /** negative = already expired */
  daysLeft: number;
  /** at cost; only when cost is known (owners/managers) */
  valueMinor?: number;
}

/** Batches with stock left that expire within `withinDays` (expired ones included), soonest first. */
export function expiringBatches(products: ProductWithUnits[], batches: Batch[], today: string, withinDays: number): ExpiringItem[] {
  const byId = new Map(products.filter((p) => !p.deletedAt).map((p) => [p.id, p]));
  return batches
    .filter((b) => b.expiryDate && b.qtyRemainingBase > 0 && byId.has(b.productId))
    .map((b) => ({
      batch: b,
      product: byId.get(b.productId)!,
      daysLeft: daysBetween(today, b.expiryDate!),
      valueMinor: b.costPerBaseMinor != null ? Math.round(b.qtyRemainingBase * b.costPerBaseMinor) : undefined,
    }))
    .filter((x) => x.daysLeft <= withinDays)
    .sort((a, b) => a.daysLeft - b.daysLeft || a.product.name.localeCompare(b.product.name));
}

/** Batches of stock whose expiry date has passed, oldest first. */
export function expiredBatches(batches: Batch[], today: string): Batch[] {
  return batches
    .filter((b) => b.expiryDate && b.expiryDate < today && b.qtyRemainingBase > 0)
    .sort((a, b) => a.expiryDate!.localeCompare(b.expiryDate!));
}

export interface LowItem {
  product: ProductWithUnits;
  qtyBase: number;
  /** 0 = none left, 1 = exactly at the reorder level */
  ratio: number;
}

/** Products at or below their reorder level (ones without a level are skipped), emptiest first. */
export function lowStock(products: ProductWithUnits[], levels: Map<string, StockLevel>): LowItem[] {
  return products
    .filter((p) => !p.deletedAt && p.reorderLevelBase > 0)
    .map((p) => {
      const qtyBase = levels.get(p.id)?.qtyOnHandBase ?? 0;
      return { product: p, qtyBase, ratio: Math.max(0, qtyBase) / p.reorderLevelBase };
    })
    .filter((x) => x.qtyBase <= x.product.reorderLevelBase)
    .sort((a, b) => a.ratio - b.ratio || a.product.name.localeCompare(b.product.name));
}
